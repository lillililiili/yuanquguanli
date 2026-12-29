package com.hengyuan.park.m10ai;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m10ai.Entities.*;
import com.hengyuan.park.m10ai.ModelClient.Answer;
import com.hengyuan.park.m10ai.ModelClient.ModelException;
import com.hengyuan.park.m10ai.ModelController.*;
import java.math.BigDecimal;
import java.net.URI;
import java.net.URISyntaxException;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.function.Function;
import java.util.stream.Collectors;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
class ModelService {
  private static final Map<String, String> SORTABLE = Map.of("createdAt", "created_at", "name", "name");
  private final ModelMapper models;
  private final EvaluationMapper evaluations;
  private final CallLogMapper calls;
  private final KeyVault vault;
  private final ModelClient client;

  ModelService(ModelMapper models, EvaluationMapper evaluations, CallLogMapper calls, KeyVault vault, ModelClient client) {
    this.models = models;
    this.evaluations = evaluations;
    this.calls = calls;
    this.vault = vault;
    this.client = client;
  }

  PageResult<ModelView> list(ModelKind kind, ModelStatus status, PageQuery q) {
    Page<AiModel> page = q.toPage(SORTABLE, "createdAt");
    models.selectPage(page, Wrappers.<AiModel>query().eq(kind != null, "kind", kind).eq(status != null, "status", status));
    return new PageResult<>(views(page.getRecords()), page.getTotal(), page.getCurrent(), page.getSize());
  }

  private List<ModelView> views(List<AiModel> list) {
    if (list.isEmpty()) return List.of();
    List<Long> ids = list.stream().map(m -> m.id).toList();
    Map<Long, Integer> today = calls.today(ids).stream().collect(Collectors.toMap(CallLogMapper.Count::id, CallLogMapper.Count::total));
    Map<Long, Evaluation> latest = evaluations.latest(ids).stream().collect(Collectors.toMap(e -> e.modelId, Function.identity()));
    return list.stream().map(m -> new ModelView(m.id, m.name, m.kind, m.provider, m.baseUrl, m.modelCode, m.version, m.needsKey,
        m.apiKeyEncrypted != null, m.status, m.lastTestedAt, m.lastTestError, today.getOrDefault(m.id, 0),
        view(latest.get(m.id)))).toList();
  }

  private static EvaluationView view(Evaluation e) {
    return e == null ? null : new EvaluationView(e.id, e.datasetName, e.sampleCount, e.metric,
        e.metricValue.stripTrailingZeros(), e.metric.percent, e.evaluatedAt);
  }

  private ModelView view(long id) {
    return views(List.of(models.selectById(id))).getFirst();
  }

  private AiModel lock(long id) {
    AiModel m = models.selectOne(Wrappers.<AiModel>query().eq("id", id).last("FOR UPDATE"));
    if (m == null) throw BizException.notFound();
    log(m, null);
    return m;
  }

  private static void log(AiModel m, String detail) {
    LogTarget.set("模型", m.name + " " + m.version, detail);
  }

  @Transactional
  ModelView save(Long id, SaveRequest q) {
    AiModel m = id == null ? new AiModel() : lock(id);
    ModelStatus before = m.status;
    String oldUrl = m.baseUrl;
    String oldCode = m.modelCode;
    boolean oldNeeds = Boolean.TRUE.equals(m.needsKey);
    ModelKind oldKind = m.kind;

    m.name = q.name().strip();
    m.version = q.version().strip();
    log(m, null);
    m.kind = q.kind();
    m.provider = blankToNull(q.provider());
    m.baseUrl = url(blankToNull(q.baseUrl()));
    m.modelCode = blankToNull(q.modelCode());
    if (m.kind == ModelKind.CHAT && m.baseUrl != null && m.modelCode == null) {
      throw BizException.field("modelCode", "对话模型要填模型标识");
    }
    m.needsKey = !Boolean.FALSE.equals(q.needsKey());
    boolean keyChanged = q.apiKey() != null;
    // 地址换到别的主机时要重新填密钥，免得把原来的密钥发给新地址
    if (!keyChanged && m.apiKeyEncrypted != null && !Objects.equals(origin(oldUrl), origin(m.baseUrl))) {
      m.apiKeyEncrypted = null;
      keyChanged = true;
    } else if (keyChanged) {
      m.apiKeyEncrypted = q.apiKey().isEmpty() ? null : vault.encrypt(q.apiKey());
    }
    if (!m.needsKey) m.apiKeyEncrypted = null;

    boolean changed = id == null || keyChanged || oldNeeds != m.needsKey || oldKind != m.kind
        || !Objects.equals(oldUrl, m.baseUrl) || !Objects.equals(oldCode, m.modelCode);
    if (changed) {
      m.status = m.baseUrl == null ? ModelStatus.UNCONFIGURED
          : m.needsKey && m.apiKeyEncrypted == null ? ModelStatus.NEED_KEY : ModelStatus.UNTESTED;
      m.lastTestedAt = null;
      m.lastTestError = null;
    }
    try {
      if (id == null) models.insert(m);
      else models.save(m);
    } catch (DuplicateKeyException e) {
      throw BizException.field(ErrorCode.DUPLICATE, "version", "这个模型的这个版本已经登记过");
    }
    log(m, before == ModelStatus.ENABLED && changed ? "连接信息改过，已停用，要重新测试" : null);
    return view(m.id);
  }

  private static String blankToNull(String s) {
    return s == null || s.isBlank() ? null : s.strip();
  }

  private static String url(String s) {
    if (s == null) return null;
    try {
      URI u = new URI(s);
      if (!("http".equals(u.getScheme()) || "https".equals(u.getScheme())) || u.getHost() == null) {
        throw BizException.field("baseUrl", "地址要以 http:// 或 https:// 开头");
      }
      if (u.getUserInfo() != null || u.getQuery() != null || u.getFragment() != null) {
        throw BizException.field("baseUrl", "地址里不能带账号、密钥或参数");
      }
      return s;
    } catch (URISyntaxException e) {
      throw BizException.field("baseUrl", "地址格式不对");
    }
  }

  private static String origin(String url) {
    if (url == null) return null;
    URI u = URI.create(url);
    return (u.getScheme() + "://" + u.getHost() + ":" + u.getPort()).toLowerCase();
  }

  @Transactional
  void delete(long id) {
    AiModel m = lock(id);
    if (m.status == ModelStatus.ENABLED) throw new BizException(ErrorCode.WRONG_STATUS, "先停用再删");
    models.deleteById(id);
  }

  /** 不开事务：要等对方响应，不能一直占着数据库连接。 */
  ModelView test(long id, CurrentUser by) {
    AiModel m = models.selectById(id);
    if (m == null) throw BizException.notFound();
    log(m, null);
    if (m.status == ModelStatus.UNCONFIGURED || m.status == ModelStatus.NEED_KEY) {
      throw new BizException(ErrorCode.WRONG_STATUS, m.status == ModelStatus.NEED_KEY ? "先填密钥再测试" : "先填服务地址再测试");
    }
    long start = System.nanoTime();
    Answer answer = null;
    String error = null;
    try {
      answer = client.test(m);
    } catch (ModelException e) {
      error = e.getMessage();
    }
    record(m, "TEST", by, start, answer, error);
    log(m, error == null ? "测试通过" : "测试失败：" + error);
    if (models.saveTest(id, m.updatedAt, error) == 0) throw new BizException(ErrorCode.VERSION_CONFLICT, "测试期间配置改过，请重新测试");
    return view(id);
  }

  /** 正在用的对话模型。没有就是没配置。 */
  Optional<AiModel> activeChat() {
    return Optional.ofNullable(models.selectOne(Wrappers.<AiModel>query().eq("kind", ModelKind.CHAT).eq("status", ModelStatus.ENABLED)));
  }

  AiModel requireChat() {
    return activeChat().orElseThrow(() -> new BizException(ErrorCode.WRONG_STATUS, "还没有配置模型"));
  }

  /** 返回这条调用记录的编号。 */
  long record(AiModel m, String scene, CurrentUser by, long startNanos, Answer answer, String error) {
    CallLog c = new CallLog();
    c.modelId = m.id;
    c.modelNameSnapshot = m.name;
    c.scene = scene;
    c.userId = by == null ? null : by.id();
    c.inputTokens = answer == null ? null : answer.inputTokens();
    c.outputTokens = answer == null ? null : answer.outputTokens();
    c.durationMs = (int) ((System.nanoTime() - startNanos) / 1_000_000);
    c.succeeded = error == null;
    c.error = error;
    calls.insert(c);
    return c.id;
  }

  @Transactional
  ModelView enable(long id) {
    AiModel m = lock(id);
    if (m.status == ModelStatus.ENABLED) return view(id);
    if (m.status != ModelStatus.TESTED) throw new BizException(ErrorCode.WRONG_STATUS, "先测试通过再启用");
    if (m.kind == ModelKind.CHAT) models.disableOtherChat(id);
    m.status = ModelStatus.ENABLED;
    try {
      models.save(m);
    } catch (DuplicateKeyException e) { // 两个人同时启用了两个对话模型
      throw new BizException(ErrorCode.VERSION_CONFLICT);
    }
    return view(id);
  }

  @Transactional
  ModelView disable(long id) {
    AiModel m = lock(id);
    if (m.status == ModelStatus.ENABLED) {
      m.status = ModelStatus.TESTED;
      models.save(m);
    }
    return view(id);
  }

  List<EvaluationView> evaluations(long id) {
    if (models.selectById(id) == null) throw BizException.notFound();
    return evaluations.selectList(Wrappers.<Evaluation>query().eq("model_id", id).orderByDesc("evaluated_at", "id").last("LIMIT 50"))
        .stream().map(ModelService::view).toList();
  }

  @Transactional
  EvaluationView evaluate(long id, EvaluationRequest q) {
    AiModel m = lock(id);
    if (q.metric().percent && q.value().compareTo(BigDecimal.valueOf(100)) > 0) throw BizException.field("value", "百分数不能超过 100");
    Evaluation e = new Evaluation();
    e.modelId = id;
    e.datasetName = q.datasetName().strip();
    e.sampleCount = q.sampleCount();
    e.metric = q.metric();
    e.metricValue = q.value();
    e.evaluatedAt = q.evaluatedAt();
    evaluations.insert(e);
    log(m, e.metric.text() + " " + q.value().stripTrailingZeros().toPlainString() + (e.metric.percent ? "%" : "") + "，样本 " + e.sampleCount);
    return view(e);
  }
}
