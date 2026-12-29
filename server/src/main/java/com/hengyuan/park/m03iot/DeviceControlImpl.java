package com.hengyuan.park.m03iot;

import com.hengyuan.park.common.contract.DeviceControl;
import org.springframework.stereotype.Service;

/** 给别的模块用的入口。单独成类，别的模块测试时可以整个换掉。 */
@Service
class DeviceControlImpl implements DeviceControl {
  private final CommandService commands;
  private final DeviceStates states;

  DeviceControlImpl(CommandService commands, DeviceStates states) {
    this.commands = commands;
    this.states = states;
  }

  @Override
  public String send(Command command) {
    return commands.send(command);
  }

  @Override
  public void changeOpenAlarms(long deviceId, int delta) {
    states.changeCounts(deviceId, delta, 0);
  }

  @Override
  public void changeOpenRepairs(long deviceId, int delta) {
    states.changeCounts(deviceId, 0, delta);
  }
}
