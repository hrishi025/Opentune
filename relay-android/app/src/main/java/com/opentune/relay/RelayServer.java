package com.opentune.relay;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicLong;

/**
 * The NepTune Safari relay: the same allowlisted, anonymous YouTube proxy as api-server/src/proxy.ts,
 * run from this phone so YouTube sees a home or mobile address instead of a data centre's.
 * It listens on loopback only; the Cloudflare tunnel is the one way in from outside.
 */
public final class RelayServer {
    public interface Listener {
        void onRequest(String summary);
    }

    private static final Set<String> YOUTUBE_ORIGINS = setOf("https://music.youtube.com", "https://www.youtube.com", "https://youtube.com");
    private static final Set<String> IDENTITY_HEADERS = setOf(
            "authorization", "cookie", "origin", "referer", "x-origin", "x-goog-authuser", "x-goog-pageid", "x-youtube-identity-token");
    private static final Set<String> YOUTUBE_REQUEST_HEADERS = setOf(
            "accept", "accept-language", "content-language", "content-type", "user-agent", "x-goog-api-key",
            "x-goog-api-format-version", "x-goog-visitor-id", "x-youtube-client-name", "x-youtube-client-version", "x-user-agent");
    private static final Set<String> STREAM_REQUEST_HEADERS = setOf("accept", "accept-language", "content-type", "range", "user-agent");
    private static final String[] RESPONSE_HEADERS = {
            "Accept-Ranges", "Cache-Control", "Content-Length", "Content-Range", "Content-Type", "ETag", "Last-Modified"};
    private static final String EXPOSED_HEADERS = "Accept-Ranges,Content-Range,Content-Length,Content-Type,ETag,Last-Modified";
    private static final String RELAY_KEY_HEADER = "x-neptune-relay-key";
    private static final Set<Integer> REDIRECT_CODES = setOf(301, 302, 303, 307, 308);
    private static final int MAX_HEADER_BYTES = 64 * 1024;
    private static final int MAX_BODY_BYTES = 8 * 1024 * 1024;
    private static final int API_READ_TIMEOUT_MS = 30_000;
    private static final int STREAM_READ_TIMEOUT_MS = 120_000;

    private final Set<String> allowedOrigins;
    private final byte[] relayKey;
    private final Listener listener;
    private final ExecutorService workers = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "relay-worker");
        thread.setDaemon(true);
        return thread;
    });
    private final AtomicLong requests = new AtomicLong();
    private final AtomicLong bytesOut = new AtomicLong();
    private volatile ServerSocket serverSocket;

    @SafeVarargs
    private static <T> Set<T> setOf(T... values) {
        return Collections.unmodifiableSet(new HashSet<>(Arrays.asList(values)));
    }

    public RelayServer(Set<String> allowedOrigins, Listener listener) {
        this(allowedOrigins, "local-test-key", listener);
    }

    public RelayServer(Set<String> allowedOrigins, String relayKey, Listener listener) {
        this.allowedOrigins = allowedOrigins;
        this.relayKey = relayKey.getBytes(StandardCharsets.UTF_8);
        this.listener = listener;
    }

    /** Starts listening on a free loopback port and returns it. */
    public synchronized int start() throws IOException {
        if (serverSocket != null) return serverSocket.getLocalPort();
        ServerSocket socket = new ServerSocket(0, 64, InetAddress.getByName("127.0.0.1"));
        serverSocket = socket;
        Thread acceptor = new Thread(() -> acceptLoop(socket), "relay-accept");
        acceptor.setDaemon(true);
        acceptor.start();
        return socket.getLocalPort();
    }

    public synchronized void stop() {
        ServerSocket socket = serverSocket;
        serverSocket = null;
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
                // Already closed.
            }
        }
        workers.shutdownNow();
    }

    public long requestCount() {
        return requests.get();
    }

    public long bytesServed() {
        return bytesOut.get();
    }

    private void acceptLoop(ServerSocket socket) {
        while (!socket.isClosed()) {
            try {
                Socket client = socket.accept();
                workers.execute(() -> handle(client));
            } catch (IOException e) {
                if (socket.isClosed()) return;
            }
        }
    }

    // ---- One exchange ------------------------------------------------------------------------

    private static final class Request {
        String method;
        String path;
        final Map<String, String> query = new LinkedHashMap<>();
        final Map<String, String> headers = new LinkedHashMap<>();
        byte[] body = new byte[0];

        String header(String name) {
            return headers.get(name);
        }
    }

    private void handle(Socket client) {
        try (Socket socket = client) {
            socket.setSoTimeout(60_000);
            InputStream in = new BufferedInputStream(socket.getInputStream());
            OutputStream out = socket.getOutputStream();
            Request request;
            try {
                request = readRequest(in);
            } catch (IOException e) {
                sendJson(out, 400, null, "{\"error\":\"Malformed request\"}");
                return;
            }
            if (request == null) return;
            requests.incrementAndGet();
            route(request, out);
        } catch (IOException ignored) {
            // The browser or tunnel went away mid-response.
        }
    }

    private void route(Request request, OutputStream out) throws IOException {
        String origin = request.header("origin");
        String corsOrigin = origin != null && allowedOrigins.contains(origin) ? origin : null;

        if ("OPTIONS".equals(request.method)) {
            StringBuilder head = new StringBuilder("HTTP/1.1 204 No Content\r\n");
            if (corsOrigin != null) {
                appendCors(head, corsOrigin);
                head.append("Access-Control-Allow-Methods: GET,POST,HEAD,OPTIONS\r\n");
                String asked = request.header("access-control-request-headers");
                if (asked != null) head.append("Access-Control-Allow-Headers: ").append(asked).append("\r\n");
                head.append("Access-Control-Max-Age: 600\r\n");
            }
            head.append("Content-Length: 0\r\nConnection: close\r\n\r\n");
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
            return;
        }

        switch (request.path) {
            case "/health":
                sendJson(out, 200, corsOrigin, "{\"status\":\"ok\",\"mode\":\"anonymous\",\"relay\":\"android\"}");
                return;
            case "/api/proxy/youtube":
                if (corsOrigin == null) {
                    sendJson(out, 403, null, "{\"error\":\"Origin is not allowed\"}");
                    return;
                }
                if (!hasValidRelayKey(request)) {
                    sendJson(out, 401, corsOrigin, "{\"error\":\"Missing or invalid relay key\"}");
                    return;
                }
                proxy(request, out, corsOrigin, false);
                return;
            case "/api/proxy/googlevideo":
                if (corsOrigin == null) {
                    sendJson(out, 403, null, "{\"error\":\"Origin is not allowed\"}");
                    return;
                }
                if (!hasValidRelayKey(request)) {
                    sendJson(out, 401, corsOrigin, "{\"error\":\"Missing or invalid relay key\"}");
                    return;
                }
                proxy(request, out, corsOrigin, true);
                return;
            default:
                sendJson(out, 404, corsOrigin, "{\"error\":\"Route not found\"}");
        }
    }

    private boolean hasValidRelayKey(Request request) {
        String supplied = request.header(RELAY_KEY_HEADER);
        return supplied != null && MessageDigest.isEqual(relayKey, supplied.getBytes(StandardCharsets.UTF_8));
    }

    private void proxy(Request request, OutputStream out, String corsOrigin, boolean stream) throws IOException {
        if (corsOrigin == null) {
            sendJson(out, 403, null, "{\"error\":\"This relay only accepts requests from the configured web player\"}");
            return;
        }
        if (!"GET".equals(request.method) && !"POST".equals(request.method) && !"HEAD".equals(request.method)) {
            sendJson(out, 405, corsOrigin, "{\"error\":\"Only GET, POST, and HEAD are supported\"}");
            return;
        }
        String raw = request.query.get("url");
        URI target = raw == null ? null : (stream ? googleVideoTarget(raw) : youtubeTarget(raw));
        if (target == null) {
            sendJson(out, 400, corsOrigin, stream
                    ? "{\"error\":\"The URL is not an allowed Google video stream\"}"
                    : "{\"error\":\"The URL is not an allowed YouTube API or bootstrap endpoint\"}");
            return;
        }

        HttpURLConnection upstream;
        try {
            upstream = fetchWithSafeRedirects(target, request, stream);
        } catch (IOException e) {
            sendJson(out, 502, corsOrigin, stream
                    ? "{\"error\":\"Google video stream proxy failed\"}"
                    : "{\"error\":\"YouTube did not accept the anonymous request\"}");
            listener.onRequest((stream ? "media" : "api") + " failed: " + e.getClass().getSimpleName());
            return;
        }
        try {
            long bytes = pipeResponse(upstream, request, out, corsOrigin);
            listener.onRequest((stream ? "media " : "api ") + upstream.getResponseCode() + " "
                    + target.getHost() + target.getPath() + " · " + bytes + " bytes");
        } catch (DownstreamDisconnectedException e) {
            listener.onRequest((stream ? "media" : "api") + " downstream disconnected");
        } catch (IOException e) {
            String failure = e instanceof EOFException ? "truncated response" : e.getClass().getSimpleName();
            listener.onRequest((stream ? "media" : "api") + " failed: " + failure);
            throw e;
        } finally {
            upstream.disconnect();
        }
    }

    // ---- Allowlists (kept in step with api-server/src/proxy.ts) -------------------------------

    static URI youtubeTarget(String value) {
        URI target = parseHttps(value);
        if (target == null) return null;
        String origin = "https://" + target.getHost().toLowerCase(Locale.ROOT);
        if (!YOUTUBE_ORIGINS.contains(origin)) return null;
        String path = target.getRawPath() == null ? "" : target.getRawPath();
        boolean allowed = path.startsWith("/youtubei/") || path.equals("/sw.js_data") || path.equals("/iframe_api")
                || path.startsWith("/s/player/") || path.startsWith("/api/jnn/");
        return allowed ? target : null;
    }

    static URI googleVideoTarget(String value) {
        URI target = parseHttps(value);
        if (target == null) return null;
        String host = target.getHost().toLowerCase(Locale.ROOT);
        return host.equals("googlevideo.com") || host.endsWith(".googlevideo.com") ? target : null;
    }

    private static URI parseHttps(String value) {
        try {
            URI target = new URI(value);
            if (!"https".equalsIgnoreCase(target.getScheme()) || target.getHost() == null) return null;
            if (target.getRawUserInfo() != null || target.getPort() != -1) return null;
            return target;
        } catch (Exception e) {
            return null;
        }
    }

    // ---- Upstream ----------------------------------------------------------------------------

    private static Map<String, String> forwardedHeaders(Request request, URI target, boolean stream) {
        Map<String, String> headers = new LinkedHashMap<>();
        Set<String> allowed = stream ? STREAM_REQUEST_HEADERS : YOUTUBE_REQUEST_HEADERS;
        for (Map.Entry<String, String> entry : request.headers.entrySet()) {
            String key = entry.getKey();
            if (IDENTITY_HEADERS.contains(key)) continue;
            boolean streamExtra = stream && (key.startsWith("x-goog-") || key.startsWith("x-youtube-") || key.equals("x-user-agent"));
            if (allowed.contains(key) || streamExtra) headers.put(key, entry.getValue());
        }
        headers.put("accept-encoding", "identity");
        String path = target.getRawPath() == null ? "" : target.getRawPath();
        String origin = "https://" + target.getHost().toLowerCase(Locale.ROOT);
        if (stream) {
            String query = target.getRawQuery() == null ? "" : "&" + target.getRawQuery() + "&";
            if (!query.contains("&c=VISIONOS&")) {
                headers.put("origin", "https://www.youtube.com");
                headers.put("referer", "https://www.youtube.com/");
            }
        } else if (path.startsWith("/youtubei/")) {
            headers.put("origin", origin);
            headers.put("referer", origin + "/");
            headers.put("x-origin", origin);
        } else if (path.startsWith("/api/jnn/")) {
            headers.put("origin", "https://www.youtube.com");
            headers.put("referer", "https://www.youtube.com/");
        }
        return headers;
    }

    private static HttpURLConnection fetchWithSafeRedirects(URI target, Request request, boolean stream) throws IOException {
        URI current = target;
        String method = request.method;
        byte[] body = "GET".equals(method) || "HEAD".equals(method) ? null : request.body;
        for (int hop = 0; hop <= 3; hop++) {
            HttpURLConnection connection = (HttpURLConnection) current.toURL().openConnection();
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setConnectTimeout(15_000);
            // SABR/media responses can be paced; metadata requests should still fail quickly.
            connection.setReadTimeout(stream ? STREAM_READ_TIMEOUT_MS : API_READ_TIMEOUT_MS);
            connection.setRequestMethod(method);
            for (Map.Entry<String, String> header : forwardedHeaders(request, current, stream).entrySet()) {
                connection.setRequestProperty(header.getKey(), header.getValue());
            }
            if (body != null) {
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(body.length);
                try (OutputStream upload = connection.getOutputStream()) {
                    upload.write(body);
                }
            }
            int status = connection.getResponseCode();
            if (!REDIRECT_CODES.contains(status)) return connection;

            String location = connection.getHeaderField("Location");
            connection.disconnect();
            if (location == null) throw new IOException("Redirect without a location");
            URI next = stream ? googleVideoTarget(current.resolve(location).toString()) : youtubeTarget(current.resolve(location).toString());
            if (next == null) throw new IOException("Upstream redirect was outside the permitted hosts");
            if (status == 303 || ((status == 301 || status == 302) && "POST".equals(method))) {
                method = "GET";
                body = null;
            }
            current = next;
        }
        throw new IOException("Too many upstream redirects");
    }

    private long pipeResponse(HttpURLConnection upstream, Request request, OutputStream out, String corsOrigin) throws IOException {
        int status = upstream.getResponseCode();
        StringBuilder head = new StringBuilder("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        appendCors(head, corsOrigin);
        String length = null;
        for (String name : RESPONSE_HEADERS) {
            String value = upstream.getHeaderField(name);
            if (value == null) continue;
            if (name.equals("Content-Length")) length = value;
            head.append(name).append(": ").append(value).append("\r\n");
        }
        head.append("Connection: close\r\n\r\n");
        try {
            out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        } catch (IOException e) {
            throw new DownstreamDisconnectedException(e);
        }

        boolean noBody = "HEAD".equals(request.method) || status == 204 || status == 304;
        InputStream body = noBody ? null : (status >= 400 ? upstream.getErrorStream() : upstream.getInputStream());
        long bytes = 0;
        if (body != null) {
            long contentLength = length == null ? -1 : parseLong(length);
            try (InputStream in = body) {
                bytes = copyResponseBody(in, out, contentLength);
            }
        }
        try {
            out.flush();
        } catch (IOException e) {
            throw new DownstreamDisconnectedException(e);
        }
        return bytes;
    }

    long copyResponseBody(InputStream in, OutputStream out, long expectedLength) throws IOException {
        byte[] buffer = new byte[64 * 1024];
        boolean knownLength = expectedLength >= 0;
        long remaining = knownLength ? expectedLength : Long.MAX_VALUE;
        long copied = 0;
        while (remaining > 0) {
            int read = in.read(buffer, 0, (int) Math.min(buffer.length, remaining));
            if (read == -1) {
                if (knownLength && remaining > 0) {
                    throw new EOFException("Upstream closed after " + copied + " of " + expectedLength + " bytes");
                }
                break;
            }
            try {
                out.write(buffer, 0, read);
            } catch (IOException e) {
                throw new DownstreamDisconnectedException(e);
            }
            copied += read;
            bytesOut.addAndGet(read);
            if (knownLength) remaining -= read;
        }
        return copied;
    }

    private static final class DownstreamDisconnectedException extends IOException {
        DownstreamDisconnectedException(IOException cause) {
            super("Downstream disconnected", cause);
        }
    }

    // ---- HTTP plumbing -----------------------------------------------------------------------

    private static Request readRequest(InputStream in) throws IOException {
        String head = readHead(in);
        if (head == null || head.isEmpty()) return null;
        String[] lines = head.split("\r\n");
        String[] requestLine = lines[0].split(" ");
        if (requestLine.length < 3) throw new IOException("Bad request line");
        Request request = new Request();
        request.method = requestLine[0].toUpperCase(Locale.ROOT);
        String rawTarget = requestLine[1];
        int queryStart = rawTarget.indexOf('?');
        request.path = queryStart < 0 ? rawTarget : rawTarget.substring(0, queryStart);
        if (queryStart >= 0) {
            for (String pair : rawTarget.substring(queryStart + 1).split("&")) {
                if (pair.isEmpty()) continue;
                int eq = pair.indexOf('=');
                String key = URLDecoder.decode(eq < 0 ? pair : pair.substring(0, eq), "UTF-8");
                String value = eq < 0 ? "" : URLDecoder.decode(pair.substring(eq + 1), "UTF-8");
                request.query.putIfAbsent(key, value);
            }
        }
        for (int i = 1; i < lines.length; i++) {
            int colon = lines[i].indexOf(':');
            if (colon <= 0) continue;
            String name = lines[i].substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String value = lines[i].substring(colon + 1).trim();
            request.headers.merge(name, value, (a, b) -> a + ", " + b);
        }

        String encoding = request.header("transfer-encoding");
        String length = request.header("content-length");
        if (encoding != null && encoding.toLowerCase(Locale.ROOT).contains("chunked")) {
            request.body = readChunked(in);
        } else if (length != null) {
            long size = parseLong(length);
            if (size < 0 || size > MAX_BODY_BYTES) throw new IOException("Body too large");
            request.body = readExactly(in, (int) size);
        }
        return request;
    }

    /** The request line and headers, up to the blank line. */
    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream head = new ByteArrayOutputStream();
        int last = 0;
        int b;
        while ((b = in.read()) != -1) {
            head.write(b);
            if (head.size() > MAX_HEADER_BYTES) throw new IOException("Headers too large");
            last = (last << 8) | b;
            if (last == 0x0D0A0D0A) {
                byte[] bytes = head.toByteArray();
                return new String(bytes, 0, bytes.length - 4, StandardCharsets.ISO_8859_1);
            }
        }
        return head.size() == 0 ? null : head.toString(StandardCharsets.ISO_8859_1.name()).trim();
    }

    private static byte[] readExactly(InputStream in, int size) throws IOException {
        byte[] data = new byte[size];
        int offset = 0;
        while (offset < size) {
            int read = in.read(data, offset, size - offset);
            if (read == -1) throw new IOException("Body ended early");
            offset += read;
        }
        return data;
    }

    private static byte[] readChunked(InputStream in) throws IOException {
        ByteArrayOutputStream body = new ByteArrayOutputStream();
        while (true) {
            String sizeLine = readLine(in);
            int semicolon = sizeLine.indexOf(';');
            int size = Integer.parseInt((semicolon < 0 ? sizeLine : sizeLine.substring(0, semicolon)).trim(), 16);
            if (size == 0) {
                while (!readLine(in).isEmpty()) {
                    // Trailers are ignored.
                }
                return body.toByteArray();
            }
            if (size < 0 || body.size() + size > MAX_BODY_BYTES) throw new IOException("Body too large");
            body.write(readExactly(in, size));
            readLine(in);
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        int b;
        while ((b = in.read()) != -1 && b != '\n') {
            if (b != '\r') line.write(b);
            if (line.size() > 8192) throw new IOException("Line too long");
        }
        if (b == -1 && line.size() == 0) throw new IOException("Stream ended");
        return line.toString(StandardCharsets.ISO_8859_1.name());
    }

    private static void appendCors(StringBuilder head, String corsOrigin) {
        if (corsOrigin == null) return;
        head.append("Access-Control-Allow-Origin: ").append(corsOrigin).append("\r\n");
        head.append("Vary: Origin\r\n");
        head.append("Access-Control-Expose-Headers: ").append(EXPOSED_HEADERS).append("\r\n");
    }

    private static void sendJson(OutputStream out, int status, String corsOrigin, String json) throws IOException {
        byte[] body = json.getBytes(StandardCharsets.UTF_8);
        StringBuilder head = new StringBuilder("HTTP/1.1 ").append(status).append(' ').append(reason(status)).append("\r\n");
        appendCors(head, corsOrigin);
        head.append("Content-Type: application/json; charset=utf-8\r\n")
                .append("Content-Length: ").append(body.length).append("\r\n")
                .append("Cache-Control: no-store\r\nConnection: close\r\n\r\n");
        out.write(head.toString().getBytes(StandardCharsets.ISO_8859_1));
        out.write(body);
        out.flush();
    }

    private static long parseLong(String value) {
        try {
            return Long.parseLong(value.trim());
        } catch (NumberFormatException e) {
            return -1;
        }
    }

    private static String reason(int status) {
        switch (status) {
            case 200: return "OK";
            case 204: return "No Content";
            case 206: return "Partial Content";
            case 304: return "Not Modified";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 416: return "Range Not Satisfiable";
            case 502: return "Bad Gateway";
            default: return status < 400 ? "OK" : "Error";
        }
    }
}
