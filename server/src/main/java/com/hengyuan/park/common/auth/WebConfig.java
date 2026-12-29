package com.hengyuan.park.common.auth;

import com.hengyuan.park.common.log.LogInterceptor;
import java.util.List;
import org.springframework.beans.factory.SmartInitializingSingleton;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.web.servlet.config.annotation.InterceptorRegistry;
import org.springframework.web.servlet.config.annotation.WebMvcConfigurer;
import org.springframework.web.servlet.mvc.method.annotation.RequestMappingHandlerMapping;

@Configuration
public class WebConfig implements WebMvcConfigurer {
  private final AuthInterceptor auth;
  private final LogInterceptor log;

  WebConfig(AuthInterceptor auth, LogInterceptor log) {
    this.auth = auth;
    this.log = log;
  }

  @Override
  public void addInterceptors(InterceptorRegistry r) {
    // 日志放前面，没权限被拦下的操作也会记
    r.addInterceptor(log).addPathPatterns("/api/**");
    r.addInterceptor(auth).addPathPatterns("/api/**");
  }

  /** 忘了写权限的接口，启动时就报错，不会带上线。 */
  @Bean
  SmartInitializingSingleton everyApiHasRule(
      @Qualifier("requestMappingHandlerMapping") RequestMappingHandlerMapping mapping) {
    return () -> {
      List<String> missing = mapping.getHandlerMethods().values().stream()
          .filter(h -> h.getBeanType().getName().startsWith("com.hengyuan.park"))
          .filter(h -> !AuthInterceptor.hasRule(h)).map(Object::toString).toList();
      if (!missing.isEmpty()) throw new IllegalStateException("这些接口没写权限：" + missing);
    };
  }
}
