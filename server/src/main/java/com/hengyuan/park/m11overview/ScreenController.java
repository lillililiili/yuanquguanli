package com.hengyuan.park.m11overview;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.m11overview.ScreenService.Screen;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 园区大屏。 */
@RestController
@RequestMapping("/api/v1/overview")
@RequirePermission(Permission.HOME_VIEW)
class ScreenController {
  private final ScreenService service;

  ScreenController(ScreenService service) {
    this.service = service;
  }

  @GetMapping("/screen")
  ApiResponse<Screen> screen() {
    return ApiResponse.ok(service.screen());
  }
}
