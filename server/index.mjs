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
const MAX_MESSAGES_PER_SECOND = 40;
const ROOM_CODE_RE = /^[A-Z0-9]{3,12}$/;

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'microphone=(self), camera=(self), midi=(self)',
};

/**
 * @typedef {{ clients: Set<WebSocket>, lastState: string | null }} RoomEntry
 */
/** @type {Map<string, RoomEntry>} */
const rooms = new Map();
const stateKeys = [
  'mode', 'songId', 'isPlaying', 'tempoMultiplier', 'currentBeat', 'backingTrackEnabled',
  'metronomeEnabled', 'waitForNote', 'loopSectionId', 'harmonyPercent', 'updatedAt', 'liveJam',
];

function sanitizeRoomCode(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return ROOM_CODE_RE.test(cleaned) ? cleaned : null;
}

function isAllowedOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const host = req.headers.host;
  const forwardedHostRaw = req.headers['x-forwarded-host'];
  const forwardedHost =
    typeof forwardedHostRaw === 'string'
      ? forwardedHostRaw.split(',')[0].trim()
      : undefined;
  const allowedHosts = new Set([host, forwardedHost].filter(Boolean));
  if (allowedHosts.size === 0) return false;
  try {
    const parsedOrigin = new URL(origin);
    return allowedHosts.has(parsedOrigin.host);
  } catch {
    return false;
  }
}

function broadcastRoomPeers(roomCode) {
  const entry = rooms.get(roomCode);
  if (!entry) return;
  let displayCount = 0;
  let companionCount = 0;
  for (const client of entry.clients) {
    if (client.role === 'display') displayCount++;
    if (client.role === 'companion') companionCount++;
  }
  if (!displayCount) entry.lastState = null;
  const payload = JSON.stringify({
    type: 'peers',
    room: roomCode,
    count: entry.clients.size,
    peerCount: entry.clients.size,
    displayCount,
    companionCount,
  });
  for (const client of entry.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(payload);
    }
  }
}

function sendFile(req, res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || 'application/octet-stream';
  const isImmutable = filePath.includes(`${path.sep}assets${path.sep}`);
  const cacheControl = isImmutable
    ? 'public, max-age=31536000, immutable'
    : 'no-cache';

  const headers = {
    ...SECURITY_HEADERS,
    'Content-Type': mime,
    'Cache-Control': cacheControl,
  };

  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    res.end();
    return;
  }

  const stream = fs.createReadStream(filePath);
  stream.on('open', () => {
    res.writeHead(200, headers);
    stream.pipe(res);
  });
  stream.on('error', () => {
    if (!res.headersSent) {
      res.writeHead(404, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
    } else {
      res.destroy();
    }
  });
}

const server = http.createServer((req, res) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');

    if (url.pathname === '/healthz') {
      res.writeHead(200, {
        ...SECURITY_HEADERS,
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
      res.writeHead(405, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    let requestedPath;
    try {
      requestedPath = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }

    if (requestedPath === '/') requestedPath = '/index.html';

    const resolved = path.resolve(DIST_DIR, `.${requestedPath}`);
    if (!resolved.startsWith(DIST_DIR + path.sep) && resolved !== DIST_DIR) {
      res.writeHead(403, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
      sendFile(req, res, resolved);
      return;
    }

    const indexHtml = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(indexHtml)) {
      sendFile(req, res, indexHtml);
      return;
    }

    res.writeHead(503, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Frontend build not found. Run `pnpm build` first.');
  } catch {
    if (!res.headersSent) {
      res.writeHead(400, { ...SECURITY_HEADERS, 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
    } else {
      res.destroy();
    }
  }
});

const wss = new WebSocketServer({
  noServer: true,
  maxPayload: MAX_MESSAGE_BYTES,
});

server.on('upgrade', (req, socket, head) => {
  try {
    const url = new URL(req.url || '/', 'http://localhost');
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    if (!isAllowedOrigin(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const roomCode = sanitizeRoomCode(url.searchParams.get('room'));
    if (!roomCode) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const rawRole = url.searchParams.get('role');
    const role = rawRole === 'controller' || rawRole === 'companion' ? rawRole : 'display';

    const existing = rooms.get(roomCode);
    if (!existing && rooms.size >= MAX_ROOMS) {
      socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
      socket.destroy();
      return;
    }
    if (existing && existing.clients.size >= MAX_PEERS_PER_ROOM) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }

    // Only allocate the room inside `connection` after handshake succeeds.
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req, roomCode, role);
    });
  } catch {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
  }
});

wss.on('connection', (ws, _req, roomCode, role) => {
  let entry = rooms.get(roomCode);
  if (!entry) {
    if (rooms.size >= MAX_ROOMS) {
      ws.close(1013, 'Server busy');
      return;
    }
    entry = { clients: new Set(), primaryDisplay: null, lastState: null };
    rooms.set(roomCode, entry);
  }
  if (entry.clients.size >= MAX_PEERS_PER_ROOM) {
    ws.close(1013, 'Room full');
    return;
  }

  ws.isAlive = true;
  ws.role = role;
  ws.rateWindowStart = Date.now();
  ws.rateCount = 0;

  ws.on('pong', () => {
    ws.isAlive = true;
  });

  entry.clients.add(ws);
  if (role === 'display') entry.primaryDisplay ??= ws;
  broadcastRoomPeers(roomCode);

  if (entry.lastState && ws.readyState === WebSocket.OPEN) {
    ws.send(entry.lastState);
  }

  ws.on('message', (data) => {
    const now = Date.now();
    if (now - ws.rateWindowStart >= 1000) {
      ws.rateWindowStart = now;
      ws.rateCount = 0;
    }
    ws.rateCount++;
    if (ws.rateCount > MAX_MESSAGES_PER_SECOND) {
      return;
    }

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
        ws.send(JSON.stringify({ type: 'pong', ts: now }));
      }
      return;
    }

    if (parsed.type === 'state' && ws !== entry.primaryDisplay) return;
    if (!parsed.payload || typeof parsed.payload !== 'object') return;

    const msgId = typeof parsed.msgId === 'string' ? parsed.msgId.slice(0, 40) : undefined;
    const sanitized = JSON.stringify({
      type: parsed.type,
      room: roomCode,
      msgId,
      payload: parsed.type === 'state'
        ? Object.fromEntries(stateKeys.filter(key => Object.hasOwn(parsed.payload, key)).map(key => [key, parsed.payload[key]]))
        : parsed.payload,
    });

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
    if (entry.primaryDisplay === ws) {
      entry.primaryDisplay = [...entry.clients].find(client => client.role === 'display') ?? null;
      entry.lastState = null;
    }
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
