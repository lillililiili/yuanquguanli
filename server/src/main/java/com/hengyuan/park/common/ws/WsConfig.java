package com.hengyuan.park.common.ws;

import com.hengyuan.park.common.auth.SessionStore;
import com.hengyuan.park.common.auth.Tokens;
import java.util.Map;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;

/** /ws。没设允许的来源，默认只收同一网站的连接。 */
@Configuration
@EnableWebSocket
public class WsConfig implements WebSocketConfigurer {
  private final PushHub hub;
  private final SessionStore sessions;

  WsConfig(PushHub hub, SessionStore sessions) {
    this.hub = hub;
    this.sessions = sessions;
  }

  @Override
  public void registerWebSocketHandlers(WebSocketHandlerRegistry r) {
    r.addHandler(hub, "/ws").addInterceptors(new HandshakeInterceptor() {
      @Override
      public boolean beforeHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h,
          Map<String, Object> attrs) {
        String token = Tokens.fromCookie(((ServletServerHttpRequest) req).getServletRequest());
        if (token == null || sessions.find(token).isEmpty()) {
          res.setStatusCode(HttpStatus.UNAUTHORIZED);
          return false;
        }
        attrs.put(PushHub.TOKEN, token);
        return true;
      }

      @Override
      public void afterHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Exception e) {}
    });
  }
}
