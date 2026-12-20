import {
  PLAYER_COLORS,
  PLAYER_HATS,
  BASE_SPEED,
  PLAYER_RADIUS,
  INTERACT_RANGE,
  REPORT_RANGE,
  VENT_RANGE,
  KILL_DISTANCES,
} from '/shared/constants.js';
import { getRoomAt } from '/shared/maps.js';
import { moveCircleWithCollision } from '/shared/collision.js';
import { WorldRenderer, drawBean } from './renderer.js';
import { InputController } from './input.js';
import { TaskOverlayManager } from './tasks.js';
import { soundFX } from './audio.js';
import { P2PHostSession, P2PClientSession } from './p2pTransport.js';

const COLOR_MAP = Object.fromEntries(PLAYER_COLORS.map((c) => [c.id, c]));

const app = {
  transportMode: 'detecting', // 'local-ws' | 'vercel-p2p'
  ws: null,
  p2pSession: null,
  isP2PHost: false,
  roomHeartbeatTimer: null,
  lastRoomSyncSig: '',
  connected: false,
  roomCode: null,
  hostId: null,
  phase: 'home', // home | lobby | intro | playing | meeting | ejection | victory
  settings: {},
  mapData: null,
  players: [],
  remoteTargets: new Map(), // id -> { x, y }
  bodies: [],
  closedDoors: [],
  sabotage: null,
  taskProgress: { total: 0, completed: 0, ratio: 0 },
  camsActive: false,
  visualEffects: [],
  tasks: [],
  impostorIds: [],
  self: {
    id: null,
    role: 'crewmate',
    alive: true,
    inVent: null,
    killCooldown: 0,
    emergencyRemaining: 1,
    emergencyCooldown: 0,
    sabotageCooldown: 0,
  },
  localPos: { x: 500, y: 340, facing: 1, walkPhase: 0 },
  camera: { x: 500, y: 340 },
  nearestKillId: null,
  nearestBodyId: null,
  nearestVentId: null,
  nearestInteract: null, // { kind, target }
  meeting: null,
  myVote: null,
  lastSentMove: 0,
  lanUrl: window.location.origin,
  mapActionButtons: [], // clickable zones on sabotage/minimap modal
};

const canvas = document.getElementById('game-canvas');
const renderer = new WorldRenderer(canvas);
const input = new InputController();
const taskMgr = new TaskOverlayManager(
  document.getElementById('task-overlay'),
  document.getElementById('task-overlay-body'),
  document.getElementById('task-overlay-title'),
  (msg) => sendWS(msg),
  soundFX
);

function sendWS(obj) {
  if (app.transportMode === 'vercel-p2p') {
    app.p2pSession?.send(obj);
    return;
  }
  if (app.ws && app.ws.readyState === WebSocket.OPEN) {
    app.ws.send(JSON.stringify(obj));
  }
}

function connectWS() {
  if (app.transportMode !== 'local-ws') return;
  const proto = window.location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${window.location.host}`);
  app.ws = ws;

  ws.onopen = () => {
    app.connected = true;
  };

  ws.onmessage = (ev) => {
    let msg;
    try {
      msg = JSON.parse(ev.data);
    } catch {
      return;
    }
    handleServerMessage(msg);
  };

  ws.onclose = () => {
    app.connected = false;
    if (app.transportMode === 'local-ws') {
      setTimeout(connectWS, 1500);
    }
  };
}

function handleServerMessage(msg) {
  switch (msg.type) {
    case 'error':
      showHomeError(msg.message);
      break;
    case 'joined':
      app.roomCode = msg.roomCode;
      app.self.id = msg.playerId;
      app.hostId = msg.hostId;
      app.settings = msg.settings;
      app.mapData = msg.mapData;
      app.phase = 'lobby';
      app.localPos = { x: 500, y: 340, facing: 1, walkPhase: 0 };
      document.getElementById('home-screen').classList.add('hidden');
      document.getElementById('lobby-hud').classList.remove('hidden');
      document.getElementById('game-hud').classList.add('hidden');
      document.getElementById('victory-overlay').classList.add('hidden');
      document.getElementById('lobby-chat-log').innerHTML = '';
      break;
    case 'leftRoom':
      stopP2PRoomSync();
      if (app.p2pSession) {
        app.p2pSession.close();
        app.p2pSession = null;
      }
      app.isP2PHost = false;
      app.roomCode = null;
      app.phase = 'home';
      document.getElementById('home-screen').classList.remove('hidden');
      document.getElementById('lobby-hud').classList.add('hidden');
      document.getElementById('game-hud').classList.add('hidden');
      refreshNetworkInfo();
      break;
    case 'mapChanged':
      app.mapData = msg.mapData;
      break;
    case 'lobbyChat':
      appendChat('lobby-chat-log', msg.entry);
      break;
    case 'gameStarted':
      app.mapData = msg.mapData;
      app.self.role = msg.role;
      app.impostorIds = msg.impostors || [];
      app.tasks = msg.tasks || [];
      app.phase = 'intro';
      app.myVote = null;
      taskMgr.close();
      document.getElementById('customize-modal').classList.add('hidden');
      document.getElementById('settings-modal').classList.add('hidden');
      document.getElementById('lobby-hud').classList.add('hidden');
      document.getElementById('victory-overlay').classList.add('hidden');
      showIntroOverlay(msg.role, msg.impostorCount);
      soundFX.play(msg.role === 'impostor' ? 'sabotage' : 'task_done');
      break;
    case 'tasksUpdated':
      app.tasks = msg.tasks || [];
      updateTaskPanel();
      break;
    case 'ventState':
      app.self.inVent = msg.ventId;
      soundFX.play('vent');
      break;
    case 'sound':
      soundFX.play(msg.sound);
      break;
    case 'killed':
      soundFX.play('kill');
      break;
    case 'meetingStarted':
      taskMgr.close();
      document.getElementById('map-modal').classList.add('hidden');
      app.phase = 'meeting';
      app.meeting = msg.meeting;
      app.myVote = null;
      soundFX.play(msg.meeting.reason === 'body' ? 'report' : 'emergency');
      showMeetingOverlay();
      break;
    case 'meetingUpdate':
      app.meeting = msg.meeting;
      renderMeetingVotes();
      break;
    case 'meetingChat':
      if (app.meeting) {
        app.meeting.chat.push(msg.entry);
        appendChat('meeting-chat-log', msg.entry, true);
      }
      break;
    case 'meetingResult':
      app.phase = 'ejection';
      document.getElementById('meeting-overlay').classList.add('hidden');
      showEjectionCutscene(msg.ejected, msg.ejectionText);
      soundFX.play('eject');
      break;
    case 'resumePlaying':
      document.getElementById('ejection-overlay').classList.add('hidden');
      app.phase = 'playing';
      break;
    case 'gameOver':
      taskMgr.close();
      document.getElementById('map-modal').classList.add('hidden');
      document.getElementById('meeting-overlay').classList.add('hidden');
      document.getElementById('ejection-overlay').classList.add('hidden');
      document.getElementById('intro-overlay').classList.add('hidden');
      app.phase = 'victory';
      showVictoryOverlay(msg);
      break;
    case 'returnedToLobby':
      taskMgr.close();
      document.getElementById('victory-overlay').classList.add('hidden');
      document.getElementById('game-hud').classList.add('hidden');
      document.getElementById('lobby-hud').classList.remove('hidden');
      app.phase = 'lobby';
      app.localPos = { x: 500, y: 340, facing: 1, walkPhase: 0 };
      break;
    case 'state':
      applyServerState(msg);
      break;
  }
}

function applyServerState(msg) {
  const prevPhase = app.phase;
  app.phase = msg.phase;
  app.hostId = msg.hostId;
  app.settings = msg.settings;
  app.bodies = msg.bodies || [];
  app.closedDoors = msg.closedDoors || [];
  app.sabotage = msg.sabotage || null;
  app.taskProgress = msg.taskProgress || { total: 0, completed: 0, ratio: 0 };
  app.camsActive = msg.camsActive;
  app.visualEffects = msg.visualEffects || [];

  if (msg.self) {
    app.self = msg.self;
  }

  // Merge player list & keep smooth client position for self
  const nextPlayers = [];
  for (const sp of msg.players) {
    if (sp.id === app.self.id) {
      if (prevPhase !== msg.phase || Math.hypot(sp.x - app.localPos.x, sp.y - app.localPos.y) > 95 || app.self.inVent) {
        app.localPos.x = sp.x;
        app.localPos.y = sp.y;
      }
      nextPlayers.push({ ...sp, x: app.localPos.x, y: app.localPos.y, walkPhase: app.localPos.walkPhase });
    } else {
      const existing = app.players.find((p) => p.id === sp.id);
      app.remoteTargets.set(sp.id, { x: sp.x, y: sp.y });
      nextPlayers.push({
        ...sp,
        x: existing ? existing.x : sp.x,
        y: existing ? existing.y : sp.y,
        walkPhase: existing ? existing.walkPhase || 0 : 0,
      });
    }
  }
  app.players = nextPlayers;

  if (msg.phase === 'lobby') {
    updateLobbyHUD();
  } else if (msg.phase === 'playing') {
    document.getElementById('intro-overlay').classList.add('hidden');
    document.getElementById('game-hud').classList.remove('hidden');
    updateGameHUD();
  }

  if (app.isP2PHost && app.roomCode) {
    const hostPlayer = app.players.find((p) => p.id === app.hostId);
    const sig = `${app.roomCode}|${app.settings.mapId}|${app.players.length}|${app.phase}|${hostPlayer?.name || ''}`;
    if (sig !== app.lastRoomSyncSig) {
      app.lastRoomSyncSig = sig;
      syncRoomToServer();
    }
  }
}

async function syncRoomToServer() {
  if (!app.isP2PHost || !app.roomCode) return;
  const hostPlayer = app.players.find((p) => p.id === app.hostId);
  try {
    await fetch('/api/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: app.roomCode,
        mapId: app.settings.mapId || 'skeld',
        playerCount: app.players.length || 1,
        phase: app.phase === 'home' ? 'lobby' : app.phase,
        hostName: hostPlayer?.name || document.getElementById('home-name').value || 'Host',
      }),
    });
  } catch {
    // ignore transient network errors
  }
}

function startP2PRoomSync() {
  stopP2PRoomSync();
  syncRoomToServer();
  app.roomHeartbeatTimer = setInterval(syncRoomToServer, 15000);
}

function stopP2PRoomSync() {
  if (app.roomHeartbeatTimer) {
    clearInterval(app.roomHeartbeatTimer);
    app.roomHeartbeatTimer = null;
  }
  if (app.isP2PHost && app.roomCode) {
    const code = app.roomCode;
    fetch(`/api/rooms?code=${encodeURIComponent(code)}`, { method: 'DELETE' }).catch(() => {});
  }
  app.lastRoomSyncSig = '';
}

function showHomeError(text) {
  const el = document.getElementById('home-error');
  el.textContent = text;
  el.classList.remove('hidden');
  setTimeout(() => el.classList.add('hidden'), 3500);
}

async function joinRoomByCode(code) {
  soundFX.unlock();
  const btn = document.getElementById('btn-join-room');
  const name = document.getElementById('home-name').value;
  if (app.transportMode === 'detecting') await refreshNetworkInfo();

  if (app.transportMode === 'vercel-p2p') {
    if (app.p2pSession) app.p2pSession.close();
    btn.disabled = true;
    btn.textContent = 'Joining...';
    try {
      const client = new P2PClientSession(
        (msg) => handleServerMessage(msg),
        () => {
          showHomeError('Disconnected from host.');
          handleServerMessage({ type: 'leftRoom' });
        }
      );
      app.p2pSession = client;
      app.isP2PHost = false;
      await client.join(code, { type: 'joinRoom', name });
    } catch (err) {
      showHomeError(err?.message || 'Failed to join room.');
      app.p2pSession?.close();
      app.p2pSession = null;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Join';
    }
    return;
  }

  sendWS({ type: 'joinRoom', roomCode: code, name });
}

async function refreshNetworkInfo() {
  const urlsEl = document.getElementById('lan-urls');
  const lanTitleEl = document.querySelector('.lan-title');
  const listEl = document.getElementById('rooms-list');

  try {
    const res = await fetch('/api/network-info', { cache: 'no-store' });
    const ct = res.headers.get('content-type') || '';
    if (!res.ok || !ct.includes('application/json')) {
      throw new Error('Backend API unavailable');
    }
    const data = await res.json();
    const nextMode = data.mode === 'local-ws' ? 'local-ws' : 'vercel-p2p';
    if (app.transportMode !== nextMode) {
      app.transportMode = nextMode;
      if (nextMode === 'local-ws') connectWS();
    }

    if (nextMode === 'local-ws') {
      if (lanTitleEl) lanTitleEl.textContent = 'Invite Friends on Your Wi-Fi';
      if (data.lanUrls && data.lanUrls.length > 0) {
        app.lanUrl = data.lanUrls[0];
        urlsEl.innerHTML = data.lanUrls.map((u) => `<div>${esc(u)}</div>`).join('');
      } else {
        app.lanUrl = window.location.origin;
        urlsEl.textContent = window.location.origin;
      }
    } else {
      app.lanUrl = window.location.origin;
      if (lanTitleEl) lanTitleEl.textContent = 'Online & LAN P2P Mode (Vercel)';
      urlsEl.innerHTML = data.persistentStore
        ? 'Rooms sync globally! Share a Room Code or Invite Link with friends anywhere.'
        : 'Share your Room Code or Invite Link! <div class="muted">(Optional: attach Upstash Redis in Vercel Storage for persistent global room listing)</div>';
    }

    if (!data.rooms || data.rooms.length === 0) {
      listEl.innerHTML = '<div class="muted">No active rooms yet. Create one!</div>';
    } else {
      listEl.innerHTML = '';
      for (const r of data.rooms) {
        const row = document.createElement('div');
        row.className = 'room-item';
        row.innerHTML = `
          <div>
            <strong>${esc(r.code)}</strong> • ${esc(r.mapName)}
            <div class="muted">Host: ${esc(r.hostName)} • ${r.playerCount}/12</div>
          </div>
          <button class="btn small accent">${r.phase === 'lobby' ? 'Join' : 'In Game'}</button>
        `;
        const btn = row.querySelector('button');
        btn.disabled = r.phase !== 'lobby';
        btn.onclick = () => joinRoomByCode(r.code);
        listEl.appendChild(row);
      }
    }
  } catch {
    app.transportMode = 'vercel-p2p';
    app.lanUrl = window.location.origin;
    if (lanTitleEl) lanTitleEl.textContent = 'Online & LAN P2P Mode';
    urlsEl.textContent = 'Create a room and share the 4-letter Room Code or Invite Link!';
    listEl.innerHTML = '<div class="muted">Enter a 4-letter Room Code or open an Invite Link to join.</div>';
  }
}

function updateLobbyHUD() {
  document.getElementById('lobby-code').textContent = app.roomCode || '----';
  document.getElementById('lobby-map-name').textContent = app.settings.mapId === 'polus' ? 'Polus Outpost' : 'The Skeld';
  document.getElementById('lobby-player-count').textContent = `${app.players.length}/12`;
  const isHost = app.self.id === app.hostId;
  document.getElementById('host-controls').classList.toggle('hidden', !isHost);
}

function updateGameHUD() {
  const fill = document.getElementById('total-task-fill');
  if (app.taskProgress.hidden) {
    fill.style.width = '100%';
    fill.style.background = '#ef4444';
  } else {
    fill.style.width = Math.round((app.taskProgress.ratio || 0) * 100) + '%';
    fill.style.background = 'linear-gradient(90deg, #16a34a, #4ade80)';
  }

  updateTaskPanel();

  const sabBanner = document.getElementById('sabotage-banner');
  if (app.sabotage) {
    sabBanner.classList.remove('hidden');
    if (app.sabotage.critical && app.sabotage.expiresAt) {
      const secs = Math.max(0, Math.ceil((app.sabotage.expiresAt - Date.now()) / 1000));
      const label = app.sabotage.type === 'reactor' ? 'REACTOR MELTDOWN' : 'OXYGEN DEPLETED';
      sabBanner.textContent = `⚠️ ${label}: ${secs}s`;
    } else if (app.sabotage.type === 'lights') {
      sabBanner.textContent = '⚠️ LIGHTS SABOTAGED (Fix in Electrical)';
    } else if (app.sabotage.type === 'comms') {
      sabBanner.textContent = '⚠️ COMMS SABOTAGED (Fix in Comms)';
    }
  } else {
    sabBanner.classList.add('hidden');
  }

  document.getElementById('ghost-banner').classList.toggle('hidden', app.self.alive);

  const roomEl = document.getElementById('room-indicator');
  if (app.mapData) {
    roomEl.textContent = getRoomAt(app.mapData, app.localPos.x, app.localPos.y);
  }

  // Action buttons visibility & cooldowns
  const isImp = app.self.role === 'impostor';
  const alive = app.self.alive;
  document.getElementById('act-kill').classList.toggle('hidden', !isImp || !alive);
  document.getElementById('act-vent').classList.toggle('hidden', !isImp || !alive);
  document.getElementById('act-sabotage').classList.toggle('hidden', !isImp);
  document.getElementById('act-report').classList.toggle('hidden', !alive);

  const killBtn = document.getElementById('act-kill');
  const cdKill = document.getElementById('cd-kill');
  cdKill.textContent = app.self.killCooldown > 0 ? `${app.self.killCooldown}s` : '';
  killBtn.disabled = !app.nearestKillId || app.self.killCooldown > 0 || Boolean(app.self.inVent);

  const sabBtn = document.getElementById('act-sabotage');
  const cdSab = document.getElementById('cd-sabotage');
  cdSab.textContent = app.self.sabotageCooldown > 0 ? `${app.self.sabotageCooldown}s` : '';
  sabBtn.disabled = Boolean(app.sabotage) || app.self.sabotageCooldown > 0;

  const ventBtn = document.getElementById('act-vent');
  ventBtn.disabled = !app.nearestVentId && !app.self.inVent;
  ventBtn.querySelector('span').textContent = app.self.inVent ? 'EXIT' : 'VENT';

  const repBtn = document.getElementById('act-report');
  repBtn.disabled = !app.nearestBodyId || Boolean(app.self.inVent);

  const useBtn = document.getElementById('act-use');
  const useLbl = document.getElementById('act-use-label');
  if (app.nearestInteract && !app.self.inVent) {
    useBtn.disabled = false;
    useLbl.textContent = app.nearestInteract.kind === 'sabotage' ? 'FIX' : 'USE';
  } else {
    useBtn.disabled = true;
    useLbl.textContent = 'USE';
  }
}

function updateTaskPanel() {
  const listEl = document.getElementById('task-list');
  const titleEl = document.getElementById('task-panel-title');
  if (app.sabotage?.type === 'comms' && app.self.role === 'crewmate') {
    titleEl.textContent = 'Comms Sabotaged!';
    listEl.innerHTML = '<li class="fake">Fix Comms to restore task list</li>';
    return;
  }
  titleEl.textContent = app.self.role === 'impostor' ? 'Fake Tasks (Impostor)' : 'Tasks';
  listEl.innerHTML = '';
  for (const t of app.tasks) {
    const li = document.createElement('li');
    li.className = t.completed ? 'done' : app.self.role === 'impostor' ? 'fake' : '';
    li.textContent = `${t.completed ? '✓ ' : '• '}${t.room}: ${t.label}`;
    listEl.appendChild(li);
  }
}

function updateProximityInteractions() {
  if (app.phase !== 'playing' || !app.mapData) return;
  const px = app.localPos.x;
  const py = app.localPos.y;

  // Nearest Killable Crewmate
  let killId = null;
  let bestKillDist = KILL_DISTANCES[app.settings.killDistance] || 115;
  if (app.self.role === 'impostor' && app.self.alive) {
    for (const p of app.players) {
      if (p.id === app.self.id || !p.alive || p.inVent || app.impostorIds.includes(p.id)) continue;
      const d = Math.hypot(p.x - px, p.y - py);
      if (d <= bestKillDist) {
        bestKillDist = d;
        killId = p.id;
      }
    }
  }
  app.nearestKillId = killId;

  // Nearest Reportable Body
  let bodyId = null;
  let bestBodyDist = REPORT_RANGE;
  if (app.self.alive) {
    for (const b of app.bodies) {
      const d = Math.hypot(b.x - px, b.y - py);
      if (d <= bestBodyDist) {
        bestBodyDist = d;
        bodyId = b.id;
      }
    }
  }
  app.nearestBodyId = bodyId;

  // Nearest Vent
  let ventId = null;
  let bestVentDist = VENT_RANGE;
  if (app.self.role === 'impostor' && app.self.alive) {
    for (const v of app.mapData.vents) {
      const d = Math.hypot(v.x - px, v.y - py);
      if (d <= bestVentDist) {
        bestVentDist = d;
        ventId = v.id;
      }
    }
  }
  app.nearestVentId = ventId;

  // Nearest Use Interactable
  let interact = null;
  let bestIntDist = INTERACT_RANGE;

  if (app.self.alive && app.sabotage) {
    for (const f of app.mapData.sabotageFixes[app.sabotage.type] || []) {
      if (app.sabotage.fixedNodes?.[f.id]) continue;
      const d = Math.hypot(f.x - px, f.y - py);
      if (d <= bestIntDist) {
        bestIntDist = d;
        interact = { kind: 'sabotage', target: f };
      }
    }
  }

  if (!interact && app.self.alive) {
    for (const u of app.mapData.utilities) {
      const d = Math.hypot(u.x - px, u.y - py);
      if (d <= bestIntDist) {
        if (u.kind === 'emergency' && (app.self.emergencyRemaining <= 0 || app.self.emergencyCooldown > 0 || app.sabotage?.critical)) {
          continue;
        }
        bestIntDist = d;
        interact = { kind: 'utility', target: u };
      }
    }
  }

  if (!interact) {
    const pendingIds = new Set(app.tasks.filter((t) => !t.completed).map((t) => t.stationId));
    for (const st of app.mapData.taskStations) {
      if (!pendingIds.has(st.id)) continue;
      const d = Math.hypot(st.x - px, st.y - py);
      if (d <= bestIntDist) {
        bestIntDist = d;
        interact = { kind: 'task', target: st };
      }
    }
  }

  app.nearestInteract = interact;
}

function triggerAction(action) {
  if (app.phase !== 'playing') return;
  if (action === 'escape') {
    if (taskMgr.isOpen()) taskMgr.close();
    document.getElementById('map-modal').classList.add('hidden');
    return;
  }
  if (action === 'map') {
    toggleMapModal();
    return;
  }
  if (taskMgr.isOpen()) return;

  if (action === 'use' && app.nearestInteract && !app.self.inVent) {
    const { kind, target } = app.nearestInteract;
    if (kind === 'sabotage') {
      taskMgr.openSabotageFix(app.sabotage, target, () => app);
    } else if (kind === 'utility') {
      if (target.kind === 'emergency') {
        sendWS({ type: 'emergency' });
      } else if (target.kind === 'cameras') {
        taskMgr.openCameras(() => app);
      } else if (target.kind === 'admin') {
        taskMgr.openAdminMap(() => app);
      } else if (target.kind === 'vitals') {
        taskMgr.openVitals(() => app);
      }
    } else if (kind === 'task') {
      taskMgr.openTask(target, app.self.role === 'impostor', (stationId) => {
        sendWS({ type: 'completeTask', stationId });
      });
    }
  } else if (action === 'report' && app.nearestBodyId && app.self.alive) {
    sendWS({ type: 'report', bodyId: app.nearestBodyId });
  } else if (action === 'kill' && app.nearestKillId && app.self.role === 'impostor' && app.self.alive && app.self.killCooldown <= 0) {
    sendWS({ type: 'kill', targetId: app.nearestKillId });
  } else if (action === 'vent' && app.self.role === 'impostor' && app.self.alive) {
    if (app.self.inVent) {
      sendWS({ type: 'exitVent' });
    } else if (app.nearestVentId) {
      sendWS({ type: 'enterVent', ventId: app.nearestVentId });
    }
  }
}

input.onActionKey = triggerAction;

// Button bindings for action HUD
document.getElementById('act-use').onclick = () => triggerAction('use');
document.getElementById('act-report').onclick = () => triggerAction('report');
document.getElementById('act-kill').onclick = () => triggerAction('kill');
document.getElementById('act-vent').onclick = () => triggerAction('vent');
document.getElementById('act-sabotage').onclick = () => toggleMapModal(true);

// Canvas click for Vent Arrow travel
canvas.addEventListener('pointerdown', (e) => {
  soundFX.unlock();
  if (app.phase === 'playing' && app.self.inVent && renderer.ventArrows.length > 0) {
    const rect = canvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    for (const arrow of renderer.ventArrows) {
      if (Math.hypot(arrow.screenX - mx, arrow.screenY - my) <= 32) {
        sendWS({ type: 'moveVent', ventId: arrow.targetId });
        soundFX.play('vent');
        break;
      }
    }
  }
});

// ---------------- MODALS: CUSTOMIZE & SETTINGS & MAP ----------------

function openCustomizeModal() {
  const modal = document.getElementById('customize-modal');
  modal.classList.remove('hidden');
  const me = app.players.find((p) => p.id === app.self.id);
  const takenColors = new Set(app.players.filter((p) => p.id !== app.self.id).map((p) => p.colorId));

  const nameInput = document.getElementById('cust-name');
  nameInput.value = me?.name || 'Player';
  nameInput.onchange = () => sendWS({ type: 'customize', name: nameInput.value });

  const colorGrid = document.getElementById('color-grid');
  colorGrid.innerHTML = '';
  for (const c of PLAYER_COLORS) {
    const btn = document.createElement('button');
    btn.className = 'color-swatch';
    btn.style.background = c.body;
    if (me?.colorId === c.id) btn.classList.add('selected');
    if (takenColors.has(c.id)) {
      btn.classList.add('taken');
      btn.disabled = true;
    }
    btn.onclick = () => {
      soundFX.play('click');
      sendWS({ type: 'customize', colorId: c.id });
      setTimeout(openCustomizeModal, 90);
    };
    colorGrid.appendChild(btn);
  }

  const hatGrid = document.getElementById('hat-grid');
  hatGrid.innerHTML = '';
  for (const h of PLAYER_HATS) {
    const btn = document.createElement('button');
    btn.className = `hat-chip ${me?.hatId === h.id ? 'selected' : ''}`;
    btn.textContent = h.name;
    btn.onclick = () => {
      soundFX.play('click');
      sendWS({ type: 'customize', hatId: h.id });
      setTimeout(openCustomizeModal, 90);
    };
    hatGrid.appendChild(btn);
  }

  // Preview bean canvas
  const pc = document.getElementById('preview-bean-canvas');
  const pctx = pc.getContext('2d');
  pctx.fillStyle = '#0f172a';
  pctx.fillRect(0, 0, pc.width, pc.height);
  drawBean(pctx, 80, 95, me?.colorId || 'red', me?.hatId || 'none', { scale: 2.1, alive: true });
}

function openSettingsModal() {
  const modal = document.getElementById('settings-modal');
  modal.classList.remove('hidden');
  const form = document.getElementById('settings-form');
  const isHost = app.self.id === app.hostId;
  const s = app.settings;

  const fields = [
    { key: 'mapId', label: 'Map', type: 'select', options: [{ v: 'skeld', t: 'The Skeld (Starship)' }, { v: 'polus', t: 'Polus Outpost (Snow Base)' }] },
    { key: 'impostorCount', label: 'Impostors', type: 'number', min: 1, max: 3, step: 1 },
    { key: 'playerSpeed', label: 'Player Speed (x)', type: 'number', min: 0.75, max: 2.0, step: 0.25 },
    { key: 'crewVision', label: 'Crewmate Vision (x)', type: 'number', min: 0.5, max: 2.5, step: 0.25 },
    { key: 'impostorVision', label: 'Impostor Vision (x)', type: 'number', min: 0.75, max: 3.0, step: 0.25 },
    { key: 'killCooldown', label: 'Kill Cooldown (s)', type: 'number', min: 10, max: 45, step: 2.5 },
    { key: 'killDistance', label: 'Kill Distance', type: 'select', options: [{ v: 'short', t: 'Short' }, { v: 'medium', t: 'Medium' }, { v: 'long', t: 'Long' }] },
    { key: 'discussionTime', label: 'Discussion Time (s)', type: 'number', min: 0, max: 60, step: 5 },
    { key: 'votingTime', label: 'Voting Time (s)', type: 'number', min: 15, max: 120, step: 15 },
    { key: 'emergencyMeetings', label: 'Emergency Meetings', type: 'number', min: 0, max: 5, step: 1 },
    { key: 'confirmEjects', label: 'Confirm Ejects', type: 'bool' },
    { key: 'anonymousVotes', label: 'Anonymous Votes', type: 'bool' },
    { key: 'visualTasks', label: 'Visual Tasks', type: 'bool' },
    { key: 'commonTasks', label: 'Common Tasks', type: 'number', min: 0, max: 2, step: 1 },
    { key: 'shortTasks', label: 'Short Tasks', type: 'number', min: 1, max: 5, step: 1 },
    { key: 'longTasks', label: 'Long Tasks', type: 'number', min: 0, max: 3, step: 1 },
  ];

  form.innerHTML = '';
  for (const f of fields) {
    const row = document.createElement('div');
    row.className = 'setting-row';
    const lbl = document.createElement('label');
    lbl.textContent = f.label;
    row.appendChild(lbl);

    let ctrl;
    if (f.type === 'select') {
      ctrl = document.createElement('select');
      for (const opt of f.options) {
        const o = document.createElement('option');
        o.value = opt.v;
        o.textContent = opt.t;
        if (String(s[f.key]) === String(opt.v)) o.selected = true;
        ctrl.appendChild(o);
      }
      ctrl.onchange = () => sendWS({ type: 'updateSettings', settings: { [f.key]: ctrl.value } });
    } else if (f.type === 'bool') {
      ctrl = document.createElement('select');
      ctrl.innerHTML = `<option value="true">On</option><option value="false">Off</option>`;
      ctrl.value = String(Boolean(s[f.key]));
      ctrl.onchange = () => sendWS({ type: 'updateSettings', settings: { [f.key]: ctrl.value === 'true' } });
    } else {
      ctrl = document.createElement('input');
      ctrl.type = 'number';
      ctrl.min = f.min;
      ctrl.max = f.max;
      ctrl.step = f.step;
      ctrl.value = s[f.key];
      ctrl.onchange = () => sendWS({ type: 'updateSettings', settings: { [f.key]: Number(ctrl.value) } });
    }
    ctrl.disabled = !isHost;
    row.appendChild(ctrl);
    form.appendChild(row);
  }
}

function toggleMapModal(forceSabotage = false) {
  const modal = document.getElementById('map-modal');
  if (!forceSabotage && !modal.classList.contains('hidden')) {
    modal.classList.add('hidden');
    return;
  }
  modal.classList.remove('hidden');
  const isImp = app.self.role === 'impostor';
  document.getElementById('map-modal-title').textContent = isImp ? 'Sabotage & Ship Map' : `${app.mapData?.name || 'Ship'} Map`;
  document.getElementById('map-modal-hint').textContent = isImp
    ? 'Click red Sabotage icons to trigger a crisis, or 🔒 Lock icons to seal room doors for 10s'
    : 'Your live position (cyan dot) and active task locations (yellow stars)';
  drawMinimapCanvas();
}

function drawMinimapCanvas() {
  const c = document.getElementById('minimap-canvas');
  const ctx = c.getContext('2d');
  const map = app.mapData;
  if (!map) return;

  ctx.fillStyle = '#040a16';
  ctx.fillRect(0, 0, c.width, c.height);

  const scale = Math.min((c.width - 40) / map.width, (c.height - 40) / map.height);
  const ox = (c.width - map.width * scale) / 2;
  const oy = (c.height - map.height * scale) / 2;

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);

  ctx.fillStyle = '#1e293b';
  for (const cor of map.corridors) ctx.fillRect(cor.x, cor.y, cor.w, cor.h);
  for (const r of map.rooms) {
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 8;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.strokeRect(r.x, r.y, r.w, r.h);
    ctx.fillStyle = '#cbd5e1';
    ctx.font = '700 38px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(r.name, r.x + r.w / 2, r.y + r.h / 2 + 10);
  }

  // Pending task stars for crewmates
  if (app.self.role === 'crewmate' && app.sabotage?.type !== 'comms') {
    const pending = new Set(app.tasks.filter((t) => !t.completed).map((t) => t.stationId));
    for (const st of map.taskStations) {
      if (!pending.has(st.id)) continue;
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.arc(st.x, st.y, 26, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Self position marker
  ctx.fillStyle = '#38bdf8';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.arc(app.localPos.x, app.localPos.y, 28, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();

  // Impostor clickable Sabotage & Door icons in canvas pixel coords
  app.mapActionButtons = [];
  if (app.self.role === 'impostor') {
    const sabSpots = [
      { kind: 'sab', sabType: 'lights', label: '⚡ Lights', node: map.sabotageFixes.lights?.[0] },
      { kind: 'sab', sabType: 'comms', label: '📡 Comms', node: map.sabotageFixes.comms?.[0] },
      { kind: 'sab', sabType: 'reactor', label: '☢️ Reactor', node: map.sabotageFixes.reactor?.[0] },
      { kind: 'sab', sabType: 'o2', label: '🫧 O2', node: map.sabotageFixes.o2?.[0] },
    ];
    for (const sp of sabSpots) {
      if (!sp.node) continue;
      const sx = ox + sp.node.x * scale;
      const sy = oy + sp.node.y * scale;
      drawMapActionPill(ctx, sx, sy, sp.label, '#dc2626');
      app.mapActionButtons.push({ x: sx, y: sy, r: 28, kind: 'sab', sabType: sp.sabType });
    }

    // Door locks per unique door room
    const seenDoorRooms = new Set();
    for (const d of map.doors) {
      if (seenDoorRooms.has(d.room)) continue;
      seenDoorRooms.add(d.room);
      const sx = ox + (d.x + d.w / 2) * scale;
      const sy = oy + (d.y + d.h / 2) * scale;
      drawMapActionPill(ctx, sx, sy, '🔒', '#ca8a04', 18);
      app.mapActionButtons.push({ x: sx, y: sy, r: 20, kind: 'door', roomName: d.room });
    }
  }
}

function drawMapActionPill(ctx, x, y, text, color, radius = 24) {
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 11px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(text, x, y + 4);
  ctx.restore();
}

document.getElementById('minimap-canvas').addEventListener('pointerdown', (e) => {
  if (app.self.role !== 'impostor') return;
  const c = e.currentTarget;
  const rect = c.getBoundingClientRect();
  const mx = ((e.clientX - rect.left) / rect.width) * c.width;
  const my = ((e.clientY - rect.top) / rect.height) * c.height;

  for (const btn of app.mapActionButtons) {
    if (Math.hypot(btn.x - mx, btn.y - my) <= btn.r + 6) {
      soundFX.play('click');
      if (btn.kind === 'sab') {
        sendWS({ type: 'sabotage', sabotageType: btn.sabType });
        document.getElementById('map-modal').classList.add('hidden');
      } else if (btn.kind === 'door') {
        sendWS({ type: 'closeDoor', roomName: btn.roomName });
      }
      break;
    }
  }
});

// ---------------- CUTSCENES & MEETINGS ----------------

function showIntroOverlay(role, impCount) {
  const ov = document.getElementById('intro-overlay');
  const roleEl = document.getElementById('intro-role');
  const subEl = document.getElementById('intro-sub');
  ov.classList.remove('hidden');
  if (role === 'impostor') {
    roleEl.textContent = 'IMPOSTOR';
    roleEl.className = 'intro-role imp';
    const allies = app.players.filter((p) => app.impostorIds.includes(p.id) && p.id !== app.self.id).map((p) => p.name);
    subEl.textContent = allies.length ? `Fellow Impostor: ${allies.join(', ')}` : 'Sabotage and eliminate the Crewmates.';
  } else {
    roleEl.textContent = 'CREWMATE';
    roleEl.className = 'intro-role crew';
    subEl.textContent = `There ${impCount === 1 ? 'is 1 Impostor' : `are ${impCount} Impostors`} among us.`;
  }
}

function showMeetingOverlay() {
  const ov = document.getElementById('meeting-overlay');
  ov.classList.remove('hidden');
  const m = app.meeting;
  document.getElementById('meeting-title').textContent = m.reason === 'body' ? 'DEAD BODY REPORTED!' : 'EMERGENCY MEETING!';
  document.getElementById('meeting-sub').textContent =
    m.reason === 'body'
      ? `${m.callerName} found ${m.bodyName}'s body in ${m.bodyLocation}`
      : `${m.callerName} called an Emergency Meeting`;

  const chatLog = document.getElementById('meeting-chat-log');
  chatLog.innerHTML = '';
  for (const entry of m.chat || []) appendChat('meeting-chat-log', entry, true);

  renderMeetingVotes();
}

function renderMeetingVotes() {
  const m = app.meeting;
  if (!m) return;
  const grid = document.getElementById('vote-grid');
  grid.innerHTML = '';
  const votedSet = new Set(m.votedIds || []);
  const canVote = m.phase === 'voting' && app.self.alive && !app.myVote;

  for (const p of app.players) {
    const col = COLOR_MAP[p.colorId] || PLAYER_COLORS[0];
    const card = document.createElement('div');
    card.className = `vote-card ${!p.alive ? 'dead' : ''} ${app.myVote === p.id ? 'selected' : ''}`;
    const hasVoted = votedSet.has(p.id);
    card.innerHTML = `
      <div class="vote-card-top">
        <div class="vote-avatar" style="background:${col.body}"></div>
        <div class="vote-name">${esc(p.name)} ${!p.alive ? '💀' : ''}</div>
        ${hasVoted && p.alive ? '<span class="voted-badge">VOTED</span>' : ''}
      </div>
    `;
    if (canVote && p.alive) {
      card.onclick = () => {
        app.myVote = p.id;
        soundFX.play('vote');
        sendWS({ type: 'vote', targetId: p.id });
        renderMeetingVotes();
      };
    }
    grid.appendChild(card);
  }

  const skipBtn = document.getElementById('btn-skip-vote');
  skipBtn.disabled = !canVote;
  skipBtn.onclick = () => {
    if (!canVote) return;
    app.myVote = 'skip';
    soundFX.play('vote');
    sendWS({ type: 'vote', targetId: 'skip' });
    renderMeetingVotes();
  };
}

function showEjectionCutscene(ejected, text) {
  const ov = document.getElementById('ejection-overlay');
  ov.classList.remove('hidden');
  document.getElementById('ejection-text').textContent = text;
  const c = document.getElementById('ejection-canvas');
  const ctx = c.getContext('2d');
  let x = -40;
  let rot = 0;

  const anim = () => {
    if (ov.classList.contains('hidden')) return;
    ctx.fillStyle = '#04060d';
    ctx.fillRect(0, 0, c.width, c.height);
    for (let i = 0; i < 40; i++) {
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.fillRect((i * 73) % c.width, (i * 41) % c.height, 2, 2);
    }
    if (ejected) {
      x += 3.2;
      rot += 0.04;
      ctx.save();
      ctx.translate(x, 120);
      ctx.rotate(rot);
      drawBean(ctx, 0, 0, ejected.colorId, 'none', { scale: 1.4, alive: true });
      ctx.restore();
    }
    requestAnimationFrame(anim);
  };
  requestAnimationFrame(anim);
}

function showVictoryOverlay(info) {
  const ov = document.getElementById('victory-overlay');
  ov.classList.remove('hidden');
  const title = document.getElementById('victory-title');
  const iWon = (info.winner === 'crewmates' && app.self.role === 'crewmate') || (info.winner === 'impostors' && app.self.role === 'impostor');
  title.textContent = iWon ? 'VICTORY' : 'DEFEAT';
  title.className = info.winner === 'crewmates' ? 'crew' : 'imp';
  document.getElementById('victory-reason').textContent = info.reason;
  soundFX.play(iWon ? 'win' : 'lose');

  const roster = document.getElementById('victory-roster');
  roster.innerHTML = '';
  for (const p of info.roster || []) {
    const col = COLOR_MAP[p.colorId] || PLAYER_COLORS[0];
    const pill = document.createElement('div');
    pill.className = `roster-pill ${p.role === 'impostor' ? 'imp' : ''}`;
    pill.innerHTML = `
      <span class="vote-avatar" style="background:${col.body};width:20px;height:20px;"></span>
      <span>${esc(p.name)} (${p.role === 'impostor' ? 'Impostor' : 'Crew'})</span>
    `;
    roster.appendChild(pill);
  }

  const isHost = app.self.id === app.hostId;
  document.getElementById('btn-play-again').classList.toggle('hidden', !isHost);
  document.getElementById('wait-host-msg').classList.toggle('hidden', isHost);
}

function appendChat(elId, entry, allowGhost = false) {
  const box = document.getElementById(elId);
  const div = document.createElement('div');
  div.className = `chat-entry ${entry.isGhost ? 'ghost' : ''}`;
  const col = COLOR_MAP[entry.colorId]?.body || '#38bdf8';
  const tag = allowGhost && entry.isGhost ? '[GHOST] ' : '';
  div.innerHTML = `<strong style="color:${col}">${esc(tag + entry.senderName)}:</strong> ${esc(entry.text)}`;
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

// ---------------- UI EVENT LISTENERS ----------------

document.getElementById('btn-create-room').onclick = async () => {
  soundFX.unlock();
  const btn = document.getElementById('btn-create-room');
  const name = document.getElementById('home-name').value;
  if (app.transportMode === 'detecting') await refreshNetworkInfo();

  if (app.transportMode === 'vercel-p2p') {
    if (app.p2pSession) app.p2pSession.close();
    btn.disabled = true;
    btn.textContent = 'Creating Room...';
    try {
      const host = new P2PHostSession((msg) => handleServerMessage(msg));
      app.p2pSession = host;
      app.isP2PHost = true;
      await host.start({ type: 'createRoom', name });
      startP2PRoomSync();
    } catch (err) {
      app.isP2PHost = false;
      showHomeError(err?.message || 'Failed to create room.');
      app.p2pSession?.close();
      app.p2pSession = null;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Create Room';
    }
    return;
  }

  sendWS({ type: 'createRoom', name });
};

document.getElementById('btn-join-room').onclick = () => {
  const code = document.getElementById('join-code-input').value;
  joinRoomByCode(code);
};

document.getElementById('btn-refresh-rooms').onclick = refreshNetworkInfo;
document.getElementById('btn-leave-room').onclick = () => sendWS({ type: 'leaveRoom' });
document.getElementById('btn-customize').onclick = openCustomizeModal;
document.getElementById('btn-settings').onclick = openSettingsModal;
document.getElementById('btn-add-bot').onclick = () => sendWS({ type: 'addBot' });
document.getElementById('btn-remove-bot').onclick = () => sendWS({ type: 'removeBot' });
document.getElementById('btn-start-game').onclick = () => {
  soundFX.unlock();
  sendWS({ type: 'startGame' });
};
document.getElementById('btn-play-again').onclick = () => sendWS({ type: 'returnToLobby' });
document.getElementById('btn-close-task').onclick = () => taskMgr.close();
document.getElementById('btn-minimap').onclick = () => toggleMapModal();

document.getElementById('btn-copy-lan').onclick = async () => {
  const inviteUrl = `${app.lanUrl}/?room=${encodeURIComponent(app.roomCode || '')}`;
  try {
    await navigator.clipboard.writeText(inviteUrl);
    document.getElementById('btn-copy-lan').textContent = 'Copied!';
    setTimeout(() => (document.getElementById('btn-copy-lan').textContent = 'Copy Invite Link'), 1500);
  } catch {
    prompt('Share this Invite Link with friends:', inviteUrl);
  }
};

document.getElementById('btn-mute').onclick = (e) => {
  soundFX.muted = !soundFX.muted;
  e.currentTarget.textContent = soundFX.muted ? '🔇' : '🔊';
};

document.getElementById('task-panel-toggle').onclick = () => {
  document.getElementById('task-list').classList.toggle('hidden');
};

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.onclick = () => document.getElementById(btn.dataset.close).classList.add('hidden');
});

document.getElementById('lobby-chat-form').onsubmit = (e) => {
  e.preventDefault();
  const inp = document.getElementById('lobby-chat-input');
  if (inp.value.trim()) {
    sendWS({ type: 'chat', text: inp.value });
    inp.value = '';
  }
};

document.getElementById('meeting-chat-form').onsubmit = (e) => {
  e.preventDefault();
  const inp = document.getElementById('meeting-chat-input');
  if (inp.value.trim()) {
    sendWS({ type: 'chat', text: inp.value });
    inp.value = '';
  }
};

// ---------------- MAIN 60FPS GAME LOOP ----------------

let lastFrame = performance.now();
let stepSoundCooldown = 0;

function gameLoop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  // Update Meeting Timer HUD
  if (app.phase === 'meeting' && app.meeting) {
    const timerEl = document.getElementById('meeting-timer');
    if (app.meeting.phase === 'discussion') {
      const rem = Math.max(0, Math.ceil((app.meeting.discussionEndsAt - Date.now()) / 1000));
      timerEl.textContent = `Discussion: ${rem}s`;
    } else if (app.meeting.phase === 'voting') {
      const rem = Math.max(0, Math.ceil((app.meeting.votingEndsAt - Date.now()) / 1000));
      timerEl.textContent = `Voting: ${rem}s`;
    } else {
      timerEl.textContent = 'Tallying...';
    }
  }

  // Local player movement in lobby or playing
  if ((app.phase === 'lobby' || app.phase === 'playing') && !taskMgr.isOpen() && !app.self.inVent) {
    const vec = input.getMoveVector();
    const speed = BASE_SPEED * (app.settings.playerSpeed || 1) * (app.self.alive ? 1 : 1.25);
    const dx = vec.x * speed * dt;
    const dy = vec.y * speed * dt;

    if (vec.x !== 0 || vec.y !== 0) {
      if (vec.x > 0.05) app.localPos.facing = 1;
      else if (vec.x < -0.05) app.localPos.facing = -1;
      app.localPos.walkPhase += dt * 14;

      stepSoundCooldown -= dt;
      if (stepSoundCooldown <= 0 && app.self.alive) {
        soundFX.play('step');
        stepSoundCooldown = 0.28;
      }

      if (app.phase === 'lobby') {
        app.localPos.x = Math.max(200, Math.min(800, app.localPos.x + dx));
        app.localPos.y = Math.max(160, Math.min(540, app.localPos.y + dy));
      } else if (app.mapData) {
        const closedSet = new Set(app.closedDoors);
        const closedDoorRects = app.mapData.doors.filter((d) => closedSet.has(d.id));
        const moved = moveCircleWithCollision(
          app.localPos.x,
          app.localPos.y,
          dx,
          dy,
          PLAYER_RADIUS,
          app.mapData.walls,
          closedDoorRects,
          !app.self.alive,
          app.mapData
        );
        app.localPos.x = moved.x;
        app.localPos.y = moved.y;
      }
    }

    if (now - app.lastSentMove > 40) {
      app.lastSentMove = now;
      sendWS({
        type: 'move',
        x: app.localPos.x,
        y: app.localPos.y,
        vx: vec.x * speed,
        vy: vec.y * speed,
        facing: app.localPos.facing,
      });
    }
  }

  // Interpolate remote players & update self in render list
  for (const p of app.players) {
    if (p.id === app.self.id) {
      p.x = app.localPos.x;
      p.y = app.localPos.y;
      p.facing = app.localPos.facing;
      p.walkPhase = app.localPos.walkPhase;
    } else {
      const target = app.remoteTargets.get(p.id);
      if (target) {
        const dist = Math.hypot(target.x - p.x, target.y - p.y);
        if (dist > 140) {
          p.x = target.x;
          p.y = target.y;
        } else {
          p.x += (target.x - p.x) * Math.min(1, dt * 14);
          p.y += (target.y - p.y) * Math.min(1, dt * 14);
        }
        if (Math.abs(p.vx) > 8 || Math.abs(p.vy) > 8) {
          p.walkPhase = (p.walkPhase || 0) + dt * 14;
        }
      }
    }
  }

  // Smooth camera tracking
  app.camera.x += (app.localPos.x - app.camera.x) * Math.min(1, dt * 12);
  app.camera.y += (app.localPos.y - app.camera.y) * Math.min(1, dt * 12);

  if (app.phase === 'playing') {
    updateProximityInteractions();
    updateGameHUD();
    if (!document.getElementById('map-modal').classList.contains('hidden')) {
      drawMinimapCanvas();
    }
  }

  renderer.render(app);
  requestAnimationFrame(gameLoop);
}

const urlParams = new URLSearchParams(window.location.search);
const prefillRoom = urlParams.get('room');
if (prefillRoom) {
  document.getElementById('join-code-input').value = prefillRoom.toUpperCase().slice(0, 4);
}

window.addEventListener('beforeunload', () => {
  if (app.isP2PHost && app.roomCode && navigator.sendBeacon) {
    navigator.sendBeacon(`/api/rooms?action=delete&code=${encodeURIComponent(app.roomCode)}`);
  }
});

window.addEventListener('resize', () => renderer.resize());
renderer.resize();
refreshNetworkInfo();
requestAnimationFrame(gameLoop);
