package com.hengyuan.park.common.api;

/** 所有接口的返回格式。 */
public record ApiResponse<T>(int code, String message, T data, String traceId) {
  public static <T> ApiResponse<T> ok(T data) {
    return new ApiResponse<>(0, "成功", data, TraceIdFilter.current());
  }

  public static ApiResponse<Void> ok() {
    return ok(null);
  }

  public static ApiResponse<Object> fail(ErrorCode code, String message, Object data) {
    return new ApiResponse<>(code.code, message, data, TraceIdFilter.current());
  }
}
