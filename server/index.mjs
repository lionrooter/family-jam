import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DIST_DIR = path.resolve(__dirname, '..', 'dist');
const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '0.0.0.0';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const MAX_ROOMS = 100;
const MAX_PEERS_PER_ROOM = 16;
const MAX_MESSAGE_BYTES = 16 * 1024;
const ROOM_CODE_RE = /^[A-Z0-9]{3,12}$/;

/**
 * @typedef {{ clients: Set<WebSocket>, lastState: string | null }} RoomEntry
 */
/** @type {Map<string, RoomEntry>} */
const rooms = new Map();

function sanitizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_CODE_RE.test(cleaned) ? cleaned : null;
}

function broadcastRoomPeers(roomCode) {
  const entry = rooms.get(roomCode);
  if (!entry) return;
  const payload = JSON.stringify({
    type: 'peers',
    room: roomCode,
    count: entry.clients.size,
  });
  for (const client of entry.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function sendFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutable = filePath.includes(`${path.sep}assets${path.sep}`);
  const cacheControl = isImmutable
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  res.writeHead(200, {
    'Content-Type': mime,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

  if (url.pathname === '/healthz') {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    });
    res.end(
      JSON.stringify({
        ok: true,
        service: 'family-jam',
        rooms: rooms.size,
        uptimeSec: Math.round(process.uptime()),
      })
    );
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let requestedPath = decodeURIComponent(url.pathname);
  if (requestedPath === '/') requestedPath = '/index.html';

  const resolved = path.resolve(DIST_DIR, `.${requestedPath}`);
  if (!resolved.startsWith(DIST_DIR + path.sep) && resolved !== DIST_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
    sendFile(res, resolved);
    return;
  }

  // SPA fallback to index.html
  const indexHtml = path.join(DIST_DIR, 'index.html');
  if (fs.existsSync(indexHtml)) {
    sendFile(res, indexHtml);
    return;
  }

  res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Frontend build not found. Run `pnpm build` first.');
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_MESSAGE_BYTES,
});

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const roomCode = sanitizeRoomCode(url.searchParams.get('room'));
  if (!roomCode) {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return;
  }

  let entry = rooms.get(roomCode);
  if (!entry) {
    if (rooms.size >= MAX_ROOMS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    entry = { clients: new Set(), lastState: null };
    rooms.set(roomCode, entry);
  }

  if (entry.clients.size >= MAX_PEERS_PER_ROOM) {
    socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit('connection', ws, req, roomCode);
  });
});

wss.on('connection', (ws, _req, roomCode) => {
  const entry = rooms.get(roomCode);
  if (!entry) {
    ws.close(1011, 'Room unavailable');
    return;
  }

  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });

  entry.clients.add(ws);
  broadcastRoomPeers(roomCode);

  if (entry.lastState && ws.readyState === WebSocket.OPEN) {
    ws.send(entry.lastState);
  }

  ws.on('message', (data) => {
    const raw = typeof data === 'string' ? data : data.toString('utf8');
    if (raw.length > MAX_MESSAGE_BYTES) return;

    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return;
    }

    if (!parsed || typeof parsed !== 'object') return;
    if (parsed.type !== 'state' && parsed.type !== 'command' && parsed.type !== 'ping') {
      return;
    }

    if (parsed.type === 'ping') {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
      }
      return;
    }

    const sanitized = JSON.stringify({ ...parsed, room: roomCode });
    if (parsed.type === 'state') {
      entry.lastState = sanitized;
    }

    for (const peer of entry.clients) {
      if (peer !== ws && peer.readyState === WebSocket.OPEN) {
        peer.send(sanitized);
      }
    }
  });

  ws.on('close', () => {
    entry.clients.delete(ws);
    if (entry.clients.size === 0) {
      rooms.delete(roomCode);
    } else {
      broadcastRoomPeers(roomCode);
    }
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);

server.on('close', () => {
  clearInterval(heartbeat);
});

server.listen(PORT, HOST, () => {
  console.log(`Family Jam server listening on http://${HOST}:${PORT}`);
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    clearInterval(heartbeat);
    wss.close(() => {
      server.close(() => process.exit(0));
    });
  });
}
