import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import networkInfoHandler from '../api/network-info.js';
import roomsHandler from '../api/rooms.js';

const PORT = 3456;

function wait(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function connectClient(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const inbox = [];
    const waiters = [];

    ws.addEventListener('open', () => {
      resolve({
        ws,
        send: (obj) => ws.send(JSON.stringify(obj)),
        waitFor: (type, predicate = null, timeoutMs = 8000) => {
          const match = (m) => m.type === type && (!predicate || predicate(m));
          const idx = inbox.findIndex(match);
          if (idx !== -1) return Promise.resolve(inbox.splice(idx, 1)[0]);
          return new Promise((res, rej) => {
            const timer = setTimeout(() => rej(new Error(`Timeout waiting for ${type}`)), timeoutMs);
            waiters.push({ match, res, timer });
          });
        },
        close: () => ws.close(),
      });
    });

    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      const wIdx = waiters.findIndex((w) => w.match(msg));
      if (wIdx !== -1) {
        const [w] = waiters.splice(wIdx, 1);
        clearTimeout(w.timer);
        w.res(msg);
      } else {
        inbox.push(msg);
        if (inbox.length > 80) inbox.shift();
      }
    });

    ws.addEventListener('error', reject);
  });
}

async function runTests() {
  const proc = spawn('node', ['server.js'], {
    env: { ...process.env, PORT: String(PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  proc.stdout.on('data', (d) => (stdout += d.toString()));
  proc.stderr.on('data', (d) => console.error('[server stderr]', d.toString()));

  for (let i = 0; i < 30; i++) {
    if (stdout.includes('SERVER RUNNING')) break;
    await wait(100);
  }
  assert(stdout.includes('SERVER RUNNING'), 'Server failed to start');

  const baseUrl = `http://127.0.0.1:${PORT}`;
  const wsUrl = `ws://127.0.0.1:${PORT}`;

  try {
    // 1. Test static HTML, CSS, JS, shared modules & API
    const htmlRes = await fetch(baseUrl + '/');
    assert.equal(htmlRes.status, 200);
    assert((await htmlRes.text()).includes('AMONG US'));

    const jsRes = await fetch(baseUrl + '/js/main.js');
    assert.equal(jsRes.status, 200);

    const sharedRes = await fetch(baseUrl + '/shared/constants.js');
    assert.equal(sharedRes.status, 200);

    const engineRes = await fetch(baseUrl + '/engine/gameManager.js');
    assert.equal(engineRes.status, 200);

    const botRes = await fetch(baseUrl + '/engine/botAI.js');
    assert.equal(botRes.status, 200);

    const p2pRes = await fetch(baseUrl + '/js/p2pTransport.js');
    assert.equal(p2pRes.status, 200);

    const netRes = await fetch(baseUrl + '/api/network-info');
    assert.equal(netRes.status, 200);
    const netJson = await netRes.json();
    assert.equal(netJson.port, PORT);
    assert.equal(netJson.mode, 'local-ws');

    // 1b. Test Vercel Serverless API handlers directly
    const mockRes = () => {
      const out = { statusCode: 200, body: null, headers: {} };
      return {
        setHeader: (k, v) => { out.headers[k] = v; },
        status: (code) => { out.statusCode = code; return { json: (obj) => { out.body = obj; } }; },
        out,
      };
    };
    const rPost = mockRes();
    await roomsHandler({ method: 'POST', body: { code: 'TEST', mapId: 'polus', playerCount: 2, phase: 'lobby', hostName: 'Hritik' } }, rPost);
    assert.equal(rPost.out.statusCode, 200);
    assert.equal(rPost.out.body.room.code, 'TEST');

    const rNet = mockRes();
    await networkInfoHandler({ method: 'GET' }, rNet);
    assert.equal(rNet.out.statusCode, 200);
    assert.equal(rNet.out.body.mode, 'vercel-p2p');
    assert(rNet.out.body.rooms.some((r) => r.code === 'TEST'), 'Vercel /api/network-info should list registered room');

    const rDel = mockRes();
    await roomsHandler({ method: 'DELETE', query: { code: 'TEST' }, body: {} }, rDel);
    assert.equal(rDel.out.statusCode, 200);

    // 2. Connect 3 clients & create room
    const c1 = await connectClient(wsUrl);
    const c2 = await connectClient(wsUrl);
    const c3 = await connectClient(wsUrl);

    c1.send({ type: 'createRoom', name: 'Alice', colorId: 'red', hatId: 'crown' });
    const joined1 = await c1.waitFor('joined');
    assert.equal(joined1.roomCode.length, 4);
    assert.equal(joined1.mapData.id, 'skeld');

    c2.send({ type: 'joinRoom', roomCode: joined1.roomCode, name: 'Bob', colorId: 'blue' });
    const joined2 = await c2.waitFor('joined');
    assert.equal(joined2.roomCode, joined1.roomCode);

    c3.send({ type: 'joinRoom', roomCode: joined1.roomCode, name: 'Charlie', colorId: 'green' });
    const joined3 = await c3.waitFor('joined');

    // 3. Switch map to Polus Outpost & add a bot
    c1.send({ type: 'updateSettings', settings: { mapId: 'polus', discussionTime: 0, votingTime: 15, impostorCount: 1 } });
    const mapMsg = await c2.waitFor('mapChanged');
    assert.equal(mapMsg.mapData.id, 'polus');

    c1.send({ type: 'addBot' });
    await wait(120);

    // 4. Test lobby chat
    c2.send({ type: 'chat', text: 'Ready on Polus!' });
    const chatMsg = await c1.waitFor('lobbyChat', (m) => m.entry.text === 'Ready on Polus!');
    assert.equal(chatMsg.entry.senderName, 'Bob');

    // 5. Start Game on Polus
    c1.send({ type: 'startGame' });
    const start1 = await c1.waitFor('gameStarted');
    const start2 = await c2.waitFor('gameStarted');
    const start3 = await c3.waitFor('gameStarted');
    assert.equal(start1.mapData.id, 'polus');
    assert(start1.tasks.length > 0, 'Tasks should be assigned');

    // Wait for intro to finish -> playing
    await c1.waitFor('state', (s) => s.phase === 'playing');

    // 6. Test movement & network-info active room listing
    c1.send({ type: 'move', x: 1235, y: 210, vx: 100, vy: 50, facing: 1 });
    await wait(100);

    const roomsRes = await fetch(baseUrl + '/api/network-info');
    const roomsData = await roomsRes.json();
    assert.equal(roomsData.rooms.length, 1);
    assert.equal(roomsData.rooms[0].code, joined1.roomCode);
    assert.equal(roomsData.rooms[0].playerCount, 4);

    // 7. Return to lobby & switch to The Skeld and start again
    c1.send({ type: 'returnToLobby' });
    await c2.waitFor('returnedToLobby');

    c1.send({ type: 'updateSettings', settings: { mapId: 'skeld', impostorCount: 1 } });
    const skeldMsg = await c2.waitFor('mapChanged');
    assert.equal(skeldMsg.mapData.id, 'skeld');

    c1.send({ type: 'startGame' });
    const skeldStart1 = await c1.waitFor('gameStarted');
    const skeldStart2 = await c2.waitFor('gameStarted');
    const skeldStart3 = await c3.waitFor('gameStarted');
    assert.equal(skeldStart1.mapData.id, 'skeld');

    const st = await c1.waitFor('state', (s) => s.phase === 'playing' && s.settings.mapId === 'skeld');
    assert.equal(st.settings.mapId, 'skeld');
    assert(st.players.length >= 3);

    c1.close();
    c2.close();
    c3.close();
    console.log('E2E Multiplayer Server & Protocol Tests PASSED!');
  } finally {
    proc.kill('SIGTERM');
  }
}

runTests().catch((err) => {
  console.error('E2E Test FAILED:', err);
  process.exit(1);
});
