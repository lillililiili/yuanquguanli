package com.hengyuan.park.m06energy;

import com.hengyuan.park.common.json.TextEnum;

/** M06 的分类和状态，中文见 docs/02 第 3.3 节。 */
final class EnergyTypes {
  private EnergyTypes() {}

  enum Scope implements TextEnum {
    PARK("园区总表"), BUILDING("楼栋"), FLOOR("楼层"), CATEGORY("分项");

    private final String text;

    Scope(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Category implements TextEnum {
    HVAC("空调"), LIGHTING("照明"), POWER("动力"), OTHER("其他");

    private final String text;

    Category(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum StrategyStatus implements TextEnum {
    SUGGESTED("待采纳"), ADOPTED("已采纳"), RUNNING("执行中"), FINISHED("已结束"), EXPIRED("已过期");

    private final String text;

    StrategyStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 方案里每台设备的指令到哪一步了。 */
  enum ActionStatus implements TextEnum {
    SENT("已下发"), SUCCEEDED("执行成功"), FAILED("执行失败");

    private final String text;

    ActionStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }
}
