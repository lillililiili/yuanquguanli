package com.hengyuan.park.common.auth;

import java.lang.annotation.*;

/** 登录即可。beforePasswordChange=true 表示还没改初始密码也能用。 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface LoginOnly {
  boolean beforePasswordChange() default false;
}
