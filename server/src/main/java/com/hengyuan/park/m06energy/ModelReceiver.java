package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.contract.ForecastReceived;
import com.hengyuan.park.common.contract.StrategySuggested;
import com.hengyuan.park.m06energy.StrategyService.Action;
import com.hengyuan.park.m06energy.Tables.LimitMapper;
import java.math.BigDecimal;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.json.JsonMapper;

/** 存算法服务报来的负荷预测和削峰方案。方案只存成“待采纳”，人采纳了才下发。同一批、同一个方案重发的不再存。 */
@Service
class ModelReceiver {
  @Mapper
  interface Store {
    @Select("SELECT EXISTS (SELECT 1 FROM load_forecasts WHERE batch_no = #{batchNo})")
    boolean hasBatch(@Param("batchNo") String batchNo);

    @Insert("""
        <script>INSERT INTO load_forecasts (batch_no, target_time, forecast_kw, model_name_snapshot, generated_at) VALUES
        <foreach collection="f.points" item="p" separator=",">(#{f.batchNo}, #{p.time}, #{p.value}, #{f.modelName}, #{f.generatedAt})</foreach>
        ON CONFLICT DO NOTHING</script>""")
    void forecast(@Param("f") ForecastReceived f);

    @Insert("""
        INSERT INTO peak_strategies (source, source_no, model_name_snapshot, title, actions, start_at, end_at,
          forecast_peak_kw_snapshot, limit_kw_snapshot, expected_cut_kw, status)
        VALUES (#{s.source}, #{s.strategyNo}, #{s.modelName}, #{s.title}, #{actions}::jsonb, #{s.startAt}, #{s.endAt},
          #{s.forecastPeakKw}, #{limitKw}, #{s.expectedCutKw}, 'SUGGESTED') ON CONFLICT DO NOTHING""")
    void strategy(@Param("s") StrategySuggested s, @Param("actions") String actions, @Param("limitKw") BigDecimal limitKw);
  }

  private final Store store;
  private final LimitMapper limits;
  private final JsonMapper json;

  ModelReceiver(Store store, LimitMapper limits, JsonMapper json) {
    this.store = store;
    this.limits = limits;
    this.json = json;
  }

  @EventListener
  @Transactional
  public void on(ForecastReceived f) {
    if (f.kind().equals("LOAD") && !store.hasBatch(f.batchNo())) store.forecast(f);
  }

  @EventListener
  @Transactional
  public void on(StrategySuggested s) {
    List<Action> actions = s.actions().stream()
        .map(a -> new Action(a.deviceId(), a.deviceName(), a.action(), a.command(), a.params(), a.cutKw(), null, null, null)).toList();
    store.strategy(s, json.writeValueAsString(actions), limits.at(OffsetDateTime.now()));
  }
}
