package com.hengyuan.park.common.contract;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.json.TextEnum;
import jakarta.validation.Validator;
import java.math.BigDecimal;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

/**
 * “基础资料” Excel 里的一张工作表。哪个模块的表就由哪个模块实现，只写自己的表；读文件、查格式、开事务由 M01 做。
 * 一行是“列名 → 写法”，没填的列不在里面；rows() 可以多放 id 这类列，不会写进文件，保存和停用时能取到。分类用代码（OFFICE），进出 Excel 时由 M01 换成中文。
 */
public interface BaseDataSheet {
  /** 每张表最后一列都有，M01 自动加。 */
  String STOPPED = "停用";

  String name();

  /** 第几个写库，小的在前。停用反过来，从后往前。 */
  int order();

  List<Column> columns();

  /** 库里现有的，按编号排。 */
  List<Map<String, String>> rows();

  /** 开始写这张表之前做的事，例如先把新摄像机登记上。 */
  default void prepare() {}

  /** 统一写法，例如车牌改大写。在查格式之前调。 */
  default void tidy(Map<String, String> row) {}

  /** 写一批新增和修改。要成组写或要排先后的表才重写它。 */
  default void saveAll(List<Change> changes, Batch batch) {
    for (Change c : changes) batch.run(List.of(c), () -> save(c.row(), c.old()));
  }

  /** old 为 null 是新增。填错了抛 BizException.field(列名, 怎么改)。 */
  default void save(Map<String, String> row, Map<String, String> old) {}

  default void stopAll(List<Change> changes, Batch batch) {
    for (Change c : changes) batch.run(List.of(c), () -> stop(c.old()));
  }

  /** 借用别的服务时，它报错用的是接口字段名，在这里换成列名。 */
  default String columnOf(String field) {
    return field;
  }

  /** 还被占着就抛 BizException，写明被谁占着。 */
  void stop(Map<String, String> row);

  /** 全部写完、停完以后做的事，例如重算楼栋的层数。 */
  default void finish() {}

  record Change(int line, Map<String, String> row, Map<String, String> old) {}

  interface Batch {
    /** 只检查，最后会全部撤回。费时间又不影响检查结果的事可以跳过。 */
    boolean dryRun();

    /** 写这几行。出错只撤回这一步，错误记到行上，接着查后面的。 */
    boolean run(List<Change> rows, Runnable write);
  }

  /** 几行一起写时，说明错在哪一行。 */
  class RowError extends RuntimeException {
    public final transient Change at;
    public final String column;

    public RowError(Change at, String column, String message) {
      super(message);
      this.at = at;
      this.column = column;
    }
  }

  enum Kind { TEXT, INT, DECIMAL, CHOICE, YES }

  /**
   * @param max 文字最多几个字；数字是最大值
   * @param options 分类用，代码 → 中文
   * @param fallback 没填时当成什么
   * @param personal 个人信息，有导出权限才写进下载的文件
   * @param onlyNew 只在新增时用，不导出，也不拿来判断改没改
   */
  record Column(String name, Kind kind, boolean key, boolean must, BigDecimal min, BigDecimal max, int scale,
      Map<String, String> options, String fallback, boolean personal, boolean onlyNew, String note) {
    public static Column text(String name, int max) {
      return new Column(name, Kind.TEXT, false, false, null, BigDecimal.valueOf(max), 0, Map.of(), null, false, false, null);
    }

    public static Column integer(String name, long min, long max) {
      return new Column(name, Kind.INT, false, false, BigDecimal.valueOf(min), BigDecimal.valueOf(max), 0, Map.of(), null, false, false, null);
    }

    public static Column decimal(String name, String min, String max, int scale) {
      return new Column(name, Kind.DECIMAL, false, false, new BigDecimal(min), new BigDecimal(max), scale, Map.of(), null, false, false, null);
    }

    public static Column choice(String name, Map<String, String> options) {
      return new Column(name, Kind.CHOICE, false, false, null, null, 0, options, null, false, false, null);
    }

    public static <E extends Enum<E> & TextEnum> Column choice(String name, Class<E> type) {
      Map<String, String> options = Arrays.stream(type.getEnumConstants())
          .collect(Collectors.toMap(Enum::name, TextEnum::text, (a, b) -> a, LinkedHashMap::new));
      return choice(name, options);
    }

    public static Column yes(String name) {
      return new Column(name, Kind.YES, false, false, null, null, 0, Map.of(), "否", false, false, null);
    }

    /** 靠它认是哪一条，必填。几列一起认就都标。 */
    public Column asKey() {
      return new Column(name, kind, true, true, min, max, scale, options, fallback, personal, onlyNew, note);
    }

    public Column required() {
      return new Column(name, kind, key, true, min, max, scale, options, fallback, personal, onlyNew, note);
    }

    public Column orElse(String value) {
      return new Column(name, kind, key, must, min, max, scale, options, value, personal, onlyNew, note);
    }

    public Column hide() {
      return new Column(name, kind, key, must, min, max, scale, options, fallback, true, onlyNew, note);
    }

    public Column whenNew() {
      return new Column(name, kind, key, must, min, max, scale, options, fallback, personal, true, note);
    }

    public Column hint(String text) {
      return new Column(name, kind, key, must, min, max, scale, options, fallback, personal, onlyNew, text);
    }
  }

  static BigDecimal number(String v) {
    return v == null ? null : new BigDecimal(v);
  }

  /** 用接口请求上写的校验再查一遍，和页面上一条条建时一样严。 */
  static void check(Validator validator, Object request) {
    validator.validate(request).stream().findFirst().ifPresent(v -> {
      throw BizException.field(v.getPropertyPath().toString(), v.getMessage());
    });
  }

  static BizException noDevice(String column, String code) {
    return BizException.field(column, "设备台账里没有“" + code + "”");
  }
}
