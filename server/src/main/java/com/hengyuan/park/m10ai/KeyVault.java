package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Base64;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.core.env.Environment;
import org.springframework.stereotype.Component;

/** 模型密钥加密后再存库。加密用的口令在环境变量 PARK_MODEL_KEY_SECRET，换了口令要重新填一遍模型密钥。 */
@Component
class KeyVault {
  private static final String NAME = "park.model-key-secret";
  private static final int IV = 12;
  private static final SecureRandom RANDOM = new SecureRandom();
  private final Environment env;

  KeyVault(Environment env) {
    this.env = env;
  }

  String encrypt(String plain) {
    byte[] iv = new byte[IV];
    RANDOM.nextBytes(iv);
    try {
      byte[] body = cipher(Cipher.ENCRYPT_MODE, iv).doFinal(plain.getBytes(StandardCharsets.UTF_8));
      return Base64.getEncoder().encodeToString(ByteBuffer.allocate(IV + body.length).put(iv).put(body).array());
    } catch (GeneralSecurityException e) {
      throw new IllegalStateException(e);
    }
  }

  String decrypt(String stored) {
    byte[] all = Base64.getDecoder().decode(stored);
    byte[] iv = java.util.Arrays.copyOf(all, IV);
    try {
      return new String(cipher(Cipher.DECRYPT_MODE, iv).doFinal(all, IV, all.length - IV), StandardCharsets.UTF_8);
    } catch (GeneralSecurityException e) {
      throw new BizException(ErrorCode.WRONG_STATUS, "密钥解不开，服务器的加密口令可能换过，请重新填写密钥");
    }
  }

  private Cipher cipher(int mode, byte[] iv) throws GeneralSecurityException {
    String secret = env.getProperty(NAME, "");
    if (secret.length() < 16) {
      throw new BizException(ErrorCode.WRONG_STATUS, "服务器没设置加密密钥，存不了模型密钥，请联系部署人员");
    }
    byte[] key = MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8));
    Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
    c.init(mode, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
    return c;
  }
}
