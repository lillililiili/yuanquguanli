package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.json.TextEnum;

enum ReportType implements TextEnum {
  DAILY("日报"), WEEKLY("周报"), MONTHLY("月报");

  private final String text;

  ReportType(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
