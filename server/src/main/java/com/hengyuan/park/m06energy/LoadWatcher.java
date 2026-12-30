package com.hengyuan.park.m06energy;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.contract.AlarmReporter;
import com.hengyuan.park.common.contract.AlarmReporter.Signal;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m06energy.Tables.AlarmMapper;
import com.hengyuan.park.m06energy.Tables.LimitMapper;
import com.hengyuan.park.m06energy.Tables.LoadAlarm;
import com.hengyuan.park.m07power.LoadMeasured;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionTemplate;

/** 园区负荷超过上限就报告警，降下来就报恢复。要不要生成事件由 M04 定。 */
@Component
class LoadWatcher {
  static final String SOURCE = "M06";
  private static final Logger log = LoggerFactory.getLogger(LoadWatcher.class);
  private static final DateTimeFormatter NO = DateTimeFormatter.ofPattern("yyyyMMddHHmm");

  private final AlarmMapper alarms;
  private final LimitMapper limits;
  private final AlarmReporter reporter;
  private final TransactionTemplate tx;

  LoadWatcher(AlarmMapper alarms, LimitMapper limits, AlarmReporter reporter, TransactionTemplate tx) {
    this.alarms = alarms;
    this.limits = limits;
    this.reporter = reporter;
    this.tx = tx;
  }

  @EventListener
  void on(LoadMeasured e) {
    try {
      tx.executeWithoutResult(s -> check(e));
    } catch (RuntimeException ex) {
      log.error("负荷超限没判断成：{}", e, ex);
    }
  }

  private void check(LoadMeasured e) {
    LoadAlarm open = alarms.open();
    if (open != null) {
      if (!e.minute().isAfter(open.startedAt)) return;
      OffsetDateTime archived = reporter.archivedAt(SOURCE, open.signalNo);
      // 按开始时的上限判断有没有恢复，中途改上限不影响它；那条上限填错作废了，就按现在的
      BigDecimal limit = limits.voidedSince(open.startedAt, e.minute()) ? limits.at(e.minute()) : open.limitKwSnapshot;
      boolean over = limit != null && e.loadKw().compareTo(limit) > 0;
      if (archived != null && over) {
        // 事件归档了还在超限：这一条到此为止，按现在的上限重新判断
        if (!e.minute().isAfter(archived)) return;
        open.recoveredAt = e.minute();
        alarms.updateById(open);
        raise(e);
        return;
      }
      if (!over) {
        open.recoveredAt = e.minute();
        alarms.updateById(open);
        reporter.recovered(SOURCE, open.signalNo, e.minute());
      } else if (e.loadKw().compareTo(open.peakKw) > 0) {
        open.peakKw = e.loadKw();
        alarms.updateById(open);
      }
      return;
    }
    raise(e);
  }

  private void raise(LoadMeasured e) {
    BigDecimal limit = limits.at(e.minute());
    if (limit == null || e.loadKw().compareTo(limit) <= 0) return;
    LoadAlarm a = new LoadAlarm();
    a.signalNo = "LOAD-" + e.minute().atZoneSameInstant(JsonConfig.BEIJING).format(NO);
    a.limitKwSnapshot = limit;
    a.peakKw = e.loadKw();
    a.startedAt = e.minute();
    if (alarms.selectCount(Wrappers.<LoadAlarm>query().eq("signal_no", a.signalNo)) > 0) return;
    alarms.insert(a);
    reporter.report(new Signal(SOURCE, a.signalNo, "ENERGY", "IMPORTANT", "园区负荷超过上限",
        "园区负荷 " + kw(e.loadKw()) + " kW，上限 " + kw(limit) + " kW", null, e.loadKw(), limit, "kW", e.minute()));
  }

  private static String kw(BigDecimal v) {
    return v.setScale(1, RoundingMode.HALF_UP).toPlainString();
  }
}
