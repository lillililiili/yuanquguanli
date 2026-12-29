package com.hengyuan.park.m07power;

import java.math.BigDecimal;
import java.time.OffsetDateTime;

/** 算出了某一分钟的园区负荷，M06 用它判断有没有超上限。补传的旧数据不发。 */
public record LoadMeasured(OffsetDateTime minute, BigDecimal loadKw) {}
