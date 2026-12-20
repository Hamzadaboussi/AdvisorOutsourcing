package com.advisor.platform.ws;

import com.advisor.platform.core.AuthService;
import com.advisor.platform.core.Principal;
import java.util.Map;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.http.server.ServletServerHttpRequest;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.HandshakeInterceptor;

@Configuration
@EnableWebSocket
public class WsConfig implements WebSocketConfigurer {
    private final AdvisorSocketHandler handler;
    private final AuthService auth;

    public WsConfig(AdvisorSocketHandler handler, AuthService auth) {
        this.handler = handler;
        this.auth = auth;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(handler, "/ws").addInterceptors(new HandshakeInterceptor() {
            @Override
            public boolean beforeHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Map<String, Object> attrs) {
                if (!(req instanceof ServletServerHttpRequest sr)) return false;
                String token = sr.getServletRequest().getParameter("token");
                Principal p = auth.resolve(token).orElse(null);
                if (p == null) {
                    res.setStatusCode(org.springframework.http.HttpStatus.UNAUTHORIZED);
                    return false;
                }
                attrs.put("principal", p);
                String since = sr.getServletRequest().getParameter("since");
                try {
                    attrs.put("since", since == null ? 0L : Long.parseLong(since));
                } catch (NumberFormatException e) {
                    attrs.put("since", 0L);
                }
                return true;
            }

            @Override
            public void afterHandshake(ServerHttpRequest req, ServerHttpResponse res, WebSocketHandler h, Exception ex) {}
        }).setAllowedOriginPatterns("*");
    }
}
