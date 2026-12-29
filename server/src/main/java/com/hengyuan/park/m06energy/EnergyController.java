package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.idem.Idempotent;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m06energy.EnergyTypes.Category;
import com.hengyuan.park.m06energy.EnergyTypes.StrategyStatus;
import com.hengyuan.park.m06energy.StrategyService.StrategyView;
import com.hengyuan.park.m06energy.Tables.BuildingRow;
import com.hengyuan.park.m06energy.Tables.FloorRow;
import com.hengyuan.park.m06energy.Tables.HourRow;
import com.hengyuan.park.m07power.PowerReadings.DayPeak;
import jakarta.validation.Valid;
import jakarta.validation.constraints.Size;
import java.time.LocalDate;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.format.annotation.DateTimeFormat.ISO;
import org.springframework.web.bind.annotation.*;

/** 能源管理页用的查询和削峰方案。 */
@RestController
@RequestMapping("/api/v1/energy")
@RequirePermission(Permission.ENERGY_VIEW)
class EnergyController {
  private final EnergyService energy;
  private final StrategyService strategies;

  EnergyController(EnergyService energy, StrategyService strategies) {
    this.energy = energy;
    this.strategies = strategies;
  }

  record ReasonRequest(@Size(max = 200, message = "最多 200 个字") String reason) {}

  @RequirePermission(value = {Permission.ENERGY_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/summary")
  ApiResponse<EnergyService.Summary> summary(@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(energy.summary(date));
  }

  @RequirePermission(value = {Permission.ENERGY_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/load-curve")
  ApiResponse<EnergyService.LoadCurve> loadCurve(@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(energy.loadCurve(date));
  }

  @RequirePermission(value = {Permission.ENERGY_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/load-daily")
  ApiResponse<EnergyService.Items<DayPeak>> loadDaily(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate startDate,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate endDate) {
    return ApiResponse.ok(energy.loadDaily(startDate, endDate));
  }

  @RequirePermission(value = {Permission.ENERGY_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/by-category")
  ApiResponse<EnergyService.ByCategory> byCategory(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate startDate,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate endDate) {
    return ApiResponse.ok(energy.byCategory(startDate, endDate));
  }

  @GetMapping("/hourly")
  ApiResponse<EnergyService.Items<HourRow>> hourly(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date,
      @RequestParam(required = false) Category category) {
    return ApiResponse.ok(energy.hourly(date, category));
  }

  @RequirePermission(value = {Permission.ENERGY_VIEW, Permission.TWIN_VIEW, Permission.HOME_VIEW}, any = true)
  @GetMapping("/by-building")
  ApiResponse<EnergyService.Items<BuildingRow>> byBuilding(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(energy.byBuilding(date));
  }

  @RequirePermission(Permission.TWIN_VIEW)
  @GetMapping("/by-floor")
  ApiResponse<EnergyService.Items<FloorRow>> byFloor(@RequestParam(required = false) Long buildingId,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(energy.byFloor(buildingId, date));
  }

  @GetMapping("/flow")
  ApiResponse<EnergyService.Flow> flow(@RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date) {
    return ApiResponse.ok(energy.flow(date));
  }

  @GetMapping("/carbon-daily")
  ApiResponse<EnergyService.Carbon> carbonDaily(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate startDate,
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate endDate) {
    return ApiResponse.ok(energy.carbonDaily(startDate, endDate));
  }

  @GetMapping("/strategies")
  ApiResponse<PageResult<StrategyView>> strategies(
      @RequestParam(required = false) @DateTimeFormat(iso = ISO.DATE) LocalDate date,
      @RequestParam(required = false) StrategyStatus status, PageQuery page) {
    return ApiResponse.ok(strategies.list(date, status, page));
  }

  @Idempotent
  @RequirePermission({Permission.ENERGY_VIEW, Permission.DEVICE_CONTROL})
  @LogAction(module = "M06", value = "采纳削峰方案")
  @PostMapping("/strategies/{id}/adopt")
  ApiResponse<StrategyView> adopt(@PathVariable long id, @Valid @RequestBody ReasonRequest q) {
    return ApiResponse.ok(strategies.adopt(id, q.reason()));
  }
}
