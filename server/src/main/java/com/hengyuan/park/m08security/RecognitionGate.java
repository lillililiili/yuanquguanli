package com.hengyuan.park.m08security;

import com.hengyuan.park.common.auth.Tokens;
import com.hengyuan.park.common.contract.RecognitionLog;
import com.hengyuan.park.m08security.Codes.ResultCode;
import com.hengyuan.park.m08security.SecurityMapper.AlgorithmBrief;
import com.hengyuan.park.m08security.SecurityMapper.Channel;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Component;

/** 一条识别结果要不要收。M03 存图前问、SignalReceiver 存记录前查，都走这里。 */
@Component
class RecognitionGate implements RecognitionLog {
  @Mapper
  interface Query {
    @Select("SELECT EXISTS (SELECT 1 FROM recognition_records WHERE source_record_no = #{no})")
    boolean has(@Param("no") String no);
  }

  /** @param on 算法开着，并且给这台摄像机开了 */
  record Match(Channel camera, AlgorithmBrief algorithm, ResultCode result, boolean on) {}

  private final Query query;
  private final SecurityMapper mapper;

  RecognitionGate(Query query, SecurityMapper mapper) {
    this.query = query;
    this.mapper = mapper;
  }

  /** 摄像机、算法没登记，或不认识这种结果，返回 null。 */
  Match match(String cameraChannelNo, String algorithmCode, String resultCode) {
    ResultCode result = null;
    for (ResultCode r : ResultCode.values()) if (r.name().equals(resultCode)) result = r;
    Channel camera = mapper.channelByNo(cameraChannelNo);
    AlgorithmBrief algorithm = mapper.algorithmByCode(algorithmCode);
    if (result == null || camera == null || algorithm == null) return null;
    return new Match(camera, algorithm, result, algorithm.enabled() && mapper.assigned(camera.id(), algorithm.id()));
  }

  /** 存在 recognition_records.source_record_no 里的编号。 */
  static String recordNo(String source, String no) {
    String s = source + ":" + no;
    return s.length() > 80 ? Tokens.sha256(s) : s;
  }

  @Override
  public boolean wants(String source, String recordNo, String cameraChannelNo, String algorithmCode, String resultCode) {
    Match m = match(cameraChannelNo, algorithmCode, resultCode);
    return m != null && m.on() && !query.has(recordNo(source, recordNo));
  }
}
