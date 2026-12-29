package com.hengyuan.park.m03iot;

import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import com.hengyuan.park.common.log.LogTarget;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.OffsetDateTime;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** 接入网关。密钥只在新增和重置时给一次，库里只存哈希。 */
@Service
class GatewayService {
  @TableName("gateways")
  static class Gateway extends SoftDeleteEntity {
    public String code;
    public String name;
    public Long subsystemId;
    public String secretHash;
    public OffsetDateTime lastSeenAt;
    public Boolean online;
    public OffsetDateTime onlineSince;
  }

  record GatewayView(Long id, String code, String name, String subsystemCode, String subsystemName, Boolean online,
      OffsetDateTime lastSeenAt, int deviceCount, int pointCount) {}

  record WithSecret(GatewayView gateway, String secret) {}

  @Mapper
  interface GatewayMapper extends BaseMapper<Gateway> {
    @Select("SELECT * FROM gateways WHERE code = #{code} AND deleted_at IS NULL")
    Gateway byCode(@Param("code") String code);

    @Select("SELECT id FROM subsystems WHERE code = #{code}")
    Long subsystemId(@Param("code") String code);

    @Select("""
        <script>SELECT g.id, g.code, g.name, s.code AS subsystem_code, s.name AS subsystem_name, g.online, g.last_seen_at,
          count(DISTINCT p.device_id)::int AS device_count, count(p.point_id)::int AS point_count
        FROM gateways g JOIN subsystems s ON s.id = g.subsystem_id LEFT JOIN v_device_point p ON p.gateway_id = g.id
        WHERE g.deleted_at IS NULL <if test="id != null">AND g.id = #{id}</if>
        GROUP BY g.id, s.id ORDER BY g.code</script>""")
    List<GatewayView> views(@Param("id") Long id);
  }

  private final GatewayMapper mapper;

  GatewayService(GatewayMapper mapper) {
    this.mapper = mapper;
  }

  List<GatewayView> list() {
    return mapper.views(null);
  }

  @Transactional
  WithSecret create(String code, String name, String subsystemCode) {
    LogTarget.set("网关", code, null);
    Gateway g = new Gateway();
    g.code = code;
    g.name = name.strip();
    g.subsystemId = subsystem(subsystemCode);
    g.online = false;
    String secret = Tokens.random(24);
    g.secretHash = Tokens.sha256(secret);
    try {
      mapper.insert(g);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "code", "网关编号已存在");
    }
    return new WithSecret(mapper.views(g.id).getFirst(), secret);
  }

  /** 编号写在网关里，不能改。 */
  @Transactional
  GatewayView update(long id, String name, String subsystemCode) {
    Gateway g = require(id);
    g.name = name.strip();
    g.subsystemId = subsystem(subsystemCode);
    mapper.updateById(g);
    return mapper.views(id).getFirst();
  }

  @Transactional
  WithSecret resetSecret(long id) {
    Gateway g = require(id);
    String secret = Tokens.random(24);
    g.secretHash = Tokens.sha256(secret);
    mapper.updateById(g);
    return new WithSecret(mapper.views(id).getFirst(), secret);
  }

  @Transactional
  void delete(long id) {
    require(id);
    if (mapper.views(id).getFirst().pointCount() > 0) {
      throw new BizException(ErrorCode.WRONG_STATUS, "还有测点在用这个网关，先改到别的网关再删");
    }
    mapper.deleteById(id);
  }

  /** 网关登录消息服务时核对密钥。 */
  boolean secretMatches(String code, String secret) {
    Gateway g = code == null || secret == null ? null : mapper.byCode(code);
    return g != null && MessageDigest.isEqual(g.secretHash.getBytes(StandardCharsets.UTF_8),
        Tokens.sha256(secret).getBytes(StandardCharsets.UTF_8));
  }

  private Gateway require(long id) {
    Gateway g = mapper.selectById(id);
    if (g == null) throw BizException.notFound();
    LogTarget.set("网关", g.code, null);
    return g;
  }

  private long subsystem(String code) {
    Long id = mapper.subsystemId(code);
    if (id == null) throw BizException.field("subsystemCode", "没有这个子系统");
    return id;
  }
}
