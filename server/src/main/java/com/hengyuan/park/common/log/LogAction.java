package com.hengyuan.park.common.log;

import java.lang.annotation.*;

/** 加在接口方法上，自动记一条操作日志，成功失败都记。 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface LogAction {
  /** 模块编号，例 M01 */
  String module();

  /** 做了什么，写中文，例“新增部门” */
  String value();
}
