package com.selo.messenger;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import java.io.File;

public class LivePhotoFlashActivity extends AppCompatActivity {
    public static final String EXTRA_FLASH_FILE = "selo_flash_file";
    public static final String EXTRA_FLASH_SENDER = "selo_flash_sender";
    private static final long AUTO_DISMISS_MS = 7000L;

    private final Handler dismissHandler = new Handler(Looper.getMainLooper());
    private final Runnable dismissRunnable = this::closeAndErase;
    private ImageView photoView;
    private TextView titleView;
    private Bitmap currentBitmap;

    @SuppressWarnings("deprecation")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        getWindow().setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        );

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                setShowWhenLocked(true);
                setTurnScreenOn(true);
            } else {
                getWindow().addFlags(
                    WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                    | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                );
            }
        } catch (Throwable ignored) {
        }

        buildLayout();
        renderIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        renderIntent(intent);
    }

    private void buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#020617"));
        int pad = dp(16);
        root.setPadding(pad, dp(36), pad, dp(28));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams headerLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        headerLp.bottomMargin = dp(12);
        header.setLayoutParams(headerLp);

        titleView = new TextView(this);
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        titleView.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        titleView.setLayoutParams(titleLp);
        header.addView(titleView);

        Button closeBtn = new Button(this);
        closeBtn.setText("Fechar");
        closeBtn.setAllCaps(false);
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setBackgroundColor(Color.parseColor("#0F766E"));
        closeBtn.setPadding(dp(14), dp(8), dp(14), dp(8));
        closeBtn.setOnClickListener(v -> closeAndErase());
        header.addView(closeBtn);

        root.addView(header);

        photoView = new ImageView(this);
        photoView.setScaleType(ImageView.ScaleType.FIT_CENTER);
        photoView.setBackgroundColor(Color.BLACK);
        LinearLayout.LayoutParams imgLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            0,
            1f
        );
        photoView.setLayoutParams(imgLp);
        photoView.setOnClickListener(v -> closeAndErase());
        root.addView(photoView);

        TextView footer = new TextView(this);
        footer.setText("Apaga sozinha em instantes · zero histórico salvo");
        footer.setTextColor(Color.parseColor("#94A3B8"));
        footer.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        footer.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams footerLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        footerLp.topMargin = dp(12);
        footer.setLayoutParams(footerLp);
        root.addView(footer);

        setContentView(root);
        try {
            WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            WindowInsetsControllerCompat controller =
                WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
            if (controller != null) {
                controller.setAppearanceLightStatusBars(false);
                controller.setAppearanceLightNavigationBars(false);
            }
            ViewCompat.setOnApplyWindowInsetsListener(root, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                int side = dp(16);
                view.setPadding(
                    bars.left + side,
                    Math.max(bars.top, dp(16)) + dp(8),
                    bars.right + side,
                    Math.max(bars.bottom, dp(16)) + dp(8)
                );
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(root);
        } catch (Throwable ignored) {
        }
    }

    private void renderIntent(Intent intent) {
        dismissHandler.removeCallbacks(dismissRunnable);
        if (intent == null) {
            closeAndErase();
            return;
        }

        String sender = intent.getStringExtra(EXTRA_FLASH_SENDER);
        if (sender == null || sender.trim().isEmpty()) {
            sender = "Contato";
        }
        titleView.setText("Flash ao vivo de " + sender.trim());

        String filePath = intent.getStringExtra(EXTRA_FLASH_FILE);
        Bitmap decoded = null;
        if (filePath != null && !filePath.isEmpty()) {
            File file = new File(filePath);
            try {
                if (file.exists()) {
                    decoded = BitmapFactory.decodeFile(file.getAbsolutePath());
                }
            } catch (Throwable ignored) {
            } finally {
                try {
                    file.delete();
                } catch (Throwable ignored) {
                }
            }
        }

        if (decoded == null) {
            closeAndErase();
            return;
        }

        Bitmap prev = currentBitmap;
        currentBitmap = decoded;
        photoView.setImageBitmap(decoded);
        photoView.setVisibility(View.VISIBLE);
        if (prev != null && prev != decoded && !prev.isRecycled()) {
            prev.recycle();
        }

        try {
            NotificationManagerCompat.from(this).cancel(SeloNotificationHelper.LIVE_NOTIF_ID);
        } catch (Throwable ignored) {
        }

        dismissHandler.postDelayed(dismissRunnable, AUTO_DISMISS_MS);
    }

    private void closeAndErase() {
        dismissHandler.removeCallbacks(dismissRunnable);
        try {
            NotificationManagerCompat.from(this).cancel(SeloNotificationHelper.LIVE_NOTIF_ID);
        } catch (Throwable ignored) {
        }
        if (photoView != null) {
            photoView.setImageDrawable(null);
        }
        if (currentBitmap != null && !currentBitmap.isRecycled()) {
            currentBitmap.recycle();
            currentBitmap = null;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                finishAndRemoveTask();
            } else {
                finish();
            }
        } catch (Throwable ignored) {
            finish();
        }
    }

    @Override
    protected void onDestroy() {
        dismissHandler.removeCallbacks(dismissRunnable);
        if (photoView != null) {
            photoView.setImageDrawable(null);
        }
        if (currentBitmap != null && !currentBitmap.isRecycled()) {
            currentBitmap.recycle();
            currentBitmap = null;
        }
        super.onDestroy();
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }
}
