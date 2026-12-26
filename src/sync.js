import * as Y from 'yjs';
import { IndexeddbPersistence } from 'y-indexeddb';
import { useEffect, useRef, useState } from 'react';
const LOCAL = { name: 'local' },
  AI = { name: 'ai' },
  REMOTE = { name: 'remote' };
const enc = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
};
const dec = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const makeId = () => crypto.randomUUID();
export function put(map, oid, o) {
  let value = map.get(oid);
  if (!(value instanceof Y.Map)) {
    value = new Y.Map();
    map.set(oid, value);
  }
  for (const [k, v] of Object.entries(o)) {
    if (k !== 'id' && v !== undefined) value.set(k, v);
  }
  return oid;
}
export function unpack(map) {
  const out = [];
  map.forEach((value, id) => {
    if (value instanceof Y.Map) {
      const o = value.toJSON();
      if (['sticky', 'rect', 'ellipse', 'text', 'connector', 'frame'].includes(o.type))
        out.push({
          id,
          x: 0,
          y: 0,
          w: 160,
          h: 110,
          text: '',
          color: '#fff0a6',
          fontSize: 16,
          z: 0,
          ...o,
        });
    }
  });
  return out;
}
export function useBoardSync(boardId, token, initialRole, onEvent) {
  const [objects, setObjects] = useState([]),
    [presence, setPresence] = useState([]),
    [status, setStatus] = useState('connecting'),
    [role, setRole] = useState(initialRole),
    [self, setSelf] = useState(''),
    [undoState, setUndoState] = useState({ undo: false, redo: false });
  const live = useRef(null),
    callback = useRef(onEvent);
  callback.current = onEvent;
  useEffect(() => {
    if (!boardId || !token) return;
    const doc = new Y.Doc(),
      map = doc.getMap('objects');
    const undo = new Y.UndoManager(map, {
      trackedOrigins: new Set([LOCAL, AI]),
      captureTimeout: 1200,
    });
    let socket,
      dead = false,
      retry,
      attempt = 0,
      ready = false,
      frame = 0,
      clientRole = initialRole,
      persistence,
      paused = false;
    const updateUndo = () => setUndoState({ undo: undo.canUndo(), redo: undo.canRedo() });
    const refresh = () => {
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          setObjects(unpack(map));
          updateUndo();
        });
    };
    map.observeDeep(refresh);
    undo.on('stack-item-added', updateUndo);
    undo.on('stack-item-popped', updateUndo);
    undo.on('stack-cleared', updateUndo);
    const send = (o) => {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(o));
    };
    const canEdit = () => clientRole === 'owner' || clientRole === 'editor';
    doc.on('update', (update, origin) => {
      if (ready && canEdit() && (origin === LOCAL || origin === undo)) {
        setStatus('saving');
        send({ type: 'update', update: enc(update) });
      }
    });
    function connect() {
      if (dead || paused) return;
      setStatus(navigator.onLine ? 'connecting' : 'offline');
      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(proto + '//' + location.host + '/sync');
      socket.onopen = () => {
        send({ type: 'auth', board_id: boardId, token });
      };
      socket.onmessage = (e) => {
        try {
          const m = JSON.parse(e.data);
          if (m.type === 'hello') {
            clientRole = m.role;
            setRole(m.role);
            setSelf(m.client_id);
            Y.applyUpdate(doc, dec(m.update), REMOTE);
            ready = true;
            attempt = 0;
            if (canEdit()) {
              const diff = Y.encodeStateAsUpdate(doc, dec(m.vector));
              send({ type: 'update', update: enc(diff) });
            } else setStatus('synced');
            refresh();
          } else if (m.type === 'update') {
            if (m.kind === 'ai' && canEdit()) {
              undo.stopCapturing();
              Y.applyUpdate(doc, dec(m.update), AI);
              undo.stopCapturing();
            } else Y.applyUpdate(doc, dec(m.update), REMOTE);
          } else if (m.type === 'presence') setPresence(m.users);
          else if (m.type === 'ack') setStatus('synced');
          else if (m.type === 'role') {
            clientRole = m.role;
            setRole(m.role);
          } else if (m.type === 'error') {
            callback.current?.(m);
          } else callback.current?.(m);
        } catch (err) {
          console.warn('Sync message ignored', err);
        }
      };
      socket.onclose = (e) => {
        ready = false;
        setPresence([]);
        if (dead || paused) return;
        if (e.code === 1008) {
          setStatus('denied');
          callback.current?.({ type: 'error', error: 'Board access denied' });
          return;
        }
        setStatus('offline');
        retry = setTimeout(connect, Math.min(6000, 400 * 2 ** attempt++));
      };
      socket.onerror = () => {};
    }
    const key = 'mirro:' + boardId + ':' + token.slice(0, 16);
    try {
      persistence = new IndexeddbPersistence(key, doc);
      persistence.whenSynced
        .then(() => {
          refresh();
          connect();
        })
        .catch(connect);
    } catch {
      connect();
    }
    const offline = () => {
      setStatus('offline');
      socket?.close();
    };
    const online = () => {
      clearTimeout(retry);
      if (!socket || socket.readyState === WebSocket.CLOSED) connect();
    };
    window.addEventListener('offline', offline);
    window.addEventListener('online', online);
    let lastCursor = 0;
    live.current = {
      doc,
      map,
      undo,
      edit(fn) {
        if (!canEdit()) return;
        doc.transact(() => fn(map), LOCAL);
      },
      stopCapture: () => undo.stopCapturing(),
      cursor(x, y, selected = []) {
        const now = performance.now();
        if (now - lastCursor > 45 && ready) {
          lastCursor = now;
          send({ type: 'cursor', x, y, selected });
        }
      },
      toggleOffline() {
        paused = !paused;
        if (paused) {
          clearTimeout(retry);
          socket?.close();
          setStatus('offline');
        } else connect();
        return paused;
      },
      canEdit,
    };
    return () => {
      dead = true;
      clearTimeout(retry);
      cancelAnimationFrame(frame);
      socket?.close();
      window.removeEventListener('offline', offline);
      window.removeEventListener('online', online);
      persistence?.destroy();
      undo.destroy();
      doc.destroy();
      live.current = null;
    };
  }, [boardId, token]);
  return { objects, presence, status, role, self, undoState, live };
}
