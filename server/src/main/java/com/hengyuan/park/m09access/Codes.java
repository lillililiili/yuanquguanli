package com.hengyuan.park.m09access;

import com.hengyuan.park.common.json.TextEnum;

/** 通行的状态和分类，中文见 CONTEXT.md 第 3 节、docs/02 第 3.3 节。 */
final class Codes {
  private Codes() {}

  enum Direction implements TextEnum {
    IN("入园"), OUT("离园");
    private final String text;
    Direction(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum SubjectType implements TextEnum {
    PERSON("人员"), VEHICLE("车辆");
    private final String text;
    SubjectType(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum Method implements TextEnum {
    FACE("人脸识别"), CARD("工卡刷卡"), PLATE("车牌识别"), VISITOR_QR("访客二维码+人脸"), MANUAL("人工补登记");
    private final String text;
    Method(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum Result implements TextEnum {
    PASSED("通过"), DENIED("拒绝"), ALARM("告警");
    private final String text;
    Result(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum BookingStatus implements TextEnum {
    PENDING("待审批"), APPROVED("已审批"), REJECTED("已拒绝"), ARRIVED("已到访"), LEFT("已离园"), NO_SHOW("未到访");
    private final String text;
    BookingStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum PermitStatus implements TextEnum {
    NOT_ISSUED("未发放"), ACTIVE("已生效"), REVOKED("已收回");
    private final String text;
    PermitStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum ParkingStatus implements TextEnum {
    NONE("未分配"), ASSIGNED("已分配"), RELEASED("已释放");
    private final String text;
    ParkingStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  /** 预约里那辆车现在怎样。没填车牌的预约没有这一项。 */
  enum VehicleStatus implements TextEnum {
    NOT_IN("未入场"), IN_PARK("在场"), OUT("已出场");
    private final String text;
    VehicleStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum SpaceStatus implements TextEnum {
    FREE("空闲"), OCCUPIED("占用"), RESERVED("已预留");
    private final String text;
    SpaceStatus(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  enum UsageType implements TextEnum {
    GENERAL("普通"), VISITOR("访客优先"), LONG_TERM("员工长期");
    private final String text;
    UsageType(String text) { this.text = text; }
    @Override public String text() { return text; }
  }

  /** 检索结果里的人是谁。 */
  enum PersonKind implements TextEnum {
    EMPLOYEE("员工"), VISITOR("访客");
    private final String text;
    PersonKind(String text) { this.text = text; }
    @Override public String text() { return text; }
  }
}
