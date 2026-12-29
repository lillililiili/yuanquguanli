package com.hengyuan.park.m01system;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.contract.SystemSettings;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import tools.jackson.databind.JsonNode;

class SettingsApiTest extends ApiTestBase {
  @Autowired SystemSettings settings;

  @AfterEach
  void clean() {
    db.update("DELETE FROM system_settings");
  }

  private String id(String username) {
    return db.queryForObject("SELECT id::text FROM users WHERE username = ?", String.class, username);
  }

  private static Map<String, Object> form(Map<String, ?> change) {
    Map<String, Object> m = new HashMap<>(Map.of("parkName", "恒源园区", "sessionHours", 8,
        "notifyChannels", List.of("IN_APP"), "notifyReceivers", Map.of()));
    m.putAll(change);
    return m;
  }

  private double hoursLeft(String username) {
    return db.queryForObject("SELECT extract(epoch FROM max(expires_at) - now()) / 3600 FROM user_sessions WHERE user_id = "
        + "(SELECT id FROM users WHERE username = ?)", Double.class, username);
  }

  @Test
  void 没存过用默认值_存了刷新还在_日志写清改了什么() throws Exception {
    Client c = boss();
    JsonNode d = c.call("GET", "/settings", null).data();
    assertThat(d.get("parkName").asString()).isEqualTo("恒源园区");
    assertThat(d.get("sessionHours").asInt()).isEqualTo(8);
    assertThat(d.get("notifyChannels").toString()).isEqualTo("[\"IN_APP\"]");
    assertThat(d.get("notifyReceivers").propertyNames()).containsExactly("URGENT", "IMPORTANT", "NORMAL");

    Reply r = c.call("PUT", "/settings", form(Map.of("parkName", " 恒源示范园区 ", "sessionHours", 2,
        "notifyReceivers", Map.of("URGENT", List.of(id("guard"), id("guard"), id("boss"))))));
    assertThat(r.code()).as(r.toString()).isZero();
    d = c.call("GET", "/settings", null).data();
    assertThat(d.get("parkName").asString()).isEqualTo("恒源示范园区");
    assertThat(d.at("/notifyReceivers/URGENT").size()).isEqualTo(2);
    assertThat(d.at("/notifyReceivers/URGENT/0").isString()).isTrue();
    assertThat(db.queryForObject("SELECT detail FROM operation_logs WHERE action = '修改系统设置'", String.class))
        .isEqualTo("园区名称：恒源园区 → 恒源示范园区；登录有效：8 → 2 小时；紧急事件通知：测试guard、测试boss");
    assertThat(new Client().login("viewer", PASSWORD).call("GET", "/settings/basic", null).data().get("parkName").asString())
        .isEqualTo("恒源示范园区");
    // 别的模块从这里取
    assertThat(settings.parkName()).isEqualTo("恒源示范园区");
    assertThat(settings.notifyChannels()).containsExactly("IN_APP");
    assertThat(settings.notifyReceivers("URGENT")).containsExactly(Long.valueOf(id("guard")), Long.valueOf(id("boss")));
    assertThat(settings.notifyReceivers("NORMAL")).isEmpty();
  }

  @Test
  void 登录有效时间只影响之后的登录() throws Exception {
    Client c = boss();
    assertThat(hoursLeft("boss")).isBetween(7.9, 8.0);
    c.call("PUT", "/settings", form(Map.of("sessionHours", 2)));
    assertThat(hoursLeft("boss")).isBetween(7.9, 8.0);
    new Client().login("guard", PASSWORD);
    assertThat(hoursLeft("guard")).isBetween(1.9, 2.0);
  }

  @Test
  void 停用的人自动不再收通知() throws Exception {
    Client c = boss();
    c.call("PUT", "/settings", form(Map.of("notifyReceivers", Map.of("NORMAL", List.of(id("guard"))))));
    db.update("UPDATE users SET status = 'DISABLED' WHERE username = 'guard'");
    assertThat(c.call("GET", "/settings", null).data().at("/notifyReceivers/NORMAL").size()).isZero();
  }

  @Test
  void 填错的存不了() throws Exception {
    Client c = boss();
    JsonNode e = c.call("PUT", "/settings", form(Map.of("parkName", " ", "sessionHours", 25))).data().get("fieldErrors");
    assertThat(e.propertyNames()).containsExactlyInAnyOrder("parkName", "sessionHours");
    assertThat(c.call("PUT", "/settings", form(Map.of("notifyChannels", List.of("IN_APP", "SMS")))).message()).contains("短信还没接入");
    assertThat(c.call("PUT", "/settings", form(Map.of("notifyChannels", List.of()))).code()).isEqualTo(40001);
    // viewer 看不了事件，不能收事件通知
    assertThat(c.call("PUT", "/settings", form(Map.of("notifyReceivers", Map.of("URGENT", List.of(id("viewer")))))).code()).isEqualTo(40001);
    assertThat(c.call("PUT", "/settings", form(Map.of("notifyReceivers", Map.of("BIG", List.of())))).code()).isEqualTo(40001);
    assertThat(db.queryForObject("SELECT count(*) FROM system_settings", Integer.class)).isZero();
  }

  @Test
  void 没权限的看不了也改不了() throws Exception {
    Client v = new Client().login("viewer", PASSWORD);
    assertThat(v.call("GET", "/settings", null).code()).isEqualTo(40301);
    assertThat(v.call("PUT", "/settings", form(Map.of())).code()).isEqualTo(40301);
  }
}
