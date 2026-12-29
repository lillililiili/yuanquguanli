package com.hengyuan.park.common.contract;

/** 查识别记录存过没有。M08 提供，M03 存抓拍图之前先问一下，重发的就不再存一份图。 */
public interface RecognitionLog {
  /** source 和 recordNo 同 {@link RecognitionReceived}。 */
  boolean has(String source, String recordNo);
}
