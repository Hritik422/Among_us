import { CELL_SIZE } from './maps.js';

export function circleIntersectsRect(cx, cy, r, rect) {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  const dx = cx - closestX;
  const dy = cy - closestY;
  return dx * dx + dy * dy < r * r;
}

export function resolveCircleRect(cx, cy, r, rect) {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.w));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.h));
  let dx = cx - closestX;
  let dy = cy - closestY;
  const distSq = dx * dx + dy * dy;
  if (distSq >= r * r) return { x: cx, y: cy };

  if (distSq > 0.0001) {
    const dist = Math.sqrt(distSq);
    const overlap = r - dist;
    return {
      x: cx + (dx / dist) * overlap,
      y: cy + (dy / dist) * overlap,
    };
  }

  // Center inside rectangle: push out along shallowest axis
  const left = cx - rect.x;
  const right = rect.x + rect.w - cx;
  const top = cy - rect.y;
  const bottom = rect.y + rect.h - cy;
  const minSide = Math.min(left, right, top, bottom);
  if (minSide === left) return { x: rect.x - r, y: cy };
  if (minSide === right) return { x: rect.x + rect.w + r, y: cy };
  if (minSide === top) return { x: cx, y: rect.y - r };
  return { x: cx, y: rect.y + rect.h + r };
}

export function moveCircleWithCollision(x, y, dx, dy, radius, walls, closedDoors = [], isGhost = false, mapBounds = null) {
  let nx = x + dx;
  let ny = y + dy;

  if (mapBounds) {
    nx = Math.max(radius + 20, Math.min(mapBounds.width - radius - 20, nx));
    ny = Math.max(radius + 20, Math.min(mapBounds.height - radius - 20, ny));
  }

  if (isGhost) {
    return { x: nx, y: ny };
  }

  // Two passes resolve corner snagging cleanly
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (nx + radius < w.x || nx - radius > w.x + w.w || ny + radius < w.y || ny - radius > w.y + w.h) {
        continue;
      }
      const res = resolveCircleRect(nx, ny, radius, w);
      nx = res.x;
      ny = res.y;
    }
    for (let i = 0; i < closedDoors.length; i++) {
      const d = closedDoors[i];
      const res = resolveCircleRect(nx, ny, radius, d);
      nx = res.x;
      ny = res.y;
    }
  }

  return { x: nx, y: ny };
}

export function rayIntersectsRect(ox, oy, dx, dy, maxDist, rect) {
  let tmin = 0;
  let tmax = maxDist;

  if (Math.abs(dx) < 1e-8) {
    if (ox < rect.x || ox > rect.x + rect.w) return null;
  } else {
    const invD = 1 / dx;
    let t1 = (rect.x - ox) * invD;
    let t2 = (rect.x + rect.w - ox) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  if (Math.abs(dy) < 1e-8) {
    if (oy < rect.y || oy > rect.y + rect.h) return null;
  } else {
    const invD = 1 / dy;
    let t1 = (rect.y - oy) * invD;
    let t2 = (rect.y + rect.h - oy) * invD;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1);
    tmax = Math.min(tmax, t2);
    if (tmin > tmax) return null;
  }

  return tmin;
}

export function hasLineOfSight(x1, y1, x2, y2, walls, closedDoors = []) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const dist = Math.hypot(vx, vy);
  if (dist < 1) return true;
  const dx = vx / dist;
  const dy = vy / dist;

  for (let i = 0; i < walls.length; i++) {
    const hit = rayIntersectsRect(x1, y1, dx, dy, dist, walls[i]);
    if (hit !== null && hit < dist - 2) return false;
  }
  for (let i = 0; i < closedDoors.length; i++) {
    const hit = rayIntersectsRect(x1, y1, dx, dy, dist, closedDoors[i]);
    if (hit !== null && hit < dist - 2) return false;
  }
  return true;
}

export function computeVisibilityPolygon(ox, oy, maxDist, walls, closedDoors = [], rayCount = 180) {
  const nearby = [];
  for (let i = 0; i < walls.length; i++) {
    const r = walls[i];
    if (r.x + r.w < ox - maxDist || r.x > ox + maxDist || r.y + r.h < oy - maxDist || r.y > oy + maxDist) {
      continue;
    }
    nearby.push(r);
  }
  for (let i = 0; i < closedDoors.length; i++) {
    nearby.push(closedDoors[i]);
  }

  const points = [];
  const step = (Math.PI * 2) / rayCount;
  for (let i = 0; i < rayCount; i++) {
    const angle = i * step;
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    let bestT = maxDist;
    for (let j = 0; j < nearby.length; j++) {
      const hit = rayIntersectsRect(ox, oy, dx, dy, bestT, nearby[j]);
      if (hit !== null && hit < bestT) {
        bestT = hit;
      }
    }
    points.push({ x: ox + dx * bestT, y: oy + dy * bestT });
  }
  return points;
}

/**
 * Grid BFS/A* pathfinder for bots on the 20px map grid.
 */
export function findGridPath(map, sx, sy, tx, ty, closedDoors = []) {
  const cols = map.cols;
  const rows = map.rows;
  const startC = Math.max(1, Math.min(cols - 2, Math.floor(sx / CELL_SIZE)));
  const startR = Math.max(1, Math.min(rows - 2, Math.floor(sy / CELL_SIZE)));
  const endC = Math.max(1, Math.min(cols - 2, Math.floor(tx / CELL_SIZE)));
  const endR = Math.max(1, Math.min(rows - 2, Math.floor(ty / CELL_SIZE)));

  if (map.grid[endR][endC] === 0) return [];

  // Build quick door blockage check
  const isBlockedByDoor = (r, c) => {
    if (!closedDoors.length) return false;
    const cx = c * CELL_SIZE + CELL_SIZE * 0.5;
    const cy = r * CELL_SIZE + CELL_SIZE * 0.5;
    for (const d of closedDoors) {
      if (cx >= d.x - 6 && cx <= d.x + d.w + 6 && cy >= d.y - 6 && cy <= d.y + d.h + 6) {
        return true;
      }
    }
    return false;
  };

  const total = cols * rows;
  const parent = new Int32Array(total).fill(-1);
  const visited = new Uint8Array(total);

  const startIdx = startR * cols + startC;
  const endIdx = endR * cols + endC;

  const queue = [startIdx];
  visited[startIdx] = 1;
  let head = 0;
  let found = false;

  const dirs = [
    [0, 1], [1, 0], [0, -1], [-1, 0],
    [1, 1], [1, -1], [-1, 1], [-1, -1],
  ];

  while (head < queue.length) {
    const curr = queue[head++];
    if (curr === endIdx) {
      found = true;
      break;
    }
    const r = Math.floor(curr / cols);
    const c = curr % cols;

    for (let i = 0; i < dirs.length; i++) {
      const dr = dirs[i][0];
      const dc = dirs[i][1];
      const nr = r + dr;
      const nc = c + dc;
      if (nr < 1 || nr >= rows - 1 || nc < 1 || nc >= cols - 1) continue;
      const nIdx = nr * cols + nc;
      if (visited[nIdx] || map.grid[nr][nc] === 0) continue;
      // Prevent diagonal corner cutting through walls
      if (dr !== 0 && dc !== 0) {
        if (map.grid[r + dr][c] === 0 || map.grid[r][c + dc] === 0) continue;
      }
      if (isBlockedByDoor(nr, nc)) continue;
      visited[nIdx] = 1;
      parent[nIdx] = curr;
      queue.push(nIdx);
    }
  }

  if (!found) return [];

  const path = [];
  let curr = endIdx;
  while (curr !== -1 && curr !== startIdx) {
    const r = Math.floor(curr / cols);
    const c = curr % cols;
    path.push({
      x: c * CELL_SIZE + CELL_SIZE * 0.5,
      y: r * CELL_SIZE + CELL_SIZE * 0.5,
    });
    curr = parent[curr];
  }
  path.reverse();

  // Subsample every 3 waypoints for smoother bot steering
  const simplified = [];
  for (let i = 0; i < path.length; i++) {
    if (i % 3 === 0 || i === path.length - 1) {
      simplified.push(path[i]);
    }
  }
  return simplified;
}
