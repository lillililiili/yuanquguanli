package com.hengyuan.park.m09access;

import com.hengyuan.park.common.contract.PassageReceived;
import com.hengyuan.park.common.json.JsonConfig;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Random;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/**
 * 门禁和停车的模拟器，只用于开发和演示，默认不开。设环境变量 PARK_ACCESS_SIMULATOR=true 打开。
 * 启动后先补今天到现在的，再每 6 秒来一条。走的是和真设备一样的 PassageReceived。
 */
@Component
@ConditionalOnProperty("park.access.simulator")
class AccessSimulator {
  static final String PERSON_SOURCE = "SIM-ACCESS";
  static final String CAR_SOURCE = "SIM-PARKING";

  record Mover(String personNo, String plateNo, Boolean personIn, Boolean carIn) {}

  @Mapper
  interface Query {
    @Select("SELECT count(*) > 0 FROM access_records WHERE source = 'SIM-ACCESS' AND passed_at >= #{start}")
    boolean startedToday(@Param("start") OffsetDateTime start);

    @Select("""
        SELECT p.person_no, v.plate_no, coalesce((SELECT r.direction = 'IN' FROM access_records r WHERE r.person_id = p.id
            AND r.subject_type = 'PERSON' AND r.result <> 'DENIED' AND r.passed_at >= #{start}
            ORDER BY r.passed_at DESC LIMIT 1), false) AS person_in,
          EXISTS (SELECT 1 FROM parking_sessions s WHERE s.plate_no = v.plate_no AND s.left_at IS NULL) AS car_in
        FROM people p LEFT JOIN vehicles v ON v.person_id = p.id AND v.deleted_at IS NULL
        WHERE p.deleted_at IS NULL ORDER BY p.id""")
    List<Mover> movers(@Param("start") OffsetDateTime start);

    @Select("""
        SELECT space_no FROM parking_spaces WHERE status = 'FREE' AND usage_type <> 'VISITOR' AND deleted_at IS NULL
          AND has_charger = #{charger} ORDER BY random() LIMIT 1""")
    String freeSpace(@Param("charger") boolean charger);
  }

  private final Query query;
  private final ApplicationEventPublisher events;
  private final Random random = new Random();
  private long seq = System.currentTimeMillis();

  AccessSimulator(Query query, ApplicationEventPublisher events) {
    this.query = query;
    this.events = events;
  }

  @Scheduled(initialDelay = 3000, fixedDelay = 6000)
  void tick() {
    OffsetDateTime now = OffsetDateTime.now();
    OffsetDateTime start = AccessScope.startOf(AccessScope.today());
    if (!query.startedToday(start)) fillToday(start, now);
    List<Mover> all = query.movers(start);
    Mover m = all.get(random.nextInt(all.size()));
    int hour = now.atZoneSameInstant(JsonConfig.BEIJING).getHour();
    boolean leaving = hour >= 17;
    if (m.personIn() == leaving) move(m, !leaving, now, random.nextInt(40) == 0);
  }

  /** 八成的人早上 7:30 到 9:30 进园，17 点后陆续离开。 */
  private void fillToday(OffsetDateTime start, OffsetDateTime now) {
    for (Mover m : query.movers(start)) {
      if (random.nextInt(5) == 0) continue;
      OffsetDateTime in = start.plusSeconds(27_000 + random.nextInt(7200));
      if (in.isBefore(now) && !m.personIn()) move(m, true, in, false);
      OffsetDateTime out = start.plusSeconds(61_200 + random.nextInt(9000));
      if (out.isBefore(now)) move(new Mover(m.personNo(), m.plateNo(), true, true), false, out, false);
    }
  }

  private void move(Mover m, boolean in, OffsetDateTime at, boolean denied) {
    String dir = in ? "IN" : "OUT";
    boolean car = m.plateNo() != null;
    if (car && in == !Boolean.TRUE.equals(m.carIn()) && !denied) {
      String space = in ? query.freeSpace(m.plateNo().length() == 8 && random.nextInt(3) == 0) : null;
      publish(CAR_SOURCE, in ? "V-IN1" : "V-OUT2", dir, "VEHICLE", "PLATE", "PASSED", null, null, m.plateNo(), space, at);
    }
    String gate = List.of("P-MAIN", "P-MAIN", "P-EAST", "P-NORTH").get(random.nextInt(4));
    publish(PERSON_SOURCE, gate, dir, "PERSON", random.nextInt(4) == 0 ? "CARD" : "FACE", denied ? "DENIED" : "PASSED",
        denied ? "人脸不匹配" : null, m.personNo(), null, null, at.plusSeconds(40).isAfter(OffsetDateTime.now()) ? at : at.plusSeconds(40));
  }

  private void publish(String source, String gate, String direction, String type, String method, String result, String reason,
      String personNo, String plateNo, String spaceNo, OffsetDateTime at) {
    events.publishEvent(new PassageReceived(source, String.valueOf(seq++), gate, direction, type, method, result, reason,
        personNo, null, plateNo, spaceNo, at));
  }
}
