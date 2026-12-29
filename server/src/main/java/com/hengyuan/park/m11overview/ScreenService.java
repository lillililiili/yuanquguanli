package com.hengyuan.park.m11overview;

import com.hengyuan.park.m06energy.EnergyReadings;
import com.hengyuan.park.m06energy.EnergyReadings.Recent;
import com.hengyuan.park.m06energy.EnergyReadings.Series;
import com.hengyuan.park.m11overview.ScreenMapper.Devices;
import com.hengyuan.park.m11overview.ScreenMapper.FloorRow;
import com.hengyuan.park.m11overview.ScreenMapper.Zone;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;
import java.util.TreeSet;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;

/** 园区大屏里别处没有的数：过去 8 小时每栋楼、每层的负荷和用电，设备数，停车分区。 */
@Service
class ScreenService {
  /** 8 小时，每 5 分钟一个点，两头都算。 */
  private static final int POINTS = 97;

  private static final Series NOT_METERED = new Series(null, null);
  private static final Devices NO_DEVICE = new Devices(null, 0, null, 0);

  private final ScreenMapper mapper;
  private final EnergyReadings energy;

  ScreenService(ScreenMapper mapper, EnergyReadings energy) {
    this.mapper = mapper;
    this.energy = energy;
  }

  record Building(Long buildingId, boolean metered, List<BigDecimal> loadKw, int deviceTotal, Integer deviceOnline,
      int deviceOffline) {}

  record Floor(Long buildingId, Long floorId, Integer floorNo, String floorName, boolean metered, List<BigDecimal> loadKw,
      List<BigDecimal> energyKwh, int deviceTotal, Integer deviceOnline, int deviceOffline) {}

  record Screen(List<OffsetDateTime> times, List<Building> buildings, List<Floor> floors, List<Zone> parkingZones) {}

  Screen screen() {
    Recent r = energy.recent(OffsetDateTime.now(), POINTS);
    Map<Long, Devices> byBuilding = byId(mapper.byBuilding());
    Map<Long, Devices> byFloor = byId(mapper.byFloor());
    List<FloorRow> rows = mapper.floors();
    TreeSet<Long> ids = new TreeSet<>(r.buildings().keySet());
    ids.addAll(byBuilding.keySet());
    rows.forEach(f -> ids.add(f.buildingId()));
    List<Building> buildings = ids.stream().map(id -> {
      Series s = r.buildings().getOrDefault(id, NOT_METERED);
      Devices d = byBuilding.getOrDefault(id, NO_DEVICE);
      return new Building(id, s != NOT_METERED, s.loadKw(), d.total(), d.online(), d.offline());
    }).toList();
    List<Floor> floors = rows.stream().map(f -> {
      Series s = r.floors().getOrDefault(f.floorId(), NOT_METERED);
      Devices d = byFloor.getOrDefault(f.floorId(), NO_DEVICE);
      return new Floor(f.buildingId(), f.floorId(), f.floorNo(), f.floorName(), s != NOT_METERED, s.loadKw(), s.energyKwh(),
          d.total(), d.online(), d.offline());
    }).toList();
    return new Screen(r.times(), buildings, floors, mapper.zones());
  }

  private static Map<Long, Devices> byId(List<Devices> all) {
    return all.stream().collect(Collectors.toMap(Devices::id, d -> d));
  }
}
