package com.opentune.relay;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.net.ConnectivityManager;
import android.net.LinkProperties;
import android.net.Network;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Keeps the relay running: the loopback proxy (RelayServer) and a Cloudflare quick tunnel to it,
 * which gives the iPhone an HTTPS address that reaches this phone from anywhere.
 */
public final class RelayService extends Service {
    public static final String ACTION_START = "com.opentune.relay.START";
    public static final String ACTION_STOP = "com.opentune.relay.STOP";

    private static final String CHANNEL_ID = "relay";
    private static final int NOTIFICATION_ID = 1;
    private static final Pattern TUNNEL_URL = Pattern.compile("https://[a-z0-9-]+\\.trycloudflare\\.com");
    private static final String PREFS_NAME = "relay";
    private static final String PREF_RELAY_KEY = "relayKey";
    private static final Set<String> ALLOWED_ORIGINS = createAllowedOrigins();

    private RelayServer server;
    private Process tunnel;
    private Thread supervisor;
    private volatile boolean running;
    private volatile String lastError;
    private PowerManager.WakeLock wakeLock;
    private WifiManager.WifiLock wifiLock;

    public static void start(Context context) {
        context.startForegroundService(new Intent(context, RelayService.class).setAction(ACTION_START));
    }

    public static void stop(Context context) {
        context.startService(new Intent(context, RelayService.class).setAction(ACTION_STOP));
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            shutDown();
            stopSelf();
            return START_NOT_STICKY;
        }
        goForeground("Starting…");
        if (!running) startRelay();
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        shutDown();
        super.onDestroy();
    }

    private void startRelay() {
        running = true;
        RelayState.set(RelayState.Phase.STARTING, "Starting the relay…");
        acquireLocks();
        String relayKey = relayKey();
        RelayState.relayKey(relayKey);
        server = new RelayServer(ALLOWED_ORIGINS, relayKey,
                summary -> RelayState.request(summary, server == null ? 0 : server.requestCount()));
        supervisor = new Thread(this::superviseTunnel, "relay-tunnel");
        supervisor.start();
    }

    /** Runs cloudflared, and starts it again (with a new address) if it ever exits while the relay is on. */
    private void superviseTunnel() {
        long backoffMs = 3_000;
        while (running) {
            try {
                lastError = null;
                int port = server.start();
                runTunnel(port);
                backoffMs = 3_000;
            } catch (IOException e) {
                lastError = e.getMessage();
            }
            if (!running) break;
            String why = lastError;
            RelayState.set(RelayState.Phase.RETRYING, why == null ? "Tunnel stopped; reconnecting…" : "Tunnel stopped (" + why + "); reconnecting…");
            updateNotification("Reconnecting…");
            try {
                Thread.sleep(backoffMs);
            } catch (InterruptedException e) {
                break;
            }
            backoffMs = Math.min(backoffMs * 2, 60_000);
        }
    }

    private void runTunnel(int port) throws IOException {
        File binary = new File(getApplicationInfo().nativeLibraryDir, "libcloudflared.so");
        if (!binary.canExecute()) throw new IOException("cloudflared is missing from this build");
        ProcessBuilder builder = new ProcessBuilder(binary.getAbsolutePath(),
                "tunnel", "--no-autoupdate", "--url", "http://127.0.0.1:" + port, "--metrics", "127.0.0.1:0");
        builder.redirectErrorStream(true);
        builder.directory(getFilesDir());
        builder.environment().put("HOME", getFilesDir().getAbsolutePath());
        builder.environment().put("TMPDIR", getCacheDir().getAbsolutePath());
        builder.environment().put("SSL_CERT_DIR", "/system/etc/security/cacerts");
        builder.environment().put("NEPTUNE_DNS", dnsServers());
        Process process = builder.start();
        synchronized (this) {
            if (!running) {
                process.destroy();
                return;
            }
            tunnel = process;
        }

        try (BufferedReader output = new BufferedReader(new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
            String line;
            String url = null;
            while ((line = output.readLine()) != null) {
                Matcher match = TUNNEL_URL.matcher(line);
                if (url == null && match.find()) {
                    url = match.group();
                    RelayState.tunnel(url);
                }
                if (url != null && line.contains("Registered tunnel connection")) {
                    RelayState.set(RelayState.Phase.ONLINE, "Online");
                    RelayState.tunnel(url);
                    updateNotification("Online · " + url.replace("https://", ""));
                } else if (line.contains(" ERR ") || line.startsWith("failed")) {
                    lastError = trimLog(line);
                    if (url == null) RelayState.set(RelayState.Phase.STARTING, lastError);
                }
            }
        } finally {
            process.destroy();
            synchronized (this) {
                if (tunnel == process) tunnel = null;
            }
        }
    }

    /** The active network's DNS servers, then public ones, for the cloudflared DNS fix. */
    private String dnsServers() {
        Set<String> servers = new LinkedHashSet<>();
        ConnectivityManager connectivity = getSystemService(ConnectivityManager.class);
        Network network = connectivity == null ? null : connectivity.getActiveNetwork();
        LinkProperties link = network == null ? null : connectivity.getLinkProperties(network);
        if (link != null) {
            for (InetAddress address : link.getDnsServers()) {
                String host = address.getHostAddress();
                if (host == null) continue;
                int zone = host.indexOf('%');
                servers.add(zone < 0 ? host : host.substring(0, zone));
            }
        }
        servers.add("1.1.1.1");
        servers.add("8.8.8.8");
        return String.join(",", servers);
    }

    private String relayKey() {
        String existing = getSharedPreferences(PREFS_NAME, MODE_PRIVATE).getString(PREF_RELAY_KEY, null);
        if (existing != null) return existing;
        byte[] bytes = new byte[32];
        new SecureRandom().nextBytes(bytes);
        String generated = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(PREF_RELAY_KEY, generated).commit();
        return generated;
    }

    private static Set<String> createAllowedOrigins() {
        Set<String> origins = new HashSet<>();
        origins.add("https://hrishi025.github.io");
        origins.add("http://localhost:5173");
        origins.add("http://127.0.0.1:5173");
        return Collections.unmodifiableSet(origins);
    }

    private static String trimLog(String line) {
        int at = line.indexOf("ERR");
        String message = at < 0 ? line : line.substring(at + 3).trim();
        return message.length() > 140 ? message.substring(0, 140) + "…" : message;
    }

    private void shutDown() {
        running = false;
        synchronized (this) {
            if (tunnel != null) tunnel.destroy();
            tunnel = null;
        }
        if (supervisor != null) supervisor.interrupt();
        supervisor = null;
        if (server != null) server.stop();
        server = null;
        releaseLocks();
        RelayState.set(RelayState.Phase.STOPPED, "Stopped");
        stopForeground(STOP_FOREGROUND_REMOVE);
    }

    private void acquireLocks() {
        PowerManager power = getSystemService(PowerManager.class);
        if (power != null && wakeLock == null) {
            wakeLock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "NepTuneRelay:relay");
            wakeLock.setReferenceCounted(false);
            wakeLock.acquire();
        }
        WifiManager wifi = getApplicationContext().getSystemService(WifiManager.class);
        if (wifi != null && wifiLock == null) {
            wifiLock = wifi.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "NepTuneRelay:relay");
            wifiLock.setReferenceCounted(false);
            wifiLock.acquire();
        }
    }

    private void releaseLocks() {
        if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        wakeLock = null;
        if (wifiLock != null && wifiLock.isHeld()) wifiLock.release();
        wifiLock = null;
    }

    // ---- Notification ------------------------------------------------------------------------

    private void goForeground(String text) {
        createChannel();
        Notification notification = buildNotification(text);
        if (Build.VERSION.SDK_INT >= 34) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    private void updateNotification(String text) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null && running) manager.notify(NOTIFICATION_ID, buildNotification(text));
    }

    private Notification buildNotification(String text) {
        PendingIntent open = PendingIntent.getActivity(this, 1, new Intent(this, MainActivity.class),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop = PendingIntent.getService(this, 2, new Intent(this, RelayService.class).setAction(ACTION_STOP),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_relay)
                .setContentTitle("NepTune Relay")
                .setContentText(text)
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_stat_relay), "Stop", stop).build())
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .build();
    }

    private void createChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Relay status", NotificationManager.IMPORTANCE_LOW);
        channel.setDescription("Shown while the relay is running");
        manager.createNotificationChannel(channel);
    }
}
