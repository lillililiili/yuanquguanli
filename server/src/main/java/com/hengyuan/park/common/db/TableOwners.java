package com.hengyuan.park.common.db;

import java.io.IOException;
import java.io.InputStreamReader;
import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Properties;
import java.util.stream.Collectors;

/** 读 table-owners.properties。 */
public final class TableOwners {
  private static final Map<String, String> OWNERS = load();

  private TableOwners() {}

  public static String ownerOf(String table) {
    return OWNERS.get(table);
  }

  public static Map<String, String> all() {
    return OWNERS;
  }

  private static Map<String, String> load() {
    Properties p = new Properties();
    try (Reader r = new InputStreamReader(TableOwners.class.getResourceAsStream("/table-owners.properties"),
        StandardCharsets.UTF_8)) {
      p.load(r);
    } catch (IOException e) {
      throw new IllegalStateException(e);
    }
    return p.entrySet().stream().collect(Collectors.toUnmodifiableMap(e -> (String) e.getKey(), e -> (String) e.getValue()));
  }
}
