package com.hengyuan.park.common.contract;

import java.util.List;

/** 系统设置里别的模块要用的几项。M01 提供。 */
public interface SystemSettings {
  String parkName();

  /** 开着的通知方式：IN_APP 站内、SMS 短信。 */
  List<String> notifyChannels();

  /** 这个等级的事件通知谁，只含启用的账号。level：URGENT、IMPORTANT、NORMAL。 */
  List<Long> notifyReceivers(String level);
}
