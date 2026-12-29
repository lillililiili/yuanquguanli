package com.hengyuan.park.common.api;

import java.util.Map;

/** 业务上不允许的操作。message 直接显示给用户，要写人话。 */
public class BizException extends RuntimeException {
  private final ErrorCode code;
  private final transient Object data;

  public BizException(ErrorCode code) {
    this(code, code.message, null);
  }

  public BizException(ErrorCode code, String message) {
    this(code, message, null);
  }

  public BizException(ErrorCode code, String message, Object data) {
    super(message);
    this.code = code;
    this.data = data;
  }

  /** 某一个输入框填错。 */
  public static BizException field(String field, String message) {
    return field(ErrorCode.BAD_REQUEST, field, message);
  }

  public static BizException field(ErrorCode code, String field, String message) {
    return new BizException(code, message, Map.of("fieldErrors", Map.of(field, message)));
  }

  public static BizException notFound() {
    return new BizException(ErrorCode.NOT_FOUND);
  }

  public ErrorCode code() {
    return code;
  }

  public Object data() {
    return data;
  }
}
