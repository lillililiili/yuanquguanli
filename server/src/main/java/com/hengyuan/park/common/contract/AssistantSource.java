package com.hengyuan.park.common.contract;

import com.hengyuan.park.common.auth.CurrentUser;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Map;

/**
 * 给 AI 助手和日报供数。M02～M09 各实现一个，M10 收集。
 * 只给汇总好的数，助手照着说，不自己算；没有的数写 null，助手会说“暂无数据”。
 */
public interface AssistantSource {
  /**
   * 一组数。
   *
   * @param title 例“今日用电”
   * @param dataAt 数据到什么时候，不知道为 null
   * @param path 在哪个页面能看到，例 #/energy
   * @param data 键是中文名带单位，例“用电量 kWh”；值是数字、文字或 null。按重要程度排，最多 20 项
   */
  record Fact(String title, OffsetDateTime dataAt, String path, Map<String, Object> data) {}

  /** 要有哪项权限才能看，和对应的页面一样。没有权限时 M10 不会调 facts。 */
  String need();

  /** 北京时间某一天的汇总，今天就是到现在为止。按 user 的数据范围查；一条都没有返回空列表。 */
  List<Fact> facts(LocalDate date, CurrentUser user);
}
