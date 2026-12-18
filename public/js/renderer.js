import { PLAYER_COLORS } from '/shared/constants.js';
import { computeVisibilityPolygon } from '/shared/collision.js';

const COLOR_MAP = Object.fromEntries(PLAYER_COLORS.map((c) => [c.id, c]));

export function drawBean(ctx, x, y, colorId, hatId = 'none', options = {}) {
  const {
    facing = 1,
    walkPhase = 0,
    alive = true,
    scale = 1,
    name = '',
    nameColor = '#ffffff',
    alpha = 1,
  } = options;

  const palette = COLOR_MAP[colorId] || PLAYER_COLORS[0];
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.globalAlpha = alive ? alpha : 0.45 * alpha;

  // Ground shadow
  if (alive) {
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.beginPath();
    ctx.ellipse(0, 20, 15, 6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.save();
  ctx.scale(facing, 1);

  if (!alive) {
    // Floating ghost tail
    const bob = Math.sin(Date.now() * 0.006) * 3;
    ctx.translate(0, bob);
  }

  // Backpack
  ctx.fillStyle = palette.shadow;
  ctx.strokeStyle = '#0b0d14';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-18, -8, 10, 21, 5);
  ctx.fill();
  ctx.stroke();

  // Legs (alive only) or ghost wisp
  if (alive) {
    const stride = Math.sin(walkPhase) * 4;
    ctx.fillStyle = palette.shadow;
    ctx.beginPath();
    ctx.roundRect(-10, 11 + stride * 0.5, 8, 11, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.body;
    ctx.beginPath();
    ctx.roundRect(2, 11 - stride * 0.5, 8, 11, 4);
    ctx.fill();
    ctx.stroke();
  }

  // Main torso
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.roundRect(-13, -18, 26, 33, [14, 14, 8, 8]);
  ctx.fill();

  // Inner highlight
  ctx.fillStyle = palette.body;
  ctx.beginPath();
  ctx.roundRect(-11, -16, 22, 26, [12, 12, 8, 8]);
  ctx.fill();

  // Outline
  ctx.strokeStyle = '#0b0d14';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-13, -18, 26, 33, [14, 14, 8, 8]);
  ctx.stroke();

  // Visor
  ctx.fillStyle = '#5bb8d4';
  ctx.beginPath();
  ctx.roundRect(-2, -12, 17, 11, 5.5);
  ctx.fill();
  ctx.fillStyle = '#9be7ff';
  ctx.beginPath();
  ctx.roundRect(0, -11, 13, 6.5, 4);
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.ellipse(7, -8.5, 3.5, 1.5, -0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#0b0d14';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.roundRect(-2, -12, 17, 11, 5.5);
  ctx.stroke();

  // Hat
  drawHat(ctx, hatId);

  ctx.restore();

  if (name) {
    ctx.globalAlpha = alive ? 1 : 0.72;
    ctx.font = '700 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.85)';
    ctx.strokeText(name, 0, -28);
    ctx.fillStyle = nameColor;
    ctx.fillText(name, 0, -28);
  }

  ctx.restore();
}

function drawHat(ctx, hatId) {
  if (!hatId || hatId === 'none') return;
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = '#0b0d14';

  switch (hatId) {
    case 'crown':
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-10, -17);
      ctx.lineTo(-11, -28);
      ctx.lineTo(-4, -22);
      ctx.lineTo(0, -30);
      ctx.lineTo(4, -22);
      ctx.lineTo(11, -28);
      ctx.lineTo(10, -17);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      break;
    case 'tophat':
      ctx.fillStyle = '#1e293b';
      ctx.beginPath();
      ctx.roundRect(-14, -21, 28, 5, 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.roundRect(-9, -35, 18, 15, 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#dc2626';
      ctx.fillRect(-8, -24, 16, 3);
      break;
    case 'cap':
      ctx.fillStyle = '#2563eb';
      ctx.beginPath();
      ctx.arc(0, -16, 11, Math.PI, 0);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#1d4ed8';
      ctx.beginPath();
      ctx.roundRect(2, -19, 15, 4.5, 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'halo':
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.ellipse(0, -27, 11, 3.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    case 'horns':
      ctx.fillStyle = '#dc2626';
      ctx.beginPath();
      ctx.moveTo(-9, -16);
      ctx.quadraticCurveTo(-15, -28, -6, -29);
      ctx.quadraticCurveTo(-6, -22, -4, -17);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(9, -16);
      ctx.quadraticCurveTo(15, -28, 6, -29);
      ctx.quadraticCurveTo(6, -22, 4, -17);
      ctx.fill();
      ctx.stroke();
      break;
    case 'leaf':
      ctx.strokeStyle = '#15803d';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(0, -17);
      ctx.quadraticCurveTo(0, -27, 4, -29);
      ctx.stroke();
      ctx.fillStyle = '#4ade80';
      ctx.strokeStyle = '#0b0d14';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(6, -28, 6, 3.2, -0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'beanie':
      ctx.fillStyle = '#ea580c';
      ctx.beginPath();
      ctx.arc(0, -16, 12, Math.PI, 0);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fb923c';
      ctx.beginPath();
      ctx.roundRect(-13, -19, 26, 5, 2.5);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, -29, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'visor_band':
      ctx.fillStyle = '#ef4444';
      ctx.beginPath();
      ctx.roundRect(-13, -16, 26, 4.5, 2);
      ctx.fill();
      ctx.stroke();
      break;
    case 'party':
      ctx.fillStyle = '#ec4899';
      ctx.beginPath();
      ctx.moveTo(-8, -17);
      ctx.lineTo(0, -34);
      ctx.lineTo(8, -17);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#fde047';
      ctx.beginPath();
      ctx.arc(0, -35, 3, 0, Math.PI * 2);
      ctx.fill();
      break;
  }
  ctx.restore();
}

export function drawDeadBody(ctx, body) {
  const palette = COLOR_MAP[body.colorId] || PLAYER_COLORS[0];
  ctx.save();
  ctx.translate(body.x, body.y);

  // Blood pool
  ctx.fillStyle = 'rgba(165, 16, 25, 0.82)';
  ctx.beginPath();
  ctx.ellipse(-2, 8, 22, 11, 0.15, 0, Math.PI * 2);
  ctx.fill();

  // Fallen lower half
  ctx.fillStyle = palette.body;
  ctx.strokeStyle = '#0b0d14';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.roundRect(-15, -4, 24, 17, 7);
  ctx.fill();
  ctx.stroke();

  // Backpack
  ctx.fillStyle = palette.shadow;
  ctx.beginPath();
  ctx.roundRect(-19, -1, 8, 12, 4);
  ctx.fill();
  ctx.stroke();

  // Protruding bone
  ctx.fillStyle = '#f8fafc';
  ctx.beginPath();
  ctx.roundRect(4, -5, 12, 6, 2);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(16, -5, 3.2, 0, Math.PI * 2);
  ctx.arc(16, 1, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.restore();
}

export class WorldRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.lightCanvas = document.createElement('canvas');
    this.lightCtx = this.lightCanvas.getContext('2d');
    this.stars = Array.from({ length: 180 }, () => ({
      x: Math.random(),
      y: Math.random(),
      r: 0.8 + Math.random() * 1.8,
      speed: 0.4 + Math.random() * 1.2,
      alpha: 0.35 + Math.random() * 0.65,
    }));
    this.ventArrows = []; // clickable vent navigation hitboxes on canvas
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.canvas.width = Math.floor(w * dpr);
    this.canvas.height = Math.floor(h * dpr);
    this.canvas.style.width = w + 'px';
    this.canvas.style.height = h + 'px';
    this.lightCanvas.width = Math.floor(w * dpr);
    this.lightCanvas.height = Math.floor(h * dpr);
    this.dpr = dpr;
    this.viewW = w;
    this.viewH = h;
  }

  render(state) {
    const ctx = this.ctx;
    if (!this.viewW) this.resize();
    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const w = this.viewW;
    const h = this.viewH;
    const now = Date.now();
    this.ventArrows = [];

    // Space or Polus backdrop
    const isSnow = state.phase !== 'lobby' && state.mapData?.theme === 'snow';
    this._drawBackdrop(ctx, w, h, isSnow, now, state.camera);

    ctx.save();
    ctx.translate(w / 2 - state.camera.x, h / 2 - state.camera.y);

    if (state.phase === 'lobby') {
      this._drawLobbyRoom(ctx, now);
      const sorted = [...state.players].sort((a, b) => a.y - b.y);
      for (const p of sorted) {
        drawBean(ctx, p.x, p.y, p.colorId, p.hatId, {
          facing: p.facing,
          walkPhase: p.walkPhase || 0,
          alive: true,
          name: p.name,
          nameColor: p.id === state.hostId ? '#fde047' : '#ffffff',
        });
      }
      ctx.restore();
      ctx.restore();
      return;
    }

    const map = state.mapData;
    if (!map) {
      ctx.restore();
      ctx.restore();
      return;
    }

    // 1. Draw Corridors & Rooms Floors
    this._drawMapFloors(ctx, map, now);

    // 2. Draw Obstacles / Furniture
    this._drawObstacles(ctx, map, now);

    // 3. Draw Vents
    for (const v of map.vents) {
      this._drawVent(ctx, v, state.self.role === 'impostor', map.theme === 'snow');
    }

    // 4. Draw Utilities & Task Stations
    this._drawStations(ctx, map, state, now);

    // 5. Draw Security Cameras
    for (const cam of map.cameras) {
      this._drawCameraProp(ctx, cam, state.camsActive, now);
    }

    // 6. Draw Doors
    const closedSet = new Set(state.closedDoors || []);
    for (const d of map.doors) {
      if (closedSet.has(d.id)) {
        this._drawClosedDoor(ctx, d);
      } else {
        this._drawOpenDoorFrame(ctx, d);
      }
    }

    // 7. Draw Walls
    this._drawWalls(ctx, map.walls, map.theme === 'snow');

    // 8. Draw Visual Task Effects
    for (const fx of state.visualEffects || []) {
      this._drawVisualEffect(ctx, fx, now);
    }

    // 9. Draw Dead Bodies
    for (const body of state.bodies || []) {
      drawDeadBody(ctx, body);
    }

    // 10. Draw Players
    const me = state.players.find((p) => p.id === state.self.id);
    const closedDoors = map.doors.filter((d) => closedSet.has(d.id));
    const visRadius = this._getVisionRadius(state);

    let visPoly = null;
    if (me && state.self.alive && !me.inVent) {
      visPoly = computeVisibilityPolygon(me.x, me.y, visRadius, map.walls, closedDoors, 180);
    }

    const sortedPlayers = [...state.players].sort((a, b) => a.y - b.y);
    for (const p of sortedPlayers) {
      if (p.inVent && p.id !== state.self.id) continue;
      if (p.id === state.self.id && state.self.inVent) continue;

      const isAllyImp = state.self.role === 'impostor' && state.impostorIds.includes(p.id);
      const nameColor = isAllyImp ? '#ff4757' : '#ffffff';

      drawBean(ctx, p.x, p.y, p.colorId, p.hatId, {
        facing: p.facing,
        walkPhase: p.walkPhase || 0,
        alive: p.alive,
        name: p.name,
        nameColor,
      });

      // Highlight nearest kill target for Impostor
      if (p.id === state.nearestKillId && state.self.role === 'impostor' && state.self.alive) {
        ctx.save();
        ctx.strokeStyle = '#ff3b30';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.ellipse(p.x, p.y + 4, 22, 26, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
    }

    // 11. If inside a vent, draw clickable neighbor vent arrows
    if (state.self.inVent) {
      this._drawVentNavigation(ctx, map, state.self.inVent, state.camera, w, h);
    }

    ctx.restore(); // end world transform

    // 12. Apply Line-of-Sight Darkness / Fog-of-War Mask
    if (me && state.self.alive) {
      this._drawVisionMask(ctx, w, h, me, state.camera, visPoly, visRadius, state.sabotage?.type === 'lights' && state.self.role !== 'impostor');
    }

    // 13. Critical Sabotage Red Pulse Vignette
    if (state.sabotage?.critical) {
      const pulse = (Math.sin(now * 0.008) + 1) * 0.5;
      const grad = ctx.createRadialGradient(w / 2, h / 2, w * 0.25, w / 2, h / 2, w * 0.72);
      grad.addColorStop(0, 'rgba(220, 20, 20, 0)');
      grad.addColorStop(1, `rgba(220, 20, 20, ${0.15 + pulse * 0.25})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    }

    ctx.restore();
  }

  _getVisionRadius(state) {
    if (!state.self.alive) return 1400;
    const isImp = state.self.role === 'impostor';
    const mult = isImp ? (state.settings.impostorVision || 1.5) : (state.settings.crewVision || 1.0);
    if (!isImp && state.sabotage?.type === 'lights') {
      return 145; // Lights out!
    }
    return 360 * mult;
  }

  _drawBackdrop(ctx, w, h, isSnow, now, camera) {
    if (isSnow) {
      const grad = ctx.createLinearGradient(0, 0, 0, h);
      grad.addColorStop(0, '#0b1628');
      grad.addColorStop(1, '#16243d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, w, h);
    } else {
      ctx.fillStyle = '#04060d';
      ctx.fillRect(0, 0, w, h);
    }

    for (const s of this.stars) {
      const sx = ((s.x * w * 1.4 - camera.x * 0.08 * s.speed) % w + w) % w;
      const sy = ((s.y * h * 1.4 - camera.y * 0.08 * s.speed) % h + h) % h;
      const twinkle = 0.7 + 0.3 * Math.sin(now * 0.002 * s.speed + s.x * 20);
      ctx.fillStyle = isSnow ? `rgba(186, 230, 253, ${s.alpha * twinkle})` : `rgba(255,255,255,${s.alpha * twinkle})`;
      ctx.beginPath();
      ctx.arc(sx, sy, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawLobbyRoom(ctx, now) {
    const x = 160, y = 120, w = 680, h = 460;
    // Hull drop-ship floor
    ctx.fillStyle = '#2a3342';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 36);
    ctx.fill();
    ctx.stroke();

    // Floor grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let gx = x + 40; gx < x + w; gx += 40) {
      ctx.beginPath(); ctx.moveTo(gx, y); ctx.lineTo(gx, y + h); ctx.stroke();
    }
    for (let gy = y + 40; gy < y + h; gy += 40) {
      ctx.beginPath(); ctx.moveTo(x, gy); ctx.lineTo(x + w, gy); ctx.stroke();
    }

    // Crates & Laptops
    ctx.fillStyle = '#475569';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(x + 40, y + 40, 90, 60, 8); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(x + w - 130, y + 40, 90, 60, 8); ctx.fill(); ctx.stroke();

    // Center holographic pad
    ctx.fillStyle = 'rgba(56, 254, 220, 0.08)';
    ctx.strokeStyle = `rgba(56, 254, 220, ${0.35 + 0.2 * Math.sin(now * 0.004)})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x + w / 2, y + h / 2, 72, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '700 13px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('DROPSHIP LOBBY', x + w / 2, y + 36);
  }

  _drawMapFloors(ctx, map, now) {
    // Draw corridors first
    for (const c of map.corridors) {
      ctx.save();
      if (c.floor === 'snow') {
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(c.x, c.y, c.w, c.h);
        ctx.fillStyle = 'rgba(255,255,255,0.35)';
        for (let sx = c.x + 24; sx < c.x + c.w - 10; sx += 64) {
          for (let sy = c.y + 24; sy < c.y + c.h - 10; sy += 64) {
            ctx.beginPath();
            ctx.arc(sx, sy, 3, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      } else {
        ctx.fillStyle = '#3c4654';
        ctx.fillRect(c.x, c.y, c.w, c.h);
        ctx.strokeStyle = 'rgba(15, 23, 42, 0.32)';
        ctx.lineWidth = 1;
        for (let gx = c.x; gx <= c.x + c.w; gx += 40) {
          ctx.beginPath(); ctx.moveTo(gx, c.y); ctx.lineTo(gx, c.y + c.h); ctx.stroke();
        }
        for (let gy = c.y; gy <= c.y + c.h; gy += 40) {
          ctx.beginPath(); ctx.moveTo(c.x, gy); ctx.lineTo(c.x + c.w, gy); ctx.stroke();
        }
      }
      ctx.restore();
    }

    // Draw rooms
    const floorColors = {
      tile_light: '#64748b',
      metal_dark: '#334155',
      tile_green: '#2b4c46',
      metal_blue: '#2a3c5f',
      metal_gold: '#4d4132',
      cargo: '#4b4b52',
      hazard: '#3b372c',
      engine: '#42322d',
      reactor: '#273447',
      medbay: '#6a8f96',
    };

    for (const r of map.rooms) {
      ctx.save();
      ctx.fillStyle = floorColors[r.floor] || '#475569';
      ctx.fillRect(r.x, r.y, r.w, r.h);

      // Subtle floor tiling
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.lineWidth = 1.2;
      for (let gx = r.x; gx <= r.x + r.w; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, r.y); ctx.lineTo(gx, r.y + r.h); ctx.stroke();
      }
      for (let gy = r.y; gy <= r.y + r.h; gy += 40) {
        ctx.beginPath(); ctx.moveTo(r.x, gy); ctx.lineTo(r.x + r.w, gy); ctx.stroke();
      }

      // Hazard stripe accent for Electrical
      if (r.floor === 'hazard') {
        ctx.fillStyle = 'rgba(250, 204, 21, 0.18)';
        ctx.fillRect(r.x, r.y, r.w, 10);
      }

      // Room Label watermark
      ctx.fillStyle = 'rgba(255, 255, 255, 0.17)';
      ctx.font = '800 22px "Segoe UI", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(r.name.toUpperCase(), r.x + r.w / 2, r.y + r.h / 2 + 8);
      ctx.restore();
    }

    // Polus Lava decorative pit near Boiler Room
    if (map.id === 'polus') {
      ctx.save();
      const pulse = 0.75 + 0.25 * Math.sin(now * 0.004);
      ctx.fillStyle = `rgba(234, 88, 12, ${pulse * 0.7})`;
      ctx.beginPath();
      ctx.roundRect(1960, 1600, 260, 170, 26);
      ctx.fill();
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 4;
      ctx.stroke();
      ctx.restore();
    }
  }

  _drawObstacles(ctx, map, now) {
    for (const o of map.obstacles) {
      ctx.save();
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 3;
      if (o.kind === 'round_table') {
        ctx.fillStyle = '#94a3b8';
        ctx.beginPath();
        ctx.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w / 2, o.h / 2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        // Emergency button on table
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 16, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (o.kind === 'reactor_core') {
        const glow = 0.65 + 0.35 * Math.sin(now * 0.005);
        ctx.fillStyle = `rgba(56, 189, 248, ${glow})`;
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 16);
        ctx.fill();
        ctx.stroke();
      } else if (o.kind === 'engine_core') {
        ctx.fillStyle = '#7c2d12';
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 14);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#fb923c';
        ctx.beginPath();
        ctx.arc(o.x + o.w / 2, o.y + o.h / 2, 22, 0, Math.PI * 2);
        ctx.fill();
      } else if (o.kind === 'crates') {
        ctx.fillStyle = map.theme === 'snow' ? '#64748b' : '#78553a';
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 8);
        ctx.fill();
        ctx.stroke();
      } else if (o.kind === 'console') {
        ctx.fillStyle = '#1e293b';
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 10);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = '#22c55e';
        ctx.fillRect(o.x + 12, o.y + 12, o.w - 24, 14);
      } else {
        ctx.fillStyle = '#64748b';
        ctx.beginPath();
        ctx.roundRect(o.x, o.y, o.w, o.h, 12);
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  _drawVent(ctx, v, isImp, isSnow) {
    ctx.save();
    ctx.translate(v.x, v.y);
    ctx.fillStyle = isSnow ? '#475569' : '#64748b';
    ctx.strokeStyle = isImp ? '#facc15' : '#0f172a';
    ctx.lineWidth = isImp ? 2.5 : 2;
    ctx.beginPath();
    ctx.roundRect(-18, -12, 36, 24, 5);
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#1e293b';
    ctx.lineWidth = 2;
    for (let sx = -10; sx <= 10; sx += 6) {
      ctx.beginPath();
      ctx.moveTo(sx, -7);
      ctx.lineTo(sx, 7);
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawStations(ctx, map, state, now) {
    const myTasks = new Set(state.tasks.filter((t) => !t.completed).map((t) => t.stationId));
    const pulse = (Math.sin(now * 0.006) + 1) * 0.5;

    for (const st of map.taskStations) {
      const isMine = myTasks.has(st.id) && state.self.role === 'crewmate';
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.fillStyle = isMine ? '#facc15' : '#475569';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(-16, -16, 32, 32, 6);
      ctx.fill();
      ctx.stroke();

      if (isMine) {
        ctx.strokeStyle = `rgba(250, 204, 21, ${0.4 + pulse * 0.55})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(0, 0, 23 + pulse * 4, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.restore();
    }

    // Utilities (Emergency, Cams, Admin, Vitals)
    const utilColors = {
      emergency: '#ef4444',
      cameras: '#38bdf8',
      admin: '#22c55e',
      vitals: '#a855f7',
    };
    for (const u of map.utilities) {
      ctx.save();
      ctx.translate(u.x, u.y);
      ctx.fillStyle = utilColors[u.kind] || '#38bdf8';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 10px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(u.kind.slice(0, 3).toUpperCase(), 0, 3.5);
      ctx.restore();
    }

    // Active Sabotage Fix Terminals
    if (state.sabotage) {
      const fixes = map.sabotageFixes[state.sabotage.type] || [];
      for (const f of fixes) {
        if (state.sabotage.fixedNodes?.[f.id]) continue;
        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.strokeStyle = `rgba(239, 68, 68, ${0.45 + pulse * 0.55})`;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(0, 0, 24 + pulse * 6, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  _drawCameraProp(ctx, cam, camsActive, now) {
    ctx.save();
    ctx.translate(cam.x, cam.y);
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(-10, -7, 20, 14, 3);
    ctx.fill();
    ctx.stroke();
    const blink = camsActive && Math.floor(now / 450) % 2 === 0;
    ctx.fillStyle = blink ? '#ff2a2a' : '#475569';
    ctx.beginPath();
    ctx.arc(5, 0, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawOpenDoorFrame(ctx, d) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.restore();
  }

  _drawClosedDoor(ctx, d) {
    ctx.save();
    ctx.fillStyle = '#64748b';
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 3;
    ctx.fillRect(d.x, d.y, d.w, d.h);
    ctx.strokeRect(d.x, d.y, d.w, d.h);

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(d.x + 3, d.y + 3);
    ctx.lineTo(d.x + d.w - 3, d.y + d.h - 3);
    ctx.stroke();
    ctx.restore();
  }

  _drawWalls(ctx, walls, isSnow) {
    ctx.save();
    ctx.fillStyle = isSnow ? '#1e293b' : '#111827';
    ctx.strokeStyle = isSnow ? '#475569' : '#334155';
    ctx.lineWidth = 2;
    for (let i = 0; i < walls.length; i++) {
      const r = walls[i];
      ctx.fillRect(r.x, r.y, r.w, r.h);
      ctx.strokeRect(r.x, r.y, r.w, r.h);
    }
    ctx.restore();
  }

  _drawVisualEffect(ctx, fx, now) {
    ctx.save();
    if (fx.kind === 'scan') {
      const t = (now % 900) / 900;
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.ellipse(fx.x, fx.y + 10 - t * 35, 22, 8, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.kind === 'asteroids') {
      ctx.strokeStyle = '#4ade80';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(fx.x, fx.y);
      ctx.lineTo(fx.x + 260, fx.y - 180);
      ctx.stroke();
    } else if (fx.kind === 'shields') {
      ctx.fillStyle = 'rgba(250, 204, 21, 0.35)';
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, 44, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  _drawVentNavigation(ctx, map, currentVentId, camera, w, h) {
    const curr = map.vents.find((v) => v.id === currentVentId);
    if (!curr) return;
    for (const targetId of curr.links) {
      const target = map.vents.find((v) => v.id === targetId);
      if (!target) continue;
      const angle = Math.atan2(target.y - curr.y, target.x - curr.x);
      const ax = curr.x + Math.cos(angle) * 65;
      const ay = curr.y + Math.sin(angle) * 65;

      ctx.save();
      ctx.translate(ax, ay);
      ctx.rotate(angle);
      ctx.fillStyle = '#facc15';
      ctx.strokeStyle = '#0f172a';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(16, 0);
      ctx.lineTo(-10, -12);
      ctx.lineTo(-6, 0);
      ctx.lineTo(-10, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      const screenX = ax - camera.x + w / 2;
      const screenY = ay - camera.y + h / 2;
      this.ventArrows.push({ targetId, room: target.room, screenX, screenY });
    }
  }

  _drawVisionMask(ctx, w, h, me, camera, visPoly, visRadius, isLightsOut) {
    const lctx = this.lightCtx;
    lctx.save();
    lctx.setTransform(1, 0, 0, 1, 0, 0);
    lctx.clearRect(0, 0, this.lightCanvas.width, this.lightCanvas.height);
    lctx.scale(this.dpr, this.dpr);

    lctx.fillStyle = isLightsOut ? 'rgba(2, 4, 10, 0.94)' : 'rgba(4, 6, 14, 0.78)';
    lctx.fillRect(0, 0, w, h);

    if (visPoly && visPoly.length > 2) {
      lctx.globalCompositeOperation = 'destination-out';
      const sx = me.x - camera.x + w / 2;
      const sy = me.y - camera.y + h / 2;

      const grad = lctx.createRadialGradient(sx, sy, visRadius * 0.2, sx, sy, visRadius);
      grad.addColorStop(0, 'rgba(0,0,0,1)');
      grad.addColorStop(0.75, 'rgba(0,0,0,0.92)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');

      lctx.fillStyle = grad;
      lctx.beginPath();
      for (let i = 0; i < visPoly.length; i++) {
        const px = visPoly[i].x - camera.x + w / 2;
        const py = visPoly[i].y - camera.y + h / 2;
        if (i === 0) lctx.moveTo(px, py);
        else lctx.lineTo(px, py);
      }
      lctx.closePath();
      lctx.fill();
    }

    lctx.restore();
    ctx.drawImage(this.lightCanvas, 0, 0, w, h);
  }
}
