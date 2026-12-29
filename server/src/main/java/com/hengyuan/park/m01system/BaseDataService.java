package com.hengyuan.park.m01system;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.BaseDataSheet;
import com.hengyuan.park.common.contract.BaseDataSheet.Batch;
import com.hengyuan.park.common.contract.BaseDataSheet.Change;
import com.hengyuan.park.common.contract.BaseDataSheet.Column;
import com.hengyuan.park.common.contract.BaseDataSheet.Kind;
import com.hengyuan.park.common.contract.BaseDataSheet.RowError;
import com.hengyuan.park.common.export.ExcelExporter;
import com.hengyuan.park.common.export.ExcelReader;
import com.hengyuan.park.common.export.ExcelReader.Line;
import com.hengyuan.park.common.export.ExcelReader.Table;
import com.hengyuan.park.common.log.LogTarget;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** 基础资料总控：读 Excel、查格式、排先后、开事务、收集错误。写库由各模块的 BaseDataSheet 做。 */
@Service
class BaseDataService {
  static final int MAX_ROWS = 20_000;
  private static final int MAX_ERRORS = 200;
  private static final String HELP = "怎么填";
  private static final Logger log = LoggerFactory.getLogger(BaseDataService.class);

  record SheetCount(String name, int count) {}

  record SheetResult(String name, int added, int changed, int stopped, int unchanged) {}

  record Problem(String sheet, int row, String field, String message) {}

  /** errorCount 是全部错误数，errors 最多列 200 条。 */
  record Report(List<SheetResult> sheets, int errorCount, List<Problem> errors) {}

  @Mapper
  interface BaseDataLock {
    /** 两个人同时导入时排队。 */
    @Select("SELECT pg_advisory_xact_lock(hashtext('base_data'))::text")
    String lock();
  }

  private final List<BaseDataSheet> sheets;
  private final BaseDataLock lock;
  private final TransactionTemplate tx;
  private final TransactionTemplate step;

  BaseDataService(List<BaseDataSheet> sheets, BaseDataLock lock, PlatformTransactionManager manager) {
    this.sheets = sheets.stream().sorted(Comparator.comparingInt(BaseDataSheet::order)).toList();
    this.lock = lock;
    this.tx = new TransactionTemplate(manager);
    this.step = new TransactionTemplate(manager);
    this.step.setPropagationBehavior(TransactionDefinition.PROPAGATION_NESTED);
  }

  List<SheetCount> counts() {
    return sheets.stream()
        .map(s -> new SheetCount(s.name(), (int) s.rows().stream().filter(r -> !stopped(r)).count())).toList();
  }

  private static boolean stopped(Map<String, String> row) {
    return row != null && "是".equals(row.get(BaseDataSheet.STOPPED));
  }

  // ———— 下载 ————

  void export(HttpServletResponse res) throws IOException {
    boolean personal = Auth.user().can(Permission.DATA_EXPORT);
    LogTarget.set("文件", "基础资料.xlsx", personal ? "含电话" : null);
    Map<BaseDataSheet, List<Map<String, String>>> data = new LinkedHashMap<>();
    for (BaseDataSheet s : sheets) data.put(s, s.rows());
    ExcelExporter.header(res, "基础资料");
    try (Workbook book = new Workbook(res.getOutputStream(), "Park", "1.0")) {
      help(book.newWorksheet(HELP));
      data.forEach((s, rows) -> {
        Worksheet w = book.newWorksheet(s.name());
        w.freezePane(0, 1);
        List<Column> columns = columns(s).stream().filter(c -> personal || !c.personal()).toList();
        for (int c = 0; c < columns.size(); c++) {
          w.width(c, Math.max(12, columns.get(c).name().length() * 2 + 4));
          w.value(0, c, columns.get(c).name());
          w.style(0, c).bold().set();
        }
        for (int r = 0; r < rows.size(); r++) {
          for (int c = 0; c < columns.size(); c++) {
            Column col = columns.get(c);
            String v = canonical(col, rows.get(r).get(col.name()));
            if (v == null) continue;
            if (col.kind() == Kind.INT || col.kind() == Kind.DECIMAL) w.value(r + 1, c, new BigDecimal(v));
            else w.value(r + 1, c, col.kind() == Kind.CHOICE ? col.options().getOrDefault(v, v) : v);
          }
        }
      });
    }
  }

  private void help(Worksheet w) {
    List<String> notes = List.of(
        "先填“楼栋”“楼层”“房间”导入，再到“设备运维 → 设备台账”导入设备，到“接入网关”加网关，到“系统管理 → 部门”加部门，最后填其余的表。",
        "按编号认：已经有的就改，没有的就加，这里没写的不动。整张表不用可以删掉。",
        "不用了的，在“停用”写 是。改完可以先检查，没有错再导入。");
    for (int i = 0; i < notes.size(); i++) w.value(i, 0, notes.get(i));
    int r = notes.size() + 1;
    List<String> head = List.of("工作表", "列", "必填", "怎么填");
    int[] widths = {16, 22, 8, 90};
    for (int c = 0; c < head.size(); c++) {
      w.width(c, widths[c]);
      w.value(r, c, head.get(c));
      w.style(r, c).bold().set();
    }
    for (BaseDataSheet s : sheets) {
      for (Column c : columns(s)) {
        r++;
        w.value(r, 0, s.name());
        w.value(r, 1, c.name());
        w.value(r, 2, c.must() ? "是" : "");
        w.value(r, 3, howTo(c));
      }
    }
  }

  private static String howTo(Column c) {
    String s = switch (c.kind()) {
      case TEXT -> "最多 " + c.max() + " 个字";
      case INT -> c.min().toPlainString() + " 到 " + c.max().toPlainString() + " 的整数";
      case DECIMAL -> "数字，最多 " + c.scale() + " 位小数";
      case CHOICE -> String.join("、", c.options().values());
      case YES -> "是 或 否";
    };
    if (c.fallback() != null && c.kind() != Kind.YES) s += "；不填当 " + c.fallback();
    return c.note() == null ? s : c.note() + "；" + s;
  }

  private static List<Column> columns(BaseDataSheet s) {
    List<Column> all = new ArrayList<>(s.columns());
    all.add(Column.yes(BaseDataSheet.STOPPED).orElse(null));
    return all;
  }

  // ———— 导入 ————

  /** 检查和导入走同一段：真写一遍，只检查或者有错就全部撤回。这样后面的表能用前面表里刚加的。 */
  Report run(MultipartFile file, boolean dryRun) {
    LogTarget.set("文件", file.getOriginalFilename(), dryRun ? "只检查" : null);
    Map<String, Table> tables = new LinkedHashMap<>();
    Set<String> names = sheets.stream().map(BaseDataSheet::name).collect(Collectors.toSet());
    List<Problem> problems = new ArrayList<>();
    for (Table t : ExcelReader.read(file, MAX_ROWS, Set.of())) {
      if (t.name().equals(HELP) || t.head().isEmpty() && t.lines().isEmpty()) continue;
      if (names.contains(t.name())) tables.put(t.name(), t);
      else problems.add(new Problem(t.name(), 1, "工作表", "不认识这张表，表名要和下载的文件一样"));
    }
    if (tables.isEmpty() && problems.isEmpty()) throw BizException.field("file", "文件里没有要导入的表，请用下载的文件填");

    Report report = tx.execute(status -> {
      lock.lock();
      List<Loader> loaders = sheets.stream().filter(s -> tables.containsKey(s.name()))
          .map(s -> new Loader(s, tables.get(s.name()), problems, dryRun)).toList();
      loaders.forEach(Loader::save);
      loaders.reversed().forEach(Loader::stop);
      if (problems.isEmpty()) loaders.forEach(l -> l.sheet.finish());
      if (dryRun || !problems.isEmpty()) status.setRollbackOnly();
      return new Report(loaders.stream().map(Loader::result).toList(), problems.size(),
          problems.stream().limit(MAX_ERRORS).toList());
    });
    LogTarget.set("文件", file.getOriginalFilename(), (dryRun ? "只检查；" : "") + (report.errorCount() > 0
        ? report.errorCount() + " 处错，没有导入" : summary(report.sheets())));
    return report;
  }

  private static String summary(List<SheetResult> all) {
    String s = all.stream().filter(r -> r.added() + r.changed() + r.stopped() > 0).map(r -> r.name()
        + (r.added() > 0 ? " 新增 " + r.added() : "") + (r.changed() > 0 ? " 修改 " + r.changed() : "")
        + (r.stopped() > 0 ? " 停用 " + r.stopped() : "")).collect(Collectors.joining("；"));
    return s.isEmpty() ? "没有变化" : s;
  }

  /** 一张工作表的导入。 */
  private class Loader implements Batch {
    final BaseDataSheet sheet;
    private final Table table;
    private final List<Problem> problems;
    private final boolean dryRun;
    private final List<Column> columns;
    private final List<Change> toStop = new ArrayList<>();
    private int added;
    private int changed;
    private int unchanged;

    Loader(BaseDataSheet sheet, Table table, List<Problem> problems, boolean dryRun) {
      this.sheet = sheet;
      this.table = table;
      this.problems = problems;
      this.dryRun = dryRun;
      this.columns = columns(sheet);
    }

    SheetResult result() {
      return new SheetResult(sheet.name(), added, changed, toStop.size(), unchanged);
    }

    void save() {
      if (!headOk() || table.lines().isEmpty()) return;
      sheet.prepare();
      Map<List<String>, Map<String, String>> existing = new HashMap<>();
      for (Map<String, String> r : sheet.rows()) {
        Map<String, String> row = new HashMap<>(r);
        for (Column c : columns) row.computeIfPresent(c.name(), (k, v) -> canonical(c, v));
        existing.put(keyOf(row), row);
      }
      Map<List<String>, Integer> seen = new HashMap<>();
      List<Change> changes = new ArrayList<>();
      for (Line line : table.lines()) {
        Change c = parse(line, existing, seen);
        if (c != null) changes.add(c);
      }
      added = (int) changes.stream().filter(c -> c.old() == null).count();
      changed = changes.size() - added;
      sheet.saveAll(changes, this);
    }

    void stop() {
      sheet.stopAll(toStop, this);
    }

    /** 列名写错会悄悄丢数据，所以不认识的列也报错。 */
    private boolean headOk() {
      int before = problems.size();
      Set<String> known = columns.stream().map(Column::name).collect(Collectors.toSet());
      for (String h : table.head()) if (!known.contains(h)) add(1, h, "没有这一列");
      for (Column c : columns) if (c.must() && !table.head().contains(c.name())) add(1, c.name(), "缺少这一列");
      return problems.size() == before;
    }

    private List<String> keyOf(Map<String, String> row) {
      return columns.stream().filter(Column::key).map(c -> row.getOrDefault(c.name(), "")).toList();
    }

    /** 查一行的格式。没变化、停用、有错的都返回 null。 */
    private Change parse(Line line, Map<List<String>, Map<String, String>> existing, Map<List<String>, Integer> seen) {
      Map<String, String> cells = new HashMap<>(line.cells());
      sheet.tidy(cells);
      Map<String, String> row = new HashMap<>();
      Map<String, String> wrong = new LinkedHashMap<>();
      for (Column c : columns) {
        String v = cells.get(c.name());
        if (v == null && c.key()) wrong.put(c.name(), "没填");
        if (v == null) continue;
        try {
          row.put(c.name(), toValue(c, v));
        } catch (IllegalArgumentException e) {
          wrong.put(c.name(), e.getMessage());
        }
      }
      if (columns.stream().anyMatch(c -> c.key() && wrong.containsKey(c.name()))) {
        wrong.forEach((k, v) -> add(line.row(), k, v));
        return null;
      }
      Integer first = seen.putIfAbsent(keyOf(row), line.row());
      if (first != null) {
        add(line.row(), columns.getFirst().name(), "和第 " + first + " 行重复");
        return null;
      }
      Map<String, String> old = existing.get(keyOf(row));
      if (stopped(row)) {
        if (old == null || stopped(old)) unchanged++;
        else toStop.add(new Change(line.row(), row, old));
        return null;
      }
      for (Column c : columns) {
        if (row.containsKey(c.name()) || wrong.containsKey(c.name())) continue;
        // 整列都没有就保持原样；有这一列但空着，是要清掉
        String v = old != null && !table.head().contains(c.name()) ? old.get(c.name()) : c.fallback();
        if (v != null) row.put(c.name(), v);
      }
      if (!row.containsKey(BaseDataSheet.STOPPED) && stopped(old)) row.put(BaseDataSheet.STOPPED, "是");
      if (wrong.isEmpty() && old != null && same(row, old)) {
        unchanged++;
        return null;
      }
      for (Column c : columns) {
        if (c.must() && row.get(c.name()) == null && !wrong.containsKey(c.name())) wrong.put(c.name(), "没填");
      }
      wrong.forEach((k, v) -> add(line.row(), k, v));
      return wrong.isEmpty() ? new Change(line.row(), row, old) : null;
    }

    private boolean same(Map<String, String> a, Map<String, String> b) {
      return stopped(a) == stopped(b) && columns.stream()
          .filter(c -> !c.onlyNew() && !c.name().equals(BaseDataSheet.STOPPED))
          .allMatch(c -> Objects.equals(a.get(c.name()), b.get(c.name())));
    }

    @Override
    public boolean dryRun() {
      return dryRun;
    }

    @Override
    public boolean run(List<Change> rows, Runnable write) {
      int line = rows.getFirst().line();
      try {
        step.executeWithoutResult(s -> write.run());
        return true;
      } catch (RowError e) {
        add(e.at.line(), e.column, e.getMessage());
      } catch (BizException e) {
        Map.Entry<String, String> f = field(e);
        add(line, f == null ? columns.getFirst().name() : sheet.columnOf(f.getKey()), f == null ? e.getMessage() : f.getValue());
      } catch (DuplicateKeyException e) {
        add(line, columns.getFirst().name(), "和已有的重复");
      } catch (DataAccessException e) {
        log.warn("基础资料“{}”第 {} 行写不进去", sheet.name(), line, e);
        add(line, columns.getFirst().name(), "这一行写不进去，请检查内容");
      }
      return false;
    }

    @SuppressWarnings("unchecked")
    private static Map.Entry<String, String> field(BizException e) {
      if (!(e.data() instanceof Map<?, ?> d) || !(d.get("fieldErrors") instanceof Map<?, ?> f) || f.isEmpty()) return null;
      return ((Map<String, String>) f).entrySet().iterator().next();
    }

    private void add(int row, String field, String message) {
      problems.add(new Problem(sheet.name(), row, field, message));
    }
  }

  /** 把填的内容变成统一写法。不对就抛 IllegalArgumentException，写明怎么改。 */
  private static String toValue(Column c, String v) {
    switch (c.kind()) {
      case YES -> {
        if (!v.equals("是") && !v.equals("否")) throw new IllegalArgumentException("请写是或否");
        return v;
      }
      case CHOICE -> {
        return c.options().entrySet().stream().filter(o -> o.getValue().equals(v)).map(Map.Entry::getKey).findFirst()
            .orElseThrow(() -> new IllegalArgumentException("没有“" + v + "”，可以填：" + String.join("、", c.options().values())));
      }
      case TEXT -> {
        if (v.length() > c.max().intValue()) throw new IllegalArgumentException("最多 " + c.max() + " 个字");
        return v;
      }
      default -> {
        BigDecimal n;
        try {
          n = new BigDecimal(v);
        } catch (NumberFormatException e) {
          throw new IllegalArgumentException("请填数字");
        }
        if (n.compareTo(c.min()) < 0 || n.compareTo(c.max()) > 0) {
          throw new IllegalArgumentException("要在 " + c.min().toPlainString() + " 到 " + c.max().toPlainString() + " 之间");
        }
        if (n.stripTrailingZeros().scale() > c.scale()) {
          throw new IllegalArgumentException(c.scale() == 0 ? "请填整数" : "最多 " + c.scale() + " 位小数");
        }
        return plain(n);
      }
    }
  }

  /** 库里取出来的，只统一数字写法。 */
  private static String canonical(Column c, String v) {
    if (v == null || v.isEmpty()) return null;
    return c.kind() == Kind.INT || c.kind() == Kind.DECIMAL ? plain(new BigDecimal(v)) : v;
  }

  private static String plain(BigDecimal n) {
    return n.signum() == 0 ? "0" : n.stripTrailingZeros().toPlainString();
  }
}
