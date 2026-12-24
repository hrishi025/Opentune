package com.opentune.relay;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Set;

import org.junit.After;
import org.junit.Before;
import org.junit.Test;

public class RelayServerTest {
    private static final String ORIGIN = "https://hrishi025.github.io";
    private RelayServer server;
    private int port;

    @Before
    public void setUp() throws Exception {
        System.setProperty("sun.net.http.allowRestrictedHeaders", "true");
        server = new RelayServer(Set.of(ORIGIN), summary -> { });
        port = server.start();
    }

    @After
    public void tearDown() {
        server.stop();
    }

    @Test
    public void youtubeTargetsAreLimitedToPlayerPaths() {
        assertNotNull(RelayServer.youtubeTarget("https://music.youtube.com/youtubei/v1/search"));
        assertNotNull(RelayServer.youtubeTarget("https://www.youtube.com/sw.js_data"));
        assertNotNull(RelayServer.youtubeTarget("https://www.youtube.com/s/player/abc/base.js"));
        assertNull(RelayServer.youtubeTarget("http://music.youtube.com/youtubei/v1/search"));
        assertNull(RelayServer.youtubeTarget("https://music.youtube.com.evil.example/youtubei/v1/search"));
        assertNull(RelayServer.youtubeTarget("https://youtube.com/account"));
        assertNull(RelayServer.youtubeTarget("https://www.youtube.com/o/oauth2/token"));
        assertNull(RelayServer.youtubeTarget("https://www.youtube.com/tv"));
        assertNull(RelayServer.youtubeTarget("https://user@www.youtube.com/youtubei/v1/player"));
        assertNull(RelayServer.youtubeTarget("https://www.youtube.com:8443/youtubei/v1/player"));
    }

    @Test
    public void mediaTargetsAreLimitedToGoogleVideo() {
        assertNotNull(RelayServer.googleVideoTarget("https://rr1---sn.googlevideo.com/videoplayback"));
        assertNull(RelayServer.googleVideoTarget("http://rr1---sn.googlevideo.com/videoplayback"));
        assertNull(RelayServer.googleVideoTarget("https://evilgooglevideo.com/videoplayback"));
        assertNull(RelayServer.googleVideoTarget("https://rr1---sn.googlevideo.com.evil.example/videoplayback"));
    }

    @Test
    public void healthAnswersWithCorsForThePlayer() throws Exception {
        HttpURLConnection connection = open("/health", ORIGIN);
        assertEquals(200, connection.getResponseCode());
        assertEquals(ORIGIN, connection.getHeaderField("Access-Control-Allow-Origin"));
        assertTrue(read(connection.getInputStream()).contains("\"relay\":\"android\""));
    }

    @Test
    public void proxyRefusesOtherOriginsAndHosts() throws Exception {
        String youtube = URLEncoder.encode("https://www.youtube.com/sw.js_data", StandardCharsets.UTF_8);
        assertEquals(403, open("/api/proxy/youtube?url=" + youtube, null).getResponseCode());
        assertEquals(403, open("/api/proxy/youtube?url=" + youtube, "https://evil.example").getResponseCode());
        assertEquals(401, open("/api/proxy/youtube?url=" + youtube, ORIGIN).getResponseCode());
        assertEquals(401, open("/api/proxy/youtube?url=" + youtube, ORIGIN, "wrong-key").getResponseCode());
        String other = URLEncoder.encode("https://example.com/", StandardCharsets.UTF_8);
        assertEquals(400, open("/api/proxy/youtube?url=" + other, ORIGIN, "local-test-key").getResponseCode());
        assertEquals(400, open("/api/proxy/googlevideo?url=" + other, ORIGIN, "local-test-key").getResponseCode());
        assertEquals(404, open("/elsewhere", ORIGIN).getResponseCode());
    }

    @Test
    public void preflightEchoesRequestedHeaders() throws Exception {
        HttpURLConnection connection = open("/api/proxy/googlevideo", ORIGIN);
        connection.setRequestMethod("OPTIONS");
        connection.setRequestProperty("Access-Control-Request-Method", "POST");
        connection.setRequestProperty("Access-Control-Request-Headers", "content-type,range,x-neptune-relay-key");
        assertEquals(204, connection.getResponseCode());
        assertEquals("content-type,range,x-neptune-relay-key", connection.getHeaderField("Access-Control-Allow-Headers"));
        assertEquals(ORIGIN, connection.getHeaderField("Access-Control-Allow-Origin"));
    }

    @Test
    public void responseCopyRejectsUpstreamBodyShorterThanContentLength() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();

        try {
            server.copyResponseBody(new ByteArrayInputStream(new byte[]{1, 2, 3}), output, 4);
            throw new AssertionError("Expected an incomplete upstream response to fail");
        } catch (EOFException e) {
            assertTrue(e.getMessage().contains("3 of 4 bytes"));
            assertEquals(3, output.size());
        }
    }

    @Test
    public void responseCopyStopsAtTheDeclaredContentLength() throws Exception {
        ByteArrayOutputStream output = new ByteArrayOutputStream();

        long copied = server.copyResponseBody(new ByteArrayInputStream(new byte[]{1, 2, 3, 4}), output, 3);

        assertEquals(3, copied);
        assertEquals(3, output.size());
        assertEquals(3, server.bytesServed());
    }

    private HttpURLConnection open(String path, String origin) throws Exception {
        return open(path, origin, null);
    }

    private HttpURLConnection open(String path, String origin, String relayKey) throws Exception {
        HttpURLConnection connection = (HttpURLConnection) new URL("http://127.0.0.1:" + port + path).openConnection();
        if (origin != null) connection.setRequestProperty("Origin", origin);
        if (relayKey != null) connection.setRequestProperty("X-NepTune-Relay-Key", relayKey);
        return connection;
    }

    private static String read(InputStream in) throws Exception {
        try (InputStream stream = in) {
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }
}
