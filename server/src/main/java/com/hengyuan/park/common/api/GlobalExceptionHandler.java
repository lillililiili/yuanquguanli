package com.hengyuan.park.common.api;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.ConstraintViolationException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.BeanInstantiationException;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.validation.BindException;
import org.springframework.web.HttpRequestMethodNotSupportedException;
import org.springframework.web.HttpMediaTypeNotSupportedException;
import org.springframework.web.bind.ServletRequestBindingException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.HandlerMethodValidationException;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.multipart.MaxUploadSizeExceededException;
import org.springframework.web.multipart.support.MissingServletRequestPartException;
import org.springframework.web.servlet.resource.NoResourceFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {
  private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

  private static ResponseEntity<ApiResponse<Object>> reply(ErrorCode code, String message, Object data) {
    return ResponseEntity.status(code.http).body(ApiResponse.fail(code, message, data));
  }

  @ExceptionHandler(BizException.class)
  ResponseEntity<ApiResponse<Object>> biz(BizException e) {
    return reply(e.code(), e.getMessage(), e.data());
  }

  @ExceptionHandler(BindException.class)
  ResponseEntity<ApiResponse<Object>> bind(BindException e) {
    Map<String, String> fields = new LinkedHashMap<>();
    e.getFieldErrors().forEach(f -> fields.putIfAbsent(f.getField(),
        f.isBindingFailure() ? "格式不对" : f.getDefaultMessage()));
    String first = fields.isEmpty() ? ErrorCode.BAD_REQUEST.message : fields.values().iterator().next();
    return reply(ErrorCode.BAD_REQUEST, first, Map.of("fieldErrors", fields));
  }

  /** PageQuery 这类参数对象在构造时抛出的业务错误，原样返回。 */
  @ExceptionHandler(BeanInstantiationException.class)
  ResponseEntity<ApiResponse<Object>> construct(BeanInstantiationException e, HttpServletRequest req) {
    return e.getCause() instanceof BizException b ? biz(b) : unknown(e, req);
  }

  @ExceptionHandler(MethodArgumentTypeMismatchException.class)
  ResponseEntity<ApiResponse<Object>> type(MethodArgumentTypeMismatchException e) {
    return biz(BizException.field(e.getName(), "格式不对"));
  }

  @ExceptionHandler({HttpMessageNotReadableException.class, ServletRequestBindingException.class,
      MissingServletRequestPartException.class, ConstraintViolationException.class,
      HandlerMethodValidationException.class, HttpMediaTypeNotSupportedException.class})
  ResponseEntity<ApiResponse<Object>> unreadable(Exception e) {
    for (Throwable t = e; t != null; t = t.getCause()) if (t instanceof BizException b) return biz(b);
    return reply(ErrorCode.BAD_REQUEST, ErrorCode.BAD_REQUEST.message, null);
  }

  @ExceptionHandler(MaxUploadSizeExceededException.class)
  ResponseEntity<ApiResponse<Object>> tooLarge(MaxUploadSizeExceededException e) {
    return biz(BizException.field("file", "文件不能超过 20 MB"));
  }

  @ExceptionHandler({NoResourceFoundException.class, HttpRequestMethodNotSupportedException.class})
  ResponseEntity<ApiResponse<Object>> noRoute(Exception e) {
    return reply(ErrorCode.NOT_FOUND, "没有这个接口", null);
  }

  @ExceptionHandler(DuplicateKeyException.class)
  ResponseEntity<ApiResponse<Object>> duplicate(DuplicateKeyException e) {
    return reply(ErrorCode.DUPLICATE, ErrorCode.DUPLICATE.message, null);
  }

  @ExceptionHandler(DataAccessResourceFailureException.class)
  ResponseEntity<ApiResponse<Object>> dataDown(DataAccessResourceFailureException e, HttpServletRequest req) {
    log.error("数据服务连不上 {} {}", req.getMethod(), req.getRequestURI(), e);
    return reply(ErrorCode.UPSTREAM_DOWN, "数据服务没有响应，请稍后重试", null);
  }

  @ExceptionHandler(Exception.class)
  ResponseEntity<ApiResponse<Object>> unknown(Exception e, HttpServletRequest req) {
    log.error("未处理的错误 {} {}", req.getMethod(), req.getRequestURI(), e);
    return reply(ErrorCode.SERVER_ERROR, ErrorCode.SERVER_ERROR.message, null);
  }
}
