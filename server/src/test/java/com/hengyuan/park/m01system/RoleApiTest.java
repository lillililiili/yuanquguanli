package com.hengyuan.park.m01system;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.ApiTestBase;
import com.hengyuan.park.common.auth.Permission;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;

class RoleApiTest extends ApiTestBase {
  private List<Map<String, Object>> before;

  @BeforeEach
  void remember() {
    before = db.queryForList("SELECT role_id, permission_code FROM role_permissions");
  }

  @AfterEach
  void restore() {
    db.update("DELETE FROM role_permissions");
    before.forEach(p -> db.update("INSERT INTO role_permissions (role_id, permission_code) VALUES (?, ?)",
        p.get("role_id"), p.get("permission_code")));
  }

  private static JsonNode role(Client c, String code) throws Exception {
    for (JsonNode r : c.call("GET", "/roles", null).data()) if (r.get("code").asString().equals(code)) return r;
    throw new AssertionError("没有角色 " + code);
  }

  private static List<String> permissions(JsonNode role) {
    List<String> out = new ArrayList<>();
    role.get("permissions").forEach(p -> out.add(p.asString()));
    return out;
  }

  @Test
  void 七个角色_十三项权限都有中文() throws Exception {
    Client c = boss();
    assertThat(c.call("GET", "/roles", null).data().size()).isEqualTo(7);
    JsonNode guard = role(c, "SECURITY_GUARD");
    assertThat(guard.get("name").asString()).isEqualTo("安保人员");
    assertThat(guard.get("dataScopeText").asString()).isEqualTo("本人负责");
    assertThat(guard.get("userCount").asInt()).isEqualTo(1);
    assertThat(permissions(guard)).containsExactly("event:view", "security:view", "access:view");

    List<String> codes = new ArrayList<>();
    c.call("GET", "/roles/permission-options", null).data().forEach(o -> {
      assertThat(o.get("name").asString()).matches("[\\u4e00-\\u9fff]+");
      codes.add(o.get("code").asString());
    });
    assertThat(codes).containsExactlyElementsOf(Permission.ALL);
  }

  @Test
  void 改完马上生效_推送断开_日志写清改了什么() throws Exception {
    Client c = boss();
    Client g = new Client() {}.login("guard", PASSWORD);
    Socket s = new Socket() {};
    s.open(g, "[\"event\"]");
    assertThat(s.next()).contains("event");

    Reply r = c.call("PUT", "/roles/SECURITY_GUARD/permissions", Map.of("permissions", List.of("access:view", "data:export"),
        "oldPermissions", List.of("access:view", "event:view", "security:view")));
    assertThat(r.code()).as(r.toString()).isZero();
    assertThat(permissions(r.data())).containsExactly("access:view", "data:export");
    assertThat(permissions(role(c, "SECURITY_GUARD"))).containsExactly("access:view", "data:export");
    assertThat(permissions(g.call("GET", "/auth/me", null).data())).containsExactly("access:view", "data:export");
    assertThat(s.closed.get(3, TimeUnit.SECONDS)).isEqualTo(4401);

    Map<String, Object> log = db.queryForMap("SELECT * FROM operation_logs WHERE action = '修改角色权限'");
    assertThat(log).containsEntry("target_no", "安保人员").containsEntry("detail", "增加：数据导出；去掉：事件中心、智慧安防");
  }

  @Test
  void 别人刚改过_要先刷新() throws Exception {
    Client c = boss();
    Map<String, Object> body = Map.of("permissions", List.of("home:view", "data:export"), "oldPermissions", List.of("home:view"));
    assertThat(c.call("PUT", "/roles/VIEWER/permissions", body).code()).isZero();
    assertThat(c.call("PUT", "/roles/VIEWER/permissions",
        Map.of("permissions", List.of(), "oldPermissions", List.of("home:view"))).code()).isEqualTo(40901);
    assertThat(permissions(role(c, "VIEWER"))).containsExactly("home:view", "data:export");
  }

  @Test
  void 超级管理员不能改_不认识的权限不收_可以全部去掉() throws Exception {
    Client c = boss();
    assertThat(role(c, "SUPER_ADMIN").get("editable").asBoolean()).isFalse();
    assertThat(c.call("PUT", "/roles/SUPER_ADMIN/permissions", Map.of("permissions", List.of())).code()).isEqualTo(40902);
    assertThat(permissions(role(c, "SUPER_ADMIN"))).hasSize(13);
    assertThat(c.call("PUT", "/roles/VIEWER/permissions", Map.of("permissions", List.of("root"))).code()).isEqualTo(40001);
    assertThat(c.call("PUT", "/roles/VIEWER/permissions", Map.of()).code()).isEqualTo(40001);
    assertThat(c.call("PUT", "/roles/NOBODY/permissions", Map.of("permissions", List.of())).code()).isEqualTo(40401);
    assertThat(c.call("PUT", "/roles/VIEWER/permissions", Map.of("permissions", List.of())).data().get("permissions").size()).isZero();
  }

  @Test
  void 没有系统管理权限看不了也改不了() throws Exception {
    Client v = new Client() {}.login("viewer", PASSWORD);
    assertThat(v.call("GET", "/roles", null).code()).isEqualTo(40301);
    assertThat(v.call("GET", "/roles/permission-options", null).code()).isEqualTo(40301);
    assertThat(v.call("PUT", "/roles/VIEWER/permissions", Map.of("permissions", Permission.ALL)).code()).isEqualTo(40301);
  }
}
