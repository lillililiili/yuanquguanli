package com.hengyuan.park.common.api;

import com.hengyuan.park.common.auth.PublicApi;
import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {
  @PublicApi
  @GetMapping("/api/v1/health")
  ApiResponse<Map<String, String>> health() {
    return ApiResponse.ok(Map.of("status", "UP"));
  }
}
