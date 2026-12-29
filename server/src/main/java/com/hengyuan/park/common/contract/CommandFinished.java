package com.hengyuan.park.common.contract;

/** 指令有结果了。M03 发，下指令的模块用 @EventListener 收，按 sourceType 认自己的。 */
public record CommandFinished(String commandNo, String sourceType, Long sourceId, boolean succeeded, String failReason) {}
