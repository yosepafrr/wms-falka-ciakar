package id.falka.print;

import java.nio.charset.StandardCharsets;

final class Label {
    static final int WIDTH = 800;
    static final int HEIGHT = 1200;
    static final int ROW_BYTES = WIDTH / 8;

    private static final int[] DITHER = {
        0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5
    };

    private static int light(int color) {
        return 30 * ((color >> 16) & 255) + 59 * ((color >> 8) & 255) + 11 * (color & 255);
    }

    static void monochrome(int[] pixels) {
        for (int i = 0; i < pixels.length; i++)
            pixels[i] = light(pixels[i]) >= 16000 ? 0xffffffff : 0xff000000;
    }

    static byte[] encode(int[] pixels, boolean blackWhite) {
        if (pixels.length != WIDTH * HEIGHT) throw new IllegalArgumentException();
        byte[] start = ("SIZE 100 mm,150 mm\r\nGAP 2 mm,0 mm\r\nCLS\r\n"
                + "BITMAP 0,0,100,1200,0,").getBytes(StandardCharsets.US_ASCII);
        byte[] end = "\r\nPRINT 1,1\r\n".getBytes(StandardCharsets.US_ASCII);
        byte[] result = new byte[start.length + pixels.length / 8 + end.length];
        System.arraycopy(start, 0, result, 0, start.length);
        for (int i = 0; i < pixels.length; i++) {
            int threshold = blackWhite ? 16000 : (DITHER[(i / WIDTH % 4) * 4 + i % 4] * 1600 + 800);
            if (light(pixels[i]) >= threshold) result[start.length + i / 8] |= 128 >> (i % 8);
        }
        System.arraycopy(end, 0, result, result.length - end.length, end.length);
        return result;
    }
}