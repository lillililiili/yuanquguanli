package com.hengyuan.park.common.api;

/** 错误码，和 docs/02 第 3.1 节一致。 */
public enum ErrorCode {
  BAD_REQUEST(40001, 400, "填写有误，请检查"),
  NOT_LOGGED_IN(40101, 401, "登录已过期，请重新登录"),
  WRONG_PASSWORD(40102, 401, "账号或密码不对"),
  ACCOUNT_LOCKED(40103, 423, "账号已锁定，请稍后再试"),
  FORBIDDEN(40301, 403, "没有权限"),
  MUST_CHANGE_PASSWORD(40302, 403, "请先修改初始密码"),
  NOT_FOUND(40401, 404, "没找到这条记录"),
  VERSION_CONFLICT(40901, 409, "别人刚改过，请刷新"),
  WRONG_STATUS(40902, 409, "当前状态不能这样操作"),
  DUPLICATE(40903, 409, "编号已存在"),
  IN_PROGRESS(40904, 409, "正在处理，请稍候"),
  SERVER_ERROR(50001, 500, "系统出错，请重试"),
  UPSTREAM_DOWN(50301, 503, "对方系统没有响应");

  public final int code;
  public final int http;
  public final String message;

  ErrorCode(int code, int http, String message) {
    this.code = code;
    this.http = http;
    this.message = message;
  }
}
