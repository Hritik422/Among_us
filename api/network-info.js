import { listRooms, hasPersistentStore } from './_roomStore.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const rooms = await listRooms();
  res.status(200).json({
    mode: 'vercel-p2p',
    persistentStore: hasPersistentStore(),
    lanUrls: [],
    rooms,
  });
}
