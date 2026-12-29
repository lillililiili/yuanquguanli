package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.SessionRevoked;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m01system.Entities.Role;
import com.hengyuan.park.m01system.Entities.RoleMapper;
import com.hengyuan.park.m01system.RoleController.PermissionsRequest;
import com.hengyuan.park.m01system.RoleController.RoleView;
import java.util.Collection;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class RoleService {
  static final String SUPER_ADMIN = "SUPER_ADMIN";

  /** 权限的中文名和显示顺序，和 CONTEXT.md 第 2 节一致。 */
  static final Map<String, String> PERMISSION_NAMES = names();

  private static Map<String, String> names() {
    Map<String, String> m = new LinkedHashMap<>();
    m.put(Permission.HOME_VIEW, "综合态势");
    m.put(Permission.TWIN_VIEW, "数字孪生");
    m.put(Permission.EVENT_VIEW, "事件中心");
    m.put(Permission.ENERGY_VIEW, "能源管理");
    m.put(Permission.POWER_VIEW, "供配电");
    m.put(Permission.SECURITY_VIEW, "智慧安防");
    m.put(Permission.ACCESS_VIEW, "通行管理");
    m.put(Permission.OPS_VIEW, "设备运维");
    m.put(Permission.DEVICE_CONTROL, "设备远程控制");
    m.put(Permission.EVENT_DISPATCH, "事件调度");
    m.put(Permission.VISITOR_APPROVE, "访客审批");
    m.put(Permission.DATA_EXPORT, "数据导出");
    m.put(Permission.SYSTEM_MANAGE, "系统管理");
    return Collections.unmodifiableMap(m);
  }

  private final RoleMapper mapper;
  private final ApplicationEventPublisher events;

  RoleService(RoleMapper mapper, ApplicationEventPublisher events) {
    this.mapper = mapper;
    this.events = events;
  }

  List<RoleView> list() {
    Map<Long, Integer> counts = mapper.countUsers().stream()
        .collect(Collectors.toMap(RoleMapper.Count::id, RoleMapper.Count::total));
    return mapper.selectList(Wrappers.<Role>query().orderByAsc("id")).stream()
        .map(r -> view(r, counts.getOrDefault(r.id, 0), mapper.permissions(r.id))).toList();
  }

  private static RoleView view(Role r, int userCount, Collection<String> permissions) {
    return new RoleView(r.code, r.name, r.dataScope, userCount, !SUPER_ADMIN.equals(r.code), inOrder(permissions));
  }

  private static List<String> inOrder(Collection<String> permissions) {
    return PERMISSION_NAMES.keySet().stream().filter(permissions::contains).toList();
  }

  @Transactional
  RoleView savePermissions(String code, PermissionsRequest q) {
    Role r = mapper.selectOne(Wrappers.<Role>query().eq("code", code).last("FOR UPDATE"));
    if (r == null) throw BizException.notFound();
    LogTarget.set("角色", r.name, null);
    if (SUPER_ADMIN.equals(code)) throw new BizException(ErrorCode.WRONG_STATUS, "超级管理员固定有全部权限，不能改");
    Set<String> want = new HashSet<>(q.permissions());
    if (!PERMISSION_NAMES.keySet().containsAll(want)) throw BizException.field("permissions", "有不认识的权限，请刷新后再试");
    Set<String> now = Set.copyOf(mapper.permissions(r.id));
    if (q.oldPermissions() != null && !now.equals(new HashSet<>(q.oldPermissions()))) {
      throw new BizException(ErrorCode.VERSION_CONFLICT);
    }

    List<String> added = inOrder(want).stream().filter(p -> !now.contains(p)).toList();
    List<String> removed = inOrder(now).stream().filter(p -> !want.contains(p)).toList();
    LogTarget.set("角色", r.name, change(added, removed));
    added.forEach(p -> mapper.addPermission(r.id, p));
    removed.forEach(p -> mapper.removePermission(r.id, p));
    List<Long> users = mapper.userIds(r.id);
    // 接口每次都现查权限；推送连接是按旧权限订阅的，要断开重连
    if (!added.isEmpty() || !removed.isEmpty()) users.forEach(id -> events.publishEvent(new SessionRevoked(id, null)));
    return view(r, users.size(), want);
  }

  private static String change(List<String> added, List<String> removed) {
    StringBuilder s = new StringBuilder();
    if (!added.isEmpty()) s.append("增加：").append(names(added));
    if (!removed.isEmpty()) s.append(s.isEmpty() ? "" : "；").append("去掉：").append(names(removed));
    return s.isEmpty() ? "没有变化" : s.toString();
  }

  private static String names(List<String> codes) {
    return codes.stream().map(PERMISSION_NAMES::get).collect(Collectors.joining("、"));
  }
}
