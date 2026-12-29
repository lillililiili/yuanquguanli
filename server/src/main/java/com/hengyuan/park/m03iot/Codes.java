package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.json.TextEnum;
import java.math.BigDecimal;
import java.util.List;
import java.util.Map;

/** M03 的状态和指令。 */
final class Codes {
  private Codes() {}

  enum DisplayStatus implements TextEnum {
    ONLINE("在线"), OFFLINE("离线"), ALARM("告警"), REPAIRING("维修中"), UNKNOWN("未知");

    private final String text;

    DisplayStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Quality implements TextEnum {
    GOOD("正常"), FILLED("补算"), SPIKE_FIXED("尖峰已替换"), MISSING("缺测");

    private final String text;

    Quality(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum CommandStatus implements TextEnum {
    PENDING("待下发"), SENT("已下发"), SUCCEEDED("执行成功"), FAILED("执行失败"), TIMEOUT("超时未回");

    private final String text;

    CommandStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 指令要带的参数。choices 为空是数字，有范围；不为空只能选其中一个。 */
  private record Param(String name, String label, String unit, double min, double max, Map<String, String> choices) {}

  private static Param number(String name, String label, String unit, double min, double max) {
    return new Param(name, label, unit, min, max, null);
  }

  /** 平台能下的指令，以及哪类设备能收。供配电开关不在里面。 */
  enum CommandType implements TextEnum {
    POWER_ON("开启", List.of("AC", "LIGHT", "FAN", "AHU", "PUMP"), null),
    POWER_OFF("关闭", List.of("AC", "LIGHT", "FAN", "AHU", "PUMP"), null),
    SET_TEMP("设定温度", List.of("AC"), number("tempC", "温度", "℃", 16, 30)),
    SET_MODE("切换模式", List.of("AC"), new Param("mode", "模式", "", 0, 0, Map.of("COOL", "制冷", "HEAT", "制热", "FAN", "送风"))),
    SET_FAN("调风速", List.of("AC"), new Param("speed", "风速", "", 0, 0, Map.of("LOW", "低速", "MID", "中速", "HIGH", "高速"))),
    SET_BRIGHTNESS("调亮度", List.of("LIGHT"), number("brightnessPct", "亮度", "%", 0, 100)),
    OPEN_DOOR("开门", List.of("DOOR"), null),
    /** 储能计划只有 M07 能下，参数由 M07 检查过。 */
    STORAGE_PLAN("储能计划", List.of("PCS"), null),
    STORAGE_PLAN_CANCEL("取消储能计划", List.of("PCS"), null);

    private final String text;
    final List<String> categories;
    private final Param param;

    CommandType(String text, List<String> categories, Param param) {
      this.text = text;
      this.categories = categories;
      this.param = param;
    }

    @Override
    public String text() {
      return text;
    }

    boolean isPlan() {
      return this == STORAGE_PLAN || this == STORAGE_PLAN_CANCEL;
    }

    static CommandType find(String code) {
      for (CommandType t : values()) if (t.name().equals(code)) return t;
      return null;
    }

    /** 参数有问题返回中文提示，没问题返回 null。多带的参数也算错。 */
    String check(Map<String, Object> params) {
      if (isPlan()) return null;
      Map<String, Object> p = params == null ? Map.of() : params;
      if (param == null) return p.isEmpty() ? null : text + "不用带参数";
      Object v = p.get(param.name);
      if (v == null || p.size() != 1) return "请填" + param.label;
      if (param.choices != null) return param.choices.containsKey(v) ? null : "没有这种" + param.label;
      if (!(v instanceof Number n)) return param.label + "要填数字";
      double d = new BigDecimal(n.toString()).doubleValue();
      return d >= param.min && d <= param.max ? null
          : param.label + "要在 " + show(param.min) + " 到 " + show(param.max) + param.unit + " 之间";
    }

    /** 给人看的说法，例“设定温度 24℃”。 */
    String describe(Map<String, Object> params) {
      if (param == null || params == null || params.get(param.name) == null) return text;
      Object v = params.get(param.name);
      return text + " " + (param.choices == null ? v + param.unit : param.choices.getOrDefault(String.valueOf(v), "—"));
    }

    private static String show(double d) {
      return BigDecimal.valueOf(d).stripTrailingZeros().toPlainString();
    }
  }
}
