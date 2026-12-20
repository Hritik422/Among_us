import { PLAYER_RADIUS } from './constants.js';

export const CELL_SIZE = 20;

/**
 * Generates clean merged wall rectangles from walkable rects and solid interior obstacles.
 * Guarantees zero cracks, zero misaligned doorways, and exact correspondence with bot grid.
 */
function buildGeometry(width, height, walkableRects, obstacleRects = []) {
  const cols = Math.ceil(width / CELL_SIZE);
  const rows = Math.ceil(height / CELL_SIZE);
  const grid = Array.from({ length: rows }, () => new Uint8Array(cols)); // 0 = blocked, 1 = walkable

  const markRect = (rect, value) => {
    const c0 = Math.max(0, Math.floor(rect.x / CELL_SIZE));
    const r0 = Math.max(0, Math.floor(rect.y / CELL_SIZE));
    const c1 = Math.min(cols - 1, Math.ceil((rect.x + rect.w) / CELL_SIZE) - 1);
    const r1 = Math.min(rows - 1, Math.ceil((rect.y + rect.h) / CELL_SIZE) - 1);
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        grid[r][c] = value;
      }
    }
  };

  for (const rect of walkableRects) {
    markRect(rect, 1);
  }
  for (const obs of obstacleRects) {
    markRect(obs, 0);
  }

  // Keep a 1-cell border around outer map bounds solid
  for (let c = 0; c < cols; c++) {
    grid[0][c] = 0;
    grid[rows - 1][c] = 0;
  }
  for (let r = 0; r < rows; r++) {
    grid[r][0] = 0;
    grid[r][cols - 1] = 0;
  }

  // Identify boundary wall cells (blocked cells within 1 cell of any walkable cell)
  const wallGrid = Array.from({ length: rows }, () => new Uint8Array(cols));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (grid[r][c] === 1) continue;
      let touchesWalkable = false;
      for (let dr = -1; dr <= 1 && !touchesWalkable; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < rows && nc >= 0 && nc < cols && grid[nr][nc] === 1) {
            touchesWalkable = true;
            break;
          }
        }
      }
      if (touchesWalkable) {
        wallGrid[r][c] = 1;
      }
    }
  }

  // Greedy 2D rectangle merge of wallGrid for fast collision & raycasting
  const visited = Array.from({ length: rows }, () => new Uint8Array(cols));
  const walls = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (wallGrid[r][c] !== 1 || visited[r][c]) continue;
      let wCells = 1;
      while (c + wCells < cols && wallGrid[r][c + wCells] === 1 && !visited[r][c + wCells]) {
        wCells++;
      }
      let hCells = 1;
      outer: while (r + hCells < rows) {
        for (let k = 0; k < wCells; k++) {
          if (wallGrid[r + hCells][c + k] !== 1 || visited[r + hCells][c + k]) {
            break outer;
          }
        }
        hCells++;
      }
      for (let rr = r; rr < r + hCells; rr++) {
        for (let cc = c; cc < c + wCells; cc++) {
          visited[rr][cc] = 1;
        }
      }
      walls.push({
        x: c * CELL_SIZE,
        y: r * CELL_SIZE,
        w: wCells * CELL_SIZE,
        h: hCells * CELL_SIZE,
      });
    }
  }

  return { cols, rows, grid, walls };
}

// ============================================================================
// MAP 1: THE SKELD
// ============================================================================
function createSkeldMap() {
  const width = 2600;
  const height = 1640;

  const rooms = [
    { id: 'cafeteria', name: 'Cafeteria', x: 1040, y: 100, w: 520, h: 460, floor: 'tile_light', accent: '#334155' },
    { id: 'weapons', name: 'Weapons', x: 1940, y: 140, w: 340, h: 320, floor: 'metal_dark', accent: '#475569' },
    { id: 'o2', name: 'O2', x: 1780, y: 560, w: 220, h: 240, floor: 'tile_green', accent: '#065f46' },
    { id: 'navigation', name: 'Navigation', x: 2240, y: 560, w: 280, h: 340, floor: 'metal_blue', accent: '#1e3a8a' },
    { id: 'shields', name: 'Shields', x: 1900, y: 1040, w: 340, h: 320, floor: 'metal_gold', accent: '#78350f' },
    { id: 'comms', name: 'Communications', x: 1600, y: 1320, w: 260, h: 220, floor: 'metal_dark', accent: '#3f3f46' },
    { id: 'storage', name: 'Storage', x: 1060, y: 1020, w: 460, h: 460, floor: 'cargo', accent: '#52525b' },
    { id: 'admin', name: 'Admin', x: 1440, y: 660, w: 300, h: 260, floor: 'tile_green', accent: '#14532d' },
    { id: 'electrical', name: 'Electrical', x: 740, y: 820, w: 300, h: 260, floor: 'hazard', accent: '#713f12' },
    { id: 'lower_engine', name: 'Lower Engine', x: 200, y: 1040, w: 380, h: 320, floor: 'engine', accent: '#7c2d12' },
    { id: 'reactor', name: 'Reactor', x: 60, y: 580, w: 220, h: 340, floor: 'reactor', accent: '#1e293b' },
    { id: 'security', name: 'Security', x: 480, y: 600, w: 220, h: 280, floor: 'metal_dark', accent: '#334155' },
    { id: 'upper_engine', name: 'Upper Engine', x: 200, y: 140, w: 380, h: 320, floor: 'engine', accent: '#7c2d12' },
    { id: 'medbay', name: 'MedBay', x: 720, y: 420, w: 300, h: 260, floor: 'medbay', accent: '#0f766e' },
  ];

  const corridors = [
    { id: 'hall_upper', name: 'Upper Hallway', x: 580, y: 240, w: 460, h: 120, floor: 'hall' },
    { id: 'hall_medbay', name: 'Upper Hallway', x: 800, y: 360, w: 120, h: 60, floor: 'hall' },
    { id: 'hall_west', name: 'West Corridor', x: 320, y: 460, w: 120, h: 580, floor: 'hall' },
    { id: 'hall_reactor', name: 'West Corridor', x: 280, y: 680, w: 40, h: 120, floor: 'hall' },
    { id: 'hall_security', name: 'West Corridor', x: 440, y: 680, w: 40, h: 120, floor: 'hall' },
    { id: 'hall_lower', name: 'Lower Hallway', x: 580, y: 1140, w: 480, h: 120, floor: 'hall' },
    { id: 'hall_elec', name: 'Lower Hallway', x: 820, y: 1080, w: 120, h: 60, floor: 'hall' },
    { id: 'hall_central', name: 'Central Hallway', x: 1240, y: 560, w: 120, h: 460, floor: 'hall' },
    { id: 'hall_admin', name: 'Central Hallway', x: 1360, y: 740, w: 80, h: 120, floor: 'hall' },
    { id: 'hall_cafe_east', name: 'East Upper Hall', x: 1560, y: 240, w: 380, h: 120, floor: 'hall' },
    { id: 'hall_east', name: 'Navigation Corridor', x: 2040, y: 460, w: 120, h: 580, floor: 'hall' },
    { id: 'hall_o2', name: 'Navigation Corridor', x: 2000, y: 620, w: 40, h: 120, floor: 'hall' },
    { id: 'hall_nav', name: 'Navigation Corridor', x: 2160, y: 680, w: 80, h: 120, floor: 'hall' },
    { id: 'hall_south_east', name: 'Lower East Hall', x: 1520, y: 1140, w: 380, h: 120, floor: 'hall' },
    { id: 'hall_comms', name: 'Lower East Hall', x: 1680, y: 1260, w: 120, h: 60, floor: 'hall' },
  ];

  // Solid interior furniture/props
  const obstacles = [
    { id: 'cafe_table', x: 1240, y: 260, w: 120, h: 120, kind: 'round_table', label: 'EMERGENCY' },
    { id: 'cafe_table_nw', x: 1100, y: 160, w: 80, h: 80, kind: 'table' },
    { id: 'cafe_table_ne', x: 1420, y: 160, w: 80, h: 80, kind: 'table' },
    { id: 'cafe_table_sw', x: 1100, y: 420, w: 80, h: 80, kind: 'table' },
    { id: 'cafe_table_se', x: 1420, y: 420, w: 80, h: 80, kind: 'table' },
    { id: 'storage_crates', x: 1240, y: 1220, w: 100, h: 100, kind: 'crates' },
    { id: 'admin_table', x: 1540, y: 740, w: 100, h: 80, kind: 'console' },
    { id: 'upper_eng_core', x: 280, y: 240, w: 120, h: 120, kind: 'engine_core' },
    { id: 'lower_eng_core', x: 280, y: 1140, w: 120, h: 120, kind: 'engine_core' },
    { id: 'weapons_seat', x: 2100, y: 260, w: 80, h: 80, kind: 'console' },
    { id: 'reactor_core', x: 100, y: 700, w: 80, h: 100, kind: 'reactor_core' },
  ];

  const walkableRects = [...rooms, ...corridors];
  const geometry = buildGeometry(width, height, walkableRects, obstacles);

  const doors = [
    { id: 'door_cafe_w', room: 'Cafeteria', x: 1020, y: 240, w: 20, h: 120, orientation: 'v' },
    { id: 'door_cafe_e', room: 'Cafeteria', x: 1560, y: 240, w: 20, h: 120, orientation: 'v' },
    { id: 'door_cafe_s', room: 'Cafeteria', x: 1240, y: 560, w: 120, h: 20, orientation: 'h' },
    { id: 'door_medbay', room: 'MedBay', x: 800, y: 400, w: 120, h: 20, orientation: 'h' },
    { id: 'door_upper_eng', room: 'Upper Engine', x: 320, y: 460, w: 120, h: 20, orientation: 'h' },
    { id: 'door_lower_eng', room: 'Lower Engine', x: 320, y: 1020, w: 120, h: 20, orientation: 'h' },
    { id: 'door_security', room: 'Security', x: 460, y: 680, w: 20, h: 120, orientation: 'v' },
    { id: 'door_elec', room: 'Electrical', x: 820, y: 1080, w: 120, h: 20, orientation: 'h' },
    { id: 'door_storage_w', room: 'Storage', x: 1040, y: 1140, w: 20, h: 120, orientation: 'v' },
    { id: 'door_storage_n', room: 'Storage', x: 1240, y: 1000, w: 120, h: 20, orientation: 'h' },
    { id: 'door_storage_e', room: 'Storage', x: 1520, y: 1140, w: 20, h: 120, orientation: 'v' },
  ];

  const vents = [
    // Loop 1: Cafeteria <-> Admin <-> Hallway
    { id: 'v_cafe', room: 'Cafeteria', x: 1500, y: 420, links: ['v_admin', 'v_hall'] },
    { id: 'v_admin', room: 'Admin', x: 1490, y: 870, links: ['v_cafe', 'v_hall'] },
    { id: 'v_hall', room: 'East Corridor', x: 2100, y: 500, links: ['v_cafe', 'v_admin'] },
    // Loop 2: Weapons <-> Navigation <-> Shields
    { id: 'v_weapons', room: 'Weapons', x: 2210, y: 190, links: ['v_nav'] },
    { id: 'v_nav', room: 'Navigation', x: 2450, y: 730, links: ['v_weapons', 'v_shields'] },
    { id: 'v_shields', room: 'Shields', x: 2170, y: 1290, links: ['v_nav'] },
    // Loop 3: MedBay <-> Electrical <-> Security
    { id: 'v_medbay', room: 'MedBay', x: 770, y: 630, links: ['v_elec', 'v_sec'] },
    { id: 'v_elec', room: 'Electrical', x: 790, y: 870, links: ['v_medbay', 'v_sec'] },
    { id: 'v_sec', room: 'Security', x: 530, y: 830, links: ['v_medbay', 'v_elec'] },
    // Loop 4: Upper Engine <-> Reactor <-> Lower Engine
    { id: 'v_ueng', room: 'Upper Engine', x: 250, y: 410, links: ['v_reactor'] },
    { id: 'v_reactor', room: 'Reactor', x: 120, y: 620, links: ['v_ueng', 'v_leng'] },
    { id: 'v_leng', room: 'Lower Engine', x: 250, y: 1090, links: ['v_reactor'] },
  ];

  const taskStations = [
    { id: 't_cafe_upload', taskId: 'upload_data', room: 'Cafeteria', x: 1360, y: 150, label: 'Download Data' },
    { id: 't_cafe_trash', taskId: 'empty_chute', room: 'Cafeteria', x: 1510, y: 160, label: 'Empty Garbage' },
    { id: 't_weapons_ast', taskId: 'clear_asteroids', room: 'Weapons', x: 2140, y: 240, label: 'Clear Asteroids' },
    { id: 't_weapons_up', taskId: 'upload_data', room: 'Weapons', x: 1990, y: 190, label: 'Download Data' },
    { id: 't_o2_chute', taskId: 'empty_chute', room: 'O2', x: 1830, y: 610, label: 'Empty Chute' },
    { id: 't_nav_steer', taskId: 'stabilize_steering', room: 'Navigation', x: 2460, y: 620, label: 'Stabilize Steering' },
    { id: 't_nav_up', taskId: 'upload_data', room: 'Navigation', x: 2310, y: 610, label: 'Download Data' },
    { id: 't_shields_prime', taskId: 'prime_shields', room: 'Shields', x: 2040, y: 1280, label: 'Prime Shields' },
    { id: 't_comms_up', taskId: 'upload_data', room: 'Communications', x: 1650, y: 1470, label: 'Upload Data' },
    { id: 't_storage_fuel', taskId: 'fuel_engines', room: 'Storage', x: 1120, y: 1410, label: 'Fuel Engines' },
    { id: 't_storage_wires', taskId: 'fix_wiring', room: 'Storage', x: 1460, y: 1070, label: 'Fix Wiring' },
    { id: 't_admin_card', taskId: 'swipe_card', room: 'Admin', x: 1670, y: 780, label: 'Swipe Card' },
    { id: 't_admin_wires', taskId: 'fix_wiring', room: 'Admin', x: 1490, y: 700, label: 'Fix Wiring' },
    { id: 't_elec_wires', taskId: 'fix_wiring', room: 'Electrical', x: 980, y: 870, label: 'Fix Wiring' },
    { id: 't_elec_cal', taskId: 'calibrate_distributor', room: 'Electrical', x: 980, y: 1020, label: 'Calibrate Distributor' },
    { id: 't_leng_fuel', taskId: 'fuel_engines', room: 'Lower Engine', x: 480, y: 1300, label: 'Align Engine Output' },
    { id: 't_ueng_fuel', taskId: 'fuel_engines', room: 'Upper Engine', x: 480, y: 190, label: 'Align Engine Output' },
    { id: 't_reactor_start', taskId: 'start_reactor', room: 'Reactor', x: 110, y: 860, label: 'Start Reactor' },
    { id: 't_reactor_man', taskId: 'unlock_manifolds', room: 'Reactor', x: 220, y: 620, label: 'Unlock Manifolds' },
    { id: 't_medbay_scan', taskId: 'submit_scan', room: 'MedBay', x: 910, y: 560, label: 'Submit Scan' },
  ];

  const utilities = [
    { id: 'emergency_button', kind: 'emergency', room: 'Cafeteria', x: 1300, y: 405, label: 'Emergency Meeting' },
    { id: 'sec_cams', kind: 'cameras', room: 'Security', x: 640, y: 650, label: 'Security Cameras' },
    { id: 'admin_map', kind: 'admin', room: 'Admin', x: 1590, y: 845, label: 'Admin Map' },
  ];

  const cameras = [
    { id: 'cam_upper', label: 'Upper Hall', x: 860, y: 300 },
    { id: 'cam_west', label: 'Reactor Hall', x: 380, y: 740 },
    { id: 'cam_east', label: 'Nav Hall', x: 2100, y: 720 },
    { id: 'cam_admin', label: 'Admin / Storage', x: 1300, y: 800 },
  ];

  const sabotageFixes = {
    lights: [{ id: 'fix_lights_elec', room: 'Electrical', x: 800, y: 860, label: 'Electrical Breaker' }],
    comms: [{ id: 'fix_comms', room: 'Communications', x: 1780, y: 1470, label: 'Comms Radio' }],
    reactor: [
      { id: 'fix_reactor_top', room: 'Reactor', x: 120, y: 620, label: 'Upper Reactor Hand' },
      { id: 'fix_reactor_bot', room: 'Reactor', x: 120, y: 880, label: 'Lower Reactor Hand' },
    ],
    o2: [
      { id: 'fix_o2_main', room: 'O2', x: 1940, y: 740, label: 'O2 Keypad' },
      { id: 'fix_o2_admin', room: 'Admin', x: 1680, y: 880, label: 'Admin O2 Keypad' },
    ],
  };

  const spawnPoints = [
    { x: 1300, y: 215 }, { x: 1370, y: 235 }, { x: 1410, y: 300 }, { x: 1390, y: 375 },
    { x: 1300, y: 420 }, { x: 1210, y: 375 }, { x: 1190, y: 300 }, { x: 1230, y: 235 },
    { x: 1260, y: 205 }, { x: 1340, y: 205 }, { x: 1420, y: 340 }, { x: 1180, y: 340 },
  ];

  return {
    id: 'skeld',
    name: 'The Skeld',
    subtitle: 'Classic Orbital Starship',
    theme: 'space',
    width,
    height,
    rooms,
    corridors,
    obstacles,
    ...geometry,
    doors,
    vents,
    taskStations,
    utilities,
    cameras,
    sabotageFixes,
    spawnPoints,
  };
}

// ============================================================================
// MAP 2: POLUS OUTPOST
// ============================================================================
function createPolusMap() {
  const width = 2800;
  const height = 1900;

  const rooms = [
    { id: 'dropship', name: 'Dropship', x: 1120, y: 120, w: 460, h: 300, floor: 'metal_dark', accent: '#334155' },
    { id: 'security', name: 'Security', x: 220, y: 200, w: 340, h: 360, floor: 'metal_dark', accent: '#334155' },
    { id: 'electrical', name: 'Electrical', x: 260, y: 660, w: 360, h: 360, floor: 'hazard', accent: '#713f12' },
    { id: 'o2', name: 'O2', x: 280, y: 1180, w: 400, h: 380, floor: 'tile_green', accent: '#065f46' },
    { id: 'comms', name: 'Communications', x: 740, y: 920, w: 300, h: 260, floor: 'metal_dark', accent: '#3f3f46' },
    { id: 'storage', name: 'Storage', x: 1280, y: 920, w: 380, h: 300, floor: 'cargo', accent: '#52525b' },
    { id: 'weapons', name: 'Weapons', x: 980, y: 1420, w: 400, h: 340, floor: 'metal_dark', accent: '#475569' },
    { id: 'boiler', name: 'Boiler Room', x: 1500, y: 1400, w: 400, h: 360, floor: 'reactor', accent: '#9a3412' },
    { id: 'office', name: 'Office', x: 1720, y: 460, w: 440, h: 380, floor: 'tile_light', accent: '#475569' },
    { id: 'admin', name: 'Admin', x: 2220, y: 460, w: 380, h: 360, floor: 'tile_green', accent: '#14532d' },
    { id: 'laboratory', name: 'Laboratory', x: 1840, y: 120, w: 680, h: 280, floor: 'medbay', accent: '#0f766e' },
    { id: 'specimen', name: 'Specimen Room', x: 2240, y: 1080, w: 420, h: 440, floor: 'medbay', accent: '#3b0764' },
  ];

  const corridors = [
    { id: 'snow_plaza', name: 'Snow Courtyard', x: 680, y: 420, w: 980, h: 440, floor: 'snow' },
    { id: 'snow_sec_link', name: 'Snow Courtyard', x: 560, y: 420, w: 120, h: 120, floor: 'snow' },
    { id: 'snow_elec_link', name: 'Snow Courtyard', x: 620, y: 720, w: 60, h: 120, floor: 'snow' },
    { id: 'snow_elec_o2', name: 'West Snow Path', x: 380, y: 1020, w: 120, h: 160, floor: 'snow' },
    { id: 'snow_spine', name: 'South Courtyard', x: 1080, y: 860, w: 160, h: 480, floor: 'snow' },
    { id: 'snow_comms_n', name: 'Snow Courtyard', x: 840, y: 860, w: 120, h: 60, floor: 'snow' },
    { id: 'snow_comms_e', name: 'South Courtyard', x: 1040, y: 980, w: 40, h: 120, floor: 'snow' },
    { id: 'snow_stor_n', name: 'Snow Courtyard', x: 1400, y: 860, w: 120, h: 60, floor: 'snow' },
    { id: 'snow_stor_w', name: 'South Courtyard', x: 1240, y: 980, w: 40, h: 120, floor: 'snow' },
    { id: 'snow_o2_link', name: 'South Snow Path', x: 680, y: 1220, w: 400, h: 120, floor: 'snow' },
    { id: 'snow_weapons', name: 'South Snow Path', x: 1100, y: 1340, w: 120, h: 80, floor: 'snow' },
    { id: 'snow_boiler', name: 'East Lava Path', x: 1240, y: 1240, w: 440, h: 120, floor: 'snow' },
    { id: 'snow_boiler_door', name: 'East Lava Path', x: 1560, y: 1360, w: 120, h: 40, floor: 'snow' },
    { id: 'hall_office_w', name: 'Snow Courtyard', x: 1660, y: 580, w: 60, h: 120, floor: 'hall' },
    { id: 'hall_office_admin', name: 'Office Hall', x: 2160, y: 580, w: 60, h: 120, floor: 'hall' },
    { id: 'hall_office_lab', name: 'Lab Hall', x: 1900, y: 400, w: 120, h: 60, floor: 'hall' },
    { id: 'decon_upper', name: 'Upper Decon Hall', x: 2360, y: 820, w: 120, h: 260, floor: 'hall' },
    { id: 'decon_lower', name: 'Lower Decon Hall', x: 1900, y: 1400, w: 340, h: 120, floor: 'hall' },
  ];

  const obstacles = [
    { id: 'polus_rock', x: 1100, y: 580, w: 140, h: 120, kind: 'crates' },
    { id: 'office_table', x: 1880, y: 600, w: 120, h: 100, kind: 'round_table', label: 'EMERGENCY' },
    { id: 'specimen_tank', x: 2400, y: 1240, w: 100, h: 100, kind: 'reactor_core' },
    { id: 'boiler_core', x: 1640, y: 1540, w: 100, h: 100, kind: 'engine_core' },
  ];

  const walkableRects = [...rooms, ...corridors];
  const geometry = buildGeometry(width, height, walkableRects, obstacles);

  const doors = [
    { id: 'p_door_sec', room: 'Security', x: 560, y: 420, w: 20, h: 120, orientation: 'v' },
    { id: 'p_door_elec', room: 'Electrical', x: 620, y: 720, w: 20, h: 120, orientation: 'v' },
    { id: 'p_door_o2', room: 'O2', x: 680, y: 1220, w: 20, h: 120, orientation: 'v' },
    { id: 'p_door_comms', room: 'Communications', x: 840, y: 900, w: 120, h: 20, orientation: 'h' },
    { id: 'p_door_stor', room: 'Storage', x: 1400, y: 900, w: 120, h: 20, orientation: 'h' },
    { id: 'p_door_weap', room: 'Weapons', x: 1100, y: 1400, w: 120, h: 20, orientation: 'h' },
    { id: 'p_door_boiler', room: 'Boiler Room', x: 1560, y: 1380, w: 120, h: 20, orientation: 'h' },
    { id: 'p_door_office_w', room: 'Office', x: 1700, y: 580, w: 20, h: 120, orientation: 'v' },
    { id: 'p_door_lab', room: 'Laboratory', x: 1900, y: 400, w: 120, h: 20, orientation: 'h' },
    { id: 'p_door_spec_n', room: 'Specimen Room', x: 2360, y: 1060, w: 120, h: 20, orientation: 'h' },
  ];

  const vents = [
    // West snow-vents
    { id: 'pv_sec', room: 'Security', x: 280, y: 260, links: ['pv_elec', 'pv_o2'] },
    { id: 'pv_elec', room: 'Electrical', x: 320, y: 950, links: ['pv_sec', 'pv_o2'] },
    { id: 'pv_o2', room: 'O2', x: 340, y: 1490, links: ['pv_sec', 'pv_elec'] },
    // Central snow-vents
    { id: 'pv_comms', room: 'Communications', x: 800, y: 1120, links: ['pv_stor', 'pv_office'] },
    { id: 'pv_stor', room: 'Storage', x: 1590, y: 1150, links: ['pv_comms', 'pv_office'] },
    { id: 'pv_office', room: 'Office', x: 1780, y: 780, links: ['pv_comms', 'pv_stor'] },
    // East snow-vents
    { id: 'pv_lab', room: 'Laboratory', x: 2440, y: 180, links: ['pv_spec', 'pv_boiler'] },
    { id: 'pv_spec', room: 'Specimen Room', x: 2580, y: 1450, links: ['pv_lab', 'pv_boiler'] },
    { id: 'pv_boiler', room: 'Boiler Room', x: 1560, y: 1690, links: ['pv_lab', 'pv_spec'] },
  ];

  const taskStations = [
    { id: 'pt_dropship_keys', taskId: 'swipe_card', room: 'Dropship', x: 1510, y: 200, label: 'Insert Keys' },
    { id: 'pt_office_card', taskId: 'swipe_card', room: 'Office', x: 2090, y: 760, label: 'Swipe Card' },
    { id: 'pt_admin_up', taskId: 'upload_data', room: 'Admin', x: 2520, y: 520, label: 'Upload Data' },
    { id: 'pt_lab_scan', taskId: 'submit_scan', room: 'Laboratory', x: 2000, y: 220, label: 'Submit Scan' },
    { id: 'pt_lab_steer', taskId: 'stabilize_steering', room: 'Laboratory', x: 2280, y: 220, label: 'Record Temperature' },
    { id: 'pt_spec_reactor', taskId: 'start_reactor', room: 'Specimen Room', x: 2580, y: 1140, label: 'Start Reactor' },
    { id: 'pt_spec_man', taskId: 'unlock_manifolds', room: 'Specimen Room', x: 2310, y: 1440, label: 'Unlock Manifolds' },
    { id: 'pt_boiler_cal', taskId: 'calibrate_distributor', room: 'Boiler Room', x: 1830, y: 1460, label: 'Replace Water Jug' },
    { id: 'pt_boiler_fuel', taskId: 'fuel_engines', room: 'Boiler Room', x: 1820, y: 1690, label: 'Fuel Engines' },
    { id: 'pt_weap_ast', taskId: 'clear_asteroids', room: 'Weapons', x: 1180, y: 1680, label: 'Clear Asteroids' },
    { id: 'pt_weap_up', taskId: 'upload_data', room: 'Weapons', x: 1040, y: 1500, label: 'Download Data' },
    { id: 'pt_stor_fuel', taskId: 'fuel_engines', room: 'Storage', x: 1340, y: 1150, label: 'Fuel Engines' },
    { id: 'pt_stor_wires', taskId: 'fix_wiring', room: 'Storage', x: 1590, y: 970, label: 'Fix Wiring' },
    { id: 'pt_comms_wires', taskId: 'fix_wiring', room: 'Communications', x: 980, y: 1120, label: 'Fix Wiring' },
    { id: 'pt_o2_trash', taskId: 'empty_chute', room: 'O2', x: 610, y: 1490, label: 'Empty Garbage' },
    { id: 'pt_o2_shields', taskId: 'prime_shields', room: 'O2', x: 350, y: 1240, label: 'Monitor Tree' },
    { id: 'pt_elec_wires', taskId: 'fix_wiring', room: 'Electrical', x: 560, y: 710, label: 'Fix Wiring' },
  ];

  const utilities = [
    { id: 'p_emergency_button', kind: 'emergency', room: 'Office', x: 1940, y: 740, label: 'Emergency Meeting' },
    { id: 'p_sec_cams', kind: 'cameras', room: 'Security', x: 490, y: 260, label: 'Security Cameras' },
    { id: 'p_admin_map', kind: 'admin', room: 'Admin', x: 2390, y: 640, label: 'Admin Table' },
    { id: 'p_vitals', kind: 'vitals', room: 'Office', x: 1790, y: 520, label: 'Vitals Monitor' },
  ];

  const cameras = [
    { id: 'pcam_plaza', label: 'Central Courtyard', x: 1150, y: 470 },
    { id: 'pcam_south', label: 'South Courtyard', x: 1160, y: 1260 },
    { id: 'pcam_office', label: 'Office Outside', x: 1640, y: 640 },
    { id: 'pcam_lab', label: 'Lab / Decon', x: 2420, y: 940 },
  ];

  const sabotageFixes = {
    lights: [{ id: 'pfix_lights', room: 'Electrical', x: 340, y: 720, label: 'Electrical Breaker' }],
    comms: [{ id: 'pfix_comms', room: 'Communications', x: 800, y: 970, label: 'Comms Radio' }],
    reactor: [
      { id: 'pfix_melt_west', room: 'Electrical', x: 550, y: 950, label: 'West Seismic Stabilizer' },
      { id: 'pfix_melt_east', room: 'Boiler Room', x: 1570, y: 1460, label: 'East Seismic Stabilizer' },
    ],
    o2: [
      { id: 'pfix_o2_main', room: 'O2', x: 610, y: 1240, label: 'O2 Keypad' },
      { id: 'pfix_o2_admin', room: 'Admin', x: 2530, y: 750, label: 'Admin O2 Keypad' },
    ],
  };

  const spawnPoints = [
    { x: 1220, y: 200 }, { x: 1300, y: 200 }, { x: 1380, y: 200 }, { x: 1460, y: 200 },
    { x: 1200, y: 280 }, { x: 1280, y: 280 }, { x: 1360, y: 280 }, { x: 1440, y: 280 },
    { x: 1220, y: 360 }, { x: 1310, y: 360 }, { x: 1400, y: 360 }, { x: 1480, y: 360 },
  ];

  return {
    id: 'polus',
    name: 'Polus Outpost',
    subtitle: 'Frozen Alien Research Base',
    theme: 'snow',
    width,
    height,
    rooms,
    corridors,
    obstacles,
    ...geometry,
    doors,
    vents,
    taskStations,
    utilities,
    cameras,
    sabotageFixes,
    spawnPoints,
  };
}

export const MAPS = {
  skeld: createSkeldMap(),
  polus: createPolusMap(),
};

export function getMap(mapId) {
  return MAPS[mapId] || MAPS.skeld;
}

export function getRoomAt(map, x, y) {
  for (const r of map.rooms) {
    if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) {
      return r.name;
    }
  }
  for (const c of map.corridors) {
    if (x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h) {
      return c.name;
    }
  }
  return 'Corridor';
}

export function getClientMapData(mapId) {
  const m = getMap(mapId);
  // Exclude large server-side 2D grid from initial network payload if not needed, or include walls/rooms/etc.
  return {
    id: m.id,
    name: m.name,
    subtitle: m.subtitle,
    theme: m.theme,
    width: m.width,
    height: m.height,
    rooms: m.rooms,
    corridors: m.corridors,
    obstacles: m.obstacles,
    walls: m.walls,
    doors: m.doors,
    vents: m.vents,
    taskStations: m.taskStations,
    utilities: m.utilities,
    cameras: m.cameras,
    sabotageFixes: m.sabotageFixes,
  };
}

export const SAFE_PLAYER_RADIUS = PLAYER_RADIUS;
