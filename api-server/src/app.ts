import cors from 'cors';
import express from 'express';
import { allowedOrigin, proxyGoogleVideo, proxyYouTube } from './proxy.js';

const app = express();

const corsOptions: cors.CorsOptions = {
  origin(origin, callback) {
    callback(null, origin && allowedOrigin(origin) ? origin : false);
  },
  credentials: false,
  methods: ['GET', 'POST', 'HEAD', 'OPTIONS'],
  exposedHeaders: ['Accept-Ranges', 'Content-Range', 'Content-Length', 'Content-Type', 'ETag', 'Last-Modified'],
};

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(cors(corsOptions));

app.get('/health', (_request, response) => {
  response.json({ status: 'ok', mode: 'anonymous', timestamp: new Date().toISOString() });
});

app.all('/api/proxy/youtube', express.raw({ type: '*/*', limit: '4mb' }), proxyYouTube);
app.all('/api/proxy/googlevideo', express.raw({ type: '*/*', limit: '8mb' }), proxyGoogleVideo);

app.use((_request, response) => {
  response.status(404).json({ error: 'Route not found' });
});

app.use((error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : 'Unknown error';
  console.error('Safari proxy request failed:', message);
  if (!response.headersSent) response.status(500).json({ error: 'Proxy request failed' });
});

export default app;
