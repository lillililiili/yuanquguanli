package com.hengyuan.park.common.db;

import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;

/** 发推送、调外部接口、传文件都放到事务提交后再做。没有事务时马上做。 */
public final class AfterCommit {
  private AfterCommit() {}

  public static void run(Runnable r) {
    if (!TransactionSynchronizationManager.isSynchronizationActive()) {
      r.run();
      return;
    }
    TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
      @Override
      public void afterCommit() {
        r.run();
      }
    });
  }
}
