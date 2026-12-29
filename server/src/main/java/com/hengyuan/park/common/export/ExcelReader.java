package com.hengyuan.park.common.export;

import com.hengyuan.park.common.api.BizException;
import java.io.InputStream;
import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Stream;
import org.dhatim.fastexcel.reader.Cell;
import org.dhatim.fastexcel.reader.CellType;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.dhatim.fastexcel.reader.Sheet;
import org.springframework.web.multipart.MultipartFile;

/** 读上传的 Excel。第 1 行是列名，空行跳过，空格子不放进来。 */
public final class ExcelReader {
  /** row 是 Excel 里的行号。 */
  public record Line(int row, Map<String, String> cells) {}

  /** head 是第 1 行写了哪些列。 */
  public record Table(String name, List<String> head, List<Line> lines) {}

  private ExcelReader() {}

  /** @param dates 哪些列是日期，读成 2024-05-01 */
  public static List<Table> read(MultipartFile file, int maxRows, Set<String> dates) {
    List<Table> tables = new ArrayList<>();
    try (InputStream in = file.getInputStream(); ReadableWorkbook book = new ReadableWorkbook(in)) {
      for (Sheet sheet : book.getSheets().toList()) tables.add(table(sheet, maxRows, dates));
    } catch (BizException e) {
      throw e;
    } catch (Exception e) {
      throw BizException.field("file", "打不开这个文件，请用模板存成 .xlsx");
    }
    return tables;
  }

  private static Table table(Sheet sheet, int maxRows, Set<String> dates) throws Exception {
    Map<Integer, String> head = new LinkedHashMap<>();
    List<Line> lines = new ArrayList<>();
    try (Stream<Row> rows = sheet.openStream()) {
      for (var it = rows.iterator(); it.hasNext();) {
        Row row = it.next();
        if (row.getRowNum() == 1) {
          for (int c = 0; c < row.getCellCount(); c++) {
            String name = text(row, c, false);
            if (name != null) head.put(c, name);
          }
          continue;
        }
        Map<String, String> cells = new HashMap<>();
        for (int c = 0; c < row.getCellCount(); c++) {
          String name = head.get(c);
          if (name == null) continue;
          String v = text(row, c, dates.contains(name));
          if (v != null) cells.put(name, v);
        }
        if (cells.isEmpty()) continue;
        if (lines.size() == maxRows) throw BizException.field("file", "“" + sheet.getName() + "”超过 " + maxRows + " 行，请分几次导入");
        lines.add(new Line(row.getRowNum(), cells));
      }
    }
    return new Table(sheet.getName(), List.copyOf(head.values()), lines);
  }

  private static String text(Row row, int c, boolean date) {
    Cell cell = row.getOptionalCell(c).orElse(null);
    if (cell == null || cell.getType() == CellType.EMPTY || cell.getRawValue() == null) return null;
    if (date && cell.getType() == CellType.NUMBER) return cell.asDate().toLocalDate().toString();
    String s = switch (cell.getType()) {
      case NUMBER -> plain(cell.asNumber());
      case BOOLEAN -> cell.asBoolean() ? "是" : "否";
      default -> cell.getText();
    };
    return s == null || s.isBlank() ? null : s.strip();
  }

  /** Excel 会把 54.13 存成 54.130000000000003，取回人看到的那个数。 */
  private static String plain(BigDecimal n) {
    return BigDecimal.valueOf(n.doubleValue()).stripTrailingZeros().toPlainString();
  }
}
