package com.hengyuan.park.common.idem;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.Tokens;
import jakarta.servlet.http.HttpServletRequest;
import java.time.Duration;
import java.util.Arrays;
import org.aspectj.lang.ProceedingJoinPoint;
import org.aspectj.lang.annotation.Around;
import org.aspectj.lang.annotation.Aspect;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;
import org.springframework.web.context.request.RequestContextHolder;
import org.springframework.web.context.request.ServletRequestAttributes;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 结果在 Redis 存 24 小时。表里有 idempotency_key 列的，数据库唯一索引再兜一层底。 */
@Aspect
@Component
public class IdempotentAspect {
  private static final Duration KEEP = Duration.ofHours(24);
  private static final Duration RUNNING = Duration.ofMinutes(2);
  private static final String BUSY = "BUSY";
  private final StringRedisTemplate redis;
  private final JsonMapper json;

  IdempotentAspect(StringRedisTemplate redis, JsonMapper json) {
    this.redis = redis;
    this.json = json;
  }

  record Saved(String body, JsonNode data) {}

  @Around("@annotation(com.hengyuan.park.common.idem.Idempotent)")
  Object around(ProceedingJoinPoint p) throws Throwable {
    HttpServletRequest req = ((ServletRequestAttributes) RequestContextHolder.currentRequestAttributes()).getRequest();
    String given = req.getHeader("Idempotency-Key");
    if (given == null || !given.matches("[\\w-]{8,64}")) {
      throw new BizException(ErrorCode.BAD_REQUEST, "请求缺少防重复编号，请刷新页面后再试");
    }
    String key = "idem:" + Auth.user().id() + ":" + req.getMethod() + ":" + req.getRequestURI() + ":" + given;
    String body = Tokens.sha256(Arrays.deepToString(p.getArgs()));

    if (!Boolean.TRUE.equals(redis.opsForValue().setIfAbsent(key, BUSY, RUNNING))) {
      String old = redis.opsForValue().get(key);
      if (old == null || BUSY.equals(old)) throw new BizException(ErrorCode.IN_PROGRESS);
      Saved saved = json.readValue(old, Saved.class);
      if (!saved.body().equals(body)) throw new BizException(ErrorCode.BAD_REQUEST, "内容改过了，请重新提交");
      return ApiResponse.ok(saved.data());
    }
    Object result;
    try {
      result = p.proceed();
    } catch (Throwable t) {
      redis.delete(key); // 没成功，允许改完再提交
      throw t;
    }
    JsonNode data = json.valueToTree(((ApiResponse<?>) result).data());
    redis.opsForValue().set(key, json.writeValueAsString(new Saved(body, data)), KEEP);
    return result;
  }
}
