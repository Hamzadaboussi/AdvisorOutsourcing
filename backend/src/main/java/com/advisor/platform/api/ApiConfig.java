package com.advisor.platform.api;

import com.advisor.platform.core.AuthService;
import com.advisor.platform.core.CommandException;
import com.advisor.platform.core.Principal;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.Map;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.HandlerInterceptor;
import org.springframework.web.servlet.config.annotation.CorsRegistry;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;

@Configuration
public class ApiConfig implements WebMvcConfigurer {
    private final AuthService auth;

    public ApiConfig(AuthService auth) { this.auth = auth; }

    @Override
    public void addCorsMappings(CorsRegistry r) {
        r.addMapping("/api/**").allowedOriginPatterns("*").allowedMethods("*").allowedHeaders("*");
        r.addMapping("/me/**").allowedOriginPatterns("*").allowedMethods("*").allowedHeaders("*");
    }

    @Override
    public void addInterceptors(InterceptorRegistry registry) {
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
                if ("OPTIONS".equals(req.getMethod())) return true;
                String h = req.getHeader("Authorization");
                String token = h != null && h.startsWith("Bearer ") ? h.substring(7) : null;
                Principal p = auth.resolve(token).orElse(null);
                if (p == null) {
                    res.sendError(401, "token required");
                    return false;
                }
                if (!p.admin()) {
                    res.sendError(403, "admin only");
                    return false;
                }
                req.setAttribute("principal", p);
                return true;
            }
        }).addPathPatterns("/api/**");
        // any signed-in advisor may read his own state and the current AI instructions
        registry.addInterceptor(new HandlerInterceptor() {
            @Override
            public boolean preHandle(HttpServletRequest req, HttpServletResponse res, Object handler) throws Exception {
                if ("OPTIONS".equals(req.getMethod())) return true;
                String h = req.getHeader("Authorization");
                String token = h != null && h.startsWith("Bearer ") ? h.substring(7) : null;
                Principal p = auth.resolve(token).orElse(null);
                if (p == null) {
                    res.sendError(401, "token required");
                    return false;
                }
                req.setAttribute("principal", p);
                return true;
            }
        }).addPathPatterns("/me/**");
    }

    @RestControllerAdvice
    public static class Errors {
        @ExceptionHandler(CommandException.class)
        public ResponseEntity<Map<String, Object>> command(CommandException e) {
            return ResponseEntity.status(HttpStatus.BAD_REQUEST).body(Map.of("error", e.code(), "message", e.getMessage()));
        }
    }
}
