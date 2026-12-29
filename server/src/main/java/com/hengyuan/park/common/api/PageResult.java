package com.hengyuan.park.common.api;

import com.baomidou.mybatisplus.core.metadata.IPage;
import java.util.List;
import java.util.function.Function;

public record PageResult<T>(List<T> items, long total, long page, long pageSize) {
  public static <E, T> PageResult<T> of(IPage<E> p, Function<E, T> view) {
    return new PageResult<>(p.getRecords().stream().map(view).toList(), p.getTotal(), p.getCurrent(), p.getSize());
  }
}
