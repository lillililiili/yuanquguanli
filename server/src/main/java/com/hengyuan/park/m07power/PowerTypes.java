package com.hengyuan.park.m07power;

import com.hengyuan.park.common.json.TextEnum;
import java.math.BigDecimal;

/** M07 的分类和状态。中文见 docs/02 第 3.3 节、CONTEXT.md 第 3.4 节。 */
final class PowerTypes {
  private PowerTypes() {}

  enum NodeType implements TextEnum {
    LINE("进线"), BREAKER("断路器"), BUS("母线"), TRANSFORMER("变压器"), PV("光伏"), STORAGE("储能"), LOAD("负荷"), METER("计量点");

    private final String text;

    NodeType(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum SwitchState implements TextEnum {
    CLOSED("合闸"), OPEN("分闸"), UNKNOWN("未知");

    private final String text;

    SwitchState(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }

    /** 有的系统报 1 和 0，有的报文字，两种都认。 */
    static SwitchState of(BigDecimal value, String word) {
      if (value != null) {
        return value.signum() == 0 ? OPEN : value.compareTo(BigDecimal.ONE) == 0 ? CLOSED : UNKNOWN;
      }
      return "CLOSED".equalsIgnoreCase(word) ? CLOSED : "OPEN".equalsIgnoreCase(word) ? OPEN : UNKNOWN;
    }
  }

  enum StorageMode implements TextEnum {
    CHARGE("充电"), DISCHARGE("放电"), IDLE("待命");

    private final String text;

    StorageMode(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }

    /** 正数放电，负数充电。显示出来是 0.0 的算待命。 */
    static StorageMode of(BigDecimal kw) {
      if (kw == null) return null;
      if (kw.abs().compareTo(IDLE_KW) < 0) return IDLE;
      return kw.signum() > 0 ? DISCHARGE : CHARGE;
    }
  }

  static final BigDecimal IDLE_KW = new BigDecimal("0.05");

  enum PlanStatus implements TextEnum {
    PENDING("待下发"), SENT("已下发"), RUNNING("执行中"), FINISHED("已完成"), FAILED("执行失败"), CANCELLED("已取消");

    private final String text;

    PlanStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 元件上能取的量。超出 min～max 的读数不可能是真的，当缺测。 */
  enum Metric {
    SWITCH(-1e6, 1e6), VOLTAGE_KV(0, 1000), CURRENT_A(-1e6, 1e6), POWER_KW(-1e6, 1e6), APPARENT_KVA(0, 1e6),
    OIL_TEMP_C(-100, 1000), POWER_FACTOR(-1, 1), FREQUENCY_HZ(0, 100), THDU_PCT(0, 100), UNBALANCE_PCT(0, 100),
    SOC_PCT(0, 100), AVAILABLE_KWH(0, 1e9), TODAY_KWH(0, 1e9);

    private final BigDecimal min;
    private final BigDecimal max;

    Metric(double min, double max) {
      this.min = BigDecimal.valueOf(min);
      this.max = BigDecimal.valueOf(max);
    }

    boolean possible(BigDecimal v) {
      return v.compareTo(min) >= 0 && v.compareTo(max) <= 0;
    }
  }
}
