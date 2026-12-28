package id.falka.print;

import android.content.Intent;
import android.net.Uri;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;
import javax.net.ssl.HttpsURLConnection;

final class PrintTransfer {
    private static final int LIMIT = 8 * 1024 * 1024 + 28;

    static byte[] receive(Intent intent) throws Exception {
        Uri uri = intent.getData();
        if (uri == null || !"falkaprint".equals(uri.getScheme()) || !"label".equals(uri.getHost()))
            throw new IOException();
        List<String> path = uri.getPathSegments();
        String key = intent.getStringExtra("key");
        if (path.size() != 2 || key == null || !key.matches("[0-9a-f]{64}")
                || !path.get(1).matches("[0-9a-f-]{36}")) throw new IOException();
        String project = path.get(0);
        if (!project.equals("qsqkvysqvpkubvhvifcu") && !project.equals("ngbkgotiwvhalbstvarc"))
            throw new IOException();
        URL endpoint = new URL("https://" + project + ".supabase.co/functions/v1/print-transfer");
        long deadline = SystemClock.elapsedRealtime() + 90000;
        int delay = 500;
        while (SystemClock.elapsedRealtime() < deadline) {
            HttpsURLConnection connection = (HttpsURLConnection) endpoint.openConnection();
            try {
                connection.setInstanceFollowRedirects(false);
                connection.setConnectTimeout(8000);
                connection.setReadTimeout(15000);
                connection.setUseCaches(false);
                connection.setRequestMethod("POST");
                connection.setRequestProperty("x-print-id", path.get(1));
                connection.setRequestProperty("x-print-action", "take");
                int status = connection.getResponseCode();
                if (status == 200) {
                    try (InputStream stream = connection.getInputStream()) {
                        ByteArrayOutputStream output = new ByteArrayOutputStream();
                        byte[] buffer = new byte[16384];
                        int count;
                        while ((count = stream.read(buffer)) != -1) {
                            if (output.size() + count > LIMIT) throw new IOException();
                            output.write(buffer, 0, count);
                        }
                        return decrypt(output.toByteArray(), key);
                    }
                }
                if (status != 404) throw new IOException();
            } finally {
                connection.disconnect();
            }
            Thread.sleep(delay);
            delay = Math.min(3000, delay * 2);
        }
        throw new IOException();
    }

    static byte[] decrypt(byte[] data, String hex) throws Exception {
        if (data.length < 29) throw new IOException();
        byte[] key = new byte[32];
        for (int i = 0; i < key.length; i++)
            key[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"),
                new GCMParameterSpec(128, data, 0, 12));
        return cipher.doFinal(data, 12, data.length - 12);
    }
}