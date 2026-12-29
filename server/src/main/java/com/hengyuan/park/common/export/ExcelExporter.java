package com.hengyuan.park.common.export;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.json.TextEnum;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Function;
import java.util.function.IntFunction;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;

/** 导出 Excel。和列表用同一个查询，按页取完，行数和列表总数一致。 */
public final class ExcelExporter {
  public static final int MAX_ROWS = 50_000;
  private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

  public record Column<T>(String title, int width, Function<T, Object> value) {}

  private ExcelExporter() {}

  public static void header(HttpServletResponse res, String name) {
    res.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition",
        "attachment; filename*=UTF-8''" + URLEncoder.encode(name + ".xlsx", StandardCharsets.UTF_8).replace("+", "%20"));
  }

  /** @param pageLoader 给页码（从 1 开始），返回这一页 */
  public static <T> void write(HttpServletResponse res, String name, List<Column<T>> columns,
      IntFunction<PageResult<T>> pageLoader) throws IOException {
    List<T> rows = new ArrayList<>();
    PageResult<T> page = pageLoader.apply(1);
    if (page.total() > MAX_ROWS) {
      throw new BizException(ErrorCode.BAD_REQUEST, "超过 5 万条，请缩小查询范围再导出");
    }
    rows.addAll(page.items());
    for (int i = 2; rows.size() < page.total() && !page.items().isEmpty(); i++) {
      page = pageLoader.apply(i);
      rows.addAll(page.items());
    }

    header(res, name);
    try (Workbook book = new Workbook(res.getOutputStream(), "Park", "1.0")) {
      Worksheet sheet = book.newWorksheet(name);
      sheet.freezePane(0, 1);
      for (int c = 0; c < columns.size(); c++) {
        sheet.width(c, columns.get(c).width());
        sheet.value(0, c, columns.get(c).title());
        sheet.style(0, c).bold().set();
      }
      for (int r = 0; r < rows.size(); r++) {
        for (int c = 0; c < columns.size(); c++) {
          Object v = columns.get(c).value().apply(rows.get(r));
          if (v == null) continue; // 没有值就留空格子，不写 0，也不写 null
          if (v instanceof Number n) sheet.value(r + 1, c, n);
          else if (v instanceof TextEnum e) sheet.value(r + 1, c, e.text());
          else if (v instanceof OffsetDateTime t) sheet.value(r + 1, c, t.atZoneSameInstant(JsonConfig.BEIJING).format(TIME));
          else if (v instanceof Boolean b) sheet.value(r + 1, c, b ? "是" : "否");
          else sheet.value(r + 1, c, v.toString());
        }
      }
    }
  }
}
