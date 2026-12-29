package com.hengyuan.park.m07power;

import com.hengyuan.park.common.json.TextEnum;
import java.util.Collection;

/** 数据质量。越往后越差，几个数合在一起时取最差的。 */
public enum DataQuality implements TextEnum {
  GOOD("正常"), FILLED("补算"), SPIKE_FIXED("尖峰已替换"), MISSING("缺测");

  private final String text;

  DataQuality(String text) {
    this.text = text;
  }

  @Override
  public String text() {
    return text;
  }

  public static DataQuality worst(Collection<DataQuality> all) {
    return all.stream().max(Enum::compareTo).orElse(MISSING);
  }
}
