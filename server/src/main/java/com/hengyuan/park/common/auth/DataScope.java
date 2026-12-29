package com.hengyuan.park.common.auth;

import com.hengyuan.park.common.json.TextEnum;

public enum DataScope implements TextEnum {
  ALL("全园区"), OWN("本人负责");

  private final String text;

  DataScope(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
