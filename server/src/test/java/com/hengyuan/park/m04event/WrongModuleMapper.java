package com.hengyuan.park.m04event;

import org.apache.ibatis.annotations.Insert;
import org.apache.ibatis.annotations.Mapper;

/** 只在测试里用：假装 M04 去写 M01 的表。 */
@Mapper
public interface WrongModuleMapper {
  @Insert("INSERT INTO departments (name) VALUES ('越界')")
  int writeDepartments();
}
