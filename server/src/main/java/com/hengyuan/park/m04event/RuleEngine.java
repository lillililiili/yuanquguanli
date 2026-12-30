package com.hengyuan.park.m04event;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.AssetDirectory.DeviceBrief;
import com.hengyuan.park.common.contract.ReadingsReceived;
import com.hengyuan.park.common.contract.ReadingsReceived.Reading;
import com.hengyuan.park.m04event.RuleController.Condition;
import com.hengyuan.park.m04event.Tables.Rule;
import com.hengyuan.park.m04event.Tables.RuleMapper;
import com.hengyuan.park.m04event.Tables.SignalMapper;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

/**
 * 按告警规则判断读数。超过阈值并持续够时间才报一次，恢复正常前不再报。
 * 出错只写日志，不影响收读数。
 */
@Component
class RuleEngine {
  private static final Logger log = LoggerFactory.getLogger(RuleEngine.class);

  /** 一条规则在一个测点上判断到哪了。 */
  private static final class Track {
    OffsetDateTime last;
    OffsetDateTime since;
    String raised;
  }

  private final Map<String, Track> tracks = new HashMap<>();
  private final RuleMapper rules;
  private final SignalMapper signals;
  private final AlarmService alarms;
  private final AssetDirectory assets;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  RuleEngine(RuleMapper rules, SignalMapper signals, AlarmService alarms, AssetDirectory assets, JsonMapper json,
      PlatformTransactionManager manager) {
    this.rules = rules;
    this.signals = signals;
    this.alarms = alarms;
    this.assets = assets;
    this.json = json;
    this.tx = new TransactionTemplate(manager);
    this.tx.setPropagationBehavior(TransactionDefinition.PROPAGATION_REQUIRES_NEW);
  }

  @EventListener
  synchronized void on(ReadingsReceived batch) {
    List<Reading> usable = batch.items().stream()
        .filter(r -> !r.backfilled() && r.value() != null && !"MISSING".equals(r.quality())).toList();
    if (usable.isEmpty()) return;
    for (Rule rule : rules.selectList(Wrappers.<Rule>query().eq("enabled", true))) {
      Condition c = json.readValue(rule.condition, Condition.class);
      for (Reading r : usable) {
        if (!c.pointCode().equals(r.pointCode()) || (c.deviceId() != null && c.deviceId() != r.deviceId())) continue;
        try {
          judge(rule, c, r);
        } catch (RuntimeException e) {
          log.error("规则“{}”没判断成，设备 {} 测点 {}", rule.name, r.deviceId(), r.pointCode(), e);
        }
      }
    }
  }

  /** 规则换了测点或设备，原来的不再判断，没恢复的告警到此为止。 */
  synchronized void moved(long ruleId) {
    for (String no : signals.unrecoveredOf(ruleId)) {
      tx.executeWithoutResult(s -> alarms.ruleMoved(no, OffsetDateTime.now()));
    }
    tracks.keySet().removeIf(k -> k.startsWith("R" + ruleId + "-P"));
  }

  private void judge(Rule rule, Condition c, Reading r) {
    if (c.deviceCategory() != null) {
      DeviceBrief d = assets.device(r.deviceId());
      if (d == null || !c.deviceCategory().equals(d.category())) return;
    }
    String prefix = "R" + rule.id + "-P" + r.pointId() + "-";
    Track t = tracks.get(prefix);
    if (t == null) {
      t = new Track();
      t.raised = signals.unrecovered(rule.id, prefix);
      tracks.put(prefix, t);
    }
    if (t.last != null && !r.collectedAt().isAfter(t.last)) return; // 晚到的旧读数不管
    if (!c.operator().hit(r.value(), c.threshold())) {
      if (t.raised != null) {
        String no = t.raised;
        tx.executeWithoutResult(s -> alarms.recovered(AlarmService.BY_RULE, no, r.collectedAt()));
      }
      t.raised = null;
      t.since = null;
      t.last = r.collectedAt();
      return;
    }
    if (t.since == null) t.since = r.collectedAt();
    boolean again = false;
    if (t.raised != null) {
      // 事件归档了还在超限：从归档时重新计时，够久就再报一条。旧编号留到那时，没够就降下来的用它报恢复
      OffsetDateTime archived = alarms.archivedAt(AlarmService.BY_RULE, t.raised);
      if (archived != null) {
        again = true;
        if (archived.isAfter(t.since)) t.since = archived;
      }
    }
    if ((t.raised == null || again) && Duration.between(t.since, r.collectedAt()).getSeconds() >= rule.durationSeconds) {
      String unit = c.unit() == null ? "" : c.unit();
      String no = prefix + t.since.toEpochSecond();
      Signal signal = new Signal(AlarmService.BY_RULE, no, rule.category.name(), rule.level.name(), rule.name,
          "读数 " + Views.plain(r.value()).toPlainString() + unit + "，" + c.operator().text + " "
              + Views.plain(c.threshold()).toPlainString() + unit,
          r.deviceId(), r.value(), c.threshold(), c.unit(), r.collectedAt());
      tx.executeWithoutResult(s -> alarms.byRule(signal, rule));
      t.raised = no;
    }
    t.last = r.collectedAt();
  }
}
