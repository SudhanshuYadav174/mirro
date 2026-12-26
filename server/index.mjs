import express from 'express';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { WebSocketServer } from 'ws';
import * as Y from 'yjs';
import { layoutGraph } from './graph-layout.mjs';
import { makeStore, id, secret } from './store.mjs';
import { openDurable } from './durable.mjs';
import { createEmailAuth } from './email-auth.mjs';
import {
  createRooms,
  readObjects,
  setObject,
  sanitize,
  TYPES,
  EDITORS,
  COMMENTERS,
  COLORS,
} from './crdt.mjs';

const safe = (s, max = 180) => (typeof s === 'string' ? s.trim().slice(0, max) : '');
const fail = (res, status, message) => res.status(status).json({ error: message });
const ROLES = new Set(['owner', 'editor', 'commenter', 'viewer']);
const colorFor = (i) => ['#6650de', '#e16c62', '#179a81', '#d78c20', '#2c82d4', '#a444bc'][i % 6];

export function createMirro({
  dataDir,
  evalEnabled = process.env.EVAL_ENABLED === 'true' || process.env.ENABLE_EVAL === 'true',
  compactAfter = 150,
  durable = null,
  emailAuth = null,
} = {}) {
  const store = makeStore(dataDir, durable);
  durable?.restore(store);
  const rooms = createRooms(store, { compactAfter });
  const app = express();
  const server = createServer(app);
  const wss = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 * 1024 });
  app.disable('x-powered-by');
  app.use(express.json({ limit: '2mb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
    next();
  });
  // Persist all mutations before emitting an API response. Read calls wait
  // for any in-flight writes as well; the hot board read stays local.
  if (durable)
    app.use('/api', (req, res, next) => {
      if (!durable.healthy()) return fail(res, 503, 'Server restarting. Please retry.');
      const json = res.json.bind(res);
      res.json = (body) => {
        durable
          .flush()
          .then(() => json(body))
          .catch(() => {
            if (!res.headersSent)
              res.status(503) && json({ error: 'Durable storage unavailable; retry shortly.' });
          });
        return res;
      };
      next();
    });
  const auth = (req, res, next) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1];
    const user = store.authenticate(token);
    if (!user) return fail(res, 401, 'Sign in to continue');
    req.user = user;
    next();
  };
  const access =
    (allowed = null) =>
    (req, res, next) => {
      const b = store.get('SELECT * FROM boards WHERE id=?', req.params.boardId);
      if (!b) return fail(res, 404, 'Board not found');
      const role = store.role(req.user.id, b.id);
      if (!role || (allowed && !allowed.has(role)))
        return fail(res, 403, 'Your role does not permit this action');
      req.board = b;
      req.role = role;
      req.room = rooms.open(b.id);
      next();
    };
  const owner = new Set(['owner']);
  const makeBoard = (uid, wid, name) => {
    const b = store.board(uid, wid, name);
    rooms.checkpoint(rooms.open(b.id), 'Board created', 'Mirro');
    return b;
  };
  function session(user) {
    return { user, token: store.token(user.id) };
  }
  const demoSeed = (room) => {
    const entries = [
      {
        type: 'frame',
        x: 40,
        y: 45,
        w: 900,
        h: 390,
        text: 'Product discovery · brainstorm',
        color: '#ffffff',
      },
      {
        type: 'text',
        x: 65,
        y: 103,
        w: 370,
        h: 48,
        text: 'What is working well?',
        fontSize: 23,
        color: '#ffffff',
      },
      {
        type: 'sticky',
        x: 70,
        y: 160,
        w: 175,
        h: 145,
        text: 'Our onboarding flow feels simple and friendly.',
        color: '#fff0a6',
      },
      {
        type: 'sticky',
        x: 265,
        y: 160,
        w: 175,
        h: 145,
        text: 'Fast search makes it easier to find what matters.',
        color: '#c5e9d7',
      },
      {
        type: 'sticky',
        x: 460,
        y: 160,
        w: 175,
        h: 145,
        text: 'The team communicates clearly during reviews.',
        color: '#cbdcff',
      },
      {
        type: 'sticky',
        x: 655,
        y: 160,
        w: 175,
        h: 145,
        text: 'Improve mobile accessibility and navigation.',
        color: '#ffcad6',
      },
      {
        type: 'text',
        x: 70,
        y: 328,
        w: 700,
        h: 55,
        text: 'Next: select sticky notes and let Mirro AI find themes.',
        fontSize: 17,
        color: '#ffffff',
      },
      { type: 'frame', x: 40, y: 485, w: 900, h: 335, text: 'Ideas to explore', color: '#ffffff' },
      { type: 'rect', x: 100, y: 580, w: 190, h: 90, text: 'Users', color: '#e4d7fc' },
      { type: 'rect', x: 385, y: 580, w: 190, h: 90, text: 'New experience', color: '#cbdcff' },
      { type: 'ellipse', x: 680, y: 580, w: 190, h: 90, text: 'Feedback', color: '#c5e9d7' },
    ];
    room.doc.transact(
      () => {
        const ids = entries.map((o) => setObject(room.objects, id(), o));
        setObject(room.objects, id(), {
          type: 'connector',
          from: ids[8],
          to: ids[9],
          x: 290,
          y: 625,
          x2: 385,
          y2: 625,
        });
        setObject(room.objects, id(), {
          type: 'connector',
          from: ids[9],
          to: ids[10],
          x: 575,
          y: 625,
          x2: 680,
          y2: 625,
        });
      },
      { kind: 'seed' },
    );
    rooms.checkpoint(room, 'Starter canvas', 'Mirro');
  };
  app.get('/api/health', (_, res) =>
    res.json({
      ok: true,
      crdt: 'yjs',
      persistence: durable ? 'sqlite+postgres-journal' : 'sqlite',
      worker: 'async',
      emailVerification: Boolean(emailAuth),
    }),
  );
  const authError = (res, e) =>
    fail(res, Number(e.status) || 503, e.message || 'Authentication unavailable');
  const verifiedSession = (res, result, email, status = 200) => {
    const u = result?.user;
    if (!u || u.emailVerified !== true || safe(u.email, 160).toLowerCase() !== email)
      return res.status(202).json({ verification_required: true, email });
    // A previously local account is linked only after the provider proves email ownership.
    let local = store.get('SELECT id,name,email FROM users WHERE email=?', email);
    if (!local) {
      local = store.transaction(() => {
        const created = store.user(safe(u.name, 80) || 'Mirro member', email);
        store.workspace(created.id, 'My workspace');
        return created;
      });
    }
    res.status(status).json(session(local));
  };
  app.post('/api/auth/register', async (req, res) => {
    const name = safe(req.body.name, 80),
      email = safe(req.body.email, 160).toLowerCase(),
      password = req.body.password;
    if (
      !name ||
      !/^\S+@\S+\.\S+$/.test(email) ||
      typeof password !== 'string' ||
      password.length < 8 ||
      password.length > 200
    )
      return fail(res, 400, 'Provide a name, valid email and password of at least 8 characters');
    if (emailAuth) {
      try {
        await emailAuth.register(name, email, password);
        return res.status(202).json({ verification_required: true, email });
      } catch (e) {
        return authError(res, e);
      }
    }
    if (store.get('SELECT id FROM users WHERE email=?', email))
      return fail(res, 409, 'Email already registered');
    const u = store.user(name, email, password);
    store.workspace(u.id, 'My workspace');
    res.status(201).json(session(u));
  });
  app.post('/api/auth/login', async (req, res) => {
    const email = safe(req.body.email, 160).toLowerCase(),
      password = req.body.password;
    if (typeof password !== 'string' || password.length > 200)
      return fail(res, 400, 'Invalid credentials');
    if (emailAuth) {
      try {
        return verifiedSession(res, await emailAuth.login(email, password), email);
      } catch (e) {
        if (e.code === 'EMAIL_NOT_VERIFIED')
          return res.status(202).json({ verification_required: true, email });
        return authError(res, e);
      }
    }
    const u = store.login(email, password);
    return u ? res.json(session(u)) : fail(res, 401, 'Invalid email or password');
  });
  app.post('/api/auth/verify', async (req, res) => {
    if (!emailAuth) return fail(res, 404, 'Email verification not configured');
    const email = safe(req.body.email, 160).toLowerCase(),
      otp = safe(req.body.otp, 12);
    const password = req.body.password;
    if (
      !/^\S+@\S+\.\S+$/.test(email) ||
      !/^\d{6}$/.test(otp) ||
      typeof password !== 'string' ||
      password.length > 200
    )
      return fail(res, 400, 'Enter the six-digit code and your password');
    try {
      await emailAuth.verify(email, otp);
      return verifiedSession(res, await emailAuth.login(email, password), email);
    } catch (e) {
      return authError(res, e);
    }
  });
  app.post('/api/auth/resend', async (req, res) => {
    if (!emailAuth) return fail(res, 404, 'Email verification not configured');
    const email = safe(req.body.email, 160).toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(email)) return fail(res, 400, 'Enter a valid email');
    try {
      await emailAuth.resend(email);
      return res.json({ ok: true });
    } catch (e) {
      return authError(res, e);
    }
  });
  app.get('/api/me', auth, (req, res) => res.json({ user: req.user }));
  app.post('/api/demo', (req, res) => {
    const u = store.user(safe(req.body.name, 80) || 'Guest designer');
    const w = store.workspace(u.id, 'My workspace');
    const b = makeBoard(u.id, w.id, 'Product discovery');
    demoSeed(rooms.open(b.id));
    res.status(201).json({ ...session(u), board_id: b.id });
  });
  app.post('/api/eval/session', (req, res) => {
    if (!evalEnabled) return fail(res, 404, 'Not found');
    const users = ['Owner', 'Editor', 'Commenter', 'Viewer'].map((n) => store.user('Eval ' + n));
    const w = store.workspace(users[0].id, 'Evaluation workspace');
    const b = makeBoard(users[0].id, w.id, 'Evaluation board');
    for (let i = 1; i < 4; i++)
      store.join(users[i].id, b.id, ['owner', 'editor', 'commenter', 'viewer'][i]);
    res.status(201).json({
      board_id: b.id,
      owner_token: store.token(users[0].id),
      editor_token: store.token(users[1].id),
      commenter_token: store.token(users[2].id),
      viewer_token: store.token(users[3].id),
    });
  });
  app.get('/api/workspaces', auth, (req, res) => {
    const workspaces = store.all(
      'SELECT w.id,w.name,m.role FROM workspaces w JOIN workspace_members m ON m.workspace_id=w.id WHERE m.user_id=? ORDER BY w.created',
      req.user.id,
    );
    const boards = store.all(
      'SELECT b.id,b.name,b.workspace_id,b.updated,m.role FROM boards b JOIN board_members m ON m.board_id=b.id WHERE m.user_id=? ORDER BY b.updated DESC',
      req.user.id,
    );
    res.json({ workspaces, boards });
  });
  app.post('/api/workspaces', auth, (req, res) => {
    const name = safe(req.body.name);
    if (!name) return fail(res, 400, 'Workspace name required');
    res.status(201).json(store.workspace(req.user.id, name));
  });
  app.post('/api/workspaces/:wid/boards', auth, (req, res) => {
    const r = store.get(
      'SELECT role FROM workspace_members WHERE workspace_id=? AND user_id=?',
      req.params.wid,
      req.user.id,
    )?.role;
    if (!EDITORS.has(r)) return fail(res, 403, 'Workspace access denied');
    const b = makeBoard(req.user.id, req.params.wid, safe(req.body.name) || 'Untitled board');
    if (req.body.template === 'retro' || req.body.template === 'journey') {
      const room = rooms.open(b.id);
      const labels =
        req.body.template === 'retro'
          ? ['What went well', 'What could improve', 'Action items']
          : ['Discover', 'Consider', 'Decide'];
      room.doc.transact(
        () =>
          labels.forEach((label, i) => {
            setObject(room.objects, id(), {
              type: 'frame',
              x: i * 350 + 40,
              y: 60,
              w: 320,
              h: 440,
              text: label,
            });
            setObject(room.objects, id(), {
              type: 'sticky',
              x: i * 350 + 75,
              y: 140,
              w: 200,
              h: 150,
              text: 'Add your ideas',
              color: COLORS[i],
            });
          }),
        { kind: 'template' },
      );
    }
    res.status(201).json(b);
  });
  app.get('/api/boards/:boardId', auth, access(), (req, res) =>
    res.json({
      id: req.board.id,
      name: req.board.name,
      workspace_id: req.board.workspace_id,
      role: req.role,
      user: req.user,
      members: store.all(
        'SELECT u.id,u.name,u.email,m.role FROM board_members m JOIN users u ON u.id=m.user_id WHERE board_id=? ORDER BY m.role',
        req.board.id,
      ),
    }),
  );
  app.patch('/api/boards/:boardId', auth, access(EDITORS), (req, res) => {
    const name = safe(req.body.name);
    if (!name) return fail(res, 400, 'Name required');
    store.run('UPDATE boards SET name=?,updated=? WHERE id=?', name, Date.now(), req.board.id);
    rooms.broadcast(req.room, { type: 'board', name });
    res.json({ name });
  });
  app.post('/api/boards/:boardId/share', auth, access(owner), (req, res) => {
    const role = req.body.role;
    if (!ROLES.has(role) || role === 'owner')
      return fail(res, 400, 'Choose editor, commenter, or viewer');
    const code = secret();
    store.run('INSERT INTO share_links VALUES(?,?,?,?)', code, req.board.id, role, Date.now());
    res.status(201).json({ code, role, path: '/join/' + code });
  });
  app.post('/api/join/:code', (req, res) => {
    const link = store.get('SELECT * FROM share_links WHERE code=?', req.params.code);
    if (!link) return fail(res, 404, 'Share link is invalid');
    let u = store.authenticate(req.headers.authorization?.match(/^Bearer (.+)$/i)?.[1]);
    if (!u) u = store.user(safe(req.body.name, 80) || 'Guest collaborator');
    store.join(u.id, link.board_id, link.role);
    res.json({ ...session(u), board_id: link.board_id, role: store.role(u.id, link.board_id) });
  });
  app.patch('/api/boards/:boardId/members/:uid', auth, access(owner), (req, res) => {
    const role = req.body.role;
    const current = store.role(req.params.uid, req.board.id);
    if (!current || current === 'owner' || !ROLES.has(role) || role === 'owner')
      return fail(res, 400, 'Invalid role change');
    store.run(
      'UPDATE board_members SET role=? WHERE board_id=? AND user_id=?',
      role,
      req.board.id,
      req.params.uid,
    );
    for (const ws of req.room.clients)
      if (ws.user.id === req.params.uid) {
        ws.role = role;
        rooms.send(ws, { type: 'role', role });
      }
    res.json({ role });
  });
  app.get('/api/boards/:boardId/objects', auth, access(), (req, res) =>
    res.json({ objects: readObjects(req.room.doc) }),
  );
  app.post('/api/boards/:boardId/objects', auth, access(EDITORS), (req, res) => {
    if (!TYPES.has(req.body.type)) return fail(res, 400, 'Invalid object type');
    const oid = id();
    req.room.doc.transact(() => setObject(req.room.objects, oid, req.body), { kind: 'api' });
    res.status(201).json({ id: oid });
  });
  app.patch('/api/boards/:boardId/objects/:oid', auth, access(EDITORS), (req, res) => {
    if (!req.room.objects.has(req.params.oid)) return fail(res, 404, 'Object not found');
    if (Object.hasOwn(req.body, 'type') && !TYPES.has(req.body.type))
      return fail(res, 400, 'Invalid type');
    req.room.doc.transact(() => setObject(req.room.objects, req.params.oid, req.body, true), {
      kind: 'api',
    });
    res.json({ id: req.params.oid });
  });
  app.delete('/api/boards/:boardId/objects/:oid', auth, access(EDITORS), (req, res) => {
    req.room.doc.transact(() => req.room.objects.delete(req.params.oid), { kind: 'api' });
    res.json({ ok: true });
  });
  app.get('/api/boards/:boardId/history', auth, access(), (req, res) =>
    res.json({
      versions: store.all(
        'SELECT id,label,created,author FROM versions WHERE board_id=? ORDER BY created DESC LIMIT 100',
        req.board.id,
      ),
    }),
  );
  app.post('/api/boards/:boardId/history', auth, access(EDITORS), (req, res) =>
    res.status(201).json({
      id: rooms.checkpoint(req.room, safe(req.body.label) || 'Manual checkpoint', req.user.name),
    }),
  );
  app.post('/api/boards/:boardId/history/:vid/restore', auth, access(EDITORS), (req, res) => {
    const version = store.get(
      'SELECT * FROM versions WHERE id=? AND board_id=?',
      req.params.vid,
      req.board.id,
    );
    if (!version) return fail(res, 404, 'Version not found');
    rooms.restore(req.room, version, req.user.name);
    res.json({ ok: true });
  });
  app.get('/api/boards/:boardId/comments', auth, access(), (req, res) =>
    res.json({
      comments: store.all('SELECT * FROM comments WHERE board_id=? ORDER BY created', req.board.id),
    }),
  );
  function comment(room, user, objectId, text, parent = null) {
    const cid = id(),
      author = user?.name || 'Mirro AI';
    store.run(
      'INSERT INTO comments VALUES(?,?,?,?,?,?,?,?,?)',
      cid,
      room.id,
      objectId,
      user?.id || null,
      author,
      text,
      parent,
      0,
      Date.now(),
    );
    const members = store.all(
      'SELECT u.id,u.name,u.email FROM board_members m JOIN users u ON u.id=m.user_id WHERE m.board_id=?',
      room.id,
    );
    const mentioned = new Set();
    for (const m of members) {
      if (m.id === user?.id) continue;
      const first = m.name.split(' ')[0];
      const uniqueFirst =
        members.filter((u) => u.name.split(' ')[0].toLowerCase() === first.toLowerCase()).length ===
        1;
      const names = [m.name, uniqueFirst ? first : null, m.email].filter(Boolean);
      const lower = text.toLowerCase();
      const matches = names.some((n) => {
        const mention = '@' + n.toLowerCase();
        const i = lower.indexOf(mention);
        return (
          i >= 0 &&
          (i + mention.length === lower.length || /[\s,.!?;:)\]]/.test(lower[i + mention.length]))
        );
      });
      if (matches) mentioned.add(m.id);
    }
    if (parent) {
      const p = store.get('SELECT user_id FROM comments WHERE id=?', parent);
      if (p?.user_id && p.user_id !== user?.id) mentioned.add(p.user_id);
    }
    for (const uid of mentioned) {
      store.run(
        'INSERT INTO notifications VALUES(?,?,?,?,?,?,?)',
        id(),
        uid,
        room.id,
        cid,
        author + ' mentioned or replied to you',
        0,
        Date.now(),
      );
      for (const ws of room.clients)
        if (ws.user.id === uid) rooms.send(ws, { type: 'notification' });
    }
    rooms.broadcast(room, { type: 'comments' });
    return cid;
  }
  app.post('/api/boards/:boardId/comments', auth, access(COMMENTERS), (req, res) => {
    const oid = safe(req.body.object_id, 100),
      text = safe(req.body.text, 3000),
      parent = safe(req.body.parent_id, 100) || null;
    if (!req.room.objects.has(oid) || !text)
      return fail(res, 400, 'Select an object and enter a comment');
    if (
      parent &&
      !store.get(
        'SELECT id FROM comments WHERE id=? AND board_id=? AND object_id=? AND parent_id IS NULL',
        parent,
        req.board.id,
        oid,
      )
    )
      return fail(res, 400, 'Invalid thread');
    res.status(201).json({ id: comment(req.room, req.user, oid, text, parent) });
  });
  app.patch('/api/boards/:boardId/comments/:cid', auth, access(COMMENTERS), (req, res) => {
    const c = store.get(
      'SELECT * FROM comments WHERE id=? AND board_id=?',
      req.params.cid,
      req.board.id,
    );
    if (!c) return fail(res, 404, 'Comment not found');
    if (c.user_id !== req.user.id && !EDITORS.has(req.role))
      return fail(res, 403, 'Cannot resolve this thread');
    store.run('UPDATE comments SET resolved=? WHERE id=?', req.body.resolved ? 1 : 0, c.id);
    rooms.broadcast(req.room, { type: 'comments' });
    res.json({ ok: true });
  });
  app.get('/api/notifications', auth, (req, res) =>
    res.json({
      notifications: store.all(
        'SELECT * FROM notifications WHERE user_id=? ORDER BY created DESC LIMIT 100',
        req.user.id,
      ),
    }),
  );
  app.patch('/api/notifications/:id', auth, (req, res) => {
    store.run(
      'UPDATE notifications SET read=1 WHERE id=? AND user_id=?',
      req.params.id,
      req.user.id,
    );
    res.json({ ok: true });
  });
  // An independent worker thread consumes the durable job queue. The API never waits for inference.
  let worker,
    active = null,
    stopping = false;
  const announce = (job) =>
    rooms.broadcast(rooms.open(job.board_id), {
      type: 'job',
      id: job.id,
      state: job.state,
      progress: job.progress,
      kind: job.kind,
      error: job.error,
      result: job.result ? JSON.parse(job.result) : undefined,
    });
  function applyAI(job, result) {
    const room = rooms.open(job.board_id),
      input = JSON.parse(job.input),
      objects = readObjects(room.doc);
    const right = objects.reduce((m, o) => Math.max(m, o.x + o.w), 0) + 100;
    const top = objects.length ? Math.min(...objects.map((o) => o.y)) : 50;
    const created = [];
    if (job.kind === 'critique') {
      for (const c of (result.comments || []).slice(0, 12))
        if (room.objects.has(c.id) && safe(c.text, 1000))
          comment(room, null, c.id, safe(c.text, 1000));
      return created;
    }
    rooms.checkpoint(room, 'Before AI ' + job.kind, 'Mirro');
    room.doc.transact(
      () => {
        const add = (o) => {
          const oid = id();
          setObject(room.objects, oid, o);
          created.push(oid);
          return oid;
        };
        if (job.kind === 'cluster') {
          const used = new Set();
          let x = right;
          for (const [i, g] of (result.groups || []).entries()) {
            const selected = (g.ids || []).filter(
              (oid) =>
                input.objects.some((o) => o.id === oid) && room.objects.has(oid) && !used.has(oid),
            );
            if (!selected.length) continue;
            const rows = Math.ceil(selected.length / 2);
            add({
              type: 'frame',
              x,
              y: top,
              w: 435,
              h: rows * 170 + 95,
              text: safe(g.label, 80) || 'Theme',
              color: COLORS[i % COLORS.length],
            });
            selected.forEach((oid, j) => {
              used.add(oid);
              setObject(
                room.objects,
                oid,
                {
                  x: x + 20 + (j % 2) * 200,
                  y: top + 70 + Math.floor(j / 2) * 170,
                  w: 180,
                  h: 145,
                },
                true,
              );
            });
            x += 475;
          }
        }
        if (job.kind === 'diagram') {
          const nodes = (result.nodes || [])
            .map((n) => safe(typeof n === 'string' ? n : n?.label, 90))
            .filter(Boolean)
            .slice(0, 20);
          const { positions, edges } = layoutGraph(
            nodes,
            Array.isArray(result.edges) ? result.edges.slice(0, 40) : [],
            right,
            top,
          );
          const graph = nodes.map((label, i) => {
            const { x, y } = positions[i];
            return {
              id: add({
                type: 'rect',
                x,
                y,
                w: 210,
                h: 90,
                text: label,
                color: COLORS[(i + 2) % COLORS.length],
              }),
              x,
              y,
            };
          });
          for (const edge of edges) {
            const [a, b] = edge;
            if (graph[a] && graph[b] && a !== b)
              add({
                type: 'connector',
                from: graph[a].id,
                to: graph[b].id,
                x: graph[a].x + 210,
                y: graph[a].y + 45,
                x2: graph[b].x,
                y2: graph[b].y + 45,
                color: '#73768d',
              });
          }
        }
        if (job.kind === 'summary') {
          const themes = (result.themes || []).map((x) => safe(x, 120)).filter(Boolean);
          const actions = (result.actions || []).map((x) => safe(x, 180)).filter(Boolean);
          const content = [
            safe(result.overview, 700),
            '',
            'Themes',
            ...themes.map((x) => '• ' + x),
            '',
            'Action items',
            ...actions.map((x) => '□ ' + x),
          ].join('\n');
          add({
            type: 'frame',
            x: right,
            y: top,
            w: 520,
            h: Math.max(345, 160 + (themes.length + actions.length) * 31),
            text: 'AI board summary',
            color: '#e4d7fc',
          });
          add({
            type: 'text',
            x: right + 22,
            y: top + 58,
            w: 476,
            h: Math.max(260, 100 + (themes.length + actions.length) * 31),
            text: content,
            color: '#ffffff',
            fontSize: 16,
          });
        }
      },
      { kind: 'ai' },
    );
    rooms.checkpoint(room, 'AI ' + job.kind, 'Mirro');
    return created;
  }
  function pump() {
    if (stopping || active || !worker) return;
    const j = store.get("SELECT * FROM jobs WHERE state='queued' ORDER BY created LIMIT 1");
    if (!j) return;
    active = j.id;
    store.run("UPDATE jobs SET state='running',progress=10,updated=? WHERE id=?", Date.now(), j.id);
    announce(store.get('SELECT * FROM jobs WHERE id=?', j.id));
    worker.postMessage({ id: j.id, kind: j.kind, input: JSON.parse(j.input) });
  }
  function spawnWorker() {
    worker = new Worker(new URL('./ai-worker.mjs', import.meta.url));
    worker.on('message', (m) => {
      if (m.id !== active) return;
      const j = store.get('SELECT * FROM jobs WHERE id=?', m.id);
      let error = m.error;
      if (m.result && !error) {
        try {
          const ids = applyAI(j, m.result);
          store.run(
            "UPDATE jobs SET state='done',progress=100,result=?,updated=? WHERE id=?",
            JSON.stringify({ ...m.result, created_ids: ids }),
            Date.now(),
            j.id,
          );
        } catch (e) {
          error = e.message;
        }
      }
      if (error)
        store.run(
          "UPDATE jobs SET state='failed',error=?,updated=? WHERE id=?",
          safe(error, 300),
          Date.now(),
          j.id,
        );
      else if (!m.result)
        store.run('UPDATE jobs SET progress=?,updated=? WHERE id=?', m.progress, Date.now(), j.id);
      announce(store.get('SELECT * FROM jobs WHERE id=?', j.id));
      if (m.result || error) {
        active = null;
        pump();
      }
    });
    worker.on('error', () => {});
    worker.on('exit', () => {
      if (stopping) return;
      if (active) {
        store.run(
          "UPDATE jobs SET state='failed',error='Worker restarted',updated=? WHERE id=?",
          Date.now(),
          active,
        );
        announce(store.get('SELECT * FROM jobs WHERE id=?', active));
        active = null;
      }
      spawnWorker();
      pump();
    });
  }
  store.run("UPDATE jobs SET state='queued',progress=0 WHERE state='running'");
  spawnWorker();
  pump();
  app.post('/api/boards/:boardId/ai', auth, access(EDITORS), (req, res) => {
    const kind = req.body.kind;
    if (!['cluster', 'diagram', 'summary', 'critique'].includes(kind))
      return fail(res, 400, 'Invalid AI task');
    const prompt = safe(req.body.prompt, 1000);
    if (kind === 'diagram' && !prompt) return fail(res, 400, 'Describe a diagram');
    let objects = readObjects(req.room.doc);
    if (kind === 'cluster') {
      const selected = Array.isArray(req.body.ids) ? new Set(req.body.ids) : null;
      objects = objects.filter((o) => o.type === 'sticky' && (!selected || selected.has(o.id)));
      if (!objects.length) return fail(res, 400, 'Select sticky notes to cluster');
    }
    if (
      store.get(
        "SELECT COUNT(*) count FROM jobs WHERE board_id=? AND state IN ('queued','running')",
        req.board.id,
      ).count >= 4
    )
      return fail(res, 429, 'Wait for pending AI tasks');
    const jid = id();
    store.run(
      'INSERT INTO jobs VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      jid,
      req.board.id,
      req.user.id,
      kind,
      JSON.stringify({ prompt, objects: objects.slice(0, 300) }),
      'queued',
      0,
      null,
      null,
      Date.now(),
      Date.now(),
    );
    res.status(202).json({ id: jid, state: 'queued', progress: 0, kind });
    pump();
  });
  app.get('/api/boards/:boardId/ai', auth, access(), (req, res) =>
    res.json({
      jobs: store
        .all(
          'SELECT id,kind,state,progress,result,error,created FROM jobs WHERE board_id=? ORDER BY created DESC LIMIT 20',
          req.board.id,
        )
        .map((j) => ({ ...j, result: j.result ? JSON.parse(j.result) : null })),
    }),
  );
  app.get('/api/boards/:boardId/ai/:jid', auth, access(), (req, res) => {
    const j = store.get(
      'SELECT id,kind,state,progress,result,error FROM jobs WHERE id=? AND board_id=?',
      req.params.jid,
      req.board.id,
    );
    j
      ? res.json({ ...j, result: j.result ? JSON.parse(j.result) : null })
      : fail(res, 404, 'Job not found');
  });
  // The socket transport exchanges state vectors and binary Yjs updates. Auth and role checks happen on every edit.
  function presence(room) {
    rooms.broadcast(room, {
      type: 'presence',
      users: [...room.clients].map((ws) => ({
        client_id: ws.clientId,
        id: ws.user.id,
        name: ws.user.name,
        role: ws.role,
        color: ws.color,
        ...ws.cursor,
      })),
    });
  }
  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url, 'http://localhost').pathname !== '/sync') {
      socket.destroy();
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });
  wss.on('connection', (ws) => {
    let room;
    const deadline = setTimeout(() => ws.close(1008, 'Authentication required'), 5000);
    ws.on('error', () => {});
    ws.on('message', (raw) => {
      try {
        const m = JSON.parse(raw.toString());
        if (!room) {
          if (m.type !== 'auth') return ws.close(1008, 'Authentication required');
          const user = store.authenticate(m.token);
          const role = user && store.role(user.id, m.board_id);
          if (!role) return ws.close(1008, 'Access denied');
          clearTimeout(deadline);
          room = rooms.open(m.board_id);
          ws.user = user;
          ws.role = role;
          ws.clientId = id();
          ws.color = colorFor(room.clients.size);
          ws.cursor = {};
          room.clients.add(ws);
          rooms.send(ws, {
            type: 'hello',
            client_id: ws.clientId,
            role,
            update: Buffer.from(Y.encodeStateAsUpdate(room.doc)).toString('base64'),
            vector: Buffer.from(Y.encodeStateVector(room.doc)).toString('base64'),
          });
          presence(room);
          return;
        }
        if (m.type === 'update') {
          const role = store.role(ws.user.id, room.id);
          if (!EDITORS.has(role))
            return rooms.send(ws, { type: 'error', error: 'Your role cannot edit the canvas' });
          if (typeof m.update !== 'string' || m.update.length > 12 * 1024 * 1024) return;
          const update = Buffer.from(m.update, 'base64');
          Y.applyUpdate(room.doc, new Uint8Array(update), { kind: 'edit', socket: ws });
          rooms.send(ws, {
            type: 'ack',
            vector: Buffer.from(Y.encodeStateVector(room.doc)).toString('base64'),
          });
        } else if (m.type === 'cursor') {
          ws.cursor = {
            x: Number.isFinite(m.x) ? m.x : 0,
            y: Number.isFinite(m.y) ? m.y : 0,
            selected: Array.isArray(m.selected) ? m.selected.slice(0, 100) : [],
          };
          presence(room);
        } else if (m.type === 'ping') rooms.send(ws, { type: 'pong' });
      } catch (e) {
        rooms.send(ws, { type: 'error', error: 'Invalid sync message' });
      }
    });
    ws.on('close', () => {
      clearTimeout(deadline);
      if (room) {
        room.clients.delete(ws);
        presence(room);
      }
    });
  });
  const ping = setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.alive === false) {
        ws.terminate();
        continue;
      }
      ws.alive = false;
      ws.ping();
    }
    rooms.sweep();
  }, 30000);
  wss.on('connection', (ws) => {
    ws.alive = true;
    ws.on('pong', () => (ws.alive = true));
  });
  app.use('/api', (req, res) => fail(res, 404, 'Not found'));
  const dist = resolve('dist');
  if (existsSync(dist)) {
    app.use(express.static(dist));
    app.get(/.*/, (_, res) => res.sendFile(resolve(dist, 'index.html')));
  }
  app.use((error, req, res, next) => {
    console.error(error.message);
    if (!res.headersSent)
      fail(
        res,
        error.status || 500,
        error.status === 400 ? 'Invalid request' : 'Something went wrong',
      );
  });
  async function close() {
    stopping = true;
    clearInterval(ping);
    for (const ws of wss.clients) ws.terminate();
    await worker.terminate();
    for (const room of rooms.rooms.values()) rooms.compact(room);
    await new Promise((r) => server.close(r));
    try {
      await durable?.close();
    } finally {
      store.db.close();
    }
  }
  return { app, server, store, rooms, close };
}
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const dataDir = process.env.DATA_DIR || 'data';
  const durable = process.env.DATABASE_URL
    ? await openDurable({ databaseUrl: process.env.DATABASE_URL, dataDir })
    : null;
  const emailAuth = process.env.NEON_AUTH_BASE_URL
    ? createEmailAuth({
        baseUrl: process.env.NEON_AUTH_BASE_URL,
        origin: process.env.MIRRO_ORIGIN || 'http://localhost:3000',
      })
    : null;
  const service = createMirro({ dataDir, durable, emailAuth });
  if (durable) {
    // Initial checkpoint guarantees the baseline exists outside Render storage.
    await durable.checkpoint(true);
    durable.start();
  }
  const port = Number(process.env.PORT) || 3000;
  service.server.listen(port, '0.0.0.0', () => console.log('Mirro listening on ' + port));
  for (const sig of ['SIGINT', 'SIGTERM'])
    process.on(sig, () =>
      service
        .close()
        .then(() => process.exit(0))
        .catch(() => process.exit(1)),
    );
}
