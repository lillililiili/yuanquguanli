package com.hengyuan.park.m04event;

import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.Place;
import com.hengyuan.park.m04event.Enums.*;
import com.hengyuan.park.m04event.EventService.NewEvent;
import com.hengyuan.park.m04event.Tables.*;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 收告警信号：同一件事没归档前只有一个事件，再来的信号并进去。 */
@Service
class AlarmService implements AlarmReporter {
  static final String BY_RULE = "M04";
  private final EventService service;
  private final EventMapper events;
  private final SignalMapper signals;
  private final AssetDirectory assets;

  AlarmService(EventService service, EventMapper events, SignalMapper signals, AssetDirectory assets) {
    this.service = service;
    this.events = events;
    this.signals = signals;
    this.assets = assets;
  }

  /** 设备相同、标题相同，就当成同一件事。没有设备时看来源和标题。 */
  @Override
  @Transactional
  public void report(Signal s) {
    String key = (s.deviceId() == null ? s.source() : "D" + s.deviceId()) + ":" + s.title();
    if (key.length() > 120) key = "H:" + Tokens.sha256(key.getBytes(StandardCharsets.UTF_8));
    report(s, key, Source.of(s.source()), null);
  }

  @Transactional
  void byRule(Signal s, Rule r) {
    report(s, "R" + r.id + ":D" + s.deviceId(), Source.RULE, r);
  }

  private void report(Signal s, String dedupKey, Source source, Rule rule) {
    events.queue();
    if (signals.insert(s, rule == null ? null : rule.id) == 0) return; // 同一条信号重复报
    Level level = Level.valueOf(s.level());
    Event e = events.lockOpen(dedupKey);
    if (e == null) {
      e = service.insert(new NewEvent(s.title(), Category.valueOf(s.category()), level, source, dedupKey,
          s.deviceId() == null ? null : assets.device(s.deviceId()), s.outdoor() == null ? null : Place.outdoor(s.outdoor()), s.value(), s.threshold(), s.unit(),
          rule == null ? null : rule.version, s.occurredAt(), s.content(), null));
    } else {
      boolean worse = level.compareTo(e.level) < 0;
      if (worse) {
        service.record(e, e.status, "等级提高", e.level.text() + "改为" + level.text() + "。" + s.content(), s.occurredAt());
        e.level = level;
      }
      events.merge(e.id, e.level);
      e.signalCount++;
      service.publish("updated", e);
    }
    signals.attach(s.source(), s.signalNo(), e.id);
  }

  @Override
  public OffsetDateTime archivedAt(String source, String signalNo) {
    return signals.archivedAt(source, signalNo);
  }

  @Override
  @Transactional
  public void recovered(String source, String signalNo, OffsetDateTime recoveredAt) {
    close(source, signalNo, recoveredAt, "告警恢复", null);
  }

  @Transactional
  void ruleMoved(String signalNo, OffsetDateTime at) {
    close(BY_RULE, signalNo, at, "不再判断", "告警规则换了测点或设备");
  }

  private void close(String source, String signalNo, OffsetDateTime recoveredAt, String action, String why) {
    if (signals.recover(source, signalNo, recoveredAt) == 0) return;
    Long id = signals.eventId(source, signalNo);
    Event e = id == null ? null : events.lock(id);
    if (e == null || e.status == Status.ARCHIVED || signals.active(id) > 0) return;
    service.record(e, e.status, action, why, recoveredAt);
    service.publish("updated", e);
  }
}
