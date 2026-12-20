export const PLAYER_COLORS = [
  { id: 'red', name: 'Red', body: '#C51111', shadow: '#7A0838' },
  { id: 'blue', name: 'Blue', body: '#132ED1', shadow: '#09158E' },
  { id: 'green', name: 'Green', body: '#117F2D', shadow: '#0A4D2E' },
  { id: 'pink', name: 'Pink', body: '#ED54BA', shadow: '#AB2BAD' },
  { id: 'orange', name: 'Orange', body: '#EF7D0D', shadow: '#B33E15' },
  { id: 'yellow', name: 'Yellow', body: '#F5F557', shadow: '#C38823' },
  { id: 'black', name: 'Black', body: '#3F474E', shadow: '#1E1F26' },
  { id: 'white', name: 'White', body: '#D6E0F0', shadow: '#8394BF' },
  { id: 'purple', name: 'Purple', body: '#6B2FBB', shadow: '#3B177C' },
  { id: 'brown', name: 'Brown', body: '#71491E', shadow: '#5E2615' },
  { id: 'cyan', name: 'Cyan', body: '#38FEDC', shadow: '#24A8BE' },
  { id: 'lime', name: 'Lime', body: '#50EF39', shadow: '#15A742' },
];

export const PLAYER_HATS = [
  { id: 'none', name: 'None' },
  { id: 'crown', name: 'Crown' },
  { id: 'tophat', name: 'Top Hat' },
  { id: 'cap', name: 'Cap' },
  { id: 'halo', name: 'Halo' },
  { id: 'horns', name: 'Horns' },
  { id: 'leaf', name: 'Sprout' },
  { id: 'beanie', name: 'Beanie' },
  { id: 'visor_band', name: 'Headband' },
  { id: 'party', name: 'Party Hat' },
];

export const DEFAULT_SETTINGS = {
  mapId: 'skeld',
  impostorCount: 1,
  playerSpeed: 1.0,
  crewVision: 1.0,
  impostorVision: 1.5,
  killCooldown: 22,
  killDistance: 'medium', // short: 85, medium: 115, long: 145
  discussionTime: 25,
  votingTime: 60,
  emergencyMeetings: 1,
  emergencyCooldown: 15,
  confirmEjects: true,
  anonymousVotes: false,
  visualTasks: true,
  commonTasks: 1,
  shortTasks: 3,
  longTasks: 1,
};

export const KILL_DISTANCES = {
  short: 85,
  medium: 115,
  long: 150,
};

export const PLAYER_RADIUS = 16;
export const BASE_SPEED = 215; // px/sec at 1.0x
export const INTERACT_RANGE = 82;
export const REPORT_RANGE = 110;
export const VENT_RANGE = 62;
export const DOOR_DURATION_MS = 10000;
export const SABOTAGE_COOLDOWN_MS = 28000;
export const CRITICAL_SABOTAGE_SECONDS = 45;

export const TASK_DEFS = {
  swipe_card: {
    id: 'swipe_card',
    title: 'Swipe Card',
    category: 'common',
    type: 'swipe_card',
    visual: false,
  },
  fix_wiring: {
    id: 'fix_wiring',
    title: 'Fix Wiring',
    category: 'common',
    type: 'fix_wiring',
    visual: false,
  },
  upload_data: {
    id: 'upload_data',
    title: 'Download / Upload Data',
    category: 'short',
    type: 'upload_data',
    visual: false,
  },
  prime_shields: {
    id: 'prime_shields',
    title: 'Prime Shields',
    category: 'short',
    type: 'prime_shields',
    visual: true,
  },
  clear_asteroids: {
    id: 'clear_asteroids',
    title: 'Clear Asteroids',
    category: 'long',
    type: 'clear_asteroids',
    visual: true,
  },
  submit_scan: {
    id: 'submit_scan',
    title: 'Submit Scan',
    category: 'long',
    type: 'submit_scan',
    visual: true,
  },
  start_reactor: {
    id: 'start_reactor',
    title: 'Start Reactor',
    category: 'long',
    type: 'start_reactor',
    visual: false,
  },
  unlock_manifolds: {
    id: 'unlock_manifolds',
    title: 'Unlock Manifolds',
    category: 'short',
    type: 'unlock_manifolds',
    visual: false,
  },
  calibrate_distributor: {
    id: 'calibrate_distributor',
    title: 'Calibrate Distributor',
    category: 'short',
    type: 'calibrate_distributor',
    visual: false,
  },
  empty_chute: {
    id: 'empty_chute',
    title: 'Empty Garbage',
    category: 'short',
    type: 'empty_chute',
    visual: false,
  },
  stabilize_steering: {
    id: 'stabilize_steering',
    title: 'Stabilize Steering',
    category: 'short',
    type: 'stabilize_steering',
    visual: false,
  },
  fuel_engines: {
    id: 'fuel_engines',
    title: 'Fuel Engines',
    category: 'long',
    type: 'fuel_engines',
    visual: false,
  },
};

export const SABOTAGE_TYPES = {
  lights: {
    id: 'lights',
    name: 'Fix Lights',
    critical: false,
    description: 'Reduces Crewmate vision until breakers are reset.',
  },
  comms: {
    id: 'comms',
    name: 'Communications Sabotaged',
    critical: false,
    description: 'Disables task list, task bar, Security Cams, and Admin Table.',
  },
  reactor: {
    id: 'reactor',
    name: 'Reactor Meltdown',
    critical: true,
    description: 'Impostors win when timer hits zero! Hold both scanners simultaneously.',
  },
  o2: {
    id: 'o2',
    name: 'Oxygen Depleted',
    critical: true,
    description: 'Impostors win when timer hits zero! Enter codes at both O2 consoles.',
  },
};

export const BOT_NAMES = [
  'Nova', 'Orbit', 'Astro', 'Comet', 'Vega', 'Nebula', 'Pulsar', 'Orion', 'Zephyr', 'Cosmo', 'Luna', 'Pixel'
];
