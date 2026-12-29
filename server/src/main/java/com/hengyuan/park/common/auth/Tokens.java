package com.hengyuan.park.common.auth;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.HexFormat;

/** 登录凭证。数据库只存哈希，库泄露了也不能直接拿去登录。 */
public final class Tokens {
  public static final String COOKIE = "park_session";
  private static final SecureRandom RANDOM = new SecureRandom();

  private Tokens() {}

  public static String random(int bytes) {
    byte[] b = new byte[bytes];
    RANDOM.nextBytes(b);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
  }

  public static String sha256(String s) {
    return sha256(s.getBytes(StandardCharsets.UTF_8));
  }

  public static String sha256(byte[] b) {
    try {
      return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(b));
    } catch (NoSuchAlgorithmException e) {
      throw new IllegalStateException(e);
    }
  }

  /** 防跨站提交的码，由登录凭证算出，别的网站拿不到。 */
  public static String csrf(String token) {
    return sha256("csrf:" + token);
  }

  public static boolean csrfMatches(String token, String given) {
    return given != null && MessageDigest.isEqual(csrf(token).getBytes(StandardCharsets.UTF_8),
        given.getBytes(StandardCharsets.UTF_8));
  }

  public static String fromCookie(HttpServletRequest req) {
    if (req.getCookies() != null) {
      for (Cookie c : req.getCookies()) if (COOKIE.equals(c.getName()) && !c.getValue().isBlank()) return c.getValue();
    }
    return null;
  }
}
