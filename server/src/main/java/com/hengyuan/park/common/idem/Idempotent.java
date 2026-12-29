package com.hengyuan.park.common.idem;

import java.lang.annotation.*;

/** 防重复提交。请求头要带 Idempotency-Key，同一个号发两次，第二次直接返回第一次的结果。 */
@Target(ElementType.METHOD)
@Retention(RetentionPolicy.RUNTIME)
public @interface Idempotent {}
