import { findGridPath, hasLineOfSight } from '../shared/collision.js';
import { getRoomAt } from '../shared/maps.js';
import { BASE_SPEED, KILL_DISTANCES, REPORT_RANGE } from '../shared/constants.js';

export class BotBrain {
  constructor(player) {
    this.player = player;
    this.path = [];
    this.pathTarget = null;
    this.waitTimer = 0;
    this.repathTimer = 0;
    this.sabotageThinkTimer = 8 + Math.random() * 12;
    this.hasVotedThisMeeting = false;
    this.hasChattedThisMeeting = false;
    this.lastKnownRoom = 'Cafeteria';
  }

  resetForRound() {
    this.path = [];
    this.pathTarget = null;
    this.waitTimer = 1 + Math.random() * 2.5;
    this.repathTimer = 0;
    this.sabotageThinkTimer = 10 + Math.random() * 14;
  }

  resetForMeeting() {
    this.hasVotedThisMeeting = false;
    this.hasChattedThisMeeting = false;
    this.path = [];
    this.pathTarget = null;
  }

  tickLobby(dt, lobbyBounds) {
    const p = this.player;
    this.waitTimer -= dt;
    if (this.waitTimer > 0) {
      p.vx = 0;
      p.vy = 0;
      return;
    }
    if (!this.pathTarget || Math.hypot(this.pathTarget.x - p.x, this.pathTarget.y - p.y) < 16) {
      this.pathTarget = {
        x: lobbyBounds.x + 80 + Math.random() * (lobbyBounds.w - 160),
        y: lobbyBounds.y + 80 + Math.random() * (lobbyBounds.h - 160),
      };
      this.waitTimer = 1.2 + Math.random() * 3.0;
      p.vx = 0;
      p.vy = 0;
      return;
    }
    const dx = this.pathTarget.x - p.x;
    const dy = this.pathTarget.y - p.y;
    const dist = Math.hypot(dx, dy);
    const speed = BASE_SPEED * 0.75;
    p.vx = (dx / dist) * speed;
    p.vy = (dy / dist) * speed;
    p.facing = p.vx >= 0 ? 1 : -1;
  }

  tickPlaying(dt, room) {
    const p = this.player;
    const map = room.map;
    const closedDoors = room.getClosedDoors();

    this.lastKnownRoom = getRoomAt(map, p.x, p.y);

    if (p.inVent) {
      this.waitTimer -= dt;
      if (this.waitTimer <= 0) {
        room.exitVent(p);
      }
      return;
    }

    // 1. Living Crewmate or Impostor: report nearby visible dead body (Impostors rarely self-report unless needed, crew always report)
    if (p.alive) {
      for (const body of room.bodies) {
        const d = Math.hypot(body.x - p.x, body.y - p.y);
        if (d < 240 && hasLineOfSight(p.x, p.y, body.x, body.y, map.walls, closedDoors)) {
          if (p.role === 'crewmate') {
            if (d <= REPORT_RANGE) {
              room.reportBody(p, body.id);
              return;
            }
            // Walk toward body to report
            this._navigateTo(map, body.x, body.y, closedDoors, dt, room.settings.playerSpeed);
            return;
          }
        }
      }
    }

    // 2. Impostor logic
    if (p.role === 'impostor' && p.alive) {
      const killDist = KILL_DISTANCES[room.settings.killDistance] || 115;
      if (p.killCooldown <= 0) {
        // Look for an isolated crewmate
        let target = null;
        let bestDist = Infinity;
        for (const other of room.players.values()) {
          if (other.id === p.id || !other.alive || other.role === 'impostor' || other.inVent) continue;
          const d = Math.hypot(other.x - p.x, other.y - p.y);
          if (d < 240 && d < bestDist && hasLineOfSight(p.x, p.y, other.x, other.y, map.walls, closedDoors)) {
            bestDist = d;
            target = other;
          }
        }
        if (target) {
          // Check if witnesses are watching
          let witnesses = 0;
          for (const other of room.players.values()) {
            if (other.id === p.id || other.id === target.id || !other.alive || other.inVent) continue;
            const wd = Math.hypot(other.x - target.x, other.y - target.y);
            if (wd < 360 && hasLineOfSight(other.x, other.y, target.x, target.y, map.walls, closedDoors)) {
              witnesses++;
            }
          }
          if (witnesses === 0) {
            if (bestDist <= killDist) {
              room.attemptKill(p, target.id);
              // Try to vent away if near a vent
              const nearVent = map.vents.find((v) => Math.hypot(v.x - p.x, v.y - p.y) < 130);
              if (nearVent && Math.random() < 0.65) {
                this.pathTarget = { x: nearVent.x, y: nearVent.y, kind: 'vent_escape', ventId: nearVent.id };
                this.path = findGridPath(map, p.x, p.y, nearVent.x, nearVent.y, closedDoors);
              } else {
                this.path = [];
                this.pathTarget = null;
              }
              return;
            }
            this._navigateTo(map, target.x, target.y, closedDoors, dt, room.settings.playerSpeed);
            return;
          }
        }
      }

      // Occasionally trigger a sabotage
      this.sabotageThinkTimer -= dt;
      if (this.sabotageThinkTimer <= 0) {
        this.sabotageThinkTimer = 15 + Math.random() * 18;
        if (!room.activeSabotage && room.sabotageCooldown <= 0) {
          const choices = ['lights', 'reactor', 'o2', 'comms'];
          const pick = choices[Math.floor(Math.random() * choices.length)];
          room.triggerSabotage(p, pick);
        }
      }
    }

    // 3. Respond to active sabotage (Crewmates prioritize fixing; Impostor may pretend)
    if (p.alive && room.activeSabotage) {
      const sab = room.activeSabotage;
      const fixes = map.sabotageFixes[sab.type] || [];
      if (fixes.length > 0 && (p.role === 'crewmate' || Math.random() < 0.2)) {
        const unfixed = fixes.filter((f) => !sab.fixedNodes[f.id]);
        const targetFix = unfixed[Math.floor(Math.random() * unfixed.length)] || fixes[0];
        if (!this.pathTarget || this.pathTarget.kind !== 'sabotage' || this.pathTarget.fixId !== targetFix.id) {
          this.pathTarget = { x: targetFix.x, y: targetFix.y, kind: 'sabotage', fixId: targetFix.id };
          this.path = findGridPath(map, p.x, p.y, targetFix.x, targetFix.y, closedDoors);
        }
        const dist = Math.hypot(targetFix.x - p.x, targetFix.y - p.y);
        if (dist <= 65) {
          p.vx = 0;
          p.vy = 0;
          this.waitTimer -= dt;
          if (this.waitTimer <= 0 && p.role === 'crewmate') {
            room.botFixSabotage(p, targetFix.id);
            this.waitTimer = 1.5;
          }
          return;
        }
        this._followPath(map, closedDoors, dt, room.settings.playerSpeed);
        return;
      }
    }

    // 4. Waiting at a task/destination
    if (this.waitTimer > 0) {
      p.vx = 0;
      p.vy = 0;
      this.waitTimer -= dt;
      if (this.waitTimer <= 0 && this.pathTarget && this.pathTarget.kind === 'task') {
        if (p.role === 'crewmate') {
          room.completeTask(p, this.pathTarget.stationId);
        }
        this.pathTarget = null;
        this.path = [];
      }
      return;
    }

    // 5. Pick a task or patrol point if none active
    if (!this.pathTarget) {
      const pending = p.tasks.filter((t) => !t.completed);
      if (pending.length > 0 && (p.role === 'crewmate' || Math.random() < 0.85)) {
        const chosen = pending[Math.floor(Math.random() * pending.length)];
        const station = map.taskStations.find((s) => s.id === chosen.stationId);
        if (station) {
          this.pathTarget = { x: station.x, y: station.y, kind: 'task', stationId: station.id };
          this.path = p.alive
            ? findGridPath(map, p.x, p.y, station.x, station.y, closedDoors)
            : [{ x: station.x, y: station.y }];
        }
      } else {
        const randRoom = map.rooms[Math.floor(Math.random() * map.rooms.length)];
        const tx = randRoom.x + randRoom.w * 0.5;
        const ty = randRoom.y + randRoom.h * 0.5;
        this.pathTarget = { x: tx, y: ty, kind: 'patrol' };
        this.path = p.alive
          ? findGridPath(map, p.x, p.y, tx, ty, closedDoors)
          : [{ x: tx, y: ty }];
      }
    }

    // 6. Follow path toward current target
    if (this.pathTarget) {
      const d = Math.hypot(this.pathTarget.x - p.x, this.pathTarget.y - p.y);
      if (d < 36) {
        p.vx = 0;
        p.vy = 0;
        if (this.pathTarget.kind === 'vent_escape') {
          room.enterVent(p, this.pathTarget.ventId);
          const vent = map.vents.find((v) => v.id === this.pathTarget.ventId);
          if (vent && vent.links.length > 0) {
            const nextId = vent.links[Math.floor(Math.random() * vent.links.length)];
            room.moveVent(p, nextId);
          }
          this.waitTimer = 1.5;
          this.pathTarget = null;
          this.path = [];
          return;
        }
        if (this.pathTarget.kind === 'task') {
          this.waitTimer = 2.5 + Math.random() * 4.0;
        } else {
          this.waitTimer = 1.0 + Math.random() * 2.5;
          this.pathTarget = null;
          this.path = [];
        }
        return;
      }
      this._followPath(map, closedDoors, dt, room.settings.playerSpeed);
    }
  }

  _navigateTo(map, tx, ty, closedDoors, dt, speedMult) {
    const p = this.player;
    this.repathTimer -= dt;
    if (this.repathTimer <= 0 || this.path.length === 0) {
      this.repathTimer = 0.6;
      this.path = p.alive ? findGridPath(map, p.x, p.y, tx, ty, closedDoors) : [{ x: tx, y: ty }];
    }
    this._followPath(map, closedDoors, dt, speedMult, { x: tx, y: ty });
  }

  _followPath(map, closedDoors, dt, speedMult, fallbackTarget = null) {
    const p = this.player;
    const wp = this.path[0] || fallbackTarget || this.pathTarget;
    if (!wp) {
      p.vx = 0;
      p.vy = 0;
      return;
    }
    const dx = wp.x - p.x;
    const dy = wp.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 18 && this.path.length > 0) {
      this.path.shift();
      return;
    }
    const speed = BASE_SPEED * speedMult * (p.alive ? 1 : 1.25);
    if (dist > 0.1) {
      p.vx = (dx / dist) * speed;
      p.vy = (dy / dist) * speed;
      p.facing = p.vx >= 0 ? 1 : -1;
    }
  }

  tickMeeting(room) {
    const p = this.player;
    if (!p.alive || !room.meeting) return;

    const elapsed = (Date.now() - room.meeting.startedAt) / 1000;
    if (!this.hasChattedThisMeeting && elapsed > 3 + Math.random() * 8) {
      this.hasChattedThisMeeting = true;
      const lines = [
        `I was in ${this.lastKnownRoom}.`,
        'Where was it?',
        'Any suspects?',
        `I saw nobody near ${this.lastKnownRoom}.`,
        'Who was missing?',
      ];
      if (room.meeting.bodyLocation) {
        lines.push(`Body was in ${room.meeting.bodyLocation}!`);
      }
      const msg = lines[Math.floor(Math.random() * lines.length)];
      room.handleChat(p, msg);
    }

    if (room.meeting.phase === 'voting' && !this.hasVotedThisMeeting && elapsed > room.settings.discussionTime + 4 + Math.random() * 12) {
      this.hasVotedThisMeeting = true;
      const aliveOthers = [...room.players.values()].filter((o) => o.alive && o.id !== p.id);
      if (aliveOthers.length === 0 || Math.random() < 0.45) {
        room.castVote(p, 'skip');
        return;
      }
      let pool = aliveOthers;
      if (p.role === 'impostor') {
        const crewOnly = aliveOthers.filter((o) => o.role === 'crewmate');
        if (crewOnly.length > 0) pool = crewOnly;
      }
      const pick = pool[Math.floor(Math.random() * pool.length)];
      room.castVote(p, pick.id);
    }
  }
}
