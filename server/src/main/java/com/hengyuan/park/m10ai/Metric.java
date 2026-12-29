package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.json.TextEnum;

/** 评测指标。percent 的填 0 到 100，例 86.5。 */
enum Metric implements TextEnum {
  ACCURACY("准确率", true), PRECISION("精确率", true), RECALL("召回率", true), MAP("平均精度", true),
  MAPE("平均误差率", true), MAE("平均误差", false);

  private final String text;
  final boolean percent;

  Metric(String text, boolean percent) {
    this.text = text;
    this.percent = percent;
  }

  @Override
  public String text() {
    return text;
  }
}
