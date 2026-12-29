package com.hengyuan.park.common.db;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatCode;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;

/** 一张表只归一个模块写。不用起数据库。 */
class TableOwnerTest {
  private static final Path MIGRATIONS = Path.of("src/main/resources/db/migration");
  private static final Path SOURCES = Path.of("src/main/java/com/hengyuan/park");

  private static List<Path> files(Path dir, String ext) throws IOException {
    try (Stream<Path> s = Files.walk(dir)) {
      return s.filter(p -> p.toString().endsWith(ext)).toList();
    }
  }

  @Test
  void 迁移脚本建的表和登记的归属一致() throws IOException {
    Map<String, String> created = new HashMap<>();
    for (Path f : files(MIGRATIONS, ".sql")) {
      Matcher name = Pattern.compile("^V\\d{12}__([gm]\\d\\d)_\\w+\\.sql$").matcher(f.getFileName().toString());
      assertThat(name.matches()).as("脚本名要写成 V年月日时分__模块_说明.sql：" + f).isTrue();
      Matcher t = Pattern.compile("(?i)create\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?(\\w+)").matcher(Files.readString(f));
      while (t.find()) created.put(t.group(1), name.group(1).toUpperCase());
    }
    assertThat(created).isEqualTo(TableOwners.all());
  }

  @Test
  void 文档里写的归属和登记的一致() throws IOException {
    String doc = Files.readString(Path.of("../docs/02_原型真假分拣与模块接口表归属.md"));
    String section = doc.substring(doc.indexOf("### 2.2"), doc.indexOf("### 2.3"));
    Map<String, String> inDoc = new HashMap<>();
    for (String line : section.split("\n")) {
      Matcher m = Pattern.compile("^\\| ([GM]\\d\\d) ").matcher(line);
      if (!m.find()) continue;
      Matcher t = Pattern.compile("`(\\w+)`").matcher(line);
      while (t.find()) inDoc.put(t.group(1), m.group(1));
    }
    assertThat(inDoc).isEqualTo(TableOwners.all());
  }

  @Test
  void 模块里的实体只能对应自己的表或只读视图() throws IOException {
    for (Path f : files(SOURCES, ".java")) {
      Matcher t = Pattern.compile("@TableName\\(\"(\\w+)\"\\)").matcher(Files.readString(f));
      String dir = SOURCES.relativize(f).getName(0).toString();
      String module = dir.equals("common") ? "G00" : dir.length() > 2 ? dir.substring(0, 3).toUpperCase() : dir;
      while (t.find()) {
        if (t.group(1).startsWith("v_")) continue;
        assertThat(TableOwners.ownerOf(t.group(1))).as(f + " 用了表 " + t.group(1)).isEqualTo(module);
      }
    }
  }

  @Test
  void 不许绕过Mapper直接写库() throws IOException {
    for (Path f : files(SOURCES, ".java")) {
      assertThat(Files.readString(f)).as(f.toString()).doesNotContain("JdbcTemplate").doesNotContain("JdbcClient")
          .doesNotContain("java.sql.Connection");
    }
  }

  @Test
  void 写自己的表放行_写别人的报错() {
    String m05 = "com.hengyuan.park.m05work.WorkMapper.x";
    assertThatCode(() -> TableOwnerInterceptor.check(m05, "UPDATE work_orders SET status = 'CLOSED'")).doesNotThrowAnyException();
    assertThatCode(() -> TableOwnerInterceptor.check(m05,
        "INSERT INTO work_orders (id) VALUES (1) ON CONFLICT (id) DO UPDATE SET title = 'x'")).doesNotThrowAnyException();
    for (String sql : List.of("update events set status = 'ARCHIVED'", "DELETE FROM events WHERE id = 1",
        "insert into \"events\" (id) values (1)", "WITH a AS (DELETE FROM events RETURNING id) INSERT INTO work_orders SELECT * FROM a")) {
      assertThatThrownBy(() -> TableOwnerInterceptor.check(m05, sql)).as(sql).hasMessageContaining("M05 不能写表 events");
    }
    assertThatThrownBy(() -> TableOwnerInterceptor.check(m05, "INSERT INTO no_such (id) VALUES (1)"))
        .hasMessageContaining("没有登记归属");
  }
}
