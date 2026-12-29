package com.hengyuan.park.m09access;

import com.hengyuan.park.common.contract.ForecastReceived;
import com.hengyuan.park.m09access.Codes.SubjectType;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.context.event.EventListener;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 存算法服务报来的离园预测，小数四舍五入成整数。同一批重发的不再存。 */
@Service
class LeaveForecastReceiver {
  @Mapper
  interface Store {
    @Select("SELECT EXISTS (SELECT 1 FROM leave_forecasts WHERE batch_no = #{batchNo} AND subject_type = #{type})")
    boolean hasBatch(@Param("batchNo") String batchNo, @Param("type") SubjectType type);

    @Insert("""
        <script>INSERT INTO leave_forecasts (batch_no, target_time, subject_type, forecast_count, generated_at) VALUES
        <foreach collection="f.points" item="p" separator=",">(#{f.batchNo}, #{p.time}, #{type}, round(#{p.value}::numeric)::int, #{f.generatedAt})</foreach>
        ON CONFLICT DO NOTHING</script>""")
    void save(@Param("f") ForecastReceived f, @Param("type") SubjectType type);
  }

  private final Store store;

  LeaveForecastReceiver(Store store) {
    this.store = store;
  }

  @EventListener
  @Transactional
  public void on(ForecastReceived f) {
    SubjectType type = switch (f.kind()) {
      case "PEOPLE_LEAVE" -> SubjectType.PERSON;
      case "CAR_LEAVE" -> SubjectType.VEHICLE;
      default -> null;
    };
    if (type != null && !store.hasBatch(f.batchNo(), type)) store.save(f, type);
  }
}
