package com.hengyuan.park.common.json;

import static org.assertj.core.api.Assertions.assertThat;

import com.hengyuan.park.common.auth.DataScope;
import java.time.OffsetDateTime;
import java.util.List;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.json.JsonMapper;

class JsonConfigTest {
  record Sample(Long id, Long parentId, List<Long> fileIds, long total, DataScope dataScope, DataScope other,
      OffsetDateTime createdAt) {}

  @Test
  void 编号转字符串_枚举带中文_时间是北京时间() {
    JsonMapper.Builder b = JsonMapper.builder();
    new JsonConfig().parkJson().customize(b);
    String json = b.build().writeValueAsString(new Sample(9007199254740993L, null, List.of(1L, 2L), 25, DataScope.OWN, null,
        OffsetDateTime.parse("2026-12-29T16:30:05.123Z")));
    assertThat(json).contains("\"id\":\"9007199254740993\"").contains("\"parentId\":null")
        .contains("\"fileIds\":[\"1\",\"2\"]").contains("\"total\":25")
        .contains("\"dataScope\":\"OWN\",").contains("\"dataScopeText\":\"本人负责\"").contains("\"otherText\":null")
        .contains("\"createdAt\":\"2026-12-30T00:30:05+08:00\"");
  }
}
