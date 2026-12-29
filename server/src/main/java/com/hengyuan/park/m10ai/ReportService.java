package com.hengyuan.park.m10ai;

import com.baomidou.mybatisplus.core.toolkit.Wrappers;
import com.baomidou.mybatisplus.extension.plugins.pagination.Page;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.api.ErrorCode;
import com.hengyuan.park.common.api.PageQuery;
import com.hengyuan.park.common.api.PageResult;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m10ai.Entities.AiModel;
import com.hengyuan.park.m10ai.Entities.Report;
import com.hengyuan.park.m10ai.Entities.ReportMapper;
import com.hengyuan.park.m10ai.FactService.Facts;
import com.hengyuan.park.m10ai.ModelClient.Answer;
import com.hengyuan.park.m10ai.ModelClient.ModelException;
import com.hengyuan.park.m10ai.ReportController.*;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.springframework.stereotype.Service;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.json.JsonMapper;

@Service
class ReportService {
  private static final Duration LIMIT = Duration.ofSeconds(18);
  private final ReportMapper mapper;
  private final FactService facts;
  private final ModelService models;
  private final ModelClient client;
  private final Prompts prompts;
  private final SystemSettings settings;
  private final UserDirectory users;
  private final JsonMapper json;
  private final TransactionTemplate tx;

  ReportService(ReportMapper mapper, FactService facts, ModelService models, ModelClient client, Prompts prompts,
      SystemSettings settings, UserDirectory users, JsonMapper json, TransactionTemplate tx) {
    this.mapper = mapper;
    this.facts = facts;
    this.models = models;
    this.client = client;
    this.prompts = prompts;
    this.settings = settings;
    this.users = users;
    this.json = json;
    this.tx = tx;
  }

  /** 日报是全园区的，只能看本人负责数据的角色不能看，也不能生成。 */
  private static void wholePark(CurrentUser user) {
    if (user.ownerFilter() != null) throw new BizException(ErrorCode.FORBIDDEN, "只能看本人负责的数据，看不了园区日报");
  }

  PageResult<ReportView> list(ReportType type, LocalDate date, PageQuery q, CurrentUser user) {
    wholePark(user);
    Page<Report> page = q.toPage(Map.of("createdAt", "created_at", "reportDate", "report_date"), "-createdAt");
    mapper.selectPage(page, Wrappers.<Report>query().eq(type != null, "type", type).eq(date != null, "report_date", date));
    return PageResult.of(page, r -> view(r, user));
  }

  ReportView get(long id, CurrentUser user) {
    wholePark(user);
    Report r = mapper.selectById(id);
    if (r == null) throw BizException.notFound();
    LogTarget.set("日报", r.reportDate + " 第 " + r.version + " 版", null);
    return view(r, user);
  }

  /** 看的人没有某项权限，就去掉那一块；小结可能写到了，也一起去掉。 */
  private ReportView view(Report r, CurrentUser user) {
    Content c = json.readValue(r.content, Content.class);
    List<Section> can = c.sections().stream().filter(s -> user.can(s.need())).toList();
    boolean all = can.size() == c.sections().size();
    UserBrief by = r.createdBy == null ? null : users.find(r.createdBy);
    return new ReportView(r.id, r.type, r.reportDate, r.version,
        new Content(all ? c.summary() : null, all ? c.modelName() : null, c.incomplete(), can), r.dataUntil,
        by == null ? null : by.realName(), r.createdAt);
  }

  ReportView create(ReportType type, LocalDate date, CurrentUser user) {
    wholePark(user);
    if (type != ReportType.DAILY) throw BizException.field("type", "现在只能生成日报");
    if (date.isAfter(FactService.today())) throw BizException.field("reportDate", "日期不能晚于今天");
    OffsetDateTime now = OffsetDateTime.now();
    Facts found = facts.collect(Set.of(date), user);
    if (found.items().isEmpty()) {
      throw new BizException(ErrorCode.WRONG_STATUS, found.failed() ? "数据没取到，请稍后重试" : "这一天没有数据，生成不了日报");
    }

    String summary = null;
    AiModel model = models.activeChat().orElse(null);
    if (model != null) summary = summary(model, date, found, user);

    Report r = new Report();
    r.type = type;
    r.reportDate = date;
    r.content = json.writeValueAsString(new Content(summary, summary == null ? null : model.name, found.failed(),
        found.items().stream().map(i -> new Section(i.need(), i.fact().title(), i.fact().dataAt(), i.fact().path(),
            i.fact().data().entrySet().stream().map(e -> new Item(e.getKey(), e.getValue())).toList())).toList()));
    OffsetDateTime end = date.plusDays(1).atStartOfDay(JsonConfig.BEIJING).toOffsetDateTime();
    r.dataUntil = end.isBefore(now) ? end : now;
    r.createdBy = user.id();
    tx.executeWithoutResult(t -> {
      mapper.lock();
      r.version = mapper.nextVersion(type, date);
      mapper.insert(r);
    });
    LogTarget.set("日报", date + " 第 " + r.version + " 版", null);
    return view(r, user);
  }

  /** 模型写不出来时，日报照样有数字，只是没有小结。 */
  private String summary(AiModel model, LocalDate date, Facts found, CurrentUser user) {
    long start = System.nanoTime();
    Answer a = null;
    String error = null;
    String text = null;
    try {
      a = client.chat(model, List.of(Map.of("role", "user", "content", prompts.report(settings.parkName(), date.toString(), found))), LIMIT);
      text = Prompts.visible(a.content());
    } catch (ModelException e) {
      error = e.getMessage();
    }
    models.record(model, "REPORT", user, start, a, error);
    return text == null || text.isBlank() ? null : text;
  }

  List<Line> lines(ReportView r) {
    List<Line> out = new ArrayList<>();
    if (r.content().summary() != null) out.add(new Line("小结", null, r.content().summary(), r.dataUntil()));
    r.content().sections().forEach(s -> s.data().forEach(d -> out.add(new Line(s.title(), d.name(), d.value(), s.dataAt()))));
    return out;
  }
}
