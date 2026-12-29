package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.AssetDirectory;
import com.hengyuan.park.common.contract.EventDirectory;
import com.hengyuan.park.common.contract.EventDirectory.OpenEvent;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m10ai.ChatController.AnalysisDraft;
import com.hengyuan.park.m10ai.Entities.AiModel;
import com.hengyuan.park.m10ai.ModelClient.Answer;
import com.hengyuan.park.m10ai.ModelClient.ModelException;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 让大模型给事件写研判草稿。只返回，不写事件表。 */
@Service
class AnalysisService {
  /** 比前端等的 20 秒短一点。 */
  private static final Duration LIMIT = Duration.ofSeconds(18);
  private static final Map<String, String> CATEGORY = Map.of("SECURITY", "安防", "FIRE", "消防", "ENERGY", "能源",
      "DEVICE", "设备", "ENVIRONMENT", "环境", "ACCESS", "通行");
  private static final Map<String, String> LEVEL = Map.of("URGENT", "紧急", "IMPORTANT", "重要", "NORMAL", "一般");
  private final EventDirectory events;
  private final AssetDirectory assets;
  private final ModelService models;
  private final ModelClient client;
  private final Prompts prompts;
  private final JsonMapper json;

  AnalysisService(EventDirectory events, AssetDirectory assets, ModelService models, ModelClient client, Prompts prompts, JsonMapper json) {
    this.events = events;
    this.assets = assets;
    this.models = models;
    this.client = client;
    this.prompts = prompts;
    this.json = json;
  }

  AnalysisDraft draft(long eventId, CurrentUser user) {
    OpenEvent e = events.open().stream().filter(x -> x.id() == eventId).findFirst().orElseThrow(BizException::notFound);
    LogTarget.set("事件", e.eventNo(), null);
    AiModel model = models.requireChat();
    Map<String, Object> about = new LinkedHashMap<>();
    about.put("标题", e.title());
    about.put("类别", CATEGORY.get(e.category()));
    about.put("等级", LEVEL.get(e.level()));
    about.put("发生时间", Prompts.time(e.occurredAt()));
    AssetDirectory.DeviceBrief d = e.deviceId() == null ? null : assets.device(e.deviceId());
    if (d != null) about.put("设备", d.name());
    AssetDirectory.Place p = e.buildingId() == null ? null : assets.place(e.buildingId(), e.floorId(), e.roomId());
    if (p != null) {
      about.put("位置", String.join(" ", java.util.stream.Stream.of(p.buildingName(), p.floorName(), p.roomName())
          .filter(java.util.Objects::nonNull).toList()));
    }

    long start = System.nanoTime();
    Answer a = null;
    String error = null;
    AnalysisDraft draft = null;
    try {
      a = client.chat(model, List.of(Map.of("role", "user", "content", prompts.analysis(about))), LIMIT);
      draft = parse(a.content(), model.name);
    } catch (ModelException x) {
      error = x.getMessage();
    }
    models.record(model, "ANALYSIS", user, start, a, error);
    if (error != null) throw new BizException(ErrorCode.UPSTREAM_DOWN, "模型没给出研判：" + error);
    return draft;
  }

  /** 有的模型会在 JSON 前后加字，取第一个 { 到最后一个 }。 */
  AnalysisDraft parse(String text, String modelName) throws ModelException {
    int from = text.indexOf("</think>") < 0 ? text.indexOf('{') : text.indexOf('{', text.indexOf("</think>"));
    int to = text.lastIndexOf('}');
    try {
      if (from < 0 || to < from) throw new ModelException("返回的格式不对，请重试");
      JsonNode n = json.readTree(text.substring(from, to + 1));
      String summary = n.path("summary").asString("").strip();
      List<String> causes = texts(n.path("causes"));
      if (summary.isEmpty() || causes.isEmpty()) throw new ModelException("返回的内容不完整，请重试");
      return new AnalysisDraft(RiskLevel.valueOf(n.path("riskLevel").asString("").strip()), summary, causes, texts(n.path("suggestions")), modelName);
    } catch (JacksonException | IllegalArgumentException e) {
      throw new ModelException("返回的格式不对，请重试");
    }
  }

  private static List<String> texts(JsonNode list) {
    List<String> out = new ArrayList<>();
    list.forEach(x -> {
      if (x.isString() && !x.asString().isBlank() && out.size() < 4) out.add(x.asString().strip());
    });
    return out;
  }
}
