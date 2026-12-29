package com.hengyuan.park.m10ai;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.LoginOnly;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.auth.RequirePermission;
import com.hengyuan.park.common.log.LogAction;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.io.IOException;
import java.time.OffsetDateTime;
import java.util.List;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.json.JsonMapper;

/** AI 助手。只能看自己的对话，按本人权限取数。 */
@RestController
@RequestMapping("/api/v1/ai")
@LoginOnly
class ChatController {
  private final ChatService service;
  private final AnalysisService analysis;
  private final JsonMapper json;

  ChatController(ChatService service, AnalysisService analysis, JsonMapper json) {
    this.service = service;
    this.analysis = analysis;
    this.json = json;
  }

  record StatusView(boolean ready, String modelName) {}

  record SessionView(Long id, String title, OffsetDateTime updatedAt) {}

  record Source(String title, OffsetDateTime dataAt, String path) {}

  record MessageView(Long id, String role, String content, List<Source> sources, OffsetDateTime createdAt) {}

  record SessionDetail(Long id, String title, OffsetDateTime updatedAt, List<MessageView> messages) {}

  record AskRequest(Long sessionId, @NotBlank(message = "请输入问题") @Size(max = 500, message = "问题最多 500 个字") String content) {}

  record AnalysisDraft(RiskLevel riskLevel, String summary, List<String> causes, List<String> suggestions, String modelName) {}

  @GetMapping("/chat/status")
  ApiResponse<StatusView> status() {
    return ApiResponse.ok(service.status());
  }

  @GetMapping("/chat/sessions")
  ApiResponse<PageResult<SessionView>> sessions(PageQuery page) {
    return ApiResponse.ok(service.sessions(page, Auth.user()));
  }

  @GetMapping("/chat/sessions/{id}")
  ApiResponse<SessionDetail> session(@PathVariable long id) {
    return ApiResponse.ok(service.session(id, Auth.user()));
  }

  @DeleteMapping("/chat/sessions/{id}")
  ApiResponse<Void> delete(@PathVariable long id) {
    service.delete(id, Auth.user());
    return ApiResponse.ok();
  }

  /**
   * 逐段返回（SSE）。开始回答前出错按普通接口报错；开始后出错发 error。
   * 依次是 session{sessionId}、若干个 delta{text}、sources[]、done{messageId}。
   */
  @PostMapping("/chat/messages")
  void ask(@Valid @RequestBody AskRequest q, HttpServletResponse res) throws IOException {
    service.ask(q.sessionId(), q.content().strip(), Auth.user(), () -> {
      res.setContentType("text/event-stream;charset=UTF-8");
      res.setHeader("X-Accel-Buffering", "no"); // 反向代理不要攒着发
    }, (event, data) -> {
      try {
        res.getWriter().write("event: " + event + "\ndata: " + json.writeValueAsString(data) + "\n\n");
        res.flushBuffer();
      } catch (IOException e) {
        // 对方关了页面。回答照样存完，下次打开能看到
      }
    });
  }

  @PostMapping("/chat/stop")
  ApiResponse<Void> stop() {
    service.stop(Auth.user());
    return ApiResponse.ok();
  }

  /** 研判草稿，人确认后才进事件。 */
  @RequirePermission(Permission.EVENT_DISPATCH)
  @LogAction(module = "M10", value = "生成研判草稿")
  @PostMapping("/events/{eventId}/analysis-draft")
  ApiResponse<AnalysisDraft> analysisDraft(@PathVariable long eventId) {
    return ApiResponse.ok(analysis.draft(eventId, Auth.user()));
  }
}
