package com.opentune.relay;

import android.os.Handler;
import android.os.Looper;

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;

/** What the relay is doing, shared between the service and the screen. Updates arrive on the main thread. */
public final class RelayState {
    public enum Phase { STOPPED, STARTING, ONLINE, RETRYING }

    public interface Observer {
        void onRelayState();
    }

    /** The web player the link and QR code open. */
    public static final String PLAYER_URL = "https://hrishi025.github.io/Opentune/player/";

    private static final Handler MAIN = new Handler(Looper.getMainLooper());
    private static final List<Observer> OBSERVERS = new CopyOnWriteArrayList<>();
    private static final ArrayDeque<String> RECENT = new ArrayDeque<>();

    private static volatile Phase phase = Phase.STOPPED;
    private static volatile String tunnelUrl;
    private static volatile String relayKey;
    private static volatile String detail = "";
    private static volatile long requests;

    private RelayState() {
    }

    public static Phase phase() {
        return phase;
    }

    public static String tunnelUrl() {
        return tunnelUrl;
    }

    public static String relayKey() {
        return relayKey;
    }

    public static String detail() {
        return detail;
    }

    public static long requests() {
        return requests;
    }

    /** The link to open on the iPhone: the player, told which relay to use. */
    public static String playerLink() {
        String url = tunnelUrl;
        String key = relayKey;
        return url == null || key == null ? null
                : PLAYER_URL + "#/?relay=" + android.net.Uri.encode(url) + "&relayKey=" + android.net.Uri.encode(key);
    }

    public static synchronized List<String> recent() {
        return new ArrayList<>(RECENT);
    }

    static void set(Phase newPhase, String newDetail) {
        phase = newPhase;
        detail = newDetail;
        if (newPhase == Phase.STOPPED || newPhase == Phase.STARTING) tunnelUrl = null;
        notifyObservers();
    }

    static void tunnel(String url) {
        tunnelUrl = url;
        notifyObservers();
    }

    static void relayKey(String key) {
        relayKey = key;
        notifyObservers();
    }

    static void request(String summary, long total) {
        synchronized (RelayState.class) {
            RECENT.addFirst(summary);
            while (RECENT.size() > 8) RECENT.removeLast();
        }
        requests = total;
        notifyObservers();
    }

    public static void observe(Observer observer) {
        OBSERVERS.add(observer);
    }

    public static void unobserve(Observer observer) {
        OBSERVERS.remove(observer);
    }

    private static void notifyObservers() {
        MAIN.post(() -> {
            for (Observer observer : OBSERVERS) observer.onRelayState();
        });
    }
}
