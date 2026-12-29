package com.hengyuan.park.m03iot;

import com.hengyuan.park.m03iot.GatewayService.Gateway;
import com.hengyuan.park.m03iot.GatewayService.GatewayMapper;
import java.time.OffsetDateTime;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.TransientDataAccessException;
import org.springframework.stereotype.Component;
import org.springframework.transaction.TransactionException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 按主题把网关的消息分给对应的处理。格式见 docs/02 的 M03 小节。 */
@Component
class GatewayMessages {
  private static final Logger log = LoggerFactory.getLogger(GatewayMessages.class);
  private final GatewayMapper gateways;
  private final ReadingIngest ingest;
  private final CommandService commands;
  private final ThirdPartyRecords records;
  private final ModelResults models;
  private final IotMapper mapper;
  private final JsonMapper json;

  GatewayMessages(GatewayMapper gateways, ReadingIngest ingest, CommandService commands, ThirdPartyRecords records, ModelResults models,
      IotMapper mapper, JsonMapper json) {
    this.gateways = gateways;
    this.ingest = ingest;
    this.commands = commands;
    this.records = records;
    this.models = models;
    this.mapper = mapper;
    this.json = json;
  }

  /** @return false 表示数据库暂时用不了，等会儿再试同一条 */
  boolean handle(String gatewayCode, String topic, byte[] payload) {
    try {
      Gateway g = gateways.byCode(gatewayCode);
      if (g == null) {
        log.warn("没有登记的网关发来消息：{}", gatewayCode);
        return true;
      }
      JsonNode m = json.readTree(payload);
      if (!topic.equals("readings")) mapper.gatewaySeen(g.id, OffsetDateTime.now());
      switch (topic) {
        case "readings" -> ingest.accept(g.id, g.code, m.path("items"));
        case "acks" -> commands.acked(g.id, m.path("commandNo").asString(""), m.path("succeeded").asBoolean(false),
            m.path("message").asString(null));
        case "passages" -> records.passages(g.code, m.path("items"));
        case "recognitions" -> records.recognitions(g.code, m.path("items"));
        case "forecasts" -> models.forecasts(g.code, m.path("items"));
        case "strategies" -> models.strategies(g.code, m.path("items"));
        case "diagnoses" -> models.diagnoses(g.code, m.path("items"));
        default -> log.warn("不认识的主题：{}", topic);
      }
      return true;
    } catch (DataAccessResourceFailureException | TransientDataAccessException | TransactionException e) {
      log.warn("数据库暂时用不了，稍后重存网关 {} 的消息", gatewayCode, e);
      return false;
    } catch (JacksonException e) {
      log.warn("网关 {} 的消息不是正确的 JSON：{}", gatewayCode, e.getOriginalMessage());
      return true;
    } catch (RuntimeException e) {
      log.error("网关 {} 的消息处理失败，已跳过", gatewayCode, e);
      return true;
    }
  }
}
