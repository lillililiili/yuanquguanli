package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.SessionRevoked;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m01system.Entities.*;
import com.hengyuan.park.m01system.UserController.*;
import java.security.SecureRandom;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class UserService {
  private static final Map<String, String> SORTABLE =
      Map.of("createdAt", "created_at", "username", "username", "realName", "real_name");
  /** 去掉了 0 O 1 l I 这些念错、抄错的字。 */
  private static final String LETTERS = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ";
  private static final String DIGITS = "23456789";
  private static final SecureRandom RANDOM = new SecureRandom();

  private final UserMapper users;
  private final RoleMapper roles;
  private final DepartmentMapper departments;
  private final UserSessionMapper sessions;
  private final SessionService passwords;
  private final ApplicationEventPublisher events;

  UserService(UserMapper users, RoleMapper roles, DepartmentMapper departments, UserSessionMapper sessions,
      SessionService passwords, ApplicationEventPublisher events) {
    this.users = users;
    this.roles = roles;
    this.departments = departments;
    this.sessions = sessions;
    this.passwords = passwords;
    this.events = events;
  }

  PageResult<UserView> list(Filter f, PageQuery q) {
    Page<User> page = q.toPage(SORTABLE, "createdAt");
    String keyword = f.keyword() == null ? "" : f.keyword().strip();
    users.selectPage(page, Wrappers.<User>query()
        .eq(f.departmentId() != null, "department_id", f.departmentId())
        .eq(f.status() != null, "status", f.status() == null ? null : f.status().name())
        .apply(f.roleCode() != null && !f.roleCode().isBlank(),
            "role_id IN (SELECT id FROM roles WHERE code = {0})", f.roleCode())
        .apply(!keyword.isEmpty(), """
            (position(lower({0}) in lower(username)) > 0 OR position(lower({0}) in lower(real_name)) > 0
             OR department_id IN (SELECT id FROM departments WHERE position(lower({0}) in lower(name)) > 0))""", keyword));
    return new PageResult<>(views(page.getRecords()), page.getTotal(), page.getCurrent(), page.getSize());
  }

  List<Option> options(String permission, String keyword) {
    return users.options(blankToNull(permission), blankToNull(keyword));
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  private List<UserView> views(List<User> list) {
    if (list.isEmpty()) return List.of();
    Map<Long, Role> roleById = roles.selectList(null).stream().collect(Collectors.toMap(r -> r.id, Function.identity()));
    List<Long> ids = list.stream().map(u -> u.departmentId).filter(Objects::nonNull).distinct().toList();
    Map<Long, String> names = ids.isEmpty() ? Map.of()
        : departments.selectByIds(ids).stream().collect(Collectors.toMap(d -> d.id, d -> d.name));
    return list.stream().map(u -> {
      Role r = roleById.get(u.roleId);
      return new UserView(u.id, u.username, u.realName, mask(u.phone), u.departmentId,
          u.departmentId == null ? null : names.get(u.departmentId), r.code, r.name, UserStatus.valueOf(u.status), u.lastLoginAt,
          u.lockedUntil != null && u.lockedUntil.isAfter(OffsetDateTime.now()) ? u.lockedUntil : null);
    }).toList();
  }

  private UserView view(long id) {
    return views(List.of(users.selectById(id))).getFirst();
  }

  static String mask(String phone) {
    if (phone == null || phone.isEmpty()) return null;
    return phone.length() < 8 ? "****" : phone.substring(0, 3) + "****" + phone.substring(phone.length() - 4);
  }

  /** 算哈希要两三百毫秒，放在事务外面。 */
  InitialPassword newPassword() {
    StringBuilder s = new StringBuilder();
    for (int i = 0; i < 12; i++) {
      String from = i % 4 == 3 ? DIGITS : LETTERS;
      s.append(from.charAt(RANDOM.nextInt(from.length())));
    }
    return new InitialPassword(s.toString(), passwords.hash(s.toString()));
  }

  @Transactional
  UserView create(SaveRequest q, String passwordHash, CurrentUser by) {
    LogTarget.set("用户", q.username(), null);
    Role role = role(q.roleCode());
    checkSuperAdmin(by, role.code);
    checkDepartment(q.departmentId());
    User u = new User();
    u.username = q.username();
    u.realName = q.realName().strip();
    u.phone = blankToNull(q.phone());
    u.departmentId = q.departmentId();
    u.roleId = role.id;
    u.status = UserStatus.ENABLED.name();
    u.passwordHash = passwordHash;
    u.mustChangePassword = true;
    try {
      users.insert(u);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "username", "账号已存在");
    }
    LogTarget.set("用户", u.username, "角色：" + role.name);
    return view(u.id);
  }

  @Transactional
  UserView update(long id, SaveRequest q, CurrentUser by) {
    User u = lock(id);
    Role old = roles.selectById(u.roleId);
    checkSuperAdmin(by, old.code);
    if (!q.username().equals(u.username)) throw BizException.field("username", "账号建好后不能改");
    Role role = role(q.roleCode());
    boolean roleChanged = !role.id.equals(old.id);
    if (roleChanged) {
      if (id == by.id()) throw BizException.field("roleCode", "不能改自己的角色，请找别的管理员");
      checkSuperAdmin(by, role.code);
      if (old.code.equals(RoleService.SUPER_ADMIN)) keepOneSuperAdmin(u);
    }
    if (!Objects.equals(q.departmentId(), u.departmentId)) checkDepartment(q.departmentId());

    String name = q.realName().strip();
    List<String> changes = new ArrayList<>();
    if (!name.equals(u.realName)) changes.add("姓名：" + u.realName + " → " + name);
    if (roleChanged) changes.add("角色：" + old.name + " → " + role.name);
    if (!Objects.equals(q.departmentId(), u.departmentId)) {
      changes.add("部门：" + departmentName(u.departmentId) + " → " + departmentName(q.departmentId()));
    }
    String phone = q.phone() == null ? u.phone : blankToNull(q.phone());
    if (!Objects.equals(phone, u.phone)) changes.add("改了手机号");
    LogTarget.set("用户", u.username, changes.isEmpty() ? "没有变化" : String.join("；", changes));

    users.updateProfile(id, name, phone, q.departmentId(), role.id);
    // 推送是按旧权限订阅的，断开重连
    if (roleChanged) events.publishEvent(new SessionRevoked(id, null));
    return view(id);
  }

  @Transactional
  UserView setStatus(long id, UserStatus status, CurrentUser by) {
    User u = lock(id);
    LogTarget.set("用户", u.username, status.text());
    Role role = roles.selectById(u.roleId);
    checkSuperAdmin(by, role.code);
    if (status == UserStatus.DISABLED) {
      if (id == by.id()) throw new BizException(ErrorCode.WRONG_STATUS, "不能停用自己的账号");
      if (role.code.equals(RoleService.SUPER_ADMIN)) keepOneSuperAdmin(u);
    }
    if (!status.name().equals(u.status)) {
      User x = new User();
      x.id = id;
      x.status = status.name();
      users.updateById(x);
    }
    if (status == UserStatus.DISABLED) signOut(id);
    return view(id);
  }

  @Transactional
  UserView unlock(long id, CurrentUser by) {
    User u = lock(id);
    checkSuperAdmin(by, roles.selectById(u.roleId).code);
    users.unlock(id);
    return view(id);
  }

  @Transactional
  void resetPassword(long id, String passwordHash, CurrentUser by) {
    User u = lock(id);
    LogTarget.set("用户", u.username, null);
    checkSuperAdmin(by, roles.selectById(u.roleId).code);
    if (id == by.id()) throw new BizException(ErrorCode.WRONG_STATUS, "自己的密码请在右上角“修改密码”里改");
    users.resetPassword(id, passwordHash);
    signOut(id);
  }

  private void signOut(long userId) {
    sessions.revokeAll(userId, 0);
    events.publishEvent(new SessionRevoked(userId, null));
  }

  private User lock(long id) {
    User u = users.selectOne(Wrappers.<User>query().eq("id", id).last("FOR UPDATE"));
    if (u == null) throw BizException.notFound();
    LogTarget.set("用户", u.username, null);
    return u;
  }

  private Role role(String code) {
    Role r = roles.selectOne(Wrappers.<Role>query().eq("code", code));
    if (r == null) throw BizException.field("roleCode", "角色不存在");
    return r;
  }

  /** 有“系统管理”权限的普通角色，不能借改账号把自己变成超级管理员。 */
  private static void checkSuperAdmin(CurrentUser by, String targetRole) {
    if (targetRole.equals(RoleService.SUPER_ADMIN) && !by.roleCode().equals(RoleService.SUPER_ADMIN)) {
      throw new BizException(ErrorCode.FORBIDDEN, "只有超级管理员能管理超级管理员账号");
    }
  }

  /** 锁住角色这一行，两个人同时互相停用时也会留下一个。 */
  private void keepOneSuperAdmin(User leaving) {
    roles.selectOne(Wrappers.<Role>query().eq("id", leaving.roleId).last("FOR UPDATE"));
    long others = users.selectCount(Wrappers.<User>query().eq("role_id", leaving.roleId)
        .eq("status", UserStatus.ENABLED.name()).ne("id", leaving.id));
    if (others == 0) throw new BizException(ErrorCode.WRONG_STATUS, "至少要留一个启用的超级管理员");
  }

  /** 锁住部门，免得刚选上就被删。 */
  private void checkDepartment(Long id) {
    if (id != null && departments.selectOne(Wrappers.<Department>query().eq("id", id).last("FOR SHARE")) == null) {
      throw BizException.field("departmentId", "部门不存在，请重新选择");
    }
  }

  private String departmentName(Long id) {
    Department d = id == null ? null : departments.selectById(id);
    return d == null ? "无" : d.name;
  }
}
