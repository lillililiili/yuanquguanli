package com.hengyuan.park.m09access;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** 把通行码画成图片。直接放在返回里，不走网址，免得通行码留在访问日志里。 */
final class QrCode {
  private QrCode() {}

  static String dataUrl(String content) {
    BitMatrix m;
    try {
      m = new QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, 0, 0);
    } catch (WriterException e) {
      throw new IllegalStateException(e);
    }
    StringBuilder path = new StringBuilder();
    for (int y = 0; y < m.getHeight(); y++) {
      for (int x = 0; x < m.getWidth(); x++) if (m.get(x, y)) path.append('M').append(x).append(' ').append(y).append("h1v1h-1z");
    }
    String svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"240\" height=\"240\" viewBox=\"0 0 " + m.getWidth() + " "
        + m.getHeight() + "\" shape-rendering=\"crispEdges\"><path fill=\"#fff\" d=\"M0 0h" + m.getWidth() + "v" + m.getHeight()
        + "H0z\"/><path d=\"" + path + "\"/></svg>";
    return "data:image/svg+xml;base64," + Base64.getEncoder().encodeToString(svg.getBytes(StandardCharsets.UTF_8));
  }
}
