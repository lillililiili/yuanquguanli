package com.hengyuan.park.m08security;

import com.hengyuan.park.common.contract.RecognitionLog;
import org.apache.ibatis.annotations.Mapper;
import org.apache.ibatis.annotations.Param;
import org.apache.ibatis.annotations.Select;
import org.springframework.stereotype.Component;

@Component
class RecognitionHistory implements RecognitionLog {
  @Mapper
  interface Query {
    @Select("SELECT EXISTS (SELECT 1 FROM recognition_records WHERE source_record_no = #{no})")
    boolean has(@Param("no") String no);
  }

  private final Query query;

  RecognitionHistory(Query query) {
    this.query = query;
  }

  @Override
  public boolean has(String source, String recordNo) {
    return query.has(SignalReceiver.recordNo(source, recordNo));
  }
}
