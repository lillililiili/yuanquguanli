package com.hengyuan.park.m05work;

import com.hengyuan.park.common.json.TextEnum;

/** M05 的分类和状态。中文见 CONTEXT.md 第 3.2 节、docs/02 第 3.3 节。 */
final class Enums {
  private Enums() {}

  enum Status implements TextEnum {
    PENDING_ACCEPT("待接单"), PROCESSING("处理中"), COMPLETED("已完成"), CLOSED("已关闭");

    private final String text;

    Status(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Type implements TextEnum {
    EVENT("事件处置"), PREDICTIVE("预测性维护"), PLANNED("计划保养"), INSPECTION("巡检");

    private final String text;

    Type(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Action {
    ACCEPT, ARRIVE, SUBMIT, REASSIGN, CLOSE
  }
}
