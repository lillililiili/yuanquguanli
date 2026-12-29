package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.AssistantSource;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** 测试用的数据来源，每个标题都带“测试”。 */
@Configuration
class FakeSources {
  static volatile boolean broken;
  static volatile boolean on;

  record Fake(String need, String title, String path, String key, Object value) implements AssistantSource {
    @Override
    public List<Fact> facts(LocalDate date, CurrentUser user) {
      if (!on) return List.of();
      if (broken && need.equals("access:view")) throw new IllegalStateException("取不到");
      Map<String, Object> data = new LinkedHashMap<>();
      data.put(key, value);
      data.put("没测到的", null);
      return List.of(new Fact(title, OffsetDateTime.parse(date + "T08:00:00+08:00"), path, data));
    }
  }

  @Bean
  AssistantSource fakeEnergy() {
    return new Fake("energy:view", "测试能源", "#/energy", "用电量 kWh", 1234.5);
  }

  @Bean
  AssistantSource fakeAccess() {
    return new Fake("access:view", "测试通行", "#/access", "在园人数", 77);
  }
}
