package com.hengyuan.park.common.auth;

import java.lang.annotation.*;

/** 需要这些权限。写多个时，any=false 要全都有，any=true 有一个就行。 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface RequirePermission {
  String[] value();

  boolean any() default false;
}
