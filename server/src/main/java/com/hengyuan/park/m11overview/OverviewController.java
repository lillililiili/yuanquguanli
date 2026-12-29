package com.hengyuan.park.m11overview;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.contract.EventDirectory.OpenEvent;
import com.hengyuan.park.m11overview.OverviewMapper.Count;
import com.hengyuan.park.m11overview.OverviewMapper.DeviceCount;
import java.math.BigDecimal;
import java.util.List;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 综合态势和园区图。能耗、供配电、通行的数由页面直接找各模块要，这里只给别处没有的。 */
@RestController
@RequestMapping("/api/v1/overview")
@RequirePermission(Permission.HOME_VIEW)
class OverviewController {
  private final OverviewService service;

  OverviewController(OverviewService service) {
    this.service = service;
  }

  /** latest 最多 20 条，新发生的在前。 */
  record Events(int openTotal, List<OpenEvent> latest) {}

  record Home(DeviceCount device, Events events) {}

  /** 一类没归档的事件：几件，最急的是哪级。 */
  record CategoryEvents(String category, String categoryText, int count, String topLevel, String topLevelText) {}

  /** camera 摄像机，fire 消防设备，door 门禁和闸机；这栋楼没有的为 null。 */
  record MapBuilding(Long id, String code, String name, String usageType, BigDecimal mapX, BigDecimal mapY,
      int openEventCount, String topLevel, String topLevelText, List<CategoryEvents> byCategory, Count camera, Count fire,
      Count door) {}

  record ParkMap(String parkName, List<MapBuilding> buildings) {}

  @GetMapping("/home")
  ApiResponse<Home> home() {
    return ApiResponse.ok(service.home());
  }

  @RequirePermission(value = {Permission.HOME_VIEW, Permission.TWIN_VIEW}, any = true)
  @GetMapping("/map")
  ApiResponse<ParkMap> map() {
    return ApiResponse.ok(service.map());
  }
}
