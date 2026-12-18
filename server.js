import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './server/wsServer.js';
import { GameManager } from './server/gameManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function getLanIPs() {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) {
        ips.push({ iface: name, address: net.address });
      }
    }
  }
  return ips;
}

const gameManager = new GameManager();

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];

  if (urlPath === '/api/network-info') {
    const ips = getLanIPs();
    const payload = {
      port: PORT,
      lanUrls: ips.map((ip) => `http://${ip.address}:${PORT}`),
      rooms: gameManager.listPublicRooms(),
    };
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(payload));
    return;
  }

  let baseDir = PUBLIC_DIR;
  let relPath = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '');

  if (relPath.startsWith('shared/')) {
    baseDir = SHARED_DIR;
    relPath = relPath.slice('shared/'.length);
  }

  const resolved = path.resolve(baseDir, relPath);
  if (!resolved.startsWith(baseDir)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    res.end(data);
  });
});

attachWebSocketServer(server, (ws) => {
  gameManager.handleConnection(ws);
});

server.listen(PORT, '0.0.0.0', () => {
  const ips = getLanIPs();
  console.log('\n=================================================');
  console.log('   AMONG US: LAN EDITION SERVER RUNNING');
  console.log('=================================================');
  console.log(`   Local:   http://localhost:${PORT}`);
  if (ips.length > 0) {
    for (const ip of ips) {
      console.log(`   LAN (${ip.iface}): http://${ip.address}:${PORT}`);
    }
  } else {
    console.log('   LAN:     (No external IPv4 interface detected)');
  }
  console.log('=================================================\n');
});
