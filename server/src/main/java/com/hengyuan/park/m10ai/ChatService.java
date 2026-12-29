package com.hengyuan.park.m10ai;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.m10ai.ChatController.*;
import com.hengyuan.park.m10ai.Entities.*;
import com.hengyuan.park.m10ai.FactService.Facts;
import com.hengyuan.park.m10ai.ModelClient.ModelException;
import com.hengyuan.park.m10ai.ModelClient.Stop;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.BiConsumer;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

@Service
class ChatService {
  private static final String USER = "user";
  private static final String ASSISTANT = "assistant";
  /** 带上最近几条，能接着上一句问。 */
  private static final int HISTORY = 6;
  private final ChatSessionMapper sessions;
  private final ChatMessageMapper messages;
  private final ModelService models;
  private final ModelClient client;
  private final FactService facts;
  private final Prompts prompts;
  private final SystemSettings settings;
  private final JsonMapper json;
  private final TransactionTemplate tx;
  private final Map<Long, Stop> asking = new ConcurrentHashMap<>();

  ChatService(ChatSessionMapper sessions, ChatMessageMapper messages, ModelService models, ModelClient client,
      FactService facts, Prompts prompts, SystemSettings settings, JsonMapper json, TransactionTemplate tx) {
    this.sessions = sessions;
    this.messages = messages;
    this.models = models;
    this.client = client;
    this.facts = facts;
    this.prompts = prompts;
    this.settings = settings;
    this.json = json;
    this.tx = tx;
  }

  StatusView status() {
    return models.activeChat().map(m -> new StatusView(true, m.name)).orElse(new StatusView(false, null));
  }

  PageResult<SessionView> sessions(PageQuery q, CurrentUser user) {
    Page<ChatSession> page = q.toPage(Map.of("updatedAt", "updated_at"), "-updatedAt");
    sessions.selectPage(page, Wrappers.<ChatSession>query().eq("user_id", user.id()));
    return PageResult.of(page, s -> new SessionView(s.id, s.title, s.updatedAt));
  }

  private ChatSession mine(long id, CurrentUser user) {
    ChatSession s = sessions.selectById(id);
    if (s == null || s.userId != user.id()) throw BizException.notFound();
    return s;
  }

  SessionDetail session(long id, CurrentUser user) {
    ChatSession s = mine(id, user);
    List<MessageView> list = messages.selectList(Wrappers.<ChatMessage>query().eq("session_id", id).orderByAsc("id")).stream()
        .map(m -> new MessageView(m.id, m.role, m.content,
            m.sources == null ? List.of() : json.readValue(m.sources, new TypeReference<List<Source>>() {}), m.createdAt)).toList();
    return new SessionDetail(s.id, s.title, s.updatedAt, list);
  }

  void delete(long id, CurrentUser user) {
    mine(id, user);
    sessions.deleteById(id);
  }

  /** 停掉本人正在进行的回答。没有就什么也不做。 */
  void stop(CurrentUser user) {
    Stop s = asking.get(user.id());
    if (s != null) s.now();
  }

  /** 要等模型回答，整个过程不开事务，每次写库各开各的。 */
  void ask(Long sessionId, String question, CurrentUser user, Runnable onStart, BiConsumer<String, Object> send) {
    AiModel model = models.requireChat();
    if (sessionId != null) mine(sessionId, user);
    Stop stop = new Stop();
    if (asking.putIfAbsent(user.id(), stop) != null) throw new BizException(ErrorCode.IN_PROGRESS, "上一个问题还在回答，请稍候");
    try {
      Facts found = facts.collect(FactService.datesIn(question, FactService.today()), user);
      List<Map<String, String>> talk = new ArrayList<>();
      talk.add(message("system", prompts.chat(settings.parkName(), found)));
      if (sessionId != null) {
        messages.selectList(Wrappers.<ChatMessage>query().eq("session_id", sessionId).orderByDesc("id").last("LIMIT " + HISTORY))
            .reversed().forEach(m -> talk.add(message(m.role, m.content)));
      }
      talk.add(message(USER, question));
      long session = saveQuestion(sessionId, question, user);

      onStart.run();
      send.accept("session", Map.of("sessionId", String.valueOf(session)));
      answer(model, talk, found, session, user, stop, send);
    } finally {
      asking.remove(user.id());
    }
  }

  private static Map<String, String> message(String role, String content) {
    return Map.of("role", role, "content", content);
  }

  private long saveQuestion(Long sessionId, String question, CurrentUser user) {
    return tx.execute(t -> {
      ChatSession s = new ChatSession();
      if (sessionId == null) {
        s.userId = user.id();
        s.title = question.length() > 30 ? question.substring(0, 30) : question;
        sessions.insert(s);
      } else {
        s.id = sessionId;
        sessions.updateById(s); // 更新时间，排到最前
      }
      save(s.id, USER, question, null, null);
      return s.id;
    });
  }

  private long save(long session, String role, String content, List<Source> sources, Long callId) {
    ChatMessage m = new ChatMessage();
    m.sessionId = session;
    m.role = role;
    m.content = content;
    m.sources = sources == null ? null : json.writeValueAsString(sources);
    m.callLogId = callId;
    messages.insert(m);
    return m.id;
  }

  private void answer(AiModel model, List<Map<String, String>> talk, Facts found, long session, CurrentUser user, Stop stop,
      BiConsumer<String, Object> send) {
    long start = System.nanoTime();
    try {
      StringBuilder sent = new StringBuilder();
      String raw = client.stream(model, talk, stop, all -> {
        String visible = Prompts.visible(all);
        if (visible.length() <= sent.length()) return;
        String more = visible.substring(sent.length());
        sent.append(more);
        send.accept("delta", Map.of("text", more));
      });
      String text = Prompts.visible(raw);
      if (text.isBlank()) throw new ModelException("模型没有给出回答，请换个问法");
      List<Source> sources = Prompts.used(raw, found.items()).stream()
          .map(i -> new Source(i.date().equals(FactService.today()) ? i.fact().title() : i.fact().title() + " " + i.date(),
              i.fact().dataAt(), i.fact().path())).toList();
      long call = models.record(model, "CHAT", user, start, null, null);
      long id = save(session, ASSISTANT, text, sources, call);
      send.accept("sources", sources);
      send.accept("done", Map.of("messageId", String.valueOf(id)));
    } catch (ModelException e) {
      models.record(model, "CHAT", user, start, null, e.getMessage());
      send.accept("error", Map.of("message", e.getMessage()));
    } catch (RuntimeException e) {
      org.slf4j.LoggerFactory.getLogger(ChatService.class).error("回答出错", e);
      send.accept("error", Map.of("message", "系统出错，请重试"));
    }
  }
}
