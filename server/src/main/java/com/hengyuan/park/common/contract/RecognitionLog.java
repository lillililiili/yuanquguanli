package com.hengyuan.park.common.contract;

/** 问一条识别结果会不会存。M08 提供，M03 存抓拍图之前先问，不会存的就不存图。 */
public interface RecognitionLog {
  /** 没存过、看得懂、摄像机有登记、算法开着并且给这台摄像机开了，才返回真。参数同 {@link RecognitionReceived}。 */
  boolean wants(String source, String recordNo, String cameraChannelNo, String algorithmCode, String resultCode);
}
