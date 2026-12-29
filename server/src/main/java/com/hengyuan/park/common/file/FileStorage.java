package com.hengyuan.park.common.file;

import com.hengyuan.park.common.ParkProperties;
import java.io.InputStream;
import java.net.URI;
import java.time.Duration;
import org.springframework.stereotype.Component;
import software.amazon.awssdk.auth.credentials.AwsBasicCredentials;
import software.amazon.awssdk.auth.credentials.StaticCredentialsProvider;
import software.amazon.awssdk.core.sync.RequestBody;
import software.amazon.awssdk.http.urlconnection.UrlConnectionHttpClient;
import software.amazon.awssdk.regions.Region;
import software.amazon.awssdk.services.s3.S3Client;
import software.amazon.awssdk.services.s3.model.NoSuchBucketException;

/** 文件本体存对象存储，走 S3 接口。换别家存储只改配置。 */
@Component
public class FileStorage {
  private final S3Client s3;
  private final String bucket;

  FileStorage(ParkProperties props) {
    ParkProperties.Storage c = props.storage();
    this.bucket = c.bucket();
    this.s3 = S3Client.builder().endpointOverride(URI.create(c.endpoint())).region(Region.US_EAST_1)
        .credentialsProvider(StaticCredentialsProvider.create(AwsBasicCredentials.create(c.accessKey(), c.secretKey())))
        .httpClient(UrlConnectionHttpClient.builder().connectionTimeout(Duration.ofSeconds(3))
            .socketTimeout(Duration.ofSeconds(30)).build())
        .forcePathStyle(true).build();
  }

  void put(String key, byte[] body, String mimeType) {
    try {
      doPut(key, body, mimeType);
    } catch (NoSuchBucketException e) {
      s3.createBucket(b -> b.bucket(bucket));
      doPut(key, body, mimeType);
    }
  }

  private void doPut(String key, byte[] body, String mimeType) {
    s3.putObject(b -> b.bucket(bucket).key(key).contentType(mimeType), RequestBody.fromBytes(body));
  }

  InputStream open(String key) {
    return s3.getObject(b -> b.bucket(bucket).key(key));
  }

  void delete(String key) {
    s3.deleteObject(b -> b.bucket(bucket).key(key));
  }
}
