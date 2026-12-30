package com.hengyuan.park.common.file;

import com.hengyuan.park.common.api.ApiResponse;
import com.hengyuan.park.common.auth.Auth;
import com.hengyuan.park.common.auth.LoginOnly;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.time.OffsetDateTime;
import org.springframework.core.io.InputStreamResource;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

@RestController
@RequestMapping("/api/v1/files")
@LoginOnly
public class FileController {
  private final FileService files;

  FileController(FileService files) {
    this.files = files;
  }

  public record FileView(Long id, String fileName, String mimeType, long sizeBytes, String url, OffsetDateTime takenAt,
      OffsetDateTime attachedAt) {
    public static FileView of(FileEntity f) {
      return new FileView(f.id, f.fileName, f.mimeType, f.sizeBytes, "/api/v1/files/" + f.id, f.takenAt,
          f.bizId == null ? null : f.updatedAt);
    }
  }

  @PostMapping
  ApiResponse<FileView> upload(@RequestPart MultipartFile file, @RequestParam String bizType,
      @RequestParam(required = false) OffsetDateTime takenAt) throws IOException {
    return ApiResponse.ok(FileView.of(files.upload(bizType, file.getOriginalFilename(), file.getBytes(), takenAt, Auth.user())));
  }

  @GetMapping("/{id}")
  ResponseEntity<InputStreamResource> download(@PathVariable long id) {
    FileEntity f = files.require(id, Auth.user());
    boolean image = f.mimeType.startsWith("image/");
    ContentDisposition d = (image ? ContentDisposition.inline() : ContentDisposition.attachment())
        .filename(f.fileName, StandardCharsets.UTF_8).build();
    return ResponseEntity.ok().contentType(MediaType.parseMediaType(f.mimeType)).contentLength(f.sizeBytes)
        .header(HttpHeaders.CONTENT_DISPOSITION, d.toString()).body(new InputStreamResource(files.open(f)));
  }
}
