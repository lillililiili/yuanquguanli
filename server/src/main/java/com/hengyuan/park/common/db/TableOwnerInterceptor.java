package com.hengyuan.park.common.db;

import com.baomidou.mybatisplus.extension.plugins.inner.InnerInterceptor;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.apache.ibatis.executor.Executor;
import org.apache.ibatis.mapping.MappedStatement;

/** 模块写了别人的表，当场报错。归属见 docs/02 第 2.2 节。 */
public class TableOwnerInterceptor implements InnerInterceptor {
  private static final Pattern WRITE = Pattern.compile(
      "\\b(?:insert\\s+into|update(?!\\s+set\\b)|delete\\s+from|merge\\s+into|truncate(?:\\s+table)?)\\s+(?:only\\s+)?\"?(\\w+)\"?",
      Pattern.CASE_INSENSITIVE);
  private static final Pattern MODULE = Pattern.compile("^com\\.hengyuan\\.park\\.(common|m\\d\\d)");

  @Override
  public void beforeUpdate(Executor executor, MappedStatement ms, Object parameter) {
    check(ms.getId(), ms.getBoundSql(parameter).getSql());
  }

  /** @param statementId Mapper 方法全名，从包名看出是哪个模块 */
  static void check(String statementId, String sql) {
    Matcher m = MODULE.matcher(statementId);
    if (!m.find()) throw new IllegalStateException("看不出是哪个模块在写表：" + statementId);
    String module = m.group(1).equals("common") ? "G00" : m.group(1).toUpperCase();
    Matcher w = WRITE.matcher(sql);
    while (w.find()) {
      String table = w.group(1).toLowerCase();
      String owner = TableOwners.ownerOf(table);
      if (owner == null) throw new IllegalStateException("表 " + table + " 没有登记归属");
      if (!owner.equals(module)) {
        throw new IllegalStateException(module + " 不能写表 " + table + "，它归 " + owner + "：" + statementId);
      }
    }
  }
}
