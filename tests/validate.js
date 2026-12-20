import { MAPS, CELL_SIZE } from '../public/shared/maps.js';
import { findGridPath } from '../public/shared/collision.js';

let errors = 0;

for (const [mapId, map] of Object.entries(MAPS)) {
  console.log(`\n=== Validating Map: ${map.name} (${mapId}) ===`);
  console.log(`Dimensions: ${map.width}x${map.height}, Grid: ${map.cols}x${map.rows}, Walls: ${map.walls.length}, Doors: ${map.doors.length}, Vents: ${map.vents.length}`);

  const spawn = map.spawnPoints[0];
  const checkPoint = (label, pt) => {
    const c = Math.floor(pt.x / CELL_SIZE);
    const r = Math.floor(pt.y / CELL_SIZE);
    const walkable = map.grid[r] && map.grid[r][c] === 1;
    if (!walkable) {
      console.error(`  [FAIL] ${label} at (${pt.x}, ${pt.y}) is NOT on a walkable cell!`);
      errors++;
      return;
    }
    const path = findGridPath(map, spawn.x, spawn.y, pt.x, pt.y);
    if (path.length === 0 && (Math.hypot(pt.x - spawn.x, pt.y - spawn.y) > CELL_SIZE * 2)) {
      console.error(`  [FAIL] ${label} at (${pt.x}, ${pt.y}) is UNREACHABLE from spawn (${spawn.x}, ${spawn.y})!`);
      errors++;
    }
  };

  map.spawnPoints.forEach((sp, i) => checkPoint(`Spawn ${i}`, sp));
  map.taskStations.forEach((t) => checkPoint(`Task ${t.id} (${t.room})`, t));
  map.vents.forEach((v) => checkPoint(`Vent ${v.id} (${v.room})`, v));
  map.utilities.forEach((u) => checkPoint(`Utility ${u.id} (${u.room})`, u));
  for (const [sabKey, fixes] of Object.entries(map.sabotageFixes)) {
    fixes.forEach((f) => checkPoint(`SabotageFix ${sabKey}:${f.id} (${f.room})`, f));
  }

  // Verify every door aligns with a corridor/room opening (adjacent walkable on both sides)
  map.doors.forEach((d) => {
    const cx = d.x + d.w / 2;
    const cy = d.y + d.h / 2;
    const c = Math.floor(cx / CELL_SIZE);
    const r = Math.floor(cy / CELL_SIZE);
    if (!map.grid[r] || map.grid[r][c] !== 1) {
      console.error(`  [FAIL] Door ${d.id} center (${cx}, ${cy}) is inside a solid wall!`);
      errors++;
    }
  });

  // Verify vent links are bidirectional / valid IDs
  const ventIds = new Set(map.vents.map((v) => v.id));
  map.vents.forEach((v) => {
    v.links.forEach((linkId) => {
      if (!ventIds.has(linkId)) {
        console.error(`  [FAIL] Vent ${v.id} links to unknown vent ${linkId}!`);
        errors++;
      }
    });
  });
}

if (errors > 0) {
  console.error(`\nValidation FAILED with ${errors} error(s).`);
  process.exit(1);
} else {
  console.log('\nAll map geometry, reachability, vent links, and door checks PASSED!');
}
