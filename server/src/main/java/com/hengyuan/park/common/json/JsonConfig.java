package com.hengyuan.park.common.json;

import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Collection;
import java.util.List;
import org.springframework.boot.jackson.autoconfigure.JsonMapperBuilderCustomizer;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.core.JsonGenerator;
import tools.jackson.databind.BeanDescription;
import tools.jackson.databind.SerializationConfig;
import tools.jackson.databind.SerializationContext;
import tools.jackson.databind.ValueSerializer;
import tools.jackson.databind.module.SimpleModule;
import tools.jackson.databind.ser.BeanPropertyWriter;
import tools.jackson.databind.ser.ValueSerializerModifier;
import tools.jackson.databind.util.NameTransformer;

/** 接口 JSON 的三条统一规则：编号转字符串、枚举带中文、时间带 +08:00。 */
@Configuration
public class JsonConfig {
  public static final ZoneId BEIJING = ZoneId.of("Asia/Shanghai");
  private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd'T'HH:mm:ssXXX");

  @Bean
  JsonMapperBuilderCustomizer parkJson() {
    SimpleModule m = new SimpleModule("park");
    m.addSerializer(OffsetDateTime.class, new ValueSerializer<OffsetDateTime>() {
      @Override
      public void serialize(OffsetDateTime v, JsonGenerator g, SerializationContext c) {
        g.writeString(v.atZoneSameInstant(BEIJING).format(TIME));
      }
    });
    m.setSerializerModifier(new Modifier());
    return b -> b.addModule(m);
  }

  static class Modifier extends ValueSerializerModifier {
    @Override
    public List<BeanPropertyWriter> changeProperties(SerializationConfig config, BeanDescription.Supplier desc,
        List<BeanPropertyWriter> props) {
      List<BeanPropertyWriter> out = new ArrayList<>();
      for (BeanPropertyWriter p : props) {
        String n = p.getName();
        Class<?> type = p.getType().getRawClass();
        boolean idName = n.equals("id") || n.endsWith("Id") || n.endsWith("Ids");
        boolean idType = type == Long.class || type == long.class || Collection.class.isAssignableFrom(type);
        out.add(idName && idType ? new IdWriter(p) : p);
        if (TextEnum.class.isAssignableFrom(type)) out.add(new TextWriter(p));
      }
      return out;
    }
  }

  /** 编号超过 16 位时浏览器会算错，统一返回字符串。 */
  static class IdWriter extends BeanPropertyWriter {
    IdWriter(BeanPropertyWriter base) {
      super(base);
    }

    @Override
    public void serializeAsProperty(Object bean, JsonGenerator g, SerializationContext c) throws Exception {
      Object v = get(bean);
      g.writeName(getName());
      if (v == null) g.writeNull();
      else if (v instanceof Collection<?> list) {
        g.writeStartArray();
        for (Object x : list) g.writeString(String.valueOf(x));
        g.writeEndArray();
      } else g.writeString(v.toString());
    }
  }

  static class TextWriter extends BeanPropertyWriter {
    TextWriter(BeanPropertyWriter base) {
      super(base, base.getFullName().withSimpleName(base.getName() + "Text"));
    }

    @Override
    public void serializeAsProperty(Object bean, JsonGenerator g, SerializationContext c) throws Exception {
      TextEnum v = (TextEnum) get(bean);
      g.writeName(getName());
      if (v == null) g.writeNull();
      else g.writeString(v.text());
    }

    @Override
    public BeanPropertyWriter rename(NameTransformer t) {
      return this;
    }
  }
}
