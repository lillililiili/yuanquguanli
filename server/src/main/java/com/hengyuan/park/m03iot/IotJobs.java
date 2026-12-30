package com.hengyuan.park.m03iot;

import java.util.concurrent.TimeUnit;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.event.EventListener;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

/** M03 的定时任务。 */
@Component
class IotJobs {
  private final ReadingIngest ingest;
  private final DeviceStates states;
  private final CommandService commands;
  private final GatewayAlarms gateways;

  IotJobs(ReadingIngest ingest, DeviceStates states, CommandService commands, GatewayAlarms gateways) {
    this.ingest = ingest;
    this.states = states;
    this.commands = commands;
    this.gateways = gateways;
  }

  @EventListener(ApplicationReadyEvent.class)
  void onStart() {
    ingest.prepareDays();
  }

  @Scheduled(cron = "0 5 0,12 * * *", zone = "Asia/Shanghai")
  void prepareDays() {
    ingest.prepareDays();
  }

  /** 刚启动时先等 2 分钟，让网关有时间重新上报，不把全部设备误改成未知。 */
  @Scheduled(initialDelay = 120, fixedDelay = 30, timeUnit = TimeUnit.SECONDS)
  void refreshStates() {
    states.refresh();
    gateways.check();
  }

  @Scheduled(initialDelay = 20, fixedDelay = 60, timeUnit = TimeUnit.SECONDS)
  void rebuildHours() {
    for (int i = 0; i < 200 && ingest.rebuildHours() > 0; i++) { // 补传很多时分几批做完
    }
  }

  @Scheduled(initialDelay = 5, fixedDelay = 5, timeUnit = TimeUnit.SECONDS)
  void closeStaleCommands() {
    commands.closeStale();
  }
}
