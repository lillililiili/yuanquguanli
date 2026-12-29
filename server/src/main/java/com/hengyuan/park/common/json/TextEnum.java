package com.hengyuan.park.common.json;

/**
 * 有中文名的枚举。接口返回 status 时，自动在旁边多返回一个 statusText。
 * 中文只在枚举里写一份，对照表见 CONTEXT.md 第 3 节和 docs/02 第 3.3 节。
 */
public interface TextEnum {
  String text();
}
