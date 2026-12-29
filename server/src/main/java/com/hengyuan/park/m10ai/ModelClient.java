package com.hengyuan.park.m10ai;

import com.hengyuan.park.m10ai.Entities.AiModel;
import java.net.InetAddress;
import java.net.URI;
import java.net.UnknownHostException;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

/** 调模型服务。对话模型按通用的 chat/completions 格式；别的模型接口还没定（Q06），只看地址通不通。 */
@Component
class ModelClient {
  static final Duration TEST_LIMIT = Duration.ofSeconds(15);
  // 不跟着跳转走，免得密钥被带到别的地址
  private final HttpClient http = HttpClient.newBuilder().version(HttpClient.Version.HTTP_1_1)
      .followRedirects(HttpClient.Redirect.NEVER).connectTimeout(Duration.ofSeconds(5)).build();
  private final JsonMapper json;
  private final KeyVault vault;

  ModelClient(JsonMapper json, KeyVault vault) {
    this.json = json;
    this.vault = vault;
  }

  /** 调用失败。message 是中文，不带对方返回的内容。 */
  static class ModelException extends Exception {
    ModelException(String message) {
      super(message);
    }
  }

  record Answer(String content, Integer inputTokens, Integer outputTokens) {}

  /** 通了返回，不通抛错。 */
  Answer test(AiModel m) throws ModelException {
    if (m.kind == ModelKind.CHAT) {
      return chat(m, List.of(Map.of("role", "user", "content", "请只回复“连接正常”。")), TEST_LIMIT);
    }
    check(send(request(m, URI.create(m.baseUrl)).GET().build(), TEST_LIMIT).statusCode(), true);
    return new Answer(null, null, null);
  }

  Answer chat(AiModel m, List<Map<String, String>> messages, Duration limit) throws ModelException {
    String body = json.writeValueAsString(Map.of("model", m.modelCode, "messages", messages, "stream", false));
    HttpResponse<byte[]> r = send(request(m, chatUri(m.baseUrl)).header("Content-Type", "application/json")
        .POST(HttpRequest.BodyPublishers.ofString(body)).build(), limit);
    check(r.statusCode(), false);
    try {
      JsonNode n = json.readTree(r.body());
      String content = n.at("/choices/0/message/content").asString("");
      if (content.isBlank()) throw new ModelException("返回的内容看不懂，请确认服务支持 chat/completions 格式");
      return new Answer(content.strip(), tokens(n, "prompt_tokens"), tokens(n, "completion_tokens"));
    } catch (JacksonException e) {
      throw new ModelException("返回的内容看不懂，请确认服务支持 chat/completions 格式");
    }
  }

  private static Integer tokens(JsonNode n, String name) {
    JsonNode v = n.path("usage").path(name);
    return v.isInt() ? v.asInt() : null;
  }

  static URI chatUri(String baseUrl) {
    String s = baseUrl.replaceAll("/+$", "");
    if (s.endsWith("/chat/completions")) return URI.create(s);
    String path = URI.create(s).getPath();
    return URI.create(s + (path == null || path.isEmpty() ? "/v1" : "") + "/chat/completions");
  }

  private HttpRequest.Builder request(AiModel m, URI uri) throws ModelException {
    try {
      for (InetAddress a : InetAddress.getAllByName(uri.getHost())) {
        // 169.254 是云服务器取内部凭证的地址，不许连
        if (a.isLinkLocalAddress() || a.isAnyLocalAddress() || a.isMulticastAddress()) throw new ModelException("这个地址不能用");
      }
    } catch (UnknownHostException e) {
      throw new ModelException("找不到这个地址，请检查服务地址");
    }
    HttpRequest.Builder b = HttpRequest.newBuilder(uri);
    if (m.needsKey) b.header("Authorization", "Bearer " + vault.decrypt(m.apiKeyEncrypted));
    return b;
  }

  private HttpResponse<byte[]> send(HttpRequest q, Duration limit) throws ModelException {
    CompletableFuture<HttpResponse<byte[]>> f = http.sendAsync(q, HttpResponse.BodyHandlers.ofByteArray());
    try {
      return f.get(limit.toMillis(), TimeUnit.MILLISECONDS);
    } catch (TimeoutException e) {
      f.cancel(true);
      throw new ModelException(limit.toSeconds() + " 秒没有响应");
    } catch (ExecutionException e) {
      throw new ModelException("连不上，请检查服务地址和网络");
    } catch (InterruptedException e) {
      f.cancel(true);
      Thread.currentThread().interrupt();
      throw new ModelException("已中断");
    }
  }

  private static void check(int status, boolean reachableOnly) throws ModelException {
    if (status == 401 || status == 403) throw new ModelException("密钥不对，或没有权限用这个模型");
    if (status >= 500) throw new ModelException("模型服务出错（" + status + "）");
    if (reachableOnly) return;
    if (status == 404) throw new ModelException("没找到接口或模型，请检查服务地址和模型标识");
    if (status == 429) throw new ModelException("调用太频繁，被模型服务拒绝");
    if (status != 200) throw new ModelException("模型服务拒绝了请求（" + status + "）");
  }
}
