package com.hengyuan.park.m10ai;

import com.baomidou.mybatisplus.annotation.TableName;
import com.baomidou.mybatisplus.core.mapper.BaseMapper;
import com.hengyuan.park.common.db.BaseEntity;
import com.hengyuan.park.common.db.SoftDeleteEntity;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.Collection;
import java.util.List;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.apache.ibatis.annotations.Update;

/** M10 的表和查询。 */
final class Entities {
  private Entities() {}

  @TableName("ai_models")
  static class AiModel extends SoftDeleteEntity {
    public String name;
    public ModelKind kind;
    public String provider;
    public String baseUrl;
    public String modelCode;
    public String version;
    public Boolean needsKey;
    public String apiKeyEncrypted;
    public ModelStatus status;
    public OffsetDateTime lastTestedAt;
    public String lastTestError;
  }

  @TableName("ai_model_evaluations")
  static class Evaluation extends BaseEntity {
    public Long modelId;
    public String datasetName;
    public Integer sampleCount;
    public Metric metric;
    public BigDecimal metricValue;
    public OffsetDateTime evaluatedAt;
  }

  @TableName("ai_call_logs")
  static class CallLog extends BaseEntity {
    public Long modelId;
    public String modelNameSnapshot;
    public String scene;
    public Long userId;
    public String bizType;
    public Long bizId;
    public Integer inputTokens;
    public Integer outputTokens;
    public Integer durationMs;
    public Boolean succeeded;
    public String error;
  }

  @TableName("chat_sessions")
  static class ChatSession extends SoftDeleteEntity {
    public Long userId;
    public String title;
  }

  @TableName("chat_messages")
  static class ChatMessage extends BaseEntity {
    public Long sessionId;
    public String role;
    public String content;
    public String sources;
    public Long callLogId;
  }

  @TableName("reports")
  static class Report extends BaseEntity {
    public ReportType type;
    public LocalDate reportDate;
    public Integer version;
    public String content;
    public OffsetDateTime dataUntil;
    public Long createdBy;
  }

  @Mapper
  interface ChatSessionMapper extends BaseMapper<ChatSession> {}

  @Mapper
  interface ChatMessageMapper extends BaseMapper<ChatMessage> {}

  @Mapper
  interface ReportMapper extends BaseMapper<Report> {
    /** 同一天的日报排队生成，版本号才不会撞。 */
    @Select("SELECT pg_advisory_xact_lock(hashtext('reports'))::text")
    String lock();

    @Select("SELECT coalesce(max(version), 0) + 1 FROM reports WHERE type = #{type} AND report_date = #{date}")
    int nextVersion(@Param("type") ReportType type, @Param("date") LocalDate date);
  }

  @Mapper
  interface ModelMapper extends BaseMapper<AiModel> {
    /** 可以存空的列也一起写，updateById 会跳过空值。 */
    @Update("""
        UPDATE ai_models SET name = #{m.name}, kind = #{m.kind}, provider = #{m.provider}, base_url = #{m.baseUrl},
          model_code = #{m.modelCode}, version = #{m.version}, needs_key = #{m.needsKey},
          api_key_encrypted = #{m.apiKeyEncrypted}, status = #{m.status}, last_tested_at = #{m.lastTestedAt},
          last_test_error = #{m.lastTestError}, updated_at = now()
        WHERE id = #{m.id} AND deleted_at IS NULL""")
    int save(@Param("m") AiModel m);

    /** 测试要等几秒，这期间配置改过的，结果就不算。 */
    @Update("""
        UPDATE ai_models SET last_tested_at = now(), last_test_error = #{error}, updated_at = now(),
          status = CASE WHEN CAST(#{error} AS text) IS NOT NULL THEN 'TEST_FAILED' WHEN status = 'ENABLED' THEN 'ENABLED' ELSE 'TESTED' END
        WHERE id = #{id} AND updated_at = #{seen} AND deleted_at IS NULL""")
    int saveTest(@Param("id") long id, @Param("seen") OffsetDateTime seen, @Param("error") String error);

    @Update("""
        UPDATE ai_models SET status = 'TESTED', updated_at = now()
        WHERE kind = 'CHAT' AND status = 'ENABLED' AND id <> #{keep} AND deleted_at IS NULL""")
    int disableOtherChat(@Param("keep") long keep);
  }

  @Mapper
  interface EvaluationMapper extends BaseMapper<Evaluation> {
    @Select("""
        <script>SELECT DISTINCT ON (model_id) * FROM ai_model_evaluations WHERE model_id IN
        <foreach collection="ids" item="i" open="(" separator="," close=")">#{i}</foreach>
        ORDER BY model_id, evaluated_at DESC, id DESC</script>""")
    List<Evaluation> latest(@Param("ids") Collection<Long> ids);
  }

  @Mapper
  interface CallLogMapper extends BaseMapper<CallLog> {
    record Count(Long id, Integer total) {}

    /** 今天（北京时间）业务调用了几次，测试连接不算。 */
    @Select("""
        <script>SELECT model_id AS id, count(*)::int AS total FROM ai_call_logs
        WHERE scene &lt;&gt; 'TEST' AND created_at &gt;= date_trunc('day', now(), 'Asia/Shanghai') AND model_id IN
        <foreach collection="ids" item="i" open="(" separator="," close=")">#{i}</foreach>
        GROUP BY model_id</script>""")
    List<Count> today(@Param("ids") Collection<Long> ids);
  }
}
