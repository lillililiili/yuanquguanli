package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.hengyuan.park.common.ParkProperties;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.m01system.Entities.*;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 空库第一次启动时建管理员 admin，第一次登录必须改密码。 */
@Component
class FirstAdmin implements ApplicationRunner {
  private static final Logger log = LoggerFactory.getLogger(FirstAdmin.class);
  private final UserMapper users;
  private final RoleMapper roles;
  private final SessionService sessions;
  private final ParkProperties props;

  FirstAdmin(UserMapper users, RoleMapper roles, SessionService sessions, ParkProperties props) {
    this.users = users;
    this.roles = roles;
    this.sessions = sessions;
    this.props = props;
  }

  @Override
  public void run(ApplicationArguments args) throws IOException {
    Long adminRole = roles.selectOne(Wrappers.<Role>query().eq("code", "SUPER_ADMIN")).id;
    if (users.selectCount(Wrappers.<User>query().eq("role_id", adminRole)) > 0) return;
    String password = props.adminPassword();
    boolean given = password != null && !password.isBlank();
    if (!given) {
      if (props.adminPasswordFile() == null || props.adminPasswordFile().isBlank()) {
        throw new IllegalStateException("第一次启动要设置环境变量 PARK_ADMIN_PASSWORD，作为 admin 的初始密码");
      }
      password = Tokens.random(12) + "a1";
    }
    User u = new User();
    u.username = "admin";
    u.realName = "系统管理员";
    u.passwordHash = sessions.hash(password);
    u.roleId = adminRole;
    u.status = "ENABLED";
    u.mustChangePassword = true;
    if (!given) {
      Path file = Path.of(props.adminPasswordFile()).toAbsolutePath().normalize();
      Files.writeString(file, "数智园区管控平台\r\n账号  admin\r\n初始密码  " + password
          + "\r\n第一次登录后要改密码。不要把这个文件发给别人或放进仓库。\r\n");
      file.toFile().setReadable(false, false);
      file.toFile().setReadable(true, true);
      log.info("已建管理员 admin，初始密码在 {}", file);
    }
    users.insert(u);
  }
}
