package com.hengyuan.park.common.api;

import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.baomidou.mybatisplus.core.metadata.OrderItem;
import java.util.Map;

/** 列表参数 page、pageSize、sort。sort 前面加减号是倒序。 */
public record PageQuery(Integer page, Integer pageSize, String sort) {
  public static final int MAX_SIZE = 100;

  public PageQuery {
    page = page == null ? 1 : page;
    pageSize = pageSize == null ? 20 : pageSize;
    if (page < 1) throw BizException.field("page", "页码从 1 开始");
    if (pageSize < 1 || pageSize > MAX_SIZE) throw BizException.field("pageSize", "每页 1 到 100 条");
  }

  /**
   * @param sortable 允许排序的字段：接口字段名 -> 数据库列名。只认这里列出的，防止拼 SQL。
   * @param defaultSort 没传 sort 时用
   */
  public <T> Page<T> toPage(Map<String, String> sortable, String defaultSort) {
    String s = sort == null || sort.isBlank() ? defaultSort : sort;
    boolean desc = s.startsWith("-");
    String column = sortable.get(desc ? s.substring(1) : s);
    if (column == null) throw BizException.field("sort", "不支持按这个字段排序");
    Page<T> p = new Page<>(page, pageSize);
    p.addOrder(desc ? OrderItem.desc(column) : OrderItem.asc(column));
    // 值相同时按 id 排，翻页才不会重复或漏
    p.addOrder(desc ? OrderItem.desc("id") : OrderItem.asc("id"));
    return p;
  }
}
