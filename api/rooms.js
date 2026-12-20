import { listRooms, upsertRoom, deleteRoom } from './_roomStore.js';

function parseBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  return req.body;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method === 'GET') {
    const rooms = await listRooms();
    res.status(200).json({ rooms });
    return;
  }

  if (req.method === 'POST') {
    const action = req.query?.action;
    if (action === 'delete') {
      await deleteRoom(req.query?.code || parseBody(req).code);
      res.status(200).json({ ok: true });
      return;
    }
    const body = parseBody(req);
    const saved = await upsertRoom(body);
    if (!saved) {
      res.status(400).json({ error: 'Valid room code required' });
      return;
    }
    res.status(200).json({ ok: true, room: saved });
    return;
  }

  if (req.method === 'DELETE') {
    const body = parseBody(req);
    await deleteRoom(req.query?.code || body.code);
    res.status(200).json({ ok: true });
    return;
  }

  res.status(405).json({ error: 'Method not allowed' });
}
