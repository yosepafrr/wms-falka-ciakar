package id.falka.print;

import java.util.Arrays;

final class LabelTest {
    public static void main(String[] args) throws Exception {
        byte[] transfer = java.util.Base64.getDecoder().decode("AAAAAAAAAAAAAAAA6/cEe2BRRVqcj3DS/mLxtuoGJ2aXdcHG");
        String key = String.join("", java.util.Collections.nCopies(64, "0"));
        byte[] pdf = PrintTransfer.decrypt(transfer, key);
        if (!Arrays.equals(pdf, "%PDF-1.4".getBytes(java.nio.charset.StandardCharsets.US_ASCII)))
            throw new AssertionError("Format pengiriman PDF keliru");
        transfer[12] ^= 1;
        try {
            PrintTransfer.decrypt(transfer, key);
            throw new AssertionError("PDF yang berubah harus ditolak");
        } catch (javax.crypto.AEADBadTagException expected) {
            System.out.println("Uji pengiriman PDF lulus.");
        }
        int[] pixels = new int[800 * 1200];
        Arrays.fill(pixels, 0xffffff);
        pixels[0] = pixels[7] = pixels[pixels.length - 1] = 0;
        byte[] data = Label.encode(pixels, true);
        int start = data.length - 120000 - "\r\nPRINT 1,1\r\n".length();
        if ((data[start] & 255) != 126 || (data[start + 1] & 255) != 255 || (data[start + 119999] & 255) != 254)
            throw new AssertionError("Pemetaan piksel keliru " + data[start] + " " + data[start+1] + " " + data[start+119999]);
        Arrays.fill(pixels, 0x808080);
        byte[] mono = Label.encode(pixels, true);
        byte[] original = Label.encode(pixels, false);
        if (mono[start] != 0 || original[start] == 0 || original[start] == -1)
            throw new AssertionError("Mode gradasi keliru");
        Label.monochrome(pixels);
        if (pixels[0] != 0xff000000) throw new AssertionError("Pratinjau keliru");
        System.out.println("Uji bitmap 100 × 150 mm lulus.");
    }
}