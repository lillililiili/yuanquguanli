package com.hengyuan.park.common.auth;

import java.util.List;

/** 13 项权限，含义见 CONTEXT.md 第 2 节。 */
public final class Permission {
  public static final String HOME_VIEW = "home:view";
  public static final String TWIN_VIEW = "twin:view";
  public static final String EVENT_VIEW = "event:view";
  public static final String ENERGY_VIEW = "energy:view";
  public static final String POWER_VIEW = "power:view";
  public static final String SECURITY_VIEW = "security:view";
  public static final String ACCESS_VIEW = "access:view";
  public static final String OPS_VIEW = "ops:view";
  public static final String DEVICE_CONTROL = "device:control";
  public static final String EVENT_DISPATCH = "event:dispatch";
  public static final String VISITOR_APPROVE = "visitor:approve";
  public static final String DATA_EXPORT = "data:export";
  public static final String SYSTEM_MANAGE = "system:manage";

  public static final List<String> ALL = List.of(HOME_VIEW, TWIN_VIEW, EVENT_VIEW, ENERGY_VIEW, POWER_VIEW,
      SECURITY_VIEW, ACCESS_VIEW, OPS_VIEW, DEVICE_CONTROL, EVENT_DISPATCH, VISITOR_APPROVE, DATA_EXPORT,
      SYSTEM_MANAGE);

  private Permission() {}
}
