package com.hengyuan.park.m09access;

import com.hengyuan.park.common.api.BizException;
import java.util.regex.Pattern;

/** 车牌存大写、不带间隔点；页面显示时再加点。 */
final class Plates {
  private static final Pattern PLATE = Pattern.compile("[\\u4e00-\\u9fff][A-Z][A-Z0-9]{4,5}[A-Z0-9\\u4e00-\\u9fff]");

  private Plates() {}

  static String clean(String s) {
    String p = s == null ? "" : s.toUpperCase().replaceAll("[·.\\s-]", "");
    return p.isEmpty() ? null : p;
  }

  static String require(String s) {
    String p = clean(s);
    if (p != null && !PLATE.matcher(p).matches()) throw BizException.field("plateNo", "车牌号不对，例 鲁A12345");
    return p;
  }
}
