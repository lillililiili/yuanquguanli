package com.hengyuan.park.m03iot;

import com.hivemq.client.mqtt.MqttClientState;
import com.hivemq.client.mqtt.MqttGlobalPublishFilter;
import com.hivemq.client.mqtt.datatypes.MqttQos;
import com.hivemq.client.mqtt.mqtt5.Mqtt5AsyncClient;
import com.hivemq.client.mqtt.mqtt5.Mqtt5Client;
import com.hivemq.client.mqtt.mqtt5.Mqtt5ClientBuilder;
import com.hivemq.client.mqtt.mqtt5.message.publish.Mqtt5Publish;
import com.hivemq.client.mqtt.mqtt5.message.subscribe.Mqtt5Subscription;
import jakarta.annotation.PreDestroy;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.autoconfigure.condition.ConditionalOnExpression;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;

/**
 * 和设备消息服务的连接。断了自己重连；断开期间的消息由消息服务留一天，连上后补发。
 * 一条消息存好才回确认，没存好的不会丢。
 */
@Component
@ConditionalOnExpression("!'${park.mqtt.url:}'.isBlank()")
class MqttLink {
  private static final Logger log = LoggerFactory.getLogger(MqttLink.class);
  private static final String[] TOPICS = {"readings", "acks", "passages", "recognitions", "forecasts", "strategies", "diagnoses"};
  private final Mqtt5AsyncClient client;
  private final MqttProperties props;
  private final GatewayMessages messages;
  /** 一个线程按顺序存，读数不会乱。 */
  private final ExecutorService inbound = Executors.newSingleThreadExecutor(r -> new Thread(r, "mqtt-in"));
  private final ExecutorService outbound = Executors.newSingleThreadExecutor(r -> new Thread(r, "mqtt-out"));
  private volatile boolean closing;

  MqttLink(MqttProperties props, GatewayMessages messages) {
    this.props = props;
    this.messages = messages;
    URI url = URI.create(props.url());
    boolean tls = "mqtts".equals(url.getScheme());
    Mqtt5ClientBuilder b = Mqtt5Client.builder().identifier(props.topicPrefix() + "-server").serverHost(url.getHost())
        .serverPort(url.getPort() > 0 ? url.getPort() : tls ? 8883 : 1883)
        .automaticReconnect().initialDelay(1, TimeUnit.SECONDS).maxDelay(30, TimeUnit.SECONDS).applyAutomaticReconnect()
        .addConnectedListener(c -> log.info("已连上设备消息服务"))
        .addDisconnectedListener(c -> {
          if (!closing) log.warn("设备消息服务断开，正在重连：{}", c.getCause().getMessage());
        });
    // 账号要设在这里。设在下面的 connectWith 上，断线自动重连时不会再带，就一直连不回去
    if (props.username() != null && !props.username().isBlank()) {
      b = b.simpleAuth().username(props.username()).password(props.password().getBytes(StandardCharsets.UTF_8)).applySimpleAuth();
    }
    client = (tls ? b.sslWithDefaultConfig() : b).buildAsync();
  }

  /** 网关登录要回来问本程序（见 GatewayController），所以等网页接口能用了再连。 */
  @EventListener(ApplicationReadyEvent.class)
  void start() {
    client.publishes(MqttGlobalPublishFilter.ALL, this::received, inbound, true);
    client.connectWith().cleanStart(false).sessionExpiryInterval(TimeUnit.DAYS.toSeconds(1))
        .restrictions().receiveMaximum(200).applyRestrictions().send().whenComplete((ack, e) -> {
      if (e != null) {
        log.error("连不上设备消息服务", e);
        return;
      }
      var subs = Arrays.stream(TOPICS).map(t -> Mqtt5Subscription.builder()
          .topicFilter(props.topicPrefix() + "/+/" + t).qos(MqttQos.AT_LEAST_ONCE).build()).toList();
      client.subscribeWith().addSubscriptions(subs).send().whenComplete((s, x) -> {
        if (x != null) log.error("订阅设备消息失败，收不到读数", x);
      });
    });
  }

  private void received(Mqtt5Publish m) {
    String[] t = m.getTopic().toString().substring(props.topicPrefix().length() + 1).split("/");
    for (int wait = 1; !closing; wait = Math.min(30, wait * 2)) {
      if (messages.handle(t[0], t[1], m.getPayloadAsBytes())) {
        m.acknowledge();
        return;
      }
      try {
        TimeUnit.SECONDS.sleep(wait);
      } catch (InterruptedException e) {
        return; // 正在关程序，没回确认，下次启动会重新收到
      }
    }
  }

  boolean connected() {
    return client.getState() == MqttClientState.CONNECTED;
  }

  void publish(String gatewayCode, String topic, byte[] body, int expirySeconds, Runnable onSent, Runnable onFail) {
    client.publishWith().topic(props.topicPrefix() + "/" + gatewayCode + "/" + topic).qos(MqttQos.AT_LEAST_ONCE)
        .payload(body).messageExpiryInterval(expirySeconds).send()
        .whenCompleteAsync((r, e) -> {
          if (e == null && r.getError().isEmpty()) onSent.run();
          else {
            log.warn("指令没有发出去", e == null ? r.getError().get() : e);
            onFail.run();
          }
        }, outbound);
  }

  @PreDestroy
  void stop() throws InterruptedException {
    closing = true;
    inbound.shutdownNow();
    inbound.awaitTermination(5, TimeUnit.SECONDS);
    client.disconnect();
    outbound.shutdown();
    outbound.awaitTermination(3, TimeUnit.SECONDS);
  }
}
