package main

// Added by NepTune Relay when building cloudflared for Android (relay-android/cloudflared/).
//
// Android has no /etc/resolv.conf, so Go's built-in resolver asks [::1]:53, where nothing
// listens, and every lookup fails (cloudflare/cloudflared#1229). When the app passes
// NEPTUNE_DNS (the phone's own DNS servers, then public ones), queries go there instead.

import (
	"context"
	"net"
	"os"
	"strings"
	"sync/atomic"
	"time"
)

func init() {
	var servers []string
	for _, server := range strings.Split(os.Getenv("NEPTUNE_DNS"), ",") {
		server = strings.TrimSpace(server)
		if server == "" {
			continue
		}
		if _, _, err := net.SplitHostPort(server); err != nil {
			server = net.JoinHostPort(strings.Trim(server, "[]"), "53")
		}
		servers = append(servers, server)
	}
	if len(servers) == 0 {
		return
	}
	var next uint32
	dialer := &net.Dialer{Timeout: 5 * time.Second}
	net.DefaultResolver = &net.Resolver{
		PreferGo: true,
		// Go tries each configured server in turn; rotating through ours gives every query a fallback.
		Dial: func(ctx context.Context, network, _ string) (net.Conn, error) {
			var lastErr error
			for range servers {
				server := servers[int(atomic.AddUint32(&next, 1)-1)%len(servers)]
				conn, err := dialer.DialContext(ctx, network, server)
				if err == nil {
					return conn, nil
				}
				lastErr = err
			}
			return nil, lastErr
		},
	}
}
