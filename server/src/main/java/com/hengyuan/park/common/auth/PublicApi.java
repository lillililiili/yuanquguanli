package com.hengyuan.park.common.auth;

import java.lang.annotation.*;

/** 不用登录。 */
@Target({ElementType.METHOD, ElementType.TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface PublicApi {}
