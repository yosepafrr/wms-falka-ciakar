package id.falka.print;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.PendingIntent;
import android.content.*;
import android.graphics.*;
import android.graphics.pdf.PdfRenderer;
import android.hardware.usb.*;
import android.net.Uri;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public final class MainActivity extends Activity {
    private static final String USB = "id.falka.print.USB";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private UsbManager usb;
    private TextView status;
    private PreviewGrid preview;
    private Button open, sample, print, monochrome, original;
    private PdfRenderer pdf;
    private volatile int pages;
    private UsbDevice selected;
    private volatile boolean blackWhite = true;
    private boolean busy;
    int card, border, foreground;
    private int primary, onPrimary;

    private final BroadcastReceiver permission = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (selected == null || !USB.equals(intent.getAction())) return;
            if (usb.hasPermission(selected)) send();
            else finishJob("Izin USB ditolak. Pilih printer lagi.");
        }
    };

    int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void style(Button button, boolean active) {
        android.graphics.drawable.GradientDrawable shape = new android.graphics.drawable.GradientDrawable();
        shape.setCornerRadius(dp(6));
        shape.setColor(active ? primary : card);
        shape.setStroke(dp(1), active ? primary : border);
        button.setBackground(new android.graphics.drawable.RippleDrawable(
                android.content.res.ColorStateList.valueOf(0x339cc3ee), shape, null));
        button.setTextColor(active ? onPrimary : foreground);
    }

    private Button button(LinearLayout parent, String name, Runnable action) {
        Button button = new Button(this);
        button.setText(name);
        button.setAllCaps(false);
        button.setTextSize(15);
        button.setTypeface(Typeface.DEFAULT_BOLD);
        button.setOnClickListener(v -> action.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(48), 1);
        params.setMargins(dp(4), dp(4), dp(4), dp(4));
        parent.addView(button, params);
        style(button, false);
        return button;
    }

    private LinearLayout row(LinearLayout root) {
        LinearLayout row = new LinearLayout(this);
        root.addView(row);
        return row;
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        usb = getSystemService(UsbManager.class);
        if (Build.VERSION.SDK_INT >= 33)
            registerReceiver(permission, new IntentFilter(USB), RECEIVER_NOT_EXPORTED);
        else registerReceiver(permission, new IntentFilter(USB));
        String theme = getIntent().getStringExtra("theme");
        int mode = getResources().getConfiguration().uiMode;
        boolean dark = theme == null
                ? (mode & android.content.res.Configuration.UI_MODE_NIGHT_MASK)
                    == android.content.res.Configuration.UI_MODE_NIGHT_YES
                : "dark".equals(theme);
        card = dark ? 0xff18232d : 0xffffffff;
        border = dark ? 0xff2f3e4b : 0xffd5dde3;
        foreground = dark ? 0xffe6ecf1 : 0xff1b2733;
        primary = dark ? 0xff9cc3ee : 0xff1b3a5c;
        onPrimary = dark ? 0xff10263d : Color.WHITE;
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        root.setBackgroundColor(dark ? 0xff10181f : 0xffedf0f2);
        root.setPadding(dp(12), dp(8), dp(12), dp(8));
        root.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(dp(12) + insets.getSystemWindowInsetLeft(),
                    dp(8) + insets.getSystemWindowInsetTop(), dp(12) + insets.getSystemWindowInsetRight(),
                    dp(8) + insets.getSystemWindowInsetBottom());
            return insets;
        });
        getWindow().getDecorView().setSystemUiVisibility(dark ? 0 :
                View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        TextView title = new TextView(this);
        title.setText("Cetak Falka");
        title.setTextSize(22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(foreground);
        title.setPadding(dp(4), 0, dp(4), 0);
        root.addView(title);
        LinearLayout actions = row(root);
        open = button(actions, "Buka PDF", () -> startActivityForResult(
                new Intent(Intent.ACTION_OPEN_DOCUMENT).setType("application/pdf")
                    .addCategory(Intent.CATEGORY_OPENABLE), 1));
        sample = button(actions, "Label contoh", () -> load(null, null));
        status = new TextView(this);
        status.setTextColor(dark ? 0xffa9b8c4 : 0xff52616d);
        status.setTextSize(15);
        status.setPadding(dp(4), dp(6), dp(4), dp(10));
        status.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);
        root.addView(status);
        preview = new PreviewGrid(this, worker, index -> render(index, false));
        root.addView(preview, new LinearLayout.LayoutParams(-1, 0, 1));
        LinearLayout modes = row(root);
        monochrome = button(modes, "Hitam putih", () -> setMode(true));
        original = button(modes, "Warna asli", () -> setMode(false));
        print = button(row(root), "Cetak via USB", this::choosePrinter);
        style(print, true);
        setContentView(root);
        setMode(true);
        Intent intent = getIntent();
        Uri uri = intent.getData();
        if (Intent.ACTION_SEND.equals(intent.getAction()))
            uri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (uri != null && "falkaprint".equals(uri.getScheme())) {
            load(null, intent);
            setIntent(new Intent());
        } else if (uri != null) load(uri, null);
        else finishJob("Buka PDF resi atau coba label contoh. Ukuran 100 × 150 mm.");
    }

    private void setMode(boolean mono) {
        blackWhite = mono;
        style(monochrome, mono);
        style(original, !mono);
        monochrome.setSelected(mono);
        original.setSelected(!mono);
        if (pages > 0) {
            preview.showPages(pages);
            updateStatus();
        }
    }

    private void updateStatus() {
        status.setText(pages + " label · 100 × 150 mm · "
                + (blackWhite ? "Hitam putih" : "Warna asli di layar, gradasi hitam putih saat dicetak"));
        print.setText("Cetak " + pages + " label via USB");
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request == 1 && result == RESULT_OK && data != null && data.getData() != null)
            load(data.getData(), null);
    }

    private void controls(boolean working) {
        busy = working;
        open.setEnabled(!busy);
        sample.setEnabled(!busy);
        print.setEnabled(!busy && pages > 0);
        monochrome.setEnabled(!busy);
        original.setEnabled(!busy);
        print.setAlpha(print.isEnabled() ? 1 : 0.5f);
    }

    private void finishJob(String message) {
        selected = null;
        status.setText(message);
        controls(false);
    }

    void previewFailed() {
        pages = 0;
        preview.showPages(0);
        finishJob("Pratinjau gagal. Buka kembali PDF.");
    }

    private ParcelFileDescriptor receive(Intent intent) throws Exception {
        byte[] data = PrintTransfer.receive(intent);
        File file = File.createTempFile("label", ".pdf", getCacheDir());
        try {
            try (FileOutputStream output = new FileOutputStream(file)) {
                output.write(data);
            }
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        } finally {
            file.delete();
        }
    }

    private void load(Uri uri, Intent transfer) {
        controls(true);
        pages = 0;
        preview.showPages(0);
        status.setText(transfer != null ? "Menunggu label dari WMS…" : "Menyiapkan pratinjau…");
        worker.execute(() -> {
            try {
                if (pdf != null) pdf.close();
                pdf = null;
                if (transfer != null || uri != null) {
                    ParcelFileDescriptor file = transfer == null
                            ? getContentResolver().openFileDescriptor(uri, "r") : receive(transfer);
                    if (file == null) throw new IOException();
                    try {
                        pdf = new PdfRenderer(file);
                    } catch (Exception error) {
                        file.close();
                        throw error;
                    }
                }
                int count = pdf == null ? 1 : pdf.getPageCount();
                if (count < 1 || count > 100) throw new IOException();
                runOnUiThread(() -> {
                    if (isDestroyed()) return;
                    pages = count;
                    preview.showPages(count);
                    updateStatus();
                    controls(false);
                });
            } catch (Exception error) {
                runOnUiThread(() -> finishJob(transfer == null
                        ? "Gunakan PDF yang dapat dibuka dengan 1 sampai 100 halaman."
                        : "Label belum diterima. Kembali ke WMS dan buka PDF atau coba lagi."));
            }
        });
    }

    private Bitmap render(int index, boolean printing) {
        Bitmap image = Bitmap.createBitmap(Label.WIDTH, Label.HEIGHT, Bitmap.Config.ARGB_8888);
        image.eraseColor(Color.WHITE);
        if (pdf == null) {
            Canvas canvas = new Canvas(image);
            Paint paint = new Paint();
            paint.setTextSize(42);
            canvas.drawText("FALKA · LABEL UJI", 50, 120, paint);
            canvas.drawText("100 × 150 mm · 203 dpi", 50, 200, paint);
            canvas.drawText("Bukan resi pengiriman", 50, 280, paint);
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(3);
            canvas.drawRect(24, 24, 776, 1176, paint);
        } else {
            try (PdfRenderer.Page sheet = pdf.openPage(index)) {
                float scale = Math.min(768f / sheet.getWidth(), 1168f / sheet.getHeight());
                Matrix matrix = new Matrix();
                matrix.setScale(scale, scale);
                matrix.postTranslate((800 - scale * sheet.getWidth()) / 2,
                        (1200 - scale * sheet.getHeight()) / 2);
                sheet.render(image, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_PRINT);
            }
        }
        if (printing) return image;
        if (blackWhite) {
            int[] pixels = pixelsOf(image);
            Label.monochrome(pixels);
            image.setPixels(pixels, 0, Label.WIDTH, 0, 0, Label.WIDTH, Label.HEIGHT);
        }
        Bitmap thumbnail = Bitmap.createScaledBitmap(image, 400, 600, true);
        image.recycle();
        return thumbnail;
    }

    private int[] pixelsOf(Bitmap image) {
        int[] pixels = new int[Label.WIDTH * Label.HEIGHT];
        image.getPixels(pixels, 0, Label.WIDTH, 0, 0, Label.WIDTH, Label.HEIGHT);
        return pixels;
    }

    private UsbEndpoint output(UsbInterface port) {
        if (port.getInterfaceClass() != UsbConstants.USB_CLASS_PRINTER
                && port.getInterfaceClass() != UsbConstants.USB_CLASS_VENDOR_SPEC) return null;
        for (int i = 0; i < port.getEndpointCount(); i++) {
            UsbEndpoint endpoint = port.getEndpoint(i);
            if (endpoint.getType() == UsbConstants.USB_ENDPOINT_XFER_BULK
                    && endpoint.getDirection() == UsbConstants.USB_DIR_OUT) return endpoint;
        }
        return null;
    }

    private UsbInterface port(UsbDevice device) {
        for (int i = 0; i < device.getInterfaceCount(); i++) {
            UsbInterface candidate = device.getInterface(i);
            if (output(candidate) != null) return candidate;
        }
        return null;
    }

    private void choosePrinter() {
        java.util.ArrayList<UsbDevice> devices = new java.util.ArrayList<>();
        java.util.ArrayList<String> names = new java.util.ArrayList<>();
        for (UsbDevice device : usb.getDeviceList().values()) {
            if (port(device) == null) continue;
            devices.add(device);
            names.add(device.getProductName() + " · " + device.getVendorId() + ":" + device.getProductId());
        }
        if (devices.isEmpty()) {
            finishJob("Printer belum terdeteksi. Sambungkan XP-420B lewat USB OTG dan nyalakan printer.");
            return;
        }
        new AlertDialog.Builder(this).setTitle("Pilih XP-420B · Cetak " + pages + " label")
                .setItems(names.toArray(new String[0]), (dialog, index) -> {
                    selected = devices.get(index);
                    controls(true);
                    if (usb.hasPermission(selected)) send();
                    else usb.requestPermission(selected, PendingIntent.getBroadcast(this, 0,
                            new Intent(USB).setPackage(getPackageName()), PendingIntent.FLAG_IMMUTABLE));
                }).setNegativeButton("Batal", null).show();
    }

    private void send() {
        UsbDevice device = selected;
        selected = null;
        status.setText("Mengirim label…");
        worker.execute(() -> {
            int sent = 0;
            UsbDeviceConnection connection = usb.openDevice(device);
            try {
                UsbInterface port = port(device);
                if (connection == null || !connection.claimInterface(port, false)) throw new IOException();
                try {
                    for (int i = 0; i < pages; i++) {
                        Bitmap sheet = render(i, true);
                        byte[] data = Label.encode(pixelsOf(sheet), blackWhite);
                        sheet.recycle();
                        int offset = 0;
                        while (offset < data.length) {
                            int count = connection.bulkTransfer(output(port), data, offset,
                                    Math.min(16384, data.length - offset), 5000);
                            if (count <= 0) throw new IOException();
                            offset += count;
                        }
                        sent++;
                    }
                } finally {
                    connection.releaseInterface(port);
                }
                runOnUiThread(() -> finishJob("Data " + pages + " label terkirim. Periksa hasil cetak."));
            } catch (Exception error) {
                int completed = sent;
                runOnUiThread(() -> finishJob("USB terputus atau gagal. " + completed
                        + " label terkirim. Periksa printer sebelum mengulang."));
            } finally {
                if (connection != null) connection.close();
            }
        });
    }

    @Override protected void onDestroy() {
        unregisterReceiver(permission);
        worker.execute(() -> { if (pdf != null) pdf.close(); });
        worker.shutdown();
        super.onDestroy();
    }
}