package com.hengyuan.park.m04event;

import com.hengyuan.park.common.file.FileController.FileView;
import com.hengyuan.park.common.file.FileService;
import com.hengyuan.park.common.json.JsonConfig;
import com.hengyuan.park.m04event.Views.*;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.List;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.stereotype.Component;
import org.springframework.web.util.HtmlUtils;

/** 事件归档包：一份能直接打开、能打印的处置记录，加识别抓拍图和现场照片。 */
@Component
class EventPackage {
  private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");
  private final FileService files;

  EventPackage(FileService files) {
    this.files = files;
  }

  void write(EventDetail e, Path to) throws IOException {
    try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(to), StandardCharsets.UTF_8)) {
      List<String> photos = new ArrayList<>();
      for (FileView f : e.files) {
        // 手机拍的照片常常重名，前面加序号
        String name = "现场照片/" + (photos.size() + 1) + "-" + f.fileName().replaceAll("[\\\\/:*?\"<>|]", "_");
        zip.putNextEntry(new ZipEntry(name));
        try (InputStream in = files.open(f.id())) {
          in.transferTo(zip);
        }
        zip.closeEntry();
        photos.add(name);
      }
      List<String> snapshots = new ArrayList<>();
      for (SnapshotView s : e.snapshots) {
        byte[] body;
        try (InputStream in = files.open(s.id())) {
          body = in.readAllBytes();
        }
        String name = "识别抓拍/" + (snapshots.size() + 1) + (body[0] == (byte) 0x89 ? ".png" : body[0] == 'R' ? ".webp" : ".jpg");
        zip.putNextEntry(new ZipEntry(name));
        zip.write(body);
        zip.closeEntry();
        snapshots.add(name);
      }
      zip.putNextEntry(new ZipEntry("处置记录.html"));
      zip.write(page(e, photos, snapshots).getBytes(StandardCharsets.UTF_8));
      zip.closeEntry();
    }
  }

  private static String page(EventDetail e, List<String> photos, List<String> snapshots) {
    StringBuilder b = new StringBuilder("""
        <!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>%s</title><style>
        body{font:14px/1.7 "Microsoft YaHei",sans-serif;max-width:800px;margin:24px auto;color:#17303a}
        h1{font-size:22px}h2{font-size:16px;margin:22px 0 8px}table{width:100%%;border-collapse:collapse}
        td,th{border:1px solid #cfdcda;padding:6px 10px;text-align:left;vertical-align:top;white-space:pre-wrap}
        th{background:#f2f7f6;font-weight:500;width:110px}img{max-width:48%%;margin:4px}
        figure{display:inline-block;width:48%%;margin:4px}figure div{position:relative}
        figure img{display:block;width:100%%;max-width:none;margin:0}figure i{position:absolute;border:2px solid #ffc53d}
        </style></head><body>""".formatted(esc(e.eventNo + " " + e.title)));
    b.append("<h1>").append(esc(e.title)).append("</h1><table>");
    row(b, "事件编号", e.eventNo);
    row(b, "类别、等级", e.category.text() + "，" + e.level.text());
    row(b, "位置", e.place());
    row(b, "设备", e.deviceName == null ? null : e.deviceName + "（" + e.assetNo + "）");
    row(b, "怎么发现的", e.source.text());
    row(b, "触发值", number(e.triggerValue, e.unit));
    row(b, "阈值", number(e.threshold, e.unit));
    row(b, "发现时间", time(e.occurredAt));
    row(b, "归档时间", time(e.archivedAt));
    row(b, "归档方式", e.closeType.text());
    row(b, "误报原因", e.falseAlarmReason);
    row(b, "工单", e.workOrderNo);
    row(b, "负责人", e.assigneeName);
    row(b, "处置结果", e.handleResult);
    row(b, "复核意见", e.reviewComment);
    b.append("</table>");
    if (!snapshots.isEmpty()) b.append("<h2>识别抓拍</h2>");
    for (int i = 0; i < snapshots.size(); i++) {
      SnapshotView s = e.snapshots.get(i);
      b.append("<figure><div><img src=\"").append(esc(snapshots.get(i))).append("\" alt=\"\">");
      if (s.box() != null) {
        b.append("<i style=\"left:%s%%;top:%s%%;width:%s%%;height:%s%%\"></i>".formatted(
            s.box().stream().map(x -> x.movePointRight(2).toPlainString()).toArray()));
      }
      b.append("</div><figcaption>").append(esc(s.cameraName())).append(" ").append(time(s.capturedAt())).append("</figcaption></figure>");
    }
    AnalysisView a = e.analysis;
    if (a != null) {
      b.append("<h2>研判</h2><table>");
      row(b, "风险", a.riskLevel().text());
      row(b, "结论", a.summary());
      row(b, "原因", String.join("\n", a.causes().stream()
          .map(c -> c.text() + (c.weightPct() == null ? "" : "（" + Views.plain(c.weightPct()).toPlainString() + "%）")).toList()));
      row(b, "处置建议", String.join("\n", a.suggestions()));
      b.append("</table>");
    }
    b.append("<h2>处理过程</h2><table>");
    for (TimelineView t : e.timelines) {
      b.append("<tr><td>").append(time(t.happenedAt())).append("</td><td>").append(esc(t.action())).append("</td><td>")
          .append(esc(t.operatorName())).append("</td><td>").append(t.content() == null ? "" : esc(t.content())).append("</td></tr>");
    }
    b.append("</table>");
    if (!photos.isEmpty()) b.append("<h2>现场照片</h2>");
    for (String p : photos) b.append("<img src=\"").append(esc(p)).append("\" alt=\"\">");
    return b.append("</body></html>").toString();
  }

  /** 没有的不写。 */
  private static void row(StringBuilder b, String name, String value) {
    if (value == null || value.isBlank()) return;
    b.append("<tr><th>").append(name).append("</th><td>").append(esc(value)).append("</td></tr>");
  }

  private static String number(java.math.BigDecimal v, String unit) {
    return v == null ? null : v.toPlainString() + (unit == null ? "" : unit);
  }

  private static String time(OffsetDateTime t) {
    return t.atZoneSameInstant(JsonConfig.BEIJING).format(TIME);
  }

  private static String esc(String s) {
    return HtmlUtils.htmlEscape(s, "UTF-8");
  }
}
