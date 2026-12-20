const ROOM_TTL_SECONDS = 60;
const HASH_KEY = 'amongus:rooms';

if (!globalThis.__AMONGUS_ROOMS__) {
  globalThis.__AMONGUS_ROOMS__ = new Map();
}

function getRedisConfig() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (url && token) return { url: url.replace(/\/+$/, ''), token };
  return null;
}

async function redisCommand(cfg, commandParts) {
  const res = await fetch(cfg.url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(commandParts),
  });
  if (!res.ok) throw new Error(`Redis REST HTTP ${res.status}`);
  const data = await res.json();
  return data.result;
}

export function hasPersistentStore() {
  return Boolean(getRedisConfig());
}

export async function listRooms() {
  const now = Date.now();
  const cfg = getRedisConfig();

  if (cfg) {
    try {
      const raw = await redisCommand(cfg, ['HGETALL', HASH_KEY]);
      const rooms = [];
      if (Array.isArray(raw)) {
        for (let i = 0; i < raw.length; i += 2) {
          const code = raw[i];
          const val = raw[i + 1];
          try {
            const parsed = JSON.parse(val);
            if (parsed.expiresAt > now) {
              rooms.push(parsed);
            } else {
              await redisCommand(cfg, ['HDEL', HASH_KEY, code]);
            }
          } catch {
            // ignore malformed entry
          }
        }
      }
      return rooms;
    } catch {
      // fall back to memory if transient error
    }
  }

  const mem = globalThis.__AMONGUS_ROOMS__;
  const rooms = [];
  for (const [code, room] of mem.entries()) {
    if (room.expiresAt > now) {
      rooms.push(room);
    } else {
      mem.delete(code);
    }
  }
  return rooms;
}

export async function upsertRoom(payload) {
  const code = String(payload?.code || '').trim().toUpperCase().slice(0, 4);
  if (!code) return null;

  const entry = {
    code,
    mapId: payload.mapId === 'polus' ? 'polus' : 'skeld',
    mapName: payload.mapId === 'polus' ? 'Polus Outpost' : 'The Skeld',
    playerCount: Math.max(1, Math.min(12, Number(payload.playerCount) || 1)),
    phase: String(payload.phase || 'lobby'),
    hostName: String(payload.hostName || 'Host').slice(0, 14),
    updatedAt: Date.now(),
    expiresAt: Date.now() + ROOM_TTL_SECONDS * 1000,
  };

  const cfg = getRedisConfig();
  if (cfg) {
    try {
      await redisCommand(cfg, ['HSET', HASH_KEY, code, JSON.stringify(entry)]);
      await redisCommand(cfg, ['EXPIRE', HASH_KEY, 3600]);
    } catch {
      // fallback below
    }
  }

  globalThis.__AMONGUS_ROOMS__.set(code, entry);
  return entry;
}

export async function deleteRoom(codeRaw) {
  const code = String(codeRaw || '').trim().toUpperCase().slice(0, 4);
  if (!code) return;

  const cfg = getRedisConfig();
  if (cfg) {
    try {
      await redisCommand(cfg, ['HDEL', HASH_KEY, code]);
    } catch {
      // ignore
    }
  }
  globalThis.__AMONGUS_ROOMS__.delete(code);
}
