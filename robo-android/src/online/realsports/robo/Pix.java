package online.realsports.robo;

import java.nio.charset.StandardCharsets;
import java.util.Locale;

/** Pix Copia e Cola (BR Code) estático, igual ao public._pix_brcode do banco. */
final class Pix {
  private static String f(String id, String v) {
    return id + String.format(Locale.US, "%02d", v.getBytes(StandardCharsets.UTF_8).length) + v;
  }

  static String brcode(String chave, double valor, String nome) {
    String acc = f("00", "br.gov.bcb.pix") + f("01", chave);
    String s = "000201" + "010211" + f("26", acc) + "52040000" + "5303986"
        + f("54", String.format(Locale.US, "%.2f", valor)) + "5802BR" + f("59", nome)
        + "6006BRASIL" + "62110507RSSAQUE" + "6304";
    return s + crc16(s);
  }

  static String crc16(String s) {
    int crc = 0xFFFF;
    for (byte b : s.getBytes(StandardCharsets.UTF_8)) {
      crc ^= (b & 0xFF) << 8;
      for (int i = 0; i < 8; i++) crc = (crc & 0x8000) != 0 ? (crc << 1) ^ 0x1021 : crc << 1;
      crc &= 0xFFFF;
    }
    return String.format("%04X", crc);
  }
}
