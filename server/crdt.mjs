import * as Y from 'yjs';
import { id } from './store.mjs';
export const TYPES = new Set(['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame']);
export const COLORS = [
  '#fff0a6',
  '#ffcad6',
  '#c5e9d7',
  '#cbdcff',
  '#e4d7fc',
  '#ffffff',
  '#d7f0f7',
  '#f9dbb7',
];
export const EDITORS = new Set(['owner', 'editor']);
export const COMMENTERS = new Set(['owner', 'editor', 'commenter']);
const number = (v, d, min = -1e7, max = 1e7) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d;
const string = (v, d = '', max = 6000) => (typeof v === 'string' ? v.slice(0, max) : d);
export function sanitize(input = {}, partial = false) {
  const out = {};
  const fields = {
    type: () => (TYPES.has(input.type) ? input.type : 'sticky'),
    x: () => number(input.x, 0),
    y: () => number(input.y, 0),
    w: () => number(input.w, 160, 12, 15000),
    h: () => number(input.h, 110, 12, 15000),
    text: () => string(input.text),
    color: () => (/^#[0-9a-f]{6}$/i.test(input.color) ? input.color : '#fff0a6'),
    from: () => string(input.from, '', 100),
    to: () => string(input.to, '', 100),
    x2: () => number(input.x2, 0),
    y2: () => number(input.y2, 0),
    fontSize: () => number(input.fontSize, 16, 10, 96),
    z: () => number(input.z, 0),
  };
  for (const [key, f] of Object.entries(fields))
    if (!partial || Object.hasOwn(input, key)) out[key] = f();
  return out;
}
export function setObject(map, objectId, input, partial = false) {
  let entry = map.get(objectId);
  if (!(entry instanceof Y.Map)) {
    entry = new Y.Map();
    map.set(objectId, entry);
  }
  for (const [key, value] of Object.entries(sanitize(input, partial))) entry.set(key, value);
  return objectId;
}
export function readObjects(doc) {
  const out = [];
  doc.getMap('objects').forEach((entry, key) => {
    if (entry instanceof Y.Map) {
      const obj = entry.toJSON();
      if (TYPES.has(obj.type)) out.push({ id: key, ...sanitize(obj) });
    }
  });
  return out;
}
export function createRooms(store, { compactAfter = 150 } = {}) {
  const rooms = new Map();
  function checkpoint(room, label, author) {
    const versionId = id();
    store.run(
      'INSERT INTO versions VALUES(?,?,?,?,?,?)',
      versionId,
      room.id,
      label,
      Buffer.from(Y.encodeStateAsUpdate(room.doc)),
      Date.now(),
      author,
    );
    return versionId;
  }
  function compact(room) {
    if (!room.pending) return;
    const bytes = Buffer.from(Y.encodeStateAsUpdate(room.doc));
    const seq = room.lastSeq;
    store.transaction(() => {
      store.run(
        'INSERT INTO snapshots VALUES(?,?,?,?) ON CONFLICT(board_id) DO UPDATE SET bytes=excluded.bytes,seq=excluded.seq,created=excluded.created',
        room.id,
        bytes,
        seq,
        Date.now(),
      );
      store.run('DELETE FROM updates WHERE board_id=? AND seq<=?', room.id, seq);
    });
    room.pending = 0;
  }
  function send(ws, msg) {
    const deliver = () => {
      if (ws.readyState === 1) ws.send(JSON.stringify(msg));
    };
    // An acknowledgement or edit must not outrun durable storage. Delaying
    // presence-only messages is harmless and preserves per-socket order.
    if (store.durable) {
      store.durable
        .flush()
        .then(deliver)
        .catch(() => {
          if (ws.readyState === 1) ws.close(1011, 'Storage unavailable');
        });
    } else deliver();
  }
  function broadcast(room, msg, except = null) {
    for (const ws of room.clients) if (ws !== except) send(ws, msg);
  }
  function open(bid) {
    if (rooms.has(bid)) return rooms.get(bid);
    const doc = new Y.Doc();
    const snapshot = store.get('SELECT * FROM snapshots WHERE board_id=?', bid);
    let lastSeq = snapshot?.seq || 0;
    if (snapshot) Y.applyUpdate(doc, new Uint8Array(snapshot.bytes));
    const rows = store.all(
      'SELECT seq,bytes FROM updates WHERE board_id=? AND seq>? ORDER BY seq',
      bid,
      lastSeq,
    );
    for (const row of rows) {
      Y.applyUpdate(doc, new Uint8Array(row.bytes));
      lastSeq = row.seq;
    }
    const room = {
      id: bid,
      doc,
      objects: doc.getMap('objects'),
      clients: new Set(),
      lastSeq,
      pending: rows.length,
      lastAccess: Date.now(),
    };
    rooms.set(bid, room);
    doc.on('update', (bytes, origin) => {
      const result = store.run(
        'INSERT INTO updates(board_id,bytes,created) VALUES(?,?,?)',
        bid,
        Buffer.from(bytes),
        Date.now(),
      );
      room.lastSeq = Number(result.lastInsertRowid);
      room.pending++;
      room.lastAccess = Date.now();
      store.run('UPDATE boards SET updated=? WHERE id=?', Date.now(), bid);
      broadcast(
        room,
        {
          type: 'update',
          update: Buffer.from(bytes).toString('base64'),
          kind: origin?.kind || 'edit',
        },
        origin?.socket,
      );
      if (room.pending >= compactAfter) {
        compact(room);
        checkpoint(room, 'Automatic checkpoint', 'Mirro');
      }
    });
    return room;
  }
  function restore(room, version, author) {
    checkpoint(room, 'Before restore', author);
    const previous = new Y.Doc();
    Y.applyUpdate(previous, new Uint8Array(version.bytes));
    const target = readObjects(previous);
    room.doc.transact(
      () => {
        const desired = new Set(target.map((x) => x.id));
        for (const key of room.objects.keys()) if (!desired.has(key)) room.objects.delete(key);
        for (const obj of target) setObject(room.objects, obj.id, obj);
      },
      { kind: 'restore' },
    );
    previous.destroy();
    checkpoint(room, 'Restored ' + version.label, author);
  }
  function sweep() {
    const now = Date.now();
    for (const [bid, room] of rooms) {
      if (!room.clients.size && now - room.lastAccess > 600000) {
        compact(room);
        room.doc.destroy();
        rooms.delete(bid);
      }
    }
  }
  return { rooms, open, compact, checkpoint, restore, send, broadcast, sweep };
}
