package com.hengyuan.park.m11overview;

import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.EventDirectory;
import com.hengyuan.park.common.contract.EventDirectory.OpenEvent;
import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.m11overview.OverviewController.CategoryEvents;
import com.hengyuan.park.m11overview.OverviewController.Events;
import com.hengyuan.park.m11overview.OverviewController.Home;
import com.hengyuan.park.m11overview.OverviewController.MapBuilding;
import com.hengyuan.park.m11overview.OverviewController.ParkMap;
import com.hengyuan.park.m11overview.OverviewMapper.Count;
import com.hengyuan.park.m11overview.OverviewMapper.KindCount;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

@Service
class OverviewService {
  private static final int LATEST = 20;
  /** 从急到缓。 */
  private static final List<String> LEVELS = List.of("URGENT", "IMPORTANT", "NORMAL");
  private final OverviewMapper mapper;
  private final EventDirectory events;
  private final AssetDirectory assets;
  private final SystemSettings settings;

  OverviewService(OverviewMapper mapper, EventDirectory events, AssetDirectory assets, SystemSettings settings) {
    this.mapper = mapper;
    this.events = events;
    this.assets = assets;
    this.settings = settings;
  }

  Home home() {
    List<OpenEvent> open = events.open();
    return new Home(mapper.devices(), new Events(open.size(), open.stream().limit(LATEST).toList()));
  }

  ParkMap map() {
    Map<Long, List<OpenEvent>> open = events.open().stream().filter(e -> e.buildingId() != null)
        .collect(Collectors.groupingBy(OpenEvent::buildingId));
    Map<Long, Map<String, Count>> counts = mapper.byBuilding().stream().collect(Collectors.groupingBy(KindCount::buildingId,
        Collectors.toMap(KindCount::kind, k -> new Count(k.total(), k.onlineCount()))));
    return new ParkMap(settings.parkName(), assets.buildings().stream().map(b -> {
      List<OpenEvent> own = open.getOrDefault(b.id(), List.of());
      OpenEvent top = top(own);
      Map<String, Count> count = counts.getOrDefault(b.id(), Map.of());
      return new MapBuilding(b.id(), b.code(), b.name(), b.usageType(), b.mapX(), b.mapY(), own.size(),
          top == null ? null : top.level(), top == null ? null : top.levelText(), byCategory(own), count.get("CAMERA"),
          count.get("FIRE"), count.get("DOOR"));
    }).toList());
  }

  private static List<CategoryEvents> byCategory(List<OpenEvent> list) {
    return list.stream().collect(Collectors.groupingBy(OpenEvent::category)).values().stream().map(same -> {
      OpenEvent top = top(same);
      return new CategoryEvents(top.category(), top.categoryText(), same.size(), top.level(), top.levelText());
    }).sorted(Comparator.comparing((CategoryEvents c) -> LEVELS.indexOf(c.topLevel())).thenComparing(CategoryEvents::category)).toList();
  }

  /** 最急的一件，没有为 null。 */
  private static OpenEvent top(List<OpenEvent> list) {
    return list.stream().min(Comparator.comparingInt(e -> LEVELS.indexOf(e.level()))).orElse(null);
  }
}
