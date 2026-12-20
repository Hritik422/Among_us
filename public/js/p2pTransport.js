import { GameManager } from '/engine/gameManager.js';

const PEER_PREFIX = 'amongus-lan-v2-';
const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

const PEER_CONFIG = {
  debug: 0,
  config: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun2.l.google.com:19302' },
      { urls: 'stun:global.stun.twilio.com:3478' },
    ],
  },
};

function randomCode() {
  let code = '';
  for (let i = 0; i < 4; i++) {
    code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
  }
  return code;
}

let peerJsPromise = null;
export function loadPeerJS() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (peerJsPromise) return peerJsPromise;

  const loadScript = (src) =>
    new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = () => (window.Peer ? resolve(window.Peer) : reject(new Error('PeerJS did not initialize')));
      s.onerror = () => reject(new Error(`Failed to load ${src}`));
      document.head.appendChild(s);
    });

  peerJsPromise = loadScript('https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js')
    .catch(() => loadScript('https://cdn.jsdelivr.net/npm/peerjs@1.5.4/dist/peerjs.min.js'));
  return peerJsPromise;
}

class SimpleEmitter {
  constructor() {
    this._listeners = new Map();
  }
  on(ev, fn) {
    if (!this._listeners.has(ev)) this._listeners.set(ev, []);
    this._listeners.get(ev).push(fn);
  }
  emit(ev, ...args) {
    for (const fn of this._listeners.get(ev) || []) fn(...args);
  }
}

class LoopbackServerSocket extends SimpleEmitter {
  constructor(onServerSend) {
    super();
    this.onServerSend = onServerSend;
  }
  send(text) {
    this.onServerSend(text);
  }
  sendJSON(obj) {
    this.send(JSON.stringify(obj));
  }
  deliverFromClient(text) {
    this.emit('message', text);
  }
  close() {
    this.emit('close');
  }
}

class PeerDataSocket extends SimpleEmitter {
  constructor(conn) {
    super();
    this.conn = conn;
    this.closed = false;
    this.outQueue = [];

    // Attach listeners immediately (before conn.open) to avoid dropping early joinRoom frames!
    conn.on('data', (data) => {
      const text = typeof data === 'string' ? data : JSON.stringify(data);
      this.emit('message', text);
    });
    conn.on('open', () => {
      while (this.outQueue.length > 0 && this.conn.open && !this.closed) {
        this.conn.send(this.outQueue.shift());
      }
    });
    conn.on('close', () => this._handleClose());
    conn.on('error', () => this._handleClose());
  }

  send(text) {
    if (this.closed) return;
    if (this.conn.open) {
      try {
        this.conn.send(text);
      } catch {
        this._handleClose();
      }
    } else {
      if (this.outQueue.length < 40) this.outQueue.push(text);
    }
  }

  sendJSON(obj) {
    this.send(JSON.stringify(obj));
  }

  _handleClose() {
    if (this.closed) return;
    this.closed = true;
    this.outQueue = [];
    this.emit('close');
  }
}

export class P2PHostSession {
  constructor(onMessage) {
    this.onMessage = onMessage;
    this.peer = null;
    this.gameManager = new GameManager();
    this.hostSocket = new LoopbackServerSocket((text) => {
      try {
        this.onMessage(JSON.parse(text));
      } catch {
        // ignore
      }
    });
    this.gameManager.handleConnection(this.hostSocket);
    this.roomCode = null;
  }

  async start(initialCreateMsg) {
    const Peer = await loadPeerJS();

    for (let attempt = 0; attempt < 5; attempt++) {
      const code = randomCode();
      try {
        const peer = await this._openPeer(Peer, PEER_PREFIX + code);
        this.peer = peer;
        this.roomCode = code;

        // Register PeerDataSocket immediately on 'connection' so no initial packet is missed
        peer.on('connection', (conn) => {
          const adapter = new PeerDataSocket(conn);
          this.gameManager.handleConnection(adapter);
        });

        this.send({ ...initialCreateMsg, forcedRoomCode: code });
        return code;
      } catch (err) {
        if (err?.type === 'unavailable-id') continue;
        throw err;
      }
    }
    throw new Error('Could not reserve a P2P room code. Please try again.');
  }

  _openPeer(Peer, id) {
    return new Promise((resolve, reject) => {
      const peer = new Peer(id, PEER_CONFIG);
      const onOpen = () => {
        peer.off('error', onErr);
        resolve(peer);
      };
      const onErr = (err) => {
        peer.off('open', onOpen);
        try { peer.destroy(); } catch {}
        reject(err);
      };
      peer.once('open', onOpen);
      peer.once('error', onErr);
    });
  }

  send(obj) {
    this.hostSocket.deliverFromClient(JSON.stringify(obj));
  }

  close() {
    this.hostSocket.close();
    for (const room of this.gameManager.rooms.values()) {
      room.destroy();
    }
    this.gameManager.rooms.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
  }
}

export class P2PClientSession {
  constructor(onMessage, onDisconnect) {
    this.onMessage = onMessage;
    this.onDisconnect = onDisconnect;
    this.peer = null;
    this.conn = null;
  }

  async join(roomCode, joinMsg) {
    const Peer = await loadPeerJS();
    const cleanCode = String(roomCode || '').trim().toUpperCase();
    if (!cleanCode || cleanCode.length !== 4) {
      throw new Error('Enter a valid 4-letter room code.');
    }

    return new Promise((resolve, reject) => {
      const peer = new Peer(undefined, PEER_CONFIG);
      this.peer = peer;
      let settled = false;
      let retryTimer = null;

      const cleanupTimers = () => {
        clearTimeout(timeout);
        if (retryTimer) clearInterval(retryTimer);
      };

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          cleanupTimers();
          this.close();
          reject(new Error(`Could not connect to room "${cleanCode}". Host may be behind a strict firewall or room closed.`));
        }
      }, 14000);

      peer.on('open', () => {
        const conn = peer.connect(PEER_PREFIX + cleanCode, { reliable: true, serialization: 'raw' });
        this.conn = conn;
        const payload = JSON.stringify({ ...joinMsg, roomCode: cleanCode });

        conn.on('open', () => {
          conn.send(payload);
          let retries = 0;
          retryTimer = setInterval(() => {
            if (settled || !conn.open || retries >= 3) {
              clearInterval(retryTimer);
              return;
            }
            retries++;
            conn.send(payload);
          }, 1200);
        });

        conn.on('data', (data) => {
          let msg;
          try {
            msg = typeof data === 'string' ? JSON.parse(data) : data;
          } catch {
            return;
          }

          if (!settled && (msg.type === 'joined' || msg.type === 'error')) {
            settled = true;
            cleanupTimers();
            if (msg.type === 'error') {
              this.close();
              reject(new Error(msg.message || 'Unable to join room.'));
              return;
            }
            resolve();
          }
          this.onMessage(msg);
        });

        conn.on('close', () => {
          if (!settled) {
            settled = true;
            cleanupTimers();
            reject(new Error(`Connection to room "${cleanCode}" closed.`));
          } else if (this.onDisconnect) {
            this.onDisconnect();
          }
        });

        conn.on('error', (err) => {
          if (!settled) {
            settled = true;
            cleanupTimers();
            reject(err);
          }
        });
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          cleanupTimers();
          const msg = err?.type === 'peer-unavailable'
            ? `Room "${cleanCode}" not found.`
            : (err?.message || 'P2P connection error.');
          this.close();
          reject(new Error(msg));
        }
      });
    });
  }

  send(obj) {
    if (this.conn && this.conn.open) {
      this.conn.send(JSON.stringify(obj));
    }
  }

  close() {
    if (this.conn) {
      try { this.conn.close(); } catch {}
      this.conn = null;
    }
    if (this.peer) {
      try { this.peer.destroy(); } catch {}
      this.peer = null;
    }
  }
}
