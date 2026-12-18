import { PLAYER_COLORS } from '/shared/constants.js';
import { getRoomAt } from '/shared/maps.js';
import { drawBean, drawDeadBody } from './renderer.js';

const COLOR_MAP = Object.fromEntries(PLAYER_COLORS.map((c) => [c.id, c]));

export class TaskOverlayManager {
  constructor(overlayEl, bodyEl, titleEl, sendMsg, soundFX) {
    this.overlay = overlayEl;
    this.body = bodyEl;
    this.title = titleEl;
    this.sendMsg = sendMsg;
    this.soundFX = soundFX;
    this.activeCleanup = null;
    this.activeMode = null; // 'task' | 'sabotage' | 'cameras' | 'admin' | 'vitals'
  }

  isOpen() {
    return !this.overlay.classList.contains('hidden');
  }

  close() {
    if (this.activeCleanup) {
      this.activeCleanup();
      this.activeCleanup = null;
    }
    if (this.activeMode === 'cameras') {
      this.sendMsg({ type: 'setWatchingCams', watching: false });
    }
    this.activeMode = null;
    this.overlay.classList.add('hidden');
    this.body.innerHTML = '';
  }

  openTask(station, isImpostor, onComplete) {
    this.close();
    this.activeMode = 'task';
    this.title.textContent = station.label || 'Task';
    this.overlay.classList.remove('hidden');

    const finish = () => {
      this.soundFX.play('task_done');
      if (!isImpostor) {
        onComplete(station.id);
      }
      setTimeout(() => this.close(), 380);
    };

    switch (station.taskId) {
      case 'swipe_card':
        this._buildSwipeCard(finish);
        break;
      case 'fix_wiring':
        this._buildFixWiring(finish);
        break;
      case 'upload_data':
        this._buildUploadData(finish);
        break;
      case 'prime_shields':
        this._buildPrimeShields(station, finish);
        break;
      case 'clear_asteroids':
        this._buildAsteroids(station, finish);
        break;
      case 'submit_scan':
        this._buildSubmitScan(station, finish);
        break;
      case 'start_reactor':
        this._buildStartReactor(finish);
        break;
      case 'unlock_manifolds':
        this._buildUnlockManifolds(finish);
        break;
      case 'calibrate_distributor':
        this._buildCalibrate(finish);
        break;
      case 'empty_chute':
        this._buildEmptyChute(finish);
        break;
      case 'stabilize_steering':
        this._buildStabilize(finish);
        break;
      case 'fuel_engines':
      default:
        this._buildFuelEngines(finish);
        break;
    }
  }

  openSabotageFix(sabotage, fixNode, getState) {
    this.close();
    this.activeMode = 'sabotage';
    this.title.textContent = fixNode.label || 'Emergency Fix';
    this.overlay.classList.remove('hidden');

    if (sabotage.type === 'lights') {
      this._buildFixLights(getState);
    } else if (sabotage.type === 'comms') {
      this._buildFixComms(getState);
    } else if (sabotage.type === 'o2') {
      this._buildO2Keypad(sabotage, fixNode, getState);
    } else if (sabotage.type === 'reactor') {
      this._buildReactorHold(fixNode, getState);
    }
  }

  openCameras(getState) {
    this.close();
    this.activeMode = 'cameras';
    this.title.textContent = 'Security Cameras';
    this.overlay.classList.remove('hidden');
    this.sendMsg({ type: 'setWatchingCams', watching: true });

    const wrap = document.createElement('div');
    wrap.className = 'cams-grid';
    const state0 = getState();
    const cams = state0.mapData?.cameras || [];

    const camCanvases = cams.map((cam) => {
      const card = document.createElement('div');
      card.className = 'cam-card';
      const label = document.createElement('div');
      label.className = 'cam-label';
      label.textContent = `CAM • ${cam.label}`;
      const c = document.createElement('canvas');
      c.width = 280;
      c.height = 175;
      card.appendChild(c);
      card.appendChild(label);
      wrap.appendChild(card);
      return { cam, canvas: c, ctx: c.getContext('2d') };
    });

    this.body.appendChild(wrap);

    let raf = 0;
    const loop = () => {
      const st = getState();
      if (st.sabotage?.type === 'comms') {
        for (const item of camCanvases) {
          item.ctx.fillStyle = '#090d16';
          item.ctx.fillRect(0, 0, 280, 175);
          item.ctx.fillStyle = '#ef4444';
          item.ctx.font = '700 14px sans-serif';
          item.ctx.textAlign = 'center';
          item.ctx.fillText('SIGNAL LOST (COMMS SABOTAGED)', 140, 90);
        }
      } else {
        for (const item of camCanvases) {
          const ctx = item.ctx;
          ctx.fillStyle = '#1e293b';
          ctx.fillRect(0, 0, 280, 175);
          ctx.save();
          ctx.translate(140 - item.cam.x * 0.55, 88 - item.cam.y * 0.55);
          ctx.scale(0.55, 0.55);
          const map = st.mapData;
          if (map) {
            ctx.fillStyle = '#334155';
            for (const c of map.corridors) ctx.fillRect(c.x, c.y, c.w, c.h);
            for (const r of map.rooms) ctx.fillRect(r.x, r.y, r.w, r.h);
            ctx.fillStyle = '#0f172a';
            for (const w of map.walls) ctx.fillRect(w.x, w.y, w.w, w.h);
          }
          for (const b of st.bodies || []) {
            drawDeadBody(ctx, b);
          }
          for (const p of st.players) {
            if (!p.alive || p.inVent) continue;
            drawBean(ctx, p.x, p.y, p.colorId, p.hatId, { facing: p.facing, alive: true, name: p.name });
          }
          ctx.restore();
          // Scanlines
          ctx.fillStyle = 'rgba(0, 255, 100, 0.04)';
          for (let y = 0; y < 175; y += 4) ctx.fillRect(0, y, 280, 1);
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    this.activeCleanup = () => cancelAnimationFrame(raf);
  }

  openAdminMap(getState) {
    this.close();
    this.activeMode = 'admin';
    this.title.textContent = 'Admin Table — Crew Locations';
    this.overlay.classList.remove('hidden');

    const c = document.createElement('canvas');
    c.width = 640;
    c.height = 410;
    c.className = 'admin-canvas';
    this.body.appendChild(c);
    const ctx = c.getContext('2d');

    const draw = () => {
      const st = getState();
      const map = st.mapData;
      ctx.fillStyle = '#07130f';
      ctx.fillRect(0, 0, 640, 410);
      if (!map) return;

      if (st.sabotage?.type === 'comms') {
        ctx.fillStyle = '#ef4444';
        ctx.font = '800 18px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('ADMIN OFFLINE — COMMS SABOTAGED', 320, 205);
        return;
      }

      const scale = Math.min(600 / map.width, 370 / map.height);
      const ox = (640 - map.width * scale) / 2;
      const oy = (410 - map.height * scale) / 2;

      ctx.save();
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      for (const cor of map.corridors) {
        ctx.fillStyle = '#0f3b2e';
        ctx.fillRect(cor.x, cor.y, cor.w, cor.h);
      }
      for (const r of map.rooms) {
        ctx.fillStyle = '#14532d';
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 6;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
      }

      // Count living players + bodies per room
      const roomCounts = new Map();
      for (const p of st.players) {
        if (!p.alive) continue;
        const rn = getRoomAt(map, p.x, p.y);
        if (map.rooms.some((r) => r.name === rn)) {
          roomCounts.set(rn, (roomCounts.get(rn) || 0) + 1);
        }
      }
      for (const b of st.bodies || []) {
        const rn = getRoomAt(map, b.x, b.y);
        if (map.rooms.some((r) => r.name === rn)) {
          roomCounts.set(rn, (roomCounts.get(rn) || 0) + 1);
        }
      }

      for (const r of map.rooms) {
        const count = roomCounts.get(r.name) || 0;
        ctx.fillStyle = '#bbf7d0';
        ctx.font = '700 36px sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(r.name, r.x + r.w / 2, r.y + 52);

        if (count > 0) {
          const startX = r.x + r.w / 2 - ((count - 1) * 34) / 2;
          for (let i = 0; i < count; i++) {
            ctx.fillStyle = '#4ade80';
            ctx.beginPath();
            ctx.roundRect(startX + i * 34 - 12, r.y + r.h / 2 - 12, 24, 30, 8);
            ctx.fill();
          }
        }
      }
      ctx.restore();
    };

    draw();
    const timer = setInterval(draw, 350);
    this.activeCleanup = () => clearInterval(timer);
  }

  openVitals(getState) {
    this.close();
    this.activeMode = 'vitals';
    this.title.textContent = 'Vitals Monitor';
    this.overlay.classList.remove('hidden');

    const grid = document.createElement('div');
    grid.className = 'vitals-grid';
    this.body.appendChild(grid);

    const render = () => {
      const st = getState();
      grid.innerHTML = '';
      for (const p of st.players) {
        const col = COLOR_MAP[p.colorId] || PLAYER_COLORS[0];
        const card = document.createElement('div');
        card.className = `vital-card ${p.alive ? 'alive' : 'dead'}`;
        card.innerHTML = `
          <div class="vital-dot" style="background:${col.body}"></div>
          <div class="vital-name">${this._esc(p.name)}</div>
          <div class="vital-status">${p.alive ? 'OK • 72 BPM' : 'DEAD • FLATLINE'}</div>
        `;
        grid.appendChild(card);
      }
    };
    render();
    const timer = setInterval(render, 500);
    this.activeCleanup = () => clearInterval(timer);
  }

  // ---------------- TASK MINI-GAMES ----------------

  _buildSwipeCard(finish) {
    this.body.innerHTML = `
      <div class="task-box swipe-task">
        <div class="swipe-status" id="swipe-msg">Drag ID card across the reader at steady speed</div>
        <div class="swipe-track" id="swipe-track">
          <div class="swipe-slot">CARD READER</div>
          <div class="swipe-card" id="swipe-card">CREW ID</div>
        </div>
      </div>
    `;
    const track = this.body.querySelector('#swipe-track');
    const card = this.body.querySelector('#swipe-card');
    const msg = this.body.querySelector('#swipe-msg');
    let dragging = false;
    let startX = 0;
    let startTime = 0;
    let done = false;

    const maxLeft = () => track.clientWidth - card.clientWidth - 8;

    const onDown = (e) => {
      if (done) return;
      dragging = true;
      startX = e.clientX;
      startTime = performance.now();
      card.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!dragging || done) return;
      const dx = Math.max(0, Math.min(maxLeft(), e.clientX - startX));
      card.style.left = 4 + dx + 'px';
    };
    const onUp = (e) => {
      if (!dragging || done) return;
      dragging = false;
      const dx = e.clientX - startX;
      const elapsed = performance.now() - startTime;
      if (dx < maxLeft() * 0.85) {
        msg.textContent = 'Bad read — swipe all the way across!';
        card.style.left = '4px';
      } else if (elapsed < 200) {
        msg.textContent = 'Too fast! Try a steady swipe.';
        card.style.left = '4px';
      } else if (elapsed > 1150) {
        msg.textContent = 'Too slow! Try a steady swipe.';
        card.style.left = '4px';
      } else {
        done = true;
        msg.textContent = 'Accepted! Thank you.';
        msg.style.color = '#4ade80';
        finish();
      }
    };
    card.addEventListener('pointerdown', onDown);
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    this.activeCleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }

  _buildFixWiring(finish) {
    const colors = ['#ef4444', '#3b82f6', '#eab308', '#ec4899'];
    const rightOrder = [...colors].sort(() => Math.random() - 0.5);
    const connected = new Set();
    let selectedLeft = null;

    this.body.innerHTML = `
      <div class="task-box wires-task">
        <div class="swipe-status">Click a left wire, then click its matching right color</div>
        <div class="wires-board">
          <svg class="wires-svg" viewBox="0 0 420 260"></svg>
          <div class="wires-col left"></div>
          <div class="wires-col right"></div>
        </div>
      </div>
    `;

    const svg = this.body.querySelector('.wires-svg');
    const leftCol = this.body.querySelector('.wires-col.left');
    const rightCol = this.body.querySelector('.wires-col.right');

    const redraw = () => {
      svg.innerHTML = '';
      for (const col of connected) {
        const li = colors.indexOf(col);
        const ri = rightOrder.indexOf(col);
        const y1 = 35 + li * 62;
        const y2 = 35 + ri * 62;
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('x1', '28');
        line.setAttribute('y1', String(y1));
        line.setAttribute('x2', '392');
        line.setAttribute('y2', String(y2));
        line.setAttribute('stroke', col);
        line.setAttribute('stroke-width', '12');
        line.setAttribute('stroke-linecap', 'round');
        svg.appendChild(line);
      }
    };

    colors.forEach((col) => {
      const btn = document.createElement('button');
      btn.className = 'wire-node';
      btn.style.background = col;
      btn.onclick = () => {
        if (connected.has(col)) return;
        this.soundFX.play('click');
        selectedLeft = col;
        leftCol.querySelectorAll('.wire-node').forEach((n) => n.classList.remove('active'));
        btn.classList.add('active');
      };
      leftCol.appendChild(btn);
    });

    rightOrder.forEach((col) => {
      const btn = document.createElement('button');
      btn.className = 'wire-node';
      btn.style.background = col;
      btn.onclick = () => {
        if (selectedLeft === col && !connected.has(col)) {
          this.soundFX.play('click');
          connected.add(col);
          selectedLeft = null;
          leftCol.querySelectorAll('.wire-node').forEach((n) => n.classList.remove('active'));
          redraw();
          if (connected.size === colors.length) finish();
        }
      };
      rightCol.appendChild(btn);
    });
  }

  _buildUploadData(finish) {
    this.body.innerHTML = `
      <div class="task-box upload-task">
        <div class="upload-icons">
          <span>📁 Tablet</span>
          <span class="upload-arrow">➜ ➜ ➜</span>
          <span>🛰️ HQ Server</span>
        </div>
        <div class="progress-shell"><div class="progress-fill" id="up-fill"></div></div>
        <div id="up-pct" class="swipe-status">Ready to transfer data</div>
        <button class="btn primary" id="up-btn">Start Upload</button>
      </div>
    `;
    const fill = this.body.querySelector('#up-fill');
    const pct = this.body.querySelector('#up-pct');
    const btn = this.body.querySelector('#up-btn');
    let timer = null;

    btn.onclick = () => {
      btn.disabled = true;
      let p = 0;
      timer = setInterval(() => {
        p = Math.min(100, p + 4);
        fill.style.width = p + '%';
        pct.textContent = `Uploading... ${p}%`;
        if (p >= 100) {
          clearInterval(timer);
          pct.textContent = 'Complete!';
          finish();
        }
      }, 130);
    };
    this.activeCleanup = () => clearInterval(timer);
  }

  _buildPrimeShields(station, finish) {
    const states = [false, true, false, false, true, false, false];
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status">Click all RED panels to prime shields</div>
        <div class="shields-grid"></div>
      </div>
    `;
    const grid = this.body.querySelector('.shields-grid');
    const render = () => {
      grid.innerHTML = '';
      states.forEach((on, idx) => {
        const b = document.createElement('button');
        b.className = `shield-hex ${on ? 'on' : 'off'}`;
        b.textContent = on ? 'OK' : '!';
        b.onclick = () => {
          this.soundFX.play('click');
          states[idx] = true;
          this.sendMsg({ type: 'visualEffect', kind: 'shields', x: station.x, y: station.y });
          render();
          if (states.every(Boolean)) finish();
        };
        grid.appendChild(b);
      });
    };
    render();
  }

  _buildAsteroids(station, finish) {
    let score = 0;
    const goal = 10;
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="ast-score">Destroyed: 0 / ${goal}</div>
        <canvas width="440" height="280" class="ast-canvas"></canvas>
      </div>
    `;
    const c = this.body.querySelector('canvas');
    const scoreEl = this.body.querySelector('#ast-score');
    const ctx = c.getContext('2d');
    const rocks = Array.from({ length: 5 }, () => ({
      x: 440 + Math.random() * 140,
      y: 30 + Math.random() * 220,
      r: 18 + Math.random() * 14,
      vx: -(1.6 + Math.random() * 1.8),
      vy: (Math.random() - 0.5) * 1.1,
    }));

    c.addEventListener('pointerdown', (e) => {
      const rect = c.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * 440;
      const my = ((e.clientY - rect.top) / rect.height) * 280;
      for (const r of rocks) {
        if (Math.hypot(r.x - mx, r.y - my) <= r.r + 10) {
          this.soundFX.play('click');
          this.sendMsg({ type: 'visualEffect', kind: 'asteroids', x: station.x, y: station.y });
          score++;
          scoreEl.textContent = `Destroyed: ${score} / ${goal}`;
          r.x = 460 + Math.random() * 80;
          r.y = 30 + Math.random() * 220;
          if (score >= goal) finish();
          break;
        }
      }
    });

    let raf = 0;
    const loop = () => {
      ctx.fillStyle = '#04120c';
      ctx.fillRect(0, 0, 440, 280);
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.25)';
      ctx.strokeRect(10, 10, 420, 260);
      for (const r of rocks) {
        r.x += r.vx;
        r.y += r.vy;
        if (r.x < -30) {
          r.x = 460;
          r.y = 30 + Math.random() * 220;
        }
        if (r.y < 25 || r.y > 255) r.vy *= -1;
        ctx.fillStyle = '#64748b';
        ctx.strokeStyle = '#4ade80';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    this.activeCleanup = () => cancelAnimationFrame(raf);
  }

  _buildSubmitScan(station, finish) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="scan-msg">Press button to begin MedBay Biometric Scan</div>
        <div class="scan-readout" id="scan-readout">HEIGHT: 3'6" • WEIGHT: 92 LBS • BLOOD: O-</div>
        <div class="progress-shell"><div class="progress-fill green" id="scan-fill"></div></div>
        <button class="btn primary" id="scan-btn">Begin Scan</button>
      </div>
    `;
    const btn = this.body.querySelector('#scan-btn');
    const fill = this.body.querySelector('#scan-fill');
    const msg = this.body.querySelector('#scan-msg');
    let timer = null;

    btn.onclick = () => {
      btn.disabled = true;
      let p = 0;
      timer = setInterval(() => {
        p = Math.min(100, p + 4);
        fill.style.width = p + '%';
        msg.textContent = `Scanning biometrics... ${Math.ceil((100 - p) / 20)}s`;
        if (p % 16 === 0) {
          this.sendMsg({ type: 'visualEffect', kind: 'scan', x: station.x, y: station.y });
        }
        if (p >= 100) {
          clearInterval(timer);
          msg.textContent = 'Scan Complete!';
          finish();
        }
      }, 180);
    };
    this.activeCleanup = () => clearInterval(timer);
  }

  _buildStartReactor(finish) {
    const seq = Array.from({ length: 4 }, () => Math.floor(Math.random() * 9));
    let round = 1;
    let inputIdx = 0;
    let locked = true;
    let timers = [];

    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="react-msg">Watch the sequence...</div>
        <div class="reactor-grid"></div>
      </div>
    `;
    const msg = this.body.querySelector('#react-msg');
    const grid = this.body.querySelector('.reactor-grid');
    const cells = [];

    for (let i = 0; i < 9; i++) {
      const btn = document.createElement('button');
      btn.className = 'reactor-cell';
      btn.onclick = () => {
        if (locked) return;
        this.soundFX.play('click');
        btn.classList.add('lit');
        setTimeout(() => btn.classList.remove('lit'), 180);
        if (i !== seq[inputIdx]) {
          msg.textContent = 'Wrong! Replaying sequence...';
          inputIdx = 0;
          playSeq();
          return;
        }
        inputIdx++;
        if (inputIdx >= round) {
          if (round >= seq.length) {
            locked = true;
            msg.textContent = 'Reactor Started!';
            finish();
          } else {
            round++;
            inputIdx = 0;
            playSeq();
          }
        }
      };
      grid.appendChild(btn);
      cells.push(btn);
    }

    const playSeq = () => {
      locked = true;
      msg.textContent = `Watch sequence (${round}/${seq.length})...`;
      for (let step = 0; step < round; step++) {
        const t = setTimeout(() => {
          const idx = seq[step];
          cells[idx].classList.add('lit');
          setTimeout(() => cells[idx].classList.remove('lit'), 280);
          if (step === round - 1) {
            setTimeout(() => {
              locked = false;
              msg.textContent = 'Your turn!';
            }, 340);
          }
        }, 480 + step * 480);
        timers.push(t);
      }
    };
    playSeq();
    this.activeCleanup = () => timers.forEach(clearTimeout);
  }

  _buildUnlockManifolds(finish) {
    const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].sort(() => Math.random() - 0.5);
    let next = 1;
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="man-msg">Press numbers 1 through 10 in order</div>
        <div class="manifold-grid"></div>
      </div>
    `;
    const grid = this.body.querySelector('.manifold-grid');
    const msg = this.body.querySelector('#man-msg');
    nums.forEach((n) => {
      const b = document.createElement('button');
      b.className = 'manifold-btn';
      b.textContent = String(n);
      b.onclick = () => {
        if (n === next) {
          this.soundFX.play('click');
          b.classList.add('done');
          b.disabled = true;
          next++;
          if (next > 10) finish();
        } else {
          msg.textContent = `Reset! Start from 1 (pressed ${n})`;
          next = 1;
          grid.querySelectorAll('.manifold-btn').forEach((x) => {
            x.classList.remove('done');
            x.disabled = false;
          });
        }
      };
      grid.appendChild(b);
    });
  }

  _buildCalibrate(finish) {
    let stage = 0;
    let angle = 0;
    let raf = 0;
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="cal-msg">Click ALIGN when needle enters the green top zone (1/3)</div>
        <canvas width="260" height="220"></canvas>
        <button class="btn primary" id="cal-btn">ALIGN</button>
      </div>
    `;
    const c = this.body.querySelector('canvas');
    const ctx = c.getContext('2d');
    const msg = this.body.querySelector('#cal-msg');
    const btn = this.body.querySelector('#cal-btn');

    btn.onclick = () => {
      const norm = ((angle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      // Target is top (-PI/2 => 3*PI/2 => ~4.71 rad)
      const diff = Math.abs(norm - Math.PI * 1.5);
      if (diff < 0.42) {
        this.soundFX.play('click');
        stage++;
        if (stage >= 3) {
          msg.textContent = 'Calibrated!';
          finish();
        } else {
          msg.textContent = `Good! Next dial (${stage + 1}/3)`;
        }
      } else {
        msg.textContent = 'Missed! Try again when aligned at top.';
      }
    };

    const loop = () => {
      angle += 0.055 + stage * 0.018;
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, 0, 260, 220);
      // Target zone at top
      ctx.strokeStyle = '#22c55e';
      ctx.lineWidth = 14;
      ctx.beginPath();
      ctx.arc(130, 115, 74, Math.PI * 1.5 - 0.35, Math.PI * 1.5 + 0.35);
      ctx.stroke();

      ctx.strokeStyle = '#64748b';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(130, 115, 74, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(130, 115);
      ctx.lineTo(130 + Math.cos(angle) * 68, 115 + Math.sin(angle) * 68);
      ctx.stroke();

      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    this.activeCleanup = () => cancelAnimationFrame(raf);
  }

  _buildEmptyChute(finish) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="chute-msg">Hold button to empty garbage chute</div>
        <div class="progress-shell"><div class="progress-fill" id="chute-fill"></div></div>
        <button class="btn danger" id="chute-btn">HOLD TO EJECT TRASH</button>
      </div>
    `;
    const btn = this.body.querySelector('#chute-btn');
    const fill = this.body.querySelector('#chute-fill');
    let pct = 0;
    let timer = null;

    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        pct = Math.min(100, pct + 5);
        fill.style.width = pct + '%';
        if (pct >= 100) {
          clearInterval(timer);
          finish();
        }
      }, 100);
    };
    const stop = () => {
      clearInterval(timer);
      timer = null;
    };
    btn.addEventListener('pointerdown', start);
    window.addEventListener('pointerup', stop);
    this.activeCleanup = () => {
      clearInterval(timer);
      window.removeEventListener('pointerup', stop);
    };
  }

  _buildStabilize(finish) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status">Click the glowing center crosshair to lock steering</div>
        <canvas width="300" height="240" class="steer-canvas"></canvas>
      </div>
    `;
    const c = this.body.querySelector('canvas');
    const ctx = c.getContext('2d');
    const tx = 150, ty = 120;
    let cx = 60 + Math.random() * 180;
    let cy = 50 + Math.random() * 140;

    const draw = () => {
      ctx.fillStyle = '#091526';
      ctx.fillRect(0, 0, 300, 240);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(tx, ty, 24, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx - 40, ty); ctx.lineTo(tx + 40, ty); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(tx, ty - 40); ctx.lineTo(tx, ty + 40); ctx.stroke();

      ctx.fillStyle = '#facc15';
      ctx.beginPath(); ctx.arc(cx, cy, 8, 0, Math.PI * 2); ctx.fill();
    };
    draw();

    c.addEventListener('pointerdown', (e) => {
      const rect = c.getBoundingClientRect();
      const mx = ((e.clientX - rect.left) / rect.width) * 300;
      const my = ((e.clientY - rect.top) / rect.height) * 240;
      cx = mx; cy = my;
      draw();
      if (Math.hypot(mx - tx, my - ty) <= 26) {
        cx = tx; cy = ty;
        draw();
        finish();
      }
    });
  }

  _buildFuelEngines(finish) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="fuel-msg">Hold FILL to refuel tank</div>
        <div class="progress-shell"><div class="progress-fill yellow" id="fuel-fill"></div></div>
        <button class="btn primary" id="fuel-btn">HOLD TO FILL</button>
      </div>
    `;
    const btn = this.body.querySelector('#fuel-btn');
    const fill = this.body.querySelector('#fuel-fill');
    let pct = 0;
    let timer = null;

    const start = () => {
      if (timer) return;
      timer = setInterval(() => {
        pct = Math.min(100, pct + 5);
        fill.style.width = pct + '%';
        if (pct >= 100) {
          clearInterval(timer);
          finish();
        }
      }, 110);
    };
    const stop = () => { clearInterval(timer); timer = null; };
    btn.addEventListener('pointerdown', start);
    window.addEventListener('pointerup', stop);
    this.activeCleanup = () => {
      clearInterval(timer);
      window.removeEventListener('pointerup', stop);
    };
  }

  // ---------------- SABOTAGE MINI-GAMES ----------------

  _buildFixLights(getState) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status">Flip all 5 breakers ON (Green)</div>
        <div class="lights-row" id="lights-row"></div>
      </div>
    `;
    const row = this.body.querySelector('#lights-row');
    const render = () => {
      const st = getState();
      if (!st.sabotage || st.sabotage.type !== 'lights') {
        this.close();
        return;
      }
      row.innerHTML = '';
      (st.sabotage.lightSwitches || []).forEach((on, idx) => {
        const b = document.createElement('button');
        b.className = `light-switch ${on ? 'on' : 'off'}`;
        b.innerHTML = `<span class="led"></span><span>${on ? 'ON' : 'OFF'}</span>`;
        b.onclick = () => {
          this.soundFX.play('click');
          this.sendMsg({ type: 'sabotageAction', action: 'toggleSwitch', index: idx });
        };
        row.appendChild(b);
      });
    };
    render();
    const timer = setInterval(render, 120);
    this.activeCleanup = () => clearInterval(timer);
  }

  _buildFixComms(getState) {
    const target = 35 + Math.floor(Math.random() * 55);
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status">Tune slider until Frequency matches target (${target} MHz)</div>
        <div class="comms-val" id="comms-val">50 MHz</div>
        <input type="range" min="10" max="95" value="50" id="comms-slider" class="comms-slider" />
        <button class="btn primary" id="comms-lock">Lock Frequency</button>
      </div>
    `;
    const slider = this.body.querySelector('#comms-slider');
    const valEl = this.body.querySelector('#comms-val');
    const lockBtn = this.body.querySelector('#comms-lock');

    slider.oninput = () => {
      valEl.textContent = `${slider.value} MHz`;
      valEl.style.color = Math.abs(Number(slider.value) - target) <= 4 ? '#4ade80' : '#f8fafc';
    };
    lockBtn.onclick = () => {
      if (Math.abs(Number(slider.value) - target) <= 4) {
        this.sendMsg({ type: 'sabotageAction', action: 'resolveComms' });
        this.close();
      }
    };
    const timer = setInterval(() => {
      if (!getState().sabotage || getState().sabotage.type !== 'comms') this.close();
    }, 200);
    this.activeCleanup = () => clearInterval(timer);
  }

  _buildO2Keypad(sabotage, fixNode, getState) {
    let entered = '';
    this.body.innerHTML = `
      <div class="task-box">
        <div class="o2-note">CODE: <strong>${sabotage.code}</strong></div>
        <div class="o2-screen" id="o2-screen">_____</div>
        <div class="o2-pad" id="o2-pad"></div>
      </div>
    `;
    const screen = this.body.querySelector('#o2-screen');
    const pad = this.body.querySelector('#o2-pad');
    const keys = ['1','2','3','4','5','6','7','8','9','C','0','OK'];
    keys.forEach((k) => {
      const b = document.createElement('button');
      b.className = 'o2-key';
      b.textContent = k;
      b.onclick = () => {
        this.soundFX.play('click');
        if (k === 'C') {
          entered = '';
        } else if (k === 'OK') {
          if (entered === sabotage.code) {
            this.sendMsg({ type: 'sabotageAction', action: 'fixNode', nodeId: fixNode.id });
            this.close();
          } else {
            entered = '';
          }
        } else if (entered.length < 5) {
          entered += k;
        }
        screen.textContent = entered.padEnd(5, '_');
      };
      pad.appendChild(b);
    });
    const timer = setInterval(() => {
      if (!getState().sabotage || getState().sabotage.type !== 'o2') this.close();
    }, 200);
    this.activeCleanup = () => clearInterval(timer);
  }

  _buildReactorHold(fixNode, getState) {
    this.body.innerHTML = `
      <div class="task-box">
        <div class="swipe-status" id="hold-msg">Hold hand on scanner until second console is also held!</div>
        <button class="hand-pad" id="hand-pad">✋ HOLD SCANNER</button>
      </div>
    `;
    const pad = this.body.querySelector('#hand-pad');
    const msg = this.body.querySelector('#hold-msg');

    const setHold = (holding) => {
      pad.classList.toggle('holding', holding);
      this.sendMsg({ type: 'sabotageAction', action: 'holdNode', nodeId: fixNode.id, holding });
    };
    pad.addEventListener('pointerdown', () => setHold(true));
    window.addEventListener('pointerup', () => setHold(false));

    const timer = setInterval(() => {
      const st = getState();
      if (!st.sabotage || st.sabotage.type !== 'reactor') {
        this.close();
        return;
      }
      const counts = st.sabotage.holdingCounts || {};
      const active = Object.values(counts).filter((n) => n > 0).length;
      msg.textContent = active > 0 ? 'Holding! Waiting for second scanner...' : 'Hold hand on scanner!';
    }, 150);

    this.activeCleanup = () => {
      clearInterval(timer);
      setHold(false);
    };
  }

  _esc(str) {
    return String(str).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }
}
