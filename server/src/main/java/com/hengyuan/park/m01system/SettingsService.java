package com.hengyuan.park.m01system;

import com.hengyuan.park.common.ParkProperties;
import com.hengyuan.park.common.api.BizException;
import com.hengyuan.park.common.auth.CurrentUser;
import com.hengyuan.park.common.auth.Permission;
import com.hengyuan.park.common.contract.SystemSettings;
import com.hengyuan.park.common.contract.UserDirectory;
import com.hengyuan.park.common.contract.UserDirectory.UserBrief;
import com.hengyuan.park.common.log.LogTarget;
import com.hengyuan.park.m01system.Entities.SettingMapper;
import com.hengyuan.park.m01system.SettingsController.Settings;
import java.time.Duration;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.stream.Collectors;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.core.type.TypeReference;
import tools.jackson.databind.json.JsonMapper;

/** 系统设置。每项一行，没存过的用默认值。 */
@Service
class SettingsService implements SystemSettings {
  static final String IN_APP = "IN_APP";
  /** 事件等级，和 docs/02 第 3.3 节一致。 */
  private static final Map<String, String> LEVELS = levels();
  private static final String PARK_NAME = "parkName";
  private static final String SESSION_HOURS = "sessionHours";
  private static final String CHANNELS = "notifyChannels";
  private static final String RECEIVERS = "notifyReceivers";

  private final SettingMapper mapper;
  private final UserDirectory users;
  private final JsonMapper json;
  private final ParkProperties props;

  SettingsService(SettingMapper mapper, UserDirectory users, JsonMapper json, ParkProperties props) {
    this.mapper = mapper;
    this.users = users;
    this.json = json;
    this.props = props;
  }

  private static Map<String, String> levels() {
    Map<String, String> m = new LinkedHashMap<>();
    m.put("URGENT", "紧急");
    m.put("IMPORTANT", "重要");
    m.put("NORMAL", "一般");
    return m;
  }

  private <T> T read(String key, TypeReference<T> type, T fallback) {
    String v = mapper.find(key);
    return v == null ? fallback : json.readValue(v, type);
  }

  @Override
  public String parkName() {
    return read(PARK_NAME, new TypeReference<>() {}, "恒源园区");
  }

  /** 没勾“7 天内不用再登录”时，一次登录管多久。只影响之后的登录。 */
  Duration sessionTtl() {
    Integer hours = read(SESSION_HOURS, new TypeReference<Integer>() {}, null);
    return hours == null ? props.sessionTtl() : Duration.ofHours(hours);
  }

  @Override
  public List<String> notifyChannels() {
    return read(CHANNELS, new TypeReference<>() {}, List.of(IN_APP));
  }

  @Override
  public List<Long> notifyReceivers(String level) {
    return receivers(candidates()).getOrDefault(level, List.of()).stream().map(Long::valueOf).toList();
  }

  Settings get() {
    return new Settings(parkName(), (int) sessionTtl().toHours(), notifyChannels(), receivers(candidates()));
  }

  /** 能收事件通知的人：启用，并且能看事件。 */
  private Map<String, String> candidates() {
    return users.withPermission(Permission.EVENT_VIEW).stream()
        .collect(Collectors.toMap(u -> u.id().toString(), UserBrief::realName));
  }

  /** 后来停用或没了权限的人自动不算。 */
  private Map<String, List<String>> receivers(Map<String, String> candidates) {
    Map<String, List<String>> saved = read(RECEIVERS, new TypeReference<>() {}, Map.of());
    Map<String, List<String>> out = new LinkedHashMap<>();
    LEVELS.keySet().forEach(l -> out.put(l, saved.getOrDefault(l, List.of()).stream().filter(candidates::containsKey).toList()));
    return out;
  }

  @Transactional
  Settings save(Settings q, CurrentUser by) {
    LogTarget.set("系统设置", null, null);
    // Q09：先只做站内通知
    if (!Set.copyOf(q.notifyChannels()).equals(Set.of(IN_APP))) {
      throw BizException.field("notifyChannels", "现在只能用站内通知，短信还没接入");
    }
    if (!LEVELS.keySet().containsAll(q.notifyReceivers().keySet())) {
      throw BizException.field("notifyReceivers", "事件等级不对，请刷新后再试");
    }
    Map<String, String> candidates = candidates();
    Map<String, List<String>> receivers = new LinkedHashMap<>();
    for (String level : LEVELS.keySet()) {
      List<String> ids = q.notifyReceivers().get(level);
      receivers.put(level, ids == null ? List.of() : List.copyOf(new LinkedHashSet<>(ids.stream().filter(Objects::nonNull).toList())));
      if (!candidates.keySet().containsAll(receivers.get(level))) {
        throw BizException.field("notifyReceivers", "有人已停用或看不了事件，请刷新后重新选");
      }
    }
    mapper.lock();
    Settings old = get();
    String parkName = q.parkName().strip();
    List<String> changes = new ArrayList<>();
    if (!parkName.equals(old.parkName())) changes.add("园区名称：" + old.parkName() + " → " + parkName);
    if (!q.sessionHours().equals(old.sessionHours())) changes.add("登录有效：" + old.sessionHours() + " → " + q.sessionHours() + " 小时");
    LEVELS.forEach((level, text) -> {
      if (!Set.copyOf(receivers.get(level)).equals(Set.copyOf(old.notifyReceivers().get(level)))) {
        changes.add(text + "事件通知：" + (receivers.get(level).isEmpty() ? "无"
            : receivers.get(level).stream().map(candidates::get).collect(Collectors.joining("、"))));
      }
    });
    LogTarget.set("系统设置", null, changes.isEmpty() ? "没有变化" : String.join("；", changes));

    write(PARK_NAME, parkName, by);
    write(SESSION_HOURS, q.sessionHours(), by);
    write(CHANNELS, List.of(IN_APP), by);
    write(RECEIVERS, receivers, by);
    return get();
  }

  private void write(String key, Object value, CurrentUser by) {
    mapper.save(key, json.writeValueAsString(value), by.id());
  }
}
