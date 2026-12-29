package com.hengyuan.park.m01system;

import com.hengyuan.park.common.contract.UserDirectory;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Service;

@Service
class UserDirectoryImpl implements UserDirectory {
  @Mapper
  interface Query {
    String BRIEF = """
        SELECT u.id, u.real_name, d.name AS department_name, r.code AS role_code
        FROM users u JOIN roles r ON r.id = u.role_id LEFT JOIN departments d ON d.id = u.department_id
        """;

    @Select(BRIEF + "WHERE u.id = #{id}")
    UserBrief find(@Param("id") long id);

    @Select(BRIEF + """
        WHERE u.deleted_at IS NULL AND u.status = 'ENABLED' AND EXISTS (
          SELECT 1 FROM role_permissions p WHERE p.role_id = u.role_id AND p.permission_code = #{permission})
        ORDER BY u.real_name, u.id""")
    List<UserBrief> withPermission(@Param("permission") String permission);

    record Account(Long id, String username) {}

    @Select("SELECT id, username FROM users WHERE deleted_at IS NULL")
    List<Account> accounts();
  }

  private final Query query;

  UserDirectoryImpl(Query query) {
    this.query = query;
  }

  @Override
  public UserBrief find(long id) {
    return query.find(id);
  }

  @Override
  public List<UserBrief> withPermission(String permission) {
    return query.withPermission(permission);
  }

  @Override
  public Map<Long, String> usernames() {
    return query.accounts().stream().collect(Collectors.toMap(Query.Account::id, Query.Account::username));
  }
}
