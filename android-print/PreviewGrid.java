package id.falka.print;

import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.util.LruCache;
import android.view.View;
import android.view.ViewGroup;
import android.widget.BaseAdapter;
import android.widget.GridView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.util.concurrent.ExecutorService;

final class PreviewGrid extends GridView {
    interface Renderer {
        Bitmap render(int page);
    }

    private final ExecutorService worker;
    private final Renderer renderer;
    private final LruCache<Integer, Bitmap> cache = new LruCache<>(12);
    private final int gap;
    private int count;
    private volatile int generation;
    private int itemWidth;

    PreviewGrid(MainActivity screen, ExecutorService worker, Renderer renderer) {
        super(screen);
        this.worker = worker;
        this.renderer = renderer;
        gap = screen.dp(12);
        setHorizontalSpacing(gap);
        setVerticalSpacing(gap);
        setClipToPadding(false);
        setAdapter(new BaseAdapter() {
            @Override public int getCount() { return count; }
            @Override public Object getItem(int position) { return position; }
            @Override public long getItemId(int position) { return position; }

            @Override public View getView(int position, View recycled, ViewGroup parent) {
                LinearLayout card = (LinearLayout) recycled;
                if (card == null) {
                    card = new LinearLayout(screen);
                    card.setOrientation(LinearLayout.VERTICAL);
                    GradientDrawable shape = new GradientDrawable();
                    shape.setColor(screen.card);
                    shape.setCornerRadius(screen.dp(8));
                    shape.setStroke(1, screen.border);
                    card.setBackground(shape);
                    TextView caption = new TextView(screen);
                    caption.setTextColor(screen.foreground);
                    caption.setPadding(gap, 0, gap, 0);
                    caption.setGravity(android.view.Gravity.CENTER_VERTICAL);
                    card.addView(caption, new LinearLayout.LayoutParams(-1, screen.dp(36)));
                    ImageView image = new ImageView(screen);
                    image.setBackgroundColor(Color.WHITE);
                    card.addView(image);
                }
                TextView caption = (TextView) card.getChildAt(0);
                caption.setText("Halaman " + (position + 1) + " / " + count);
                ImageView image = (ImageView) card.getChildAt(1);
                image.setLayoutParams(new LinearLayout.LayoutParams(-1, itemWidth * 3 / 2));
                image.setTag(position);
                image.setContentDescription("Pratinjau halaman " + (position + 1));
                Bitmap saved = cache.get(position);
                image.setImageBitmap(saved);
                if (saved == null) prepare(image, position, generation);
                return card;
            }
        });
    }

    private void prepare(ImageView image, int position, int revision) {
        worker.execute(() -> {
            if (revision != generation) return;
            try {
                Bitmap page = renderer.render(position);
                post(() -> {
                    if (revision != generation) return;
                    cache.put(position, page);
                    if (Integer.valueOf(position).equals(image.getTag())) image.setImageBitmap(page);
                });
            } catch (RuntimeException error) {
                post(() -> {
                    if (revision == generation) ((MainActivity) getContext()).previewFailed();
                });
            }
        });
    }

    void showPages(int pages) {
        generation++;
        cache.evictAll();
        count = pages;
        layoutPages(getWidth(), getHeight());
        ((BaseAdapter) getAdapter()).notifyDataSetChanged();
        setSelection(0);
    }

    @Override protected void onSizeChanged(int width, int height, int oldWidth, int oldHeight) {
        super.onSizeChanged(width, height, oldWidth, oldHeight);
        int first = getFirstVisiblePosition();
        layoutPages(width, height);
        setSelection(first);
    }

    private void layoutPages(int width, int height) {
        if (width < 1 || height < 1) return;
        boolean landscape = getResources().getConfiguration().orientation
                == android.content.res.Configuration.ORIENTATION_LANDSCAPE;
        int columns = landscape && count > 1 ? Math.min(count, 3) : 1;
        int available = (width - gap * (columns - 1)) / columns;
        itemWidth = Math.max(1, Math.min(available, (height - gap) * 3 / 5));
        int inset = Math.max(0, (width - columns * itemWidth - gap * (columns - 1)) / 2);
        setPadding(inset, 0, inset, gap);
        setNumColumns(columns);
        setColumnWidth(itemWidth);
        setStretchMode(NO_STRETCH);
    }
}