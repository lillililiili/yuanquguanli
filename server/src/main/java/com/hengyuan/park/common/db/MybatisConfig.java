package com.hengyuan.park.common.db;

import com.baomidou.mybatisplus.annotation.DbType;
import com.baomidou.mybatisplus.core.handlers.MetaObjectHandler;
import com.baomidou.mybatisplus.extension.plugins.MybatisPlusInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.OptimisticLockerInnerInterceptor;
import com.baomidou.mybatisplus.extension.plugins.inner.PaginationInnerInterceptor;
import java.time.OffsetDateTime;
import org.apache.ibatis.reflection.MetaObject;
import org.apache.ibatis.annotations.Mapper;
import org.mybatis.spring.annotation.MapperScan;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@MapperScan(basePackages = "com.hengyuan.park", annotationClass = Mapper.class)
public class MybatisConfig {
  @Bean
  MybatisPlusInterceptor mybatisPlusInterceptor() {
    MybatisPlusInterceptor i = new MybatisPlusInterceptor();
    i.addInnerInterceptor(new TableOwnerInterceptor());
    i.addInnerInterceptor(new OptimisticLockerInnerInterceptor());
    PaginationInnerInterceptor page = new PaginationInnerInterceptor(DbType.POSTGRE_SQL);
    page.setMaxLimit(1000L);
    i.addInnerInterceptor(page);
    return i;
  }

  @Bean
  MetaObjectHandler timeFiller() {
    return new MetaObjectHandler() {
      @Override
      public void insertFill(MetaObject m) {
        OffsetDateTime now = OffsetDateTime.now();
        strictInsertFill(m, "createdAt", () -> now, OffsetDateTime.class);
        strictInsertFill(m, "updatedAt", () -> now, OffsetDateTime.class);
      }

      @Override
      public void updateFill(MetaObject m) {
        setFieldValByName("updatedAt", OffsetDateTime.now(), m);
      }
    };
  }
}
