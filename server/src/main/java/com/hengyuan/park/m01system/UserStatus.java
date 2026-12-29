package com.hengyuan.park.m01system;

import com.hengyuan.park.common.json.TextEnum;

enum UserStatus implements TextEnum {
  ENABLED("启用"), DISABLED("停用");

  private final String text;

  UserStatus(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
