import {
  PLAYER_COLORS,
  PLAYER_HATS,
  DEFAULT_SETTINGS,
  KILL_DISTANCES,
  PLAYER_RADIUS,
  BASE_SPEED,
  INTERACT_RANGE,
  REPORT_RANGE,
  VENT_RANGE,
  DOOR_DURATION_MS,
  SABOTAGE_COOLDOWN_MS,
  CRITICAL_SABOTAGE_SECONDS,
  TASK_DEFS,
  BOT_NAMES,
} from '../shared/constants.js';
import { getMap, getRoomAt, getClientMapData } from '../shared/maps.js';
import { moveCircleWithCollision, hasLineOfSight } from '../shared/collision.js';
import { BotBrain } from './botAI.js';

const ROOM_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const LOBBY_BOUNDS = { x: 180, y: 140, w: 640, h: 420 };

function generateRoomCode(existing) {
  for (let i = 0; i < 50; i++) {
    let code = '';
    for (let j = 0; j < 4; j++) {
      code += ROOM_CHARS[Math.floor(Math.random() * ROOM_CHARS.length)];
    }
    if (!existing.has(code)) return code;
  }
  return globalThis.crypto.randomUUID().slice(0, 4).toUpperCase();
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

class GameRoom {
  constructor(code, onEmpty) {
    this.code = code;
    this.onEmpty = onEmpty;
    this.phase = 'lobby'; // lobby | intro | playing | meeting | ejection | victory
    this.settings = { ...DEFAULT_SETTINGS };
    this.map = getMap(this.settings.mapId);
    this.players = new Map(); // id -> player
    this.hostId = null;

    this.bodies = []; // { id, playerId, name, colorId, x, y, room }
    this.doorTimers = new Map(); // doorId -> expiresAt
    this.doorCooldowns = new Map(); // room -> expiresAt
    this.activeSabotage = null; // { type, startedAt, expiresAt, code, lightSwitches, fixedNodes, holdingNodes }
    this.sabotageCooldown = 0; // seconds remaining

    this.meeting = null;
    this.ejectionTimer = null;
    this.introTimer = null;
    this.victoryInfo = null;
    this.visualEffects = []; // { id, playerId, kind, x, y, expiresAt }
    this.chatLog = [];

    this.lastTick = Date.now();
    this.interval = setInterval(() => this.tick(), 50);
  }

  destroy() {
    clearInterval(this.interval);
    if (this.meeting?.timer) clearTimeout(this.meeting.timer);
    if (this.ejectionTimer) clearTimeout(this.ejectionTimer);
    if (this.introTimer) clearTimeout(this.introTimer);
  }

  getClosedDoors() {
    const now = Date.now();
    const closed = [];
    for (const d of this.map.doors) {
      const exp = this.doorTimers.get(d.id);
      if (exp && exp > now) {
        closed.push(d);
      } else if (exp) {
        this.doorTimers.delete(d.id);
      }
    }
    return closed;
  }

  getAvailableColor(preferredId = null) {
    const taken = new Set([...this.players.values()].map((p) => p.colorId));
    if (preferredId && !taken.has(preferredId)) return preferredId;
    const avail = PLAYER_COLORS.find((c) => !taken.has(c.id));
    return avail ? avail.id : PLAYER_COLORS[0].id;
  }

  addHumanPlayer(ws, name, preferredColor, preferredHat) {
    if (this.players.size >= 12) {
      ws.sendJSON({ type: 'error', message: 'Room is full (max 12 players).' });
      return null;
    }
    if (this.phase !== 'lobby') {
      ws.sendJSON({ type: 'error', message: 'Game already in progress.' });
      return null;
    }

    const id = 'p_' + crypto.randomUUID().slice(0, 8);
    const cleanName = String(name || 'Crewmate').trim().slice(0, 14) || 'Crewmate';
    const colorId = this.getAvailableColor(preferredColor);
    const hatId = PLAYER_HATS.some((h) => h.id === preferredHat) ? preferredHat : 'none';

    const player = {
      id,
      name: cleanName,
      colorId,
      hatId,
      isBot: false,
      ws,
      x: 500 + (Math.random() - 0.5) * 180,
      y: 340 + (Math.random() - 0.5) * 120,
      vx: 0,
      vy: 0,
      facing: 1,
      role: 'crewmate',
      alive: true,
      inVent: null,
      watchingCams: false,
      tasks: [],
      killCooldown: 0,
      emergencyRemaining: this.settings.emergencyMeetings,
      emergencyCooldown: 0,
      bot: null,
    };

    this.players.set(id, player);
    if (!this.hostId) this.hostId = id;

    this._sendJoinedPayload(player);
    this._broadcastLobbyChat('System', `${player.name} joined the lobby.`);
    this.broadcastRoomState();
    return player;
  }

  addBot(requesterId) {
    if (requesterId !== this.hostId || this.phase !== 'lobby') return;
    if (this.players.size >= 12) return;

    const usedNames = new Set([...this.players.values()].map((p) => p.name));
    const botName = BOT_NAMES.find((n) => !usedNames.has(n)) || `Bot-${this.players.size + 1}`;
    const id = 'bot_' + crypto.randomUUID().slice(0, 8);
    const colorId = this.getAvailableColor();
    const hats = PLAYER_HATS.map((h) => h.id);
    const hatId = hats[Math.floor(Math.random() * hats.length)];

    const player = {
      id,
      name: botName,
      colorId,
      hatId,
      isBot: true,
      ws: null,
      x: 500 + (Math.random() - 0.5) * 200,
      y: 340 + (Math.random() - 0.5) * 140,
      vx: 0,
      vy: 0,
      facing: 1,
      role: 'crewmate',
      alive: true,
      inVent: null,
      watchingCams: false,
      tasks: [],
      killCooldown: 0,
      emergencyRemaining: this.settings.emergencyMeetings,
      emergencyCooldown: 0,
      bot: null,
    };
    player.bot = new BotBrain(player);
    this.players.set(id, player);
    this._broadcastLobbyChat('System', `Bot ${player.name} added.`);
    this.broadcastRoomState();
  }

  removeBot(requesterId, botId = null) {
    if (requesterId !== this.hostId || this.phase !== 'lobby') return;
    let target = null;
    if (botId) {
      const p = this.players.get(botId);
      if (p && p.isBot) target = p;
    } else {
      const bots = [...this.players.values()].filter((p) => p.isBot);
      target = bots[bots.length - 1];
    }
    if (!target) return;
    this.players.delete(target.id);
    this._broadcastLobbyChat('System', `Bot ${target.name} removed.`);
    this.broadcastRoomState();
  }

  removePlayer(playerId) {
    const player = this.players.get(playerId);
    if (!player) return;
    this.players.delete(playerId);

    if (this.hostId === playerId) {
      const nextHuman = [...this.players.values()].find((p) => !p.isBot);
      this.hostId = nextHuman ? nextHuman.id : null;
    }

    const humanCount = [...this.players.values()].filter((p) => !p.isBot).length;
    if (humanCount === 0) {
      this.destroy();
      this.onEmpty(this.code);
      return;
    }

    if (this.phase === 'lobby') {
      this._broadcastLobbyChat('System', `${player.name} left.`);
    } else if (this.phase === 'playing' || this.phase === 'meeting') {
      this.checkWinConditions();
    }
    this.broadcastRoomState();
  }

  _sendJoinedPayload(player) {
    if (!player.ws) return;
    player.ws.sendJSON({
      type: 'joined',
      roomCode: this.code,
      playerId: player.id,
      hostId: this.hostId,
      settings: this.settings,
      mapData: getClientMapData(this.settings.mapId),
    });
  }

  updateCustomize(player, { name, colorId, hatId }) {
    if (this.phase !== 'lobby') return;
    if (typeof name === 'string') {
      const clean = name.trim().slice(0, 14);
      if (clean.length > 0) player.name = clean;
    }
    if (colorId && PLAYER_COLORS.some((c) => c.id === colorId)) {
      const taken = [...this.players.values()].some((p) => p.id !== player.id && p.colorId === colorId);
      if (!taken) player.colorId = colorId;
    }
    if (hatId && PLAYER_HATS.some((h) => h.id === hatId)) {
      player.hatId = hatId;
    }
    this.broadcastRoomState();
  }

  updateSettings(requesterId, patch) {
    if (requesterId !== this.hostId || this.phase !== 'lobby') return;
    const mapChanged = patch.mapId && patch.mapId !== this.settings.mapId && ['skeld', 'polus'].includes(patch.mapId);

    const numClamp = (val, min, max, fallback) => {
      const n = Number(val);
      return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : fallback;
    };

    if (patch.mapId && ['skeld', 'polus'].includes(patch.mapId)) this.settings.mapId = patch.mapId;
    if (patch.impostorCount !== undefined) this.settings.impostorCount = Math.round(numClamp(patch.impostorCount, 1, 3, this.settings.impostorCount));
    if (patch.playerSpeed !== undefined) this.settings.playerSpeed = Number(numClamp(patch.playerSpeed, 0.75, 2.0, this.settings.playerSpeed).toFixed(2));
    if (patch.crewVision !== undefined) this.settings.crewVision = Number(numClamp(patch.crewVision, 0.5, 2.5, this.settings.crewVision).toFixed(2));
    if (patch.impostorVision !== undefined) this.settings.impostorVision = Number(numClamp(patch.impostorVision, 0.75, 3.0, this.settings.impostorVision).toFixed(2));
    if (patch.killCooldown !== undefined) this.settings.killCooldown = Math.round(numClamp(patch.killCooldown, 10, 45, this.settings.killCooldown));
    if (['short', 'medium', 'long'].includes(patch.killDistance)) this.settings.killDistance = patch.killDistance;
    if (patch.discussionTime !== undefined) this.settings.discussionTime = Math.round(numClamp(patch.discussionTime, 0, 60, this.settings.discussionTime));
    if (patch.votingTime !== undefined) this.settings.votingTime = Math.round(numClamp(patch.votingTime, 15, 120, this.settings.votingTime));
    if (patch.emergencyMeetings !== undefined) this.settings.emergencyMeetings = Math.round(numClamp(patch.emergencyMeetings, 0, 5, this.settings.emergencyMeetings));
    if (patch.emergencyCooldown !== undefined) this.settings.emergencyCooldown = Math.round(numClamp(patch.emergencyCooldown, 5, 45, this.settings.emergencyCooldown));
    if (typeof patch.confirmEjects === 'boolean') this.settings.confirmEjects = patch.confirmEjects;
    if (typeof patch.anonymousVotes === 'boolean') this.settings.anonymousVotes = patch.anonymousVotes;
    if (typeof patch.visualTasks === 'boolean') this.settings.visualTasks = patch.visualTasks;
    if (patch.commonTasks !== undefined) this.settings.commonTasks = Math.round(numClamp(patch.commonTasks, 0, 2, this.settings.commonTasks));
    if (patch.shortTasks !== undefined) this.settings.shortTasks = Math.round(numClamp(patch.shortTasks, 1, 5, this.settings.shortTasks));
    if (patch.longTasks !== undefined) this.settings.longTasks = Math.round(numClamp(patch.longTasks, 0, 3, this.settings.longTasks));

    this.map = getMap(this.settings.mapId);
    if (mapChanged) {
      const mapData = getClientMapData(this.settings.mapId);
      this.broadcast({ type: 'mapChanged', mapData });
    }
    this.broadcastRoomState();
  }

  startGame(requesterId) {
    if (requesterId !== this.hostId || this.phase !== 'lobby') return;
    if (this.players.size < 3) {
      const host = this.players.get(requesterId);
      host?.ws?.sendJSON({ type: 'error', message: 'Need at least 3 players (or add AI bots) to start!' });
      return;
    }

    this.map = getMap(this.settings.mapId);
    const mapData = getClientMapData(this.settings.mapId);

    const playerList = shuffle([...this.players.values()]);
    const maxImps = Math.max(1, Math.floor((playerList.length - 1) / 2));
    const impCount = Math.min(this.settings.impostorCount, maxImps);

    // Pick common task templates shared by all crewmates
    const stationsByCat = { common: [], short: [], long: [] };
    for (const st of this.map.taskStations) {
      const def = TASK_DEFS[st.taskId];
      if (def) stationsByCat[def.category].push(st);
    }
    const commonPool = shuffle(stationsByCat.common).slice(0, this.settings.commonTasks);

    playerList.forEach((p, idx) => {
      p.role = idx < impCount ? 'impostor' : 'crewmate';
      p.alive = true;
      p.inVent = null;
      p.watchingCams = false;
      p.killCooldown = Math.min(12, this.settings.killCooldown); // Shorter initial round cooldown
      p.emergencyRemaining = this.settings.emergencyMeetings;
      p.emergencyCooldown = this.settings.emergencyCooldown;

      const sp = this.map.spawnPoints[idx % this.map.spawnPoints.length];
      p.x = sp.x;
      p.y = sp.y;
      p.vx = 0;
      p.vy = 0;

      // Assign tasks (Impostors also receive fake task list!)
      const assigned = [];
      for (const st of commonPool) {
        assigned.push({
          stationId: st.id,
          taskId: st.taskId,
          room: st.room,
          label: st.label,
          completed: false,
        });
      }
      const shortPool = shuffle(stationsByCat.short).slice(0, this.settings.shortTasks);
      for (const st of shortPool) {
        assigned.push({
          stationId: st.id,
          taskId: st.taskId,
          room: st.room,
          label: st.label,
          completed: false,
        });
      }
      const longPool = shuffle(stationsByCat.long).slice(0, this.settings.longTasks);
      for (const st of longPool) {
        assigned.push({
          stationId: st.id,
          taskId: st.taskId,
          room: st.room,
          label: st.label,
          completed: false,
        });
      }
      p.tasks = assigned;
      if (p.bot) p.bot.resetForRound();
    });

    this.bodies = [];
    this.doorTimers.clear();
    this.doorCooldowns.clear();
    this.activeSabotage = null;
    this.sabotageCooldown = 12;
    this.visualEffects = [];
    this.meeting = null;
    this.victoryInfo = null;
    this.chatLog = [];

    this.phase = 'intro';
    const impostorIds = playerList.filter((p) => p.role === 'impostor').map((p) => p.id);

    for (const p of this.players.values()) {
      if (!p.ws) continue;
      p.ws.sendJSON({
        type: 'gameStarted',
        mapData,
        role: p.role,
        impostors: p.role === 'impostor' ? impostorIds : [],
        tasks: p.tasks,
        crewmateCount: playerList.length - impCount,
        impostorCount: impCount,
      });
    }

    this.introTimer = setTimeout(() => {
      if (this.phase === 'intro') {
        this.phase = 'playing';
        this.broadcastRoomState();
      }
    }, 3600);
  }

  returnToLobby(requesterId) {
    if (requesterId !== this.hostId) return;
    if (this.meeting?.timer) clearTimeout(this.meeting.timer);
    if (this.ejectionTimer) clearTimeout(this.ejectionTimer);
    if (this.introTimer) clearTimeout(this.introTimer);

    this.phase = 'lobby';
    this.bodies = [];
    this.doorTimers.clear();
    this.doorCooldowns.clear();
    this.activeSabotage = null;
    this.meeting = null;
    this.victoryInfo = null;
    this.visualEffects = [];

    for (const p of this.players.values()) {
      p.alive = true;
      p.role = 'crewmate';
      p.inVent = null;
      p.watchingCams = false;
      p.tasks = [];
      p.x = 500 + (Math.random() - 0.5) * 180;
      p.y = 340 + (Math.random() - 0.5) * 120;
      p.vx = 0;
      p.vy = 0;
    }
    this.broadcast({ type: 'returnedToLobby' });
    this.broadcastRoomState();
  }

  handleMove(player, msg) {
    if (this.phase !== 'lobby' && this.phase !== 'playing') return;
    if (player.inVent) return;

    const targetX = Number(msg.x);
    const targetY = Number(msg.y);
    if (!Number.isFinite(targetX) || !Number.isFinite(targetY)) return;

    const dx = targetX - player.x;
    const dy = targetY - player.y;
    const maxStep = BASE_SPEED * this.settings.playerSpeed * 0.28; // generous per-packet step cap
    const dist = Math.hypot(dx, dy);
    let clampedDx = dx;
    let clampedDy = dy;
    if (dist > maxStep && dist > 0) {
      clampedDx = (dx / dist) * maxStep;
      clampedDy = (dy / dist) * maxStep;
    }

    if (this.phase === 'lobby') {
      player.x = Math.max(LOBBY_BOUNDS.x + 20, Math.min(LOBBY_BOUNDS.x + LOBBY_BOUNDS.w - 20, player.x + clampedDx));
      player.y = Math.max(LOBBY_BOUNDS.y + 20, Math.min(LOBBY_BOUNDS.y + LOBBY_BOUNDS.h - 20, player.y + clampedDy));
    } else {
      const closedDoors = this.getClosedDoors();
      const moved = moveCircleWithCollision(
        player.x,
        player.y,
        clampedDx,
        clampedDy,
        PLAYER_RADIUS,
        this.map.walls,
        closedDoors,
        !player.alive,
        this.map
      );
      player.x = moved.x;
      player.y = moved.y;
    }

    player.vx = Number(msg.vx) || 0;
    player.vy = Number(msg.vy) || 0;
    if (msg.facing === 1 || msg.facing === -1) player.facing = msg.facing;
  }

  completeTask(player, stationId) {
    if (this.phase !== 'playing') return;
    const task = player.tasks.find((t) => t.stationId === stationId && !t.completed);
    if (!task) return;
    const station = this.map.taskStations.find((s) => s.id === stationId);
    if (!station) return;

    const dist = Math.hypot(station.x - player.x, station.y - player.y);
    if (dist > INTERACT_RANGE + 30) return;

    if (player.role === 'crewmate') {
      task.completed = true;
      player.ws?.sendJSON({ type: 'tasksUpdated', tasks: player.tasks });
      this.checkWinConditions();
    }
  }

  triggerVisualEffect(player, kind, x, y) {
    if (this.phase !== 'playing' || !this.settings.visualTasks || !player.alive) return;
    this.visualEffects.push({
      id: crypto.randomUUID().slice(0, 6),
      playerId: player.id,
      kind,
      x,
      y,
      expiresAt: Date.now() + 2600,
    });
  }

  attemptKill(killer, targetId) {
    if (this.phase !== 'playing') return;
    if (!killer.alive || killer.role !== 'impostor' || killer.inVent) return;
    if (killer.killCooldown > 0.2) return;

    const victim = this.players.get(targetId);
    if (!victim || !victim.alive || victim.role === 'impostor' || victim.inVent) return;

    const maxDist = KILL_DISTANCES[this.settings.killDistance] || 115;
    const dist = Math.hypot(victim.x - killer.x, victim.y - killer.y);
    if (dist > maxDist + 16) return;

    // Move killer to victim spot (classic Among Us lunge)
    killer.x = victim.x;
    killer.y = victim.y;
    killer.killCooldown = this.settings.killCooldown;

    victim.alive = false;
    victim.watchingCams = false;

    const body = {
      id: 'body_' + crypto.randomUUID().slice(0, 8),
      playerId: victim.id,
      name: victim.name,
      colorId: victim.colorId,
      x: victim.x,
      y: victim.y,
      room: getRoomAt(this.map, victim.x, victim.y),
    };
    this.bodies.push(body);

    killer.ws?.sendJSON({ type: 'sound', sound: 'kill' });
    victim.ws?.sendJSON({ type: 'killed', killerName: killer.name, killerColor: killer.colorId });

    this.checkWinConditions();
  }

  reportBody(reporter, bodyId) {
    if (this.phase !== 'playing' || !reporter.alive || reporter.inVent) return;
    const body = this.bodies.find((b) => b.id === bodyId) ||
      this.bodies.find((b) => Math.hypot(b.x - reporter.x, b.y - reporter.y) <= REPORT_RANGE + 20);
    if (!body) return;

    if (Math.hypot(body.x - reporter.x, body.y - reporter.y) > REPORT_RANGE + 35) return;
    this._startMeeting(reporter, 'body', body);
  }

  callEmergencyMeeting(caller) {
    if (this.phase !== 'playing' || !caller.alive || caller.inVent) return;
    if (caller.emergencyRemaining <= 0 || caller.emergencyCooldown > 0) return;
    if (this.activeSabotage && this.activeSabotage.critical) {
      caller.ws?.sendJSON({ type: 'error', message: 'Cannot call Emergency Meeting during critical sabotage!' });
      return;
    }
    const btn = this.map.utilities.find((u) => u.kind === 'emergency');
    if (!btn || Math.hypot(btn.x - caller.x, btn.y - caller.y) > INTERACT_RANGE + 25) return;

    caller.emergencyRemaining--;
    this._startMeeting(caller, 'emergency', null);
  }

  _startMeeting(caller, reason, body) {
    this.phase = 'meeting';
    this.activeSabotage = null;
    this.doorTimers.clear();
    this.visualEffects = [];
    this.bodies = [];

    // Teleport all living players back to spawn circle
    const list = [...this.players.values()];
    list.forEach((p, idx) => {
      p.inVent = null;
      p.watchingCams = false;
      const sp = this.map.spawnPoints[idx % this.map.spawnPoints.length];
      p.x = sp.x;
      p.y = sp.y;
      p.vx = 0;
      p.vy = 0;
      if (p.bot) p.bot.resetForMeeting();
    });

    const discMs = this.settings.discussionTime * 1000;
    const voteMs = this.settings.votingTime * 1000;

    this.meeting = {
      reason, // 'body' | 'emergency'
      callerId: caller.id,
      callerName: caller.name,
      callerColor: caller.colorId,
      bodyName: body ? body.name : null,
      bodyColor: body ? body.colorId : null,
      bodyLocation: body ? body.room : null,
      phase: discMs > 0 ? 'discussion' : 'voting',
      startedAt: Date.now(),
      discussionEndsAt: Date.now() + discMs,
      votingEndsAt: Date.now() + discMs + voteMs,
      votes: {}, // voterId -> targetId | 'skip'
      chat: [],
      timer: null,
    };

    if (discMs > 0) {
      this.meeting.timer = setTimeout(() => {
        if (this.phase === 'meeting' && this.meeting) {
          this.meeting.phase = 'voting';
          this.broadcastMeetingUpdate();
          this.meeting.timer = setTimeout(() => this._finalizeMeetingVotes(), voteMs);
        }
      }, discMs);
    } else {
      this.meeting.timer = setTimeout(() => this._finalizeMeetingVotes(), voteMs);
    }

    this.broadcast({
      type: 'meetingStarted',
      meeting: this._serializeMeeting(),
    });
    this.broadcastRoomState();
  }

  _serializeMeeting() {
    if (!this.meeting) return null;
    const aliveIds = [...this.players.values()].filter((p) => p.alive).map((p) => p.id);
    return {
      reason: this.meeting.reason,
      callerId: this.meeting.callerId,
      callerName: this.meeting.callerName,
      callerColor: this.meeting.callerColor,
      bodyName: this.meeting.bodyName,
      bodyColor: this.meeting.bodyColor,
      bodyLocation: this.meeting.bodyLocation,
      phase: this.meeting.phase,
      discussionEndsAt: this.meeting.discussionEndsAt,
      votingEndsAt: this.meeting.votingEndsAt,
      votedIds: Object.keys(this.meeting.votes),
      aliveIds,
      chat: this.meeting.chat,
    };
  }

  handleChat(sender, text) {
    const clean = String(text || '').trim().slice(0, 180);
    if (!clean) return;

    if (this.phase === 'lobby') {
      this._broadcastLobbyChat(sender.name, clean, sender.colorId);
      return;
    }

    if (this.phase === 'meeting' && this.meeting) {
      const entry = {
        id: crypto.randomUUID().slice(0, 6),
        senderId: sender.id,
        senderName: sender.name,
        colorId: sender.colorId,
        isGhost: !sender.alive,
        text: clean,
        ts: Date.now(),
      };
      this.meeting.chat.push(entry);
      // Living players only see living chat; ghosts see all chat!
      for (const p of this.players.values()) {
        if (!p.ws) continue;
        if (entry.isGhost && p.alive) continue;
        p.ws.sendJSON({ type: 'meetingChat', entry });
      }
    }
  }

  _broadcastLobbyChat(senderName, text, colorId = 'cyan') {
    const entry = { senderName, text, colorId, ts: Date.now() };
    this.chatLog.push(entry);
    if (this.chatLog.length > 40) this.chatLog.shift();
    this.broadcast({ type: 'lobbyChat', entry });
  }

  castVote(voter, targetId) {
    if (this.phase !== 'meeting' || !this.meeting) return;
    if (this.meeting.phase !== 'voting' || !voter.alive) return;
    if (this.meeting.votes[voter.id]) return;

    if (targetId !== 'skip') {
      const target = this.players.get(targetId);
      if (!target || !target.alive) return;
    }

    this.meeting.votes[voter.id] = targetId;
    this.broadcastMeetingUpdate();

    const aliveCount = [...this.players.values()].filter((p) => p.alive).length;
    if (Object.keys(this.meeting.votes).length >= aliveCount) {
      if (this.meeting.timer) clearTimeout(this.meeting.timer);
      this.meeting.phase = 'tally';
      this.meeting.timer = setTimeout(() => this._finalizeMeetingVotes(), 1200);
    }
  }

  _finalizeMeetingVotes() {
    if (this.phase !== 'meeting' || !this.meeting) return;
    if (this.meeting.timer) clearTimeout(this.meeting.timer);

    const counts = new Map();
    const votersByTarget = new Map();
    for (const [voterId, targetId] of Object.entries(this.meeting.votes)) {
      counts.set(targetId, (counts.get(targetId) || 0) + 1);
      if (!votersByTarget.has(targetId)) votersByTarget.set(targetId, []);
      votersByTarget.get(targetId).push(voterId);
    }

    let topTarget = null;
    let topCount = 0;
    let tie = false;

    for (const [targetId, count] of counts.entries()) {
      if (count > topCount) {
        topCount = count;
        topTarget = targetId;
        tie = false;
      } else if (count === topCount) {
        tie = true;
      }
    }

    let ejectedPlayer = null;
    let ejectionText = 'No one was ejected. (Skipped)';
    if (tie || topCount === 0) {
      ejectionText = topCount === 0 ? 'No one voted. (Skipped)' : 'No one was ejected. (Tie)';
    } else if (topTarget === 'skip') {
      ejectionText = 'No one was ejected. (Skipped)';
    } else {
      ejectedPlayer = this.players.get(topTarget);
      if (ejectedPlayer) {
        ejectedPlayer.alive = false;
        const remainingImps = [...this.players.values()].filter((p) => p.alive && p.role === 'impostor').length;
        if (this.settings.confirmEjects) {
          ejectionText = `${ejectedPlayer.name} was ${ejectedPlayer.role === 'impostor' ? 'An Impostor' : 'Not An Impostor'}. (${remainingImps} Impostor${remainingImps === 1 ? '' : 's'} remain${remainingImps === 1 ? 's' : ''})`;
        } else {
          ejectionText = `${ejectedPlayer.name} was ejected.`;
        }
      }
    }

    // Build tally payload
    const tally = {};
    for (const [targetId, voters] of votersByTarget.entries()) {
      tally[targetId] = voters.map((vid) => {
        if (this.settings.anonymousVotes) return { colorId: 'gray', name: 'Anonymous' };
        const vp = this.players.get(vid);
        return { colorId: vp?.colorId || 'gray', name: vp?.name || 'Player' };
      });
    }

    this.phase = 'ejection';
    this.broadcast({
      type: 'meetingResult',
      tally,
      ejected: ejectedPlayer ? { id: ejectedPlayer.id, name: ejectedPlayer.name, colorId: ejectedPlayer.colorId, role: ejectedPlayer.role } : null,
      ejectionText,
    });

    this.ejectionTimer = setTimeout(() => {
      if (this.phase !== 'ejection') return;
      this.meeting = null;
      if (!this.checkWinConditions()) {
        this.phase = 'playing';
        for (const p of this.players.values()) {
          if (p.role === 'impostor' && p.alive) {
            p.killCooldown = this.settings.killCooldown;
          }
          if (p.alive) {
            p.emergencyCooldown = this.settings.emergencyCooldown;
          }
        }
        this.sabotageCooldown = Math.max(this.sabotageCooldown, 12);
        this.broadcast({ type: 'resumePlaying' });
        this.broadcastRoomState();
      }
    }, 5200);
  }

  enterVent(player, ventId) {
    if (this.phase !== 'playing' || !player.alive || player.role !== 'impostor') return;
    const vent = this.map.vents.find((v) => v.id === ventId);
    if (!vent) return;
    if (!player.inVent && Math.hypot(vent.x - player.x, vent.y - player.y) > VENT_RANGE + 20) return;

    player.inVent = vent.id;
    player.x = vent.x;
    player.y = vent.y;
    player.vx = 0;
    player.vy = 0;
    player.ws?.sendJSON({ type: 'ventState', ventId: vent.id, links: vent.links });
  }

  moveVent(player, targetVentId) {
    if (this.phase !== 'playing' || !player.alive || player.role !== 'impostor' || !player.inVent) return;
    const curr = this.map.vents.find((v) => v.id === player.inVent);
    if (!curr || !curr.links.includes(targetVentId)) return;
    const next = this.map.vents.find((v) => v.id === targetVentId);
    if (!next) return;

    player.inVent = next.id;
    player.x = next.x;
    player.y = next.y;
    player.ws?.sendJSON({ type: 'ventState', ventId: next.id, links: next.links });
  }

  exitVent(player) {
    if (!player.inVent) return;
    player.inVent = null;
    player.ws?.sendJSON({ type: 'ventState', ventId: null, links: [] });
  }

  triggerSabotage(player, sabotageType) {
    if (this.phase !== 'playing' || player.role !== 'impostor') return;
    if (this.activeSabotage || this.sabotageCooldown > 0) return;
    if (!['lights', 'comms', 'reactor', 'o2'].includes(sabotageType)) return;

    const now = Date.now();
    const isCritical = sabotageType === 'reactor' || sabotageType === 'o2';
    this.sabotageCooldown = SABOTAGE_COOLDOWN_MS / 1000;

    this.activeSabotage = {
      type: sabotageType,
      critical: isCritical,
      startedAt: now,
      expiresAt: isCritical ? now + CRITICAL_SABOTAGE_SECONDS * 1000 : null,
      code: String(10000 + Math.floor(Math.random() * 89999)),
      lightSwitches: [
        Math.random() < 0.4,
        false,
        Math.random() < 0.3,
        false,
        false,
      ],
      fixedNodes: {},
      holdingNodes: {}, // nodeId -> Set(playerId)
    };
    // Ensure lights never start all true
    if (this.activeSabotage.lightSwitches.every(Boolean)) {
      this.activeSabotage.lightSwitches[1] = false;
    }

    this.broadcast({ type: 'sound', sound: isCritical ? 'alarm' : 'sabotage' });
  }

  closeDoor(player, roomName) {
    if (this.phase !== 'playing' || player.role !== 'impostor') return;
    const now = Date.now();
    const roomCd = this.doorCooldowns.get(roomName) || 0;
    if (roomCd > now) return;

    const matching = this.map.doors.filter((d) => d.room === roomName);
    if (matching.length === 0) return;

    for (const d of matching) {
      this.doorTimers.set(d.id, now + DOOR_DURATION_MS);
    }
    this.doorCooldowns.set(roomName, now + 22000);
    this.broadcast({ type: 'sound', sound: 'door' });
  }

  handleSabotageAction(player, msg) {
    if (this.phase !== 'playing' || !this.activeSabotage || !player.alive) return;
    const sab = this.activeSabotage;

    if (sab.type === 'lights' && msg.action === 'toggleSwitch') {
      const idx = Number(msg.index);
      if (idx >= 0 && idx < 5) {
        sab.lightSwitches[idx] = !sab.lightSwitches[idx];
        if (sab.lightSwitches.every(Boolean)) {
          this.activeSabotage = null;
          this.broadcast({ type: 'sound', sound: 'task_done' });
        }
      }
    } else if (sab.type === 'comms' && msg.action === 'resolveComms') {
      this.activeSabotage = null;
      this.broadcast({ type: 'sound', sound: 'task_done' });
    } else if (sab.type === 'o2' && msg.action === 'fixNode') {
      const fix = (this.map.sabotageFixes.o2 || []).find((f) => f.id === msg.nodeId);
      if (fix && Math.hypot(fix.x - player.x, fix.y - player.y) <= INTERACT_RANGE + 30) {
        sab.fixedNodes[fix.id] = true;
        if ((this.map.sabotageFixes.o2 || []).every((f) => sab.fixedNodes[f.id])) {
          this.activeSabotage = null;
          this.broadcast({ type: 'sound', sound: 'task_done' });
        }
      }
    } else if (sab.type === 'reactor' && msg.action === 'holdNode') {
      const fix = (this.map.sabotageFixes.reactor || []).find((f) => f.id === msg.nodeId);
      if (!fix) return;
      if (!sab.holdingNodes[fix.id]) sab.holdingNodes[fix.id] = new Set();
      if (msg.holding && Math.hypot(fix.x - player.x, fix.y - player.y) <= INTERACT_RANGE + 30) {
        sab.holdingNodes[fix.id].add(player.id);
      } else {
        sab.holdingNodes[fix.id].delete(player.id);
      }
      this._checkReactorHoldResolved();
    }
  }

  botFixSabotage(botPlayer, nodeId) {
    if (!this.activeSabotage) return;
    const sab = this.activeSabotage;
    if (sab.type === 'lights' || sab.type === 'comms') {
      this.activeSabotage = null;
      this.broadcast({ type: 'sound', sound: 'task_done' });
    } else if (sab.type === 'o2') {
      sab.fixedNodes[nodeId] = true;
      if ((this.map.sabotageFixes.o2 || []).every((f) => sab.fixedNodes[f.id])) {
        this.activeSabotage = null;
        this.broadcast({ type: 'sound', sound: 'task_done' });
      }
    } else if (sab.type === 'reactor') {
      if (!sab.holdingNodes[nodeId]) sab.holdingNodes[nodeId] = new Set();
      sab.holdingNodes[nodeId].add(botPlayer.id);
      this._checkReactorHoldResolved();
    }
  }

  _checkReactorHoldResolved() {
    const sab = this.activeSabotage;
    if (!sab || sab.type !== 'reactor') return;
    const nodes = this.map.sabotageFixes.reactor || [];
    const activeNodes = nodes.filter((n) => sab.holdingNodes[n.id] && sab.holdingNodes[n.id].size > 0);
    const aliveCount = [...this.players.values()].filter((p) => p.alive).length;
    if (activeNodes.length >= nodes.length || (aliveCount <= 2 && activeNodes.length >= 1)) {
      this.activeSabotage = null;
      this.broadcast({ type: 'sound', sound: 'task_done' });
    }
  }

  getTaskProgress() {
    let total = 0;
    let completed = 0;
    for (const p of this.players.values()) {
      if (p.role !== 'crewmate') continue;
      for (const t of p.tasks) {
        total++;
        if (t.completed) completed++;
      }
    }
    return { total, completed, ratio: total > 0 ? completed / total : 0 };
  }

  checkWinConditions() {
    if (this.phase === 'victory' || this.phase === 'lobby') return false;

    const aliveCrew = [...this.players.values()].filter((p) => p.alive && p.role === 'crewmate').length;
    const aliveImps = [...this.players.values()].filter((p) => p.alive && p.role === 'impostor').length;
    const progress = this.getTaskProgress();

    let winner = null;
    let reason = '';

    if (aliveImps === 0) {
      winner = 'crewmates';
      reason = 'All Impostors were eliminated!';
    } else if (progress.total > 0 && progress.completed >= progress.total) {
      winner = 'crewmates';
      reason = 'All Crewmate tasks were completed!';
    } else if (aliveImps >= aliveCrew) {
      winner = 'impostors';
      reason = 'Impostors outnumbered the Crewmates!';
    }

    if (winner) {
      this._triggerVictory(winner, reason);
      return true;
    }
    return false;
  }

  _triggerVictory(winner, reason) {
    if (this.meeting?.timer) clearTimeout(this.meeting.timer);
    if (this.ejectionTimer) clearTimeout(this.ejectionTimer);

    this.phase = 'victory';
    this.activeSabotage = null;
    this.meeting = null;

    const roster = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      colorId: p.colorId,
      hatId: p.hatId,
      role: p.role,
      alive: p.alive,
      isBot: p.isBot,
    }));

    this.victoryInfo = { winner, reason, roster };
    this.broadcast({ type: 'gameOver', ...this.victoryInfo });
    this.broadcastRoomState();
  }

  tick() {
    const now = Date.now();
    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    // Clean expired visual effects
    this.visualEffects = this.visualEffects.filter((v) => v.expiresAt > now);

    if (this.phase === 'lobby') {
      for (const p of this.players.values()) {
        if (p.isBot && p.bot) {
          p.bot.tickLobby(dt, LOBBY_BOUNDS);
          p.x = Math.max(LOBBY_BOUNDS.x + 20, Math.min(LOBBY_BOUNDS.x + LOBBY_BOUNDS.w - 20, p.x + p.vx * dt));
          p.y = Math.max(LOBBY_BOUNDS.y + 20, Math.min(LOBBY_BOUNDS.y + LOBBY_BOUNDS.h - 20, p.y + p.vy * dt));
        }
      }
    } else if (this.phase === 'playing') {
      if (this.sabotageCooldown > 0) this.sabotageCooldown = Math.max(0, this.sabotageCooldown - dt);

      // Clean expired reactor holds if player walked away
      if (this.activeSabotage?.type === 'reactor') {
        for (const fix of this.map.sabotageFixes.reactor || []) {
          const set = this.activeSabotage.holdingNodes[fix.id];
          if (!set) continue;
          for (const pid of set) {
            const p = this.players.get(pid);
            if (!p || !p.alive || Math.hypot(fix.x - p.x, fix.y - p.y) > INTERACT_RANGE + 35) {
              set.delete(pid);
            }
          }
        }
      }

      // Check critical sabotage timeout
      if (this.activeSabotage?.critical && now >= this.activeSabotage.expiresAt) {
        const label = this.activeSabotage.type === 'reactor' ? 'Reactor Meltdown' : 'Oxygen Depleted';
        this._triggerVictory('impostors', `Critical sabotage (${label}) was not resolved in time!`);
        return;
      }

      const closedDoors = this.getClosedDoors();
      for (const p of this.players.values()) {
        if (p.killCooldown > 0) p.killCooldown = Math.max(0, p.killCooldown - dt);
        if (p.emergencyCooldown > 0) p.emergencyCooldown = Math.max(0, p.emergencyCooldown - dt);

        if (p.isBot && p.bot) {
          p.bot.tickPlaying(dt, this);
          if (!p.inVent) {
            const moved = moveCircleWithCollision(
              p.x,
              p.y,
              p.vx * dt,
              p.vy * dt,
              PLAYER_RADIUS,
              this.map.walls,
              closedDoors,
              !p.alive,
              this.map
            );
            p.x = moved.x;
            p.y = moved.y;
          }
        }
      }
    } else if (this.phase === 'meeting') {
      for (const p of this.players.values()) {
        if (p.isBot && p.bot) p.bot.tickMeeting(this);
      }
    }

    this.broadcastRoomState();
  }

  broadcastMeetingUpdate() {
    if (!this.meeting) return;
    this.broadcast({
      type: 'meetingUpdate',
      meeting: this._serializeMeeting(),
    });
  }

  broadcastRoomState() {
    const closedDoorIds = this.getClosedDoors().map((d) => d.id);
    const taskProgress = this.getTaskProgress();
    const anyWatchingCams = [...this.players.values()].some((p) => p.alive && p.watchingCams);

    let sabotagePublic = null;
    if (this.activeSabotage) {
      const s = this.activeSabotage;
      sabotagePublic = {
        type: s.type,
        critical: s.critical,
        expiresAt: s.expiresAt,
        code: s.code,
        lightSwitches: s.lightSwitches,
        fixedNodes: s.fixedNodes,
        holdingCounts: Object.fromEntries(
          Object.entries(s.holdingNodes).map(([k, v]) => [k, v.size])
        ),
      };
    }

    const basePlayers = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      colorId: p.colorId,
      hatId: p.hatId,
      isBot: p.isBot,
      x: Math.round(p.x * 10) / 10,
      y: Math.round(p.y * 10) / 10,
      vx: Math.round(p.vx),
      vy: Math.round(p.vy),
      facing: p.facing,
      alive: p.alive,
      inVent: Boolean(p.inVent),
      watchingCams: p.watchingCams,
    }));

    // Build per-client state so dead ghosts aren't leaked to living players & private cooldowns stay private
    for (const receiver of this.players.values()) {
      if (!receiver.ws) continue;

      const visiblePlayers = basePlayers.filter((bp) => {
        if (bp.id === receiver.id) return true;
        if (!bp.alive && receiver.alive && this.phase === 'playing') return false;
        if (bp.inVent && this.phase === 'playing') return false;
        return true;
      });

      receiver.ws.sendJSON({
        type: 'state',
        phase: this.phase,
        roomCode: this.code,
        hostId: this.hostId,
        settings: this.settings,
        players: visiblePlayers,
        bodies: this.bodies,
        closedDoors: closedDoorIds,
        sabotage: sabotagePublic,
        taskProgress: sabotagePublic?.type === 'comms' ? { ...taskProgress, hidden: true } : taskProgress,
        camsActive: anyWatchingCams,
        visualEffects: this.visualEffects,
        self: {
          id: receiver.id,
          role: receiver.role,
          alive: receiver.alive,
          inVent: receiver.inVent,
          killCooldown: Math.ceil(receiver.killCooldown),
          emergencyRemaining: receiver.emergencyRemaining,
          emergencyCooldown: Math.ceil(receiver.emergencyCooldown),
          sabotageCooldown: Math.ceil(this.sabotageCooldown),
        },
      });
    }
  }

  broadcast(payload) {
    const raw = JSON.stringify(payload);
    for (const p of this.players.values()) {
      p.ws?.send(raw);
    }
  }
}

export class GameManager {
  constructor() {
    this.rooms = new Map();
    this.clientSessions = new Map(); // ws -> { room, player }
  }

  listPublicRooms() {
    const list = [];
    for (const room of this.rooms.values()) {
      list.push({
        code: room.code,
        mapId: room.settings.mapId,
        mapName: room.map.name,
        playerCount: room.players.size,
        phase: room.phase,
        hostName: room.players.get(room.hostId)?.name || 'Host',
      });
    }
    return list;
  }

  handleConnection(ws) {
    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      this._handleMessage(ws, msg);
    });

    ws.on('close', () => {
      const session = this.clientSessions.get(ws);
      if (session) {
        session.room.removePlayer(session.player.id);
        this.clientSessions.delete(ws);
      }
    });
  }

  _handleMessage(ws, msg) {
    if (msg.type === 'createRoom') {
      const existing = this.clientSessions.get(ws);
      if (existing) {
        existing.room.removePlayer(existing.player.id);
        this.clientSessions.delete(ws);
      }
      const code = msg.forcedRoomCode
        ? String(msg.forcedRoomCode).trim().toUpperCase()
        : generateRoomCode(this.rooms);
      const room = new GameRoom(code, (emptyCode) => this.rooms.delete(emptyCode));
      this.rooms.set(code, room);
      const player = room.addHumanPlayer(ws, msg.name, msg.colorId, msg.hatId);
      if (player) this.clientSessions.set(ws, { room, player });
      return;
    }

    if (msg.type === 'joinRoom') {
      const existing = this.clientSessions.get(ws);
      if (existing) {
        existing.room.removePlayer(existing.player.id);
        this.clientSessions.delete(ws);
      }
      const code = String(msg.roomCode || '').trim().toUpperCase();
      const room = this.rooms.get(code);
      if (!room) {
        ws.sendJSON({ type: 'error', message: `Room "${code}" not found.` });
        return;
      }
      const player = room.addHumanPlayer(ws, msg.name, msg.colorId, msg.hatId);
      if (player) this.clientSessions.set(ws, { room, player });
      return;
    }

    const session = this.clientSessions.get(ws);
    if (!session) return;
    const { room, player } = session;

    switch (msg.type) {
      case 'leaveRoom':
        room.removePlayer(player.id);
        this.clientSessions.delete(ws);
        ws.sendJSON({ type: 'leftRoom' });
        break;
      case 'customize':
        room.updateCustomize(player, msg);
        break;
      case 'updateSettings':
        room.updateSettings(player.id, msg.settings || {});
        break;
      case 'addBot':
        room.addBot(player.id);
        break;
      case 'removeBot':
        room.removeBot(player.id, msg.botId);
        break;
      case 'startGame':
        room.startGame(player.id);
        break;
      case 'returnToLobby':
        room.returnToLobby(player.id);
        break;
      case 'move':
        room.handleMove(player, msg);
        break;
      case 'completeTask':
        room.completeTask(player, msg.stationId);
        break;
      case 'visualEffect':
        room.triggerVisualEffect(player, msg.kind, msg.x, msg.y);
        break;
      case 'kill':
        room.attemptKill(player, msg.targetId);
        break;
      case 'report':
        room.reportBody(player, msg.bodyId);
        break;
      case 'emergency':
        room.callEmergencyMeeting(player);
        break;
      case 'chat':
        room.handleChat(player, msg.text);
        break;
      case 'vote':
        room.castVote(player, msg.targetId);
        break;
      case 'enterVent':
        room.enterVent(player, msg.ventId);
        break;
      case 'moveVent':
        room.moveVent(player, msg.ventId);
        break;
      case 'exitVent':
        room.exitVent(player);
        break;
      case 'sabotage':
        room.triggerSabotage(player, msg.sabotageType);
        break;
      case 'closeDoor':
        room.closeDoor(player, msg.roomName);
        break;
      case 'sabotageAction':
        room.handleSabotageAction(player, msg);
        break;
      case 'setWatchingCams':
        player.watchingCams = Boolean(msg.watching);
        break;
    }
  }
}
