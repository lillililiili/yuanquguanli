package com.hengyuan.park.m04event;

import com.hengyuan.park.common.json.TextEnum;

/** M04 的分类和状态。中文见 CONTEXT.md 第 3 节、docs/02 第 3.3 节。 */
final class Enums {
  private Enums() {}

  enum Status implements TextEnum {
    PENDING_ANALYSIS("待研判"), PENDING_NOTIFY("待通知"), PENDING_DISPATCH("待派单"), PENDING_ACCEPT("待接单"),
    EN_ROUTE("前往现场"), HANDLING("处置中"), PENDING_REVIEW("待复核"), PENDING_ARCHIVE("待归档"), ARCHIVED("已归档");

    private final String text;

    Status(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Category implements TextEnum {
    SECURITY("安防"), FIRE("消防"), ENERGY("能源"), DEVICE("设备"), ENVIRONMENT("环境"), ACCESS("通行");

    private final String text;

    Category(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 从重到轻排。 */
  enum Level implements TextEnum {
    URGENT("紧急"), IMPORTANT("重要"), NORMAL("一般");

    private final String text;

    Level(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Source implements TextEnum {
    RULE("规则触发"), SUBSYSTEM("子系统上报"), MODEL("模型识别"), MANUAL("人工登记");

    private final String text;

    Source(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }

    /** 从报告警的模块看出来源。 */
    static Source of(String reporter) {
      return switch (reporter) {
        case "M04", "M06", "M07" -> RULE;
        case "M08", "M10" -> MODEL;
        default -> SUBSYSTEM;
      };
    }
  }

  enum CloseType implements TextEnum {
    HANDLED("正常处置"), FALSE_ALARM("误报");

    private final String text;

    CloseType(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Risk implements TextEnum {
    HIGH("高"), MEDIUM("中"), LOW("低");

    private final String text;

    Risk(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum AnalysisSource implements TextEnum {
    MANUAL("人工"), MODEL("模型");

    private final String text;

    AnalysisSource(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum LinkageStatus implements TextEnum {
    PENDING("执行中"), SUCCEEDED("成功"), FAILED("失败"), NOT_CONNECTED("未接入");

    private final String text;

    LinkageStatus(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  enum Channel implements TextEnum {
    IN_APP("站内"), SMS("短信");

    private final String text;

    Channel(String text) {
      this.text = text;
    }

    @Override
    public String text() {
      return text;
    }
  }

  /** 事件页上的按钮。 */
  enum Action {
    ANALYZE, NOTIFY, DISPATCH, REVIEW, ARCHIVE, FALSE_ALARM
  }

  enum Operator {
    GT("高于"), GE("达到"), LT("低于"), LE("降到"), EQ("等于");

    final String text;

    Operator(String text) {
      this.text = text;
    }

    boolean hit(java.math.BigDecimal value, java.math.BigDecimal threshold) {
      int c = value.compareTo(threshold);
      return switch (this) {
        case GT -> c > 0;
        case GE -> c >= 0;
        case LT -> c < 0;
        case LE -> c <= 0;
        case EQ -> c == 0;
      };
    }
  }
}
