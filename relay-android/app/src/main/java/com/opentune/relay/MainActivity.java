package com.opentune.relay;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import com.google.zxing.BarcodeFormat;
import com.google.zxing.EncodeHintType;
import com.google.zxing.WriterException;
import com.google.zxing.common.BitMatrix;
import com.google.zxing.qrcode.QRCodeWriter;

import java.util.Map;
import java.util.Collections;

/** One screen: start or stop the relay, and hand its link to the iPhone (QR code, copy, share). */
public final class MainActivity extends Activity implements RelayState.Observer {
    private static final int ACCENT = Color.rgb(250, 45, 72);

    private TextView status;
    private TextView detail;
    private ImageView qr;
    private TextView link;
    private Button toggle;
    private Button copy;
    private Button share;
    private Button battery;
    private TextView activity;
    private String shownLink;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(buildLayout());
    }

    @Override
    protected void onStart() {
        super.onStart();
        RelayState.observe(this);
        onRelayState();
    }

    @Override
    protected void onStop() {
        RelayState.unobserve(this);
        super.onStop();
    }

    @Override
    public void onRelayState() {
        RelayState.Phase phase = RelayState.phase();
        String playerLink = RelayState.playerLink();
        switch (phase) {
            case ONLINE:
                status.setText("Online");
                break;
            case STARTING:
                status.setText("Starting…");
                break;
            case RETRYING:
                status.setText("Reconnecting…");
                break;
            default:
                status.setText("Stopped");
        }
        status.setTextColor(phase == RelayState.Phase.ONLINE ? Color.rgb(28, 160, 80) : Color.DKGRAY);
        detail.setText(phase == RelayState.Phase.ONLINE
                ? "Scan the code with the iPhone camera, or send it the link. Open it in Safari once; the player remembers this relay until the link changes."
                : RelayState.detail());
        toggle.setText(phase == RelayState.Phase.STOPPED ? "Start relay" : "Stop relay");

        boolean ready = phase == RelayState.Phase.ONLINE && playerLink != null;
        qr.setVisibility(ready ? View.VISIBLE : View.GONE);
        link.setVisibility(ready ? View.VISIBLE : View.GONE);
        copy.setEnabled(ready);
        share.setEnabled(ready);
        if (ready && !playerLink.equals(shownLink)) {
            shownLink = playerLink;
            link.setText(playerLink);
            qr.setImageBitmap(qrCode(playerLink, dp(260)));
        }

        PowerManager power = getSystemService(PowerManager.class);
        battery.setVisibility(power != null && power.isIgnoringBatteryOptimizations(getPackageName()) ? View.GONE : View.VISIBLE);

        StringBuilder lines = new StringBuilder("Requests relayed: ").append(RelayState.requests());
        for (String line : RelayState.recent()) lines.append('\n').append(line);
        activity.setText(lines);
    }

    private void toggleRelay() {
        if (RelayState.phase() == RelayState.Phase.STOPPED) {
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
            }
            RelayService.start(this);
        } else {
            RelayService.stop(this);
        }
    }

    private void copyLink() {
        ClipboardManager clipboard = getSystemService(ClipboardManager.class);
        if (clipboard == null || shownLink == null) return;
        clipboard.setPrimaryClip(ClipData.newPlainText("NepTune relay link", shownLink));
        Toast.makeText(this, "Link copied", Toast.LENGTH_SHORT).show();
    }

    private void shareLink() {
        if (shownLink == null) return;
        Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, shownLink);
        startActivity(Intent.createChooser(send, "Send the player link"));
    }

    private void askToKeepRunning() {
        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName()));
        try {
            startActivity(intent);
        } catch (RuntimeException e) {
            startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
        }
    }

    private static Bitmap qrCode(String text, int size) {
        try {
            BitMatrix matrix = new QRCodeWriter().encode(text, BarcodeFormat.QR_CODE, size, size,
                    Collections.singletonMap(EncodeHintType.MARGIN, 1));
            int width = matrix.getWidth();
            int height = matrix.getHeight();
            int[] pixels = new int[width * height];
            for (int y = 0; y < height; y++) {
                for (int x = 0; x < width; x++) pixels[y * width + x] = matrix.get(x, y) ? Color.BLACK : Color.WHITE;
            }
            return Bitmap.createBitmap(pixels, width, height, Bitmap.Config.ARGB_8888);
        } catch (WriterException e) {
            return null;
        }
    }

    // ---- Layout ------------------------------------------------------------------------------

    private View buildLayout() {
        LinearLayout column = new LinearLayout(this);
        column.setOrientation(LinearLayout.VERTICAL);
        column.setPadding(dp(24), dp(32), dp(24), dp(32));

        TextView title = text("NepTune Relay", 28, Color.BLACK);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        column.addView(title);
        column.addView(text("Plays YouTube Music for the NepTune web player on your iPhone through this phone's connection, "
                + "so YouTube doesn't block it. Leave this phone plugged in and online.", 15, Color.GRAY), spaced(8));

        status = text("Stopped", 22, Color.DKGRAY);
        status.setTypeface(Typeface.DEFAULT_BOLD);
        column.addView(status, spaced(28));
        detail = text("", 15, Color.DKGRAY);
        column.addView(detail, spaced(6));

        toggle = button("Start relay", true);
        toggle.setOnClickListener(v -> toggleRelay());
        column.addView(toggle, spaced(20));

        qr = new ImageView(this);
        qr.setBackgroundColor(Color.WHITE);
        LinearLayout.LayoutParams qrParams = new LinearLayout.LayoutParams(dp(260), dp(260));
        qrParams.gravity = Gravity.CENTER_HORIZONTAL;
        qrParams.topMargin = dp(24);
        column.addView(qr, qrParams);

        link = text("", 13, Color.DKGRAY);
        link.setTextIsSelectable(true);
        column.addView(link, spaced(12));

        LinearLayout actions = new LinearLayout(this);
        copy = button("Copy link", false);
        copy.setOnClickListener(v -> copyLink());
        share = button("Share link", false);
        share.setOnClickListener(v -> shareLink());
        LinearLayout.LayoutParams half = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        half.setMarginEnd(dp(8));
        actions.addView(copy, half);
        actions.addView(share, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        column.addView(actions, spaced(12));

        battery = button("Keep running in the background", false);
        battery.setOnClickListener(v -> askToKeepRunning());
        column.addView(battery, spaced(12));

        activity = text("", 12, Color.GRAY);
        activity.setTypeface(Typeface.MONOSPACE);
        column.addView(activity, spaced(24));

        column.addView(text("The relay sends only anonymous YouTube requests; it never uses Google cookies or passwords. "
                + "Cloudflare carries the tunnel traffic and can see request metadata. Keep the QR link private. Its address "
                + "changes when the relay restarts; scan the new code then.", 12, Color.GRAY), spaced(20));

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Color.rgb(248, 248, 250));
        scroll.setFitsSystemWindows(true);
        scroll.addView(column);
        return scroll;
    }

    private TextView text(String value, int sp, int color) {
        TextView view = new TextView(this);
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setLineSpacing(0, 1.15f);
        return view;
    }

    private Button button(String label, boolean primary) {
        Button button = new Button(this);
        button.setText(label);
        button.setAllCaps(false);
        button.setTextColor(primary ? Color.WHITE : ACCENT);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(14));
        shape.setColor(primary ? ACCENT : Color.rgb(255, 232, 236));
        button.setBackground(shape);
        return button;
    }

    private LinearLayout.LayoutParams spaced(int topDp) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        params.topMargin = dp(topDp);
        return params;
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }
}
