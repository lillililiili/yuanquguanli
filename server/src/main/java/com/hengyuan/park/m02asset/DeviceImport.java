package com.hengyuan.park.m02asset;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m02asset.AssetCodes.DeviceCategory;
import com.hengyuan.park.m02asset.DeviceMapper.Device;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.InputStream;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.format.DateTimeParseException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.stream.Collectors;
import java.util.stream.Stream;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Select;
import org.dhatim.fastexcel.Workbook;
import org.dhatim.fastexcel.Worksheet;
import org.dhatim.fastexcel.reader.Cell;
import org.dhatim.fastexcel.reader.CellType;
import org.dhatim.fastexcel.reader.ReadableWorkbook;
import org.dhatim.fastexcel.reader.Row;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.multipart.MultipartFile;

/** 从 Excel 批量导入设备，只新增。先全部检查，有一行错就一行都不写。 */
@Service
class DeviceImport {
  static final int MAX_ROWS = 5000;
  private static final int MAX_ERRORS = 200;
  private static final List<String> HEAD = List.of("资产编号", "点位编号", "名称", "类型", "子系统", "楼栋", "楼层", "房间", "型号", "厂家",
      "出厂编号", "投运日期", "重点设备", "可远程控制");
  private static final Set<String> MUST = Set.of("资产编号", "名称", "类型", "子系统");

  record RowError(int row, String field, String message) {}

  record ImportResult(int totalCount, int okCount, List<RowError> errors) {}

  record Named(Long id, Long parentId, String code, String name) {}

  @Mapper
  interface Lookup {
    @Select("SELECT id, NULL::bigint AS parent_id, code, name FROM subsystems WHERE enabled")
    List<Named> subsystems();

    @Select("SELECT id, NULL::bigint AS parent_id, code, name FROM buildings WHERE deleted_at IS NULL")
    List<Named> buildings();

    @Select("SELECT id, building_id AS parent_id, floor_no::text AS code, name FROM floors WHERE deleted_at IS NULL")
    List<Named> floors();

    @Select("SELECT id, floor_id AS parent_id, code, name FROM rooms WHERE deleted_at IS NULL")
    List<Named> rooms();

    @Select("SELECT asset_no FROM devices WHERE deleted_at IS NULL")
    Set<String> assetNos();

    @Select("SELECT point_code FROM devices WHERE deleted_at IS NULL AND point_code IS NOT NULL")
    Set<String> pointCodes();
  }

  private final DeviceMapper devices;
  private final Lookup lookup;
  private final TransactionTemplate tx;

  DeviceImport(DeviceMapper devices, Lookup lookup, TransactionTemplate tx) {
    this.devices = devices;
    this.lookup = lookup;
    this.tx = tx;
  }

  void template(HttpServletResponse res) throws IOException {
    res.setContentType("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", "attachment; filename*=UTF-8''" + URLEncoder.encode("设备导入模板.xlsx", StandardCharsets.UTF_8));
    try (Workbook book = new Workbook(res.getOutputStream(), "Park", "1.0")) {
      Worksheet s = book.newWorksheet("设备");
      s.freezePane(0, 1);
      for (int c = 0; c < HEAD.size(); c++) {
        s.width(c, 16);
        s.value(0, c, HEAD.get(c));
        s.style(0, c).bold().set();
      }
      Worksheet help = book.newWorksheet("可以填什么");
      List<List<String>> columns = List.of(
          with("类型", Arrays.stream(DeviceCategory.values()).map(DeviceCategory::text)),
          with("子系统", lookup.subsystems().stream().map(Named::name)),
          with("楼栋", lookup.buildings().stream().map(Named::name)),
          List.of("必填", "资产编号", "名称", "类型", "子系统"),
          List.of("写法", "楼层写 3F", "房间写房间号", "投运日期写 2024-05-01", "重点设备、可远程控制写 是 或 否"));
      for (int c = 0; c < columns.size(); c++) {
        help.width(c, c == 4 ? 34 : 18);
        for (int r = 0; r < columns.get(c).size(); r++) help.value(r, c, columns.get(c).get(r));
        help.style(0, c).bold().set();
      }
    }
  }

  private static List<String> with(String head, Stream<String> rest) {
    return Stream.concat(Stream.of(head), rest).toList();
  }

  ImportResult run(MultipartFile file, boolean dryRun) throws IOException {
    LogTarget.set("文件", file.getOriginalFilename(), dryRun ? "只检查" : null);
    List<Line> lines = read(file);
    if (lines.isEmpty()) throw BizException.field("file", "表里没有数据");
    Checker check = new Checker();
    List<Device> ok = new ArrayList<>();
    for (Line line : lines) {
      Device d = check.one(line);
      if (d != null) ok.add(d);
    }
    if (check.errors.isEmpty() && !dryRun) {
      LogTarget.set("文件", file.getOriginalFilename(), "新增 " + ok.size() + " 台");
      long user = Auth.user().id();
      try {
        tx.executeWithoutResult(s -> {
          for (Device d : ok) devices.insert(d);
          devices.openLocations(ok.stream().map(d -> d.id).toList(), user);
        });
      } catch (DuplicateKeyException e) {
        throw BizException.field("file", "有编号刚被别人用了，请重新检查");
      }
    }
    return new ImportResult(lines.size(), ok.size(), check.errors.stream().limit(MAX_ERRORS).toList());
  }

  record Line(int row, Map<String, String> cells) {}

  private static List<Line> read(MultipartFile file) throws IOException {
    List<Line> lines = new ArrayList<>();
    try (InputStream in = file.getInputStream(); ReadableWorkbook book = new ReadableWorkbook(in);
        Stream<Row> rows = book.getFirstSheet().openStream()) {
      Map<Integer, String> head = new HashMap<>();
      for (var it = rows.iterator(); it.hasNext();) {
        Row row = it.next();
        if (row.getRowNum() == 1) {
          for (int c = 0; c < row.getCellCount(); c++) head.put(c, text(row, c, false));
          List<String> lost = MUST.stream().filter(m -> !head.containsValue(m)).sorted().toList();
          if (!lost.isEmpty()) throw BizException.field("file", "第 1 行缺少：" + String.join("、", lost));
          continue;
        }
        if (head.isEmpty()) throw BizException.field("file", "第 1 行要写列名");
        Map<String, String> cells = new HashMap<>();
        for (int c = 0; c < row.getCellCount(); c++) {
          String name = head.get(c);
          String v = text(row, c, "投运日期".equals(name));
          if (name != null && v != null) cells.put(name, v);
        }
        if (cells.isEmpty()) continue;
        if (lines.size() == MAX_ROWS) throw BizException.field("file", "一次最多导入 " + MAX_ROWS + " 台");
        lines.add(new Line(row.getRowNum(), cells));
      }
    } catch (BizException e) {
      throw e;
    } catch (Exception e) {
      throw BizException.field("file", "打不开这个文件，请用模板存成 .xlsx");
    }
    return lines;
  }

  private static String text(Row row, int c, boolean date) {
    Cell cell = row.getOptionalCell(c).orElse(null);
    if (cell == null || cell.getType() == CellType.EMPTY || cell.getRawValue() == null) return null;
    if (date && cell.getType() == CellType.NUMBER) return cell.asDate().toLocalDate().toString();
    String s = switch (cell.getType()) {
      case NUMBER -> cell.asNumber().stripTrailingZeros().toPlainString();
      case BOOLEAN -> cell.asBoolean() ? "是" : "否";
      default -> cell.getText();
    };
    return DeviceService.blankToNull(s);
  }

  /** 逐行检查，一行里的错都列出来。 */
  private class Checker {
    final List<RowError> errors = new ArrayList<>();
    final Map<String, Named> subsystems = index(lookup.subsystems());
    final Map<String, Named> buildings = index(lookup.buildings());
    final Map<Long, List<Named>> floors = lookup.floors().stream().collect(Collectors.groupingBy(Named::parentId));
    final Map<Long, List<Named>> rooms = lookup.rooms().stream().collect(Collectors.groupingBy(Named::parentId));
    final Set<String> assetNos = lookup.assetNos();
    final Set<String> pointCodes = lookup.pointCodes();
    final Set<String> seenAssets = new HashSet<>();
    final Set<String> seenPoints = new HashSet<>();

    static Map<String, Named> index(List<Named> list) {
      Map<String, Named> m = new HashMap<>();
      for (Named n : list) {
        m.put(n.name(), n);
        m.put(n.code(), n);
      }
      return m;
    }

    Device one(Line line) {
      int before = errors.size();
      Map<String, String> v = line.cells();
      for (String m : HEAD) if (MUST.contains(m) && v.get(m) == null) add(line, m, "没填");
      Device d = new Device();
      d.assetNo = max(line, "资产编号", 40);
      d.pointCode = max(line, "点位编号", 40);
      d.name = max(line, "名称", 80);
      d.model = max(line, "型号", 80);
      d.manufacturer = max(line, "厂家", 80);
      d.serialNo = max(line, "出厂编号", 80);
      if (d.assetNo != null) {
        if (!seenAssets.add(d.assetNo)) add(line, "资产编号", "表里重复了");
        else if (assetNos.contains(d.assetNo)) add(line, "资产编号", "台账里已经有了");
      }
      if (d.pointCode != null) {
        if (!seenPoints.add(d.pointCode)) add(line, "点位编号", "表里重复了");
        else if (pointCodes.contains(d.pointCode)) add(line, "点位编号", "台账里已经有了");
      }
      DeviceCategory category = null;
      if (v.get("类型") != null) {
        category = Arrays.stream(DeviceCategory.values())
            .filter(c -> c.text().equals(v.get("类型")) || c.name().equals(v.get("类型"))).findFirst().orElse(null);
        if (category == null) add(line, "类型", "没有“" + v.get("类型") + "”这种类型");
        else d.category = category.name();
      }
      Named sub = find(line, "子系统", subsystems);
      if (sub != null) d.subsystemId = sub.id();
      place(line, d);
      d.isKey = yes(line, "重点设备");
      d.controllable = yes(line, "可远程控制");
      if (sub != null) {
        String wrong = DeviceService.controlProblem(sub.code(), category, d.controllable);
        if (wrong != null) add(line, "可远程控制", wrong);
      }
      if (v.get("投运日期") != null) {
        try {
          d.commissionedOn = LocalDate.parse(v.get("投运日期"));
        } catch (DateTimeParseException e) {
          add(line, "投运日期", "请写成 2024-05-01");
        }
      }
      return errors.size() == before ? d : null;
    }

    private void place(Line line, Device d) {
      Named b = find(line, "楼栋", buildings);
      if (b != null) d.buildingId = b.id();
      String floor = line.cells().get("楼层");
      String room = line.cells().get("房间");
      if (floor != null) {
        if (line.cells().get("楼栋") == null) add(line, "楼栋", "填了楼层就要填楼栋");
        if (b == null) return;
        Named f = floors.getOrDefault(b.id(), List.of()).stream()
            .filter(x -> x.name().equalsIgnoreCase(floor) || x.code().equals(floor)).findFirst().orElse(null);
        if (f == null) {
          add(line, "楼层", b.name() + "没有“" + floor + "”");
          return;
        }
        d.floorId = f.id();
        if (room == null) return;
        List<Named> hit = rooms.getOrDefault(f.id(), List.of()).stream().filter(x -> x.code().equals(room)).toList();
        if (hit.isEmpty()) hit = rooms.getOrDefault(f.id(), List.of()).stream().filter(x -> x.name().equals(room)).toList();
        if (hit.size() == 1) d.roomId = hit.getFirst().id();
        else add(line, "房间", hit.isEmpty() ? "这一层没有“" + room + "”" : "有几间都叫“" + room + "”，请写房间号");
      } else if (room != null) {
        add(line, "楼层", "填了房间就要填楼层");
      }
    }

    private Named find(Line line, String field, Map<String, Named> in) {
      String v = line.cells().get(field);
      if (v == null) return null;
      Named n = in.get(v);
      if (n == null) add(line, field, "没有“" + v + "”");
      return n;
    }

    private String max(Line line, String field, int size) {
      String v = line.cells().get(field);
      if (v != null && v.length() > size) add(line, field, "最多 " + size + " 个字");
      return v;
    }

    private boolean yes(Line line, String field) {
      String v = line.cells().get(field);
      if (v != null && !v.equals("是") && !v.equals("否")) add(line, field, "请写是或否");
      return "是".equals(v);
    }

    private void add(Line line, String field, String message) {
      errors.add(new RowError(line.row(), field, message));
    }
  }
}
