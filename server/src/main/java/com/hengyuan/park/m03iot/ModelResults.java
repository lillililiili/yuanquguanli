package com.hengyuan.park.m03iot;

import static com.hengyuan.park.m03iot.ThirdPartyRecords.must;
import static com.hengyuan.park.m03iot.ThirdPartyRecords.oneOf;
import static com.hengyuan.park.m03iot.ThirdPartyRecords.text;
import static com.hengyuan.park.m03iot.ThirdPartyRecords.time;
import static com.hengyuan.park.m03iot.ThirdPartyRecords.zoned;

import com.hengyuan.park.common.contract.DeviceDiagnosed;
import com.hengyuan.park.common.contract.ForecastReceived;
import com.hengyuan.park.common.contract.StrategySuggested;
import com.hengyuan.park.m03iot.Codes.CommandType;
import com.hengyuan.park.m03iot.IotMapper.Target;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 算法服务报来的预测、削峰方案和设备诊断。这里只检查，不存；存的事归 M02、M06、M09。 */
@Service
class ModelResults {
  static final int MAX_POINTS = 1500;
  private static final int MAX_ACTIONS = 100;
  private static final BigDecimal MAX_VALUE = new BigDecimal(1_000_000);
  private static final BigDecimal FULL_SCORE = new BigDecimal(100);
  private final ThirdPartyRecords records;
  private final IotMapper mapper;
  private final JsonMapper json;

  ModelResults(ThirdPartyRecords records, IotMapper mapper, JsonMapper json) {
    this.records = records;
    this.mapper = mapper;
    this.json = json;
  }

  void forecasts(String gateway, JsonNode items) {
    records.each(gateway, "预测", "batchNo", items, i -> new ForecastReceived(gateway, must(i, "batchNo", 40),
        oneOf(i, "kind", Set.of("LOAD", "PEOPLE_LEAVE", "CAR_LEAVE")), must(i, "modelName", 80), time(i, "generatedAt"),
        points(i.path("points"))));
  }

  private static List<ForecastReceived.Point> points(JsonNode list) {
    if (list.isEmpty() || list.size() > MAX_POINTS) throw new IllegalArgumentException("points 要有 1 到 " + MAX_POINTS + " 个");
    List<ForecastReceived.Point> points = new ArrayList<>();
    Set<Instant> times = new HashSet<>();
    for (JsonNode p : list) {
      OffsetDateTime at = zoned(p, "time");
      if (!times.add(at.toInstant())) throw new IllegalArgumentException("points 里有重复的时间：" + at);
      BigDecimal value = number(p, "value");
      if (value == null) throw new IllegalArgumentException("缺少 value");
      points.add(new ForecastReceived.Point(at, value));
    }
    return points;
  }

  void strategies(String gateway, JsonNode items) {
    records.each(gateway, "削峰方案", "strategyNo", items, i -> {
      OffsetDateTime start = zoned(i, "startAt");
      OffsetDateTime end = zoned(i, "endAt");
      if (!end.isAfter(start)) throw new IllegalArgumentException("endAt 要晚于 startAt");
      if (!end.isAfter(OffsetDateTime.now())) throw new IllegalArgumentException("方案的时间已经过了");
      return new StrategySuggested(gateway, must(i, "strategyNo", 40), must(i, "modelName", 80), must(i, "title", 120),
          start, end, number(i, "forecastPeakKw"), number(i, "expectedCutKw"), actions(i.path("actions")));
    });
  }

  private List<StrategySuggested.Action> actions(JsonNode list) {
    if (list.isEmpty() || list.size() > MAX_ACTIONS) throw new IllegalArgumentException("actions 要有 1 到 " + MAX_ACTIONS + " 条");
    List<StrategySuggested.Action> actions = new ArrayList<>();
    Set<String> seen = new HashSet<>();
    for (JsonNode a : list) {
      String point = must(a, "pointCode", 40);
      if (!seen.add(point)) throw new IllegalArgumentException("设备 " + point + " 出现了两次");
      JsonNode given = a.path("params");
      if (!given.isObject() && !given.isNull() && !given.isMissingNode()) throw new IllegalArgumentException("params 格式不对");
      Map<String, Object> params = given.isObject() ? json.convertValue(given, new TypeReference<Map<String, Object>>() {}) : Map.of();
      String command = must(a, "command", 32);
      Target d = mapper.targetByPoint(point);
      String wrong = problem(d, CommandType.find(command), params);
      if (wrong != null) throw new IllegalArgumentException("设备 " + point + "：" + wrong);
      actions.add(new StrategySuggested.Action(d.id(), d.name(), command, params, must(a, "action"), number(a, "cutKw")));
    }
    return actions;
  }

  /** 网关在不在线这里不管，采纳下发时再看。 */
  private static String problem(Target d, CommandType type, Map<String, Object> params) {
    if (d == null) return "没找到";
    if (d.subsystemCode().equals("POWER")) return "供配电设备只能看，不能远程操作";
    if (type == null) return "没有这种指令";
    if (!type.categories.contains(d.category())) return "不支持“" + type.text() + "”";
    if (!d.controllable()) return "没有开通远程控制";
    return type.check(params);
  }

  void diagnoses(String gateway, JsonNode items) {
    records.each(gateway, "设备诊断", "pointCode", items, i -> {
      Target d = mapper.targetByPoint(must(i, "pointCode", 40));
      if (d == null) throw new IllegalArgumentException("设备没找到");
      BigDecimal score = number(i, "healthScore");
      if (score == null || score.compareTo(FULL_SCORE) > 0) throw new IllegalArgumentException("healthScore 要在 0 到 100 之间");
      return new DeviceDiagnosed(d.id(), score, text(i, "conclusion"), time(i, "diagnosedAt"));
    });
  }

  /** 没写返回 null。 */
  private static BigDecimal number(JsonNode i, String field) {
    JsonNode v = i.path(field);
    if (v.isNull() || v.isMissingNode()) return null;
    if (!v.isNumber()) throw new IllegalArgumentException(field + " 要写数字");
    BigDecimal n = v.decimalValue();
    if (n.signum() < 0) throw new IllegalArgumentException(field + " 不能是负数");
    if (n.compareTo(MAX_VALUE) > 0) throw new IllegalArgumentException(field + " 太大");
    return n;
  }
}
