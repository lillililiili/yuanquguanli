package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.json.TextEnum;

enum ModelStatus implements TextEnum {
  UNCONFIGURED("未配置"), NEED_KEY("待填密钥"), UNTESTED("待测试"), TESTED("测试通过"), ENABLED("已启用"), TEST_FAILED("测试失败");

  private final String text;

  ModelStatus(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }
}
