package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.PublicApi;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.log.LogAction;
import com.hengyuan.park.m03iot.GatewayService.GatewayView;
import com.hengyuan.park.m03iot.GatewayService.WithSecret;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

/** 接入网关的登记，以及消息服务来核对网关密钥。 */
@RestController
@RequestMapping("/api/v1")
@RequirePermission(Permission.SYSTEM_MANAGE)
class GatewayController {
  private final GatewayService service;
  private final MqttProperties mqtt;

  GatewayController(GatewayService service, MqttProperties mqtt) {
    this.service = service;
    this.mqtt = mqtt;
  }

  record CreateRequest(
      @NotBlank(message = "请输入网关编号") @Pattern(regexp = "[A-Za-z0-9-]{2,40}", message = "编号用 2 到 40 位字母、数字、短横线") String code,
      @NotBlank(message = "请输入名称") @Size(max = 60, message = "名称最多 60 个字") String name,
      @NotBlank(message = "请选择子系统") String subsystemCode) {}

  record UpdateRequest(@NotBlank(message = "请输入名称") @Size(max = 60, message = "名称最多 60 个字") String name,
      @NotBlank(message = "请选择子系统") String subsystemCode) {}

  record BrokerLogin(String username, String password) {}

  @GetMapping("/gateways")
  ApiResponse<List<GatewayView>> list() {
    return ApiResponse.ok(service.list());
  }

  /** 不加 @Idempotent：它会把返回内容存进 Redis，密钥不能留在那里。编号不能重复，连点也只会建一个。 */
  @LogAction(module = "M03", value = "新增网关")
  @PostMapping("/gateways")
  ApiResponse<WithSecret> create(@Valid @RequestBody CreateRequest q) {
    return ApiResponse.ok(service.create(q.code(), q.name(), q.subsystemCode()));
  }

  @LogAction(module = "M03", value = "修改网关")
  @PutMapping("/gateways/{id}")
  ApiResponse<GatewayView> update(@PathVariable long id, @Valid @RequestBody UpdateRequest q) {
    return ApiResponse.ok(service.update(id, q.name(), q.subsystemCode()));
  }

  @LogAction(module = "M03", value = "重置网关密钥")
  @PostMapping("/gateways/{id}/reset-secret")
  ApiResponse<WithSecret> resetSecret(@PathVariable long id) {
    return ApiResponse.ok(service.resetSecret(id));
  }

  @LogAction(module = "M03", value = "删除网关")
  @DeleteMapping("/gateways/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id);
    return ApiResponse.ok();
  }

  /**
   * 正式环境的消息服务（EMQX）在网关登录时来问这里。用户名是网关编号，密码是密钥。
   * 返回格式由 EMQX 规定：每个网关只能发自己的数据、收自己的指令。
   */
  @PublicApi
  @PostMapping("/mqtt/login")
  Map<String, Object> brokerLogin(@RequestBody BrokerLogin q) {
    if (mqtt.enabled() && same(mqtt.username(), q.username())) {
      return same(mqtt.password(), q.password()) ? allow(rule("all", mqtt.topicPrefix() + "/#")) : Map.of("result", "deny");
    }
    if (!service.secretMatches(q.username(), q.password())) return Map.of("result", "deny");
    String own = mqtt.topicPrefix() + "/" + q.username() + "/";
    return allow(rule("publish", own + "readings"), rule("publish", own + "acks"), rule("publish", own + "passages"),
        rule("publish", own + "recognitions"), rule("publish", own + "forecasts"),
        rule("publish", own + "strategies"), rule("publish", own + "diagnoses"), rule("subscribe", own + "commands"));
  }

  private static boolean same(String a, String b) {
    return a != null && !a.isBlank() && b != null
        && MessageDigest.isEqual(a.getBytes(StandardCharsets.UTF_8), b.getBytes(StandardCharsets.UTF_8));
  }

  private static Map<String, Object> rule(String action, String topic) {
    return Map.of("permission", "allow", "action", action, "topic", topic);
  }

  @SafeVarargs
  private static Map<String, Object> allow(Map<String, Object>... rules) {
    List<Map<String, Object>> acl = new ArrayList<>(List.of(rules));
    acl.add(Map.of("permission", "deny", "action", "all", "topic", "#"));
    Map<String, Object> r = new LinkedHashMap<>();
    r.put("result", "allow");
    r.put("is_superuser", false);
    r.put("acl", acl);
    return r;
  }
}
