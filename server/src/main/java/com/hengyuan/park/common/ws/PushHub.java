package com.hengyuan.park.common.ws;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.SessionRevoked;
import com.hengyuan.park.common.auth.SessionStore;
import com.hengyuan.park.common.db.AfterCommit;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Predicate;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.PingMessage;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.ConcurrentWebSocketSessionDecorator;
import org.springframework.web.socket.handler.TextWebSocketHandler;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 实时推送。模块调 publish，这里负责查权限、发给在线的人。 */
@Component
public class PushHub extends TextWebSocketHandler {
  static final String TOKEN = "token";
  static final CloseStatus LOGGED_OUT = new CloseStatus(4401, "登录已过期");
  private static final Logger log = LoggerFactory.getLogger(PushHub.class);

  /** 主题 -> 有其中一项权限就能订阅。空表示登录即可。 */
  private static final Map<String, List<String>> TOPICS = Map.of(
      "event", List.of(Permission.EVENT_VIEW),
      "notification", List.of(),
      "device", List.of(Permission.OPS_VIEW, Permission.TWIN_VIEW),
      "power", List.of(Permission.POWER_VIEW),
      "parking", List.of(Permission.ACCESS_VIEW));

  public record Message(String topic, String type, String id, Object data, OffsetDateTime sentAt) {}

  private static final class Client {
    final WebSocketSession socket;
    final String token;
    volatile CurrentUser user;
    volatile Set<String> topics = Set.of();

    Client(WebSocketSession socket, String token, CurrentUser user) {
      this.socket = socket;
      this.token = token;
      this.user = user;
    }
  }

  private final Map<String, Client> clients = new ConcurrentHashMap<>();
  private final SessionStore sessions;
  private final JsonMapper json;

  PushHub(SessionStore sessions, JsonMapper json) {
    this.sessions = sessions;
    this.json = json;
  }

  /**
   * 事务提交后才发。
   *
   * @param visible 数据范围，和列表用同一条规则。例 u -> u.canSeeOwnedBy(event.assigneeId)
   */
  public void publish(String topic, String type, String id, Object data, Predicate<CurrentUser> visible) {
    if (!TOPICS.containsKey(topic)) throw new IllegalArgumentException("没有这个推送主题：" + topic);
    AfterCommit.run(() -> {
      TextMessage msg = new TextMessage(json.writeValueAsString(new Message(topic, type, id, data, OffsetDateTime.now())));
      for (Client c : clients.values()) {
        if (c.topics.contains(topic) && allowed(topic, c.user) && visible.test(c.user)) send(c, msg);
      }
    });
  }

  private static boolean allowed(String topic, CurrentUser u) {
    List<String> need = TOPICS.get(topic);
    return need != null && (need.isEmpty() || need.stream().anyMatch(u::can));
  }

  @Override
  public void afterConnectionEstablished(WebSocketSession raw) throws IOException {
    WebSocketSession s = new ConcurrentWebSocketSessionDecorator(raw, 5000, 512 * 1024);
    String token = (String) raw.getAttributes().get(TOKEN);
    CurrentUser u = sessions.find(token).filter(x -> !x.mustChangePassword()).orElse(null);
    if (u == null) {
      s.close(LOGGED_OUT);
      return;
    }
    clients.put(raw.getId(), new Client(s, token, u));
    // 刚好在登记之前被停用的，再查一次
    if (sessions.find(token).isEmpty()) close(raw.getId());
  }

  @Override
  protected void handleTextMessage(WebSocketSession raw, TextMessage msg) {
    Client c = clients.get(raw.getId());
    if (c == null) return;
    Set<String> want = new HashSet<>();
    try {
      for (JsonNode t : json.readTree(msg.getPayload()).path("topics")) {
        if (allowed(t.asString(), c.user)) want.add(t.asString());
      }
    } catch (JacksonException e) {
      return; // 看不懂的消息不理
    }
    c.topics = want;
    send(c, new TextMessage(json.writeValueAsString(new Message("system", "subscribed", null, want, OffsetDateTime.now()))));
  }

  @Override
  public void afterConnectionClosed(WebSocketSession raw, CloseStatus status) {
    clients.remove(raw.getId());
  }

  @EventListener
  public void onRevoked(SessionRevoked e) {
    AfterCommit.run(() -> clients.forEach((id, c) -> {
      if (e.matches(c.user)) close(id);
    }));
  }

  /** 每 30 秒：登录到期的断开，权限变了的更新，顺便保持连接。 */
  @Scheduled(fixedDelay = 30_000)
  void refresh() {
    clients.forEach((id, c) -> {
      CurrentUser u = sessions.find(c.token).orElse(null);
      if (u == null) {
        close(id);
        return;
      }
      c.user = u;
      try {
        c.socket.sendMessage(new PingMessage());
      } catch (IOException | RuntimeException e) {
        clients.remove(id);
      }
    });
  }

  private void close(String id) {
    Client c = clients.remove(id);
    if (c == null) return;
    try {
      c.socket.close(LOGGED_OUT);
    } catch (IOException e) {
      log.debug("连接已经断了", e);
    }
  }

  private void send(Client c, TextMessage msg) {
    try {
      if (c.socket.isOpen()) c.socket.sendMessage(msg);
    } catch (IOException | RuntimeException e) {
      log.debug("没推送出去，对方可能断开了", e);
    }
  }
}
