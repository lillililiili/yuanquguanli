package com.hengyuan.park.m01system;

import com.baomidou.mybatisplus.annotation.FieldStrategy;
import com.baomidou.mybatisplus.annotation.TableField;
import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.auth.DataScope;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.apache.ibatis.annotations.Delete;
import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M01 的表和查询。 */
final class Entities {
  private Entities() {}

  @TableName("departments")
  static class Department extends SoftDeleteEntity {
    public String name;
    @TableField(updateStrategy = FieldStrategy.ALWAYS) // 改成“没有上级”时要能存空
    public Long parentId;
    public Integer sortNo;
  }

  @TableName("roles")
  static class Role extends BaseEntity {
    public String code;
    public String name;
    public DataScope dataScope;
  }

  @TableName("users")
  static class User extends SoftDeleteEntity {
    public String username;
    public String passwordHash;
    public String realName;
    public String phone;
    public Long departmentId;
    public Long roleId;
    public String status;
    public Boolean mustChangePassword;
    public Integer failedCount;
    public OffsetDateTime lockedUntil;
    public OffsetDateTime lastLoginAt;
  }

  @TableName("user_sessions")
  static class UserSession extends BaseEntity {
    public Long userId;
    public String tokenHash;
    public String clientIp;
    public String userAgent;
    public OffsetDateTime expiresAt;
    public OffsetDateTime revokedAt;
  }

  @TableName("operation_logs")
  static class OperationLog extends BaseEntity {
    public Long userId;
    public String usernameSnapshot;
    public String realNameSnapshot;
    public String roleNameSnapshot;
    public String module;
    public String action;
    public String targetType;
    public String targetNo;
    public String detail;
    public String clientIp;
    public Boolean succeeded;
    public String traceId;
  }

  @Mapper
  interface DepartmentMapper extends BaseMapper<Department> {
    record Count(Long id, Integer total) {}

    @Select("""
        <script>SELECT department_id AS id, count(*)::int AS total FROM users
        WHERE deleted_at IS NULL AND department_id IN
        <foreach collection="ids" item="i" open="(" separator="," close=")">#{i}</foreach>
        GROUP BY department_id</script>""")
    List<Count> countUsers(@Param("ids") Collection<Long> ids);

    /** 从某个部门往上找到顶，用来防止把部门挂到自己下面。 */
    @Select("""
        WITH RECURSIVE up(id, parent_id) AS (
          SELECT id, parent_id FROM departments WHERE id = #{id}
          UNION SELECT d.id, d.parent_id FROM departments d JOIN up ON d.id = up.parent_id)
        SELECT id FROM up""")
    List<Long> selfAndAncestors(@Param("id") long id);
  }

  @Mapper
  interface RoleMapper extends BaseMapper<Role> {
    @Select("SELECT permission_code FROM role_permissions WHERE role_id = #{roleId}")
    List<String> permissions(@Param("roleId") long roleId);

    record Count(Long id, Integer total) {}

    @Select("SELECT role_id AS id, count(*)::int AS total FROM users WHERE deleted_at IS NULL GROUP BY role_id")
    List<Count> countUsers();

    @Select("SELECT id FROM users WHERE role_id = #{roleId} AND deleted_at IS NULL ORDER BY id")
    List<Long> userIds(@Param("roleId") long roleId);

    @Insert("INSERT INTO role_permissions (role_id, permission_code) VALUES (#{roleId}, #{code})")
    int addPermission(@Param("roleId") long roleId, @Param("code") String code);

    @Delete("DELETE FROM role_permissions WHERE role_id = #{roleId} AND permission_code = #{code}")
    int removePermission(@Param("roleId") long roleId, @Param("code") String code);
  }

  @Mapper
  interface UserMapper extends BaseMapper<User> {
    @Select("SELECT * FROM users WHERE lower(username) = lower(#{username}) AND deleted_at IS NULL")
    User byUsername(@Param("username") String username);

    @Update("""
        UPDATE users SET real_name = #{realName}, phone = #{phone}, department_id = #{departmentId}, role_id = #{roleId},
          updated_at = now() WHERE id = #{id}""")
    int updateProfile(@Param("id") long id, @Param("realName") String realName, @Param("phone") String phone,
        @Param("departmentId") Long departmentId, @Param("roleId") long roleId);

    /** 顺便解除锁定。 */
    @Update("""
        UPDATE users SET password_hash = #{hash}, must_change_password = true, failed_count = 0, locked_until = NULL,
          updated_at = now() WHERE id = #{id}""")
    int resetPassword(@Param("id") long id, @Param("hash") String hash);

    @Select("""
        <script>SELECT u.id, u.real_name, d.name AS department_name
        FROM users u LEFT JOIN departments d ON d.id = u.department_id
        WHERE u.deleted_at IS NULL AND u.status = 'ENABLED'
        <if test="permission != null">AND EXISTS (
          SELECT 1 FROM role_permissions p WHERE p.role_id = u.role_id AND p.permission_code = #{permission})</if>
        <if test="keyword != null">AND position(lower(#{keyword}) in lower(u.real_name)) &gt; 0</if>
        ORDER BY u.real_name, u.id</script>""")
    List<UserController.Option> options(@Param("permission") String permission, @Param("keyword") String keyword);

    /** 记一次输错，够次数就锁。一条语句完成，同时来多个请求也不会少算。 */
    @Update("""
        UPDATE users SET failed_count = CASE WHEN failed_count + 1 >= #{max} THEN 0 ELSE failed_count + 1 END,
          locked_until = CASE WHEN failed_count + 1 >= #{max} THEN #{lockedUntil} ELSE locked_until END,
          updated_at = now()
        WHERE id = #{id}""")
    int recordFailure(@Param("id") long id, @Param("max") int max, @Param("lockedUntil") OffsetDateTime lockedUntil);

    @Update("UPDATE users SET failed_count = 0, locked_until = NULL, updated_at = now() WHERE id = #{id}")
    int unlock(@Param("id") long id);
  }

  @Mapper
  interface UserSessionMapper extends BaseMapper<UserSession> {
    record Row(Long sessionId, Long userId, String username, String realName, String departmentName, Long roleId,
        String roleCode, String roleName, DataScope dataScope, Boolean mustChangePassword) {}

    @Select("""
        SELECT s.id AS session_id, u.id AS user_id, u.username, u.real_name, d.name AS department_name,
          r.id AS role_id, r.code AS role_code, r.name AS role_name, r.data_scope, u.must_change_password
        FROM user_sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
          LEFT JOIN departments d ON d.id = u.department_id
        WHERE s.token_hash = #{hash} AND s.revoked_at IS NULL AND s.expires_at > now()
          AND u.deleted_at IS NULL AND u.status = 'ENABLED'""")
    Row findValid(@Param("hash") String hash);

    @Update("""
        UPDATE user_sessions SET revoked_at = now(), updated_at = now()
        WHERE user_id = #{userId} AND revoked_at IS NULL AND id <> #{exceptId}""")
    int revokeAll(@Param("userId") long userId, @Param("exceptId") long exceptId);
  }

  @Mapper
  interface OperationLogMapper extends BaseMapper<OperationLog> {
    @Select("SELECT coalesce(max(id), 0) FROM operation_logs")
    long lastId();
  }

  @Mapper
  interface SettingMapper {
    @Select("SELECT setting_value::text FROM system_settings WHERE setting_key = #{key}")
    String find(@Param("key") String key);

    /** 两个人同时保存时排队，日志里的“改之前”才对。 */
    @Select("SELECT pg_advisory_xact_lock(hashtext('system_settings'))::text")
    String lock();

    @Insert("""
        INSERT INTO system_settings (setting_key, setting_value, updated_by) VALUES (#{key}, CAST(#{json} AS jsonb), #{by})
        ON CONFLICT (setting_key) DO UPDATE SET setting_value = excluded.setting_value,
          updated_by = excluded.updated_by, updated_at = now()""")
    int save(@Param("key") String key, @Param("json") String json, @Param("by") long by);
  }
}
