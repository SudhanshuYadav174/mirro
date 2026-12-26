import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import { createMirro } from '../server/index.mjs';
import { setObject, readObjects } from '../server/crdt.mjs';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64'));
const b64 = (b) => Buffer.from(b).toString('base64');
async function boot(dir, evalEnabled = true) {
  const service = createMirro({ dataDir: dir, evalEnabled, compactAfter: 30 });
  service.server.listen(0, '127.0.0.1');
  await once(service.server, 'listening');
  const base = 'http://127.0.0.1:' + service.server.address().port;
  return {
    service,
    base,
    async api(path, token, method = 'GET', body) {
      const res = await fetch(base + '/api' + path, {
        method,
        headers: {
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
          ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    },
  };
}
async function client(base, bid, token, existing) {
  const doc = existing || new Y.Doc(),
    ws = new WebSocket(base.replace('http', 'ws') + '/sync');
  let resolveHello;
  let messages = [];
  const hello = new Promise((r) => (resolveHello = r));
  await once(ws, 'open');
  ws.on('message', (raw) => {
    const m = JSON.parse(raw);
    messages.push(m);
    if (m.type === 'hello') {
      Y.applyUpdate(doc, bytes(m.update), 'remote');
      if (['editor', 'owner'].includes(m.role))
        ws.send(
          JSON.stringify({
            type: 'update',
            update: b64(Y.encodeStateAsUpdate(doc, bytes(m.vector))),
          }),
        );
      resolveHello(m);
    }
    if (m.type === 'update') Y.applyUpdate(doc, bytes(m.update), 'remote');
  });
  ws.send(JSON.stringify({ type: 'auth', board_id: bid, token }));
  await hello;
  function edit(fn) {
    let update;
    const capture = (u, origin) => {
      if (origin === 'local') update = u;
    };
    doc.on('update', capture);
    doc.transact(() => fn(doc.getMap('objects')), 'local');
    doc.off('update', capture);
    if (ws.readyState === WebSocket.OPEN && update)
      ws.send(JSON.stringify({ type: 'update', update: b64(update) }));
  }
  return { doc, ws, edit, messages, close: () => ws.close() };
}
async function until(fn, timeout = 5000) {
  const start = Date.now();
  while (!fn()) {
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for condition');
    await sleep(20);
  }
}
test('Mirro: strict permissions, CRDT API + 10 sockets, offline merge, history, AI, comments, 2,000 objects and durable restart', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirro-test-'));
  let app = await boot(dir);
  const clients = [];
  try {
    const s = await app.api('/eval/session', null, 'POST', {});
    assert.equal(s.status, 201);
    const {
      board_id: b,
      owner_token: o,
      editor_token: e,
      commenter_token: c,
      viewer_token: v,
    } = s.data;
    const board = '/boards/' + b;
    const objects = board + '/objects';
    assert.equal((await app.api(objects)).status, 401);
    assert.equal((await app.api(objects, v, 'POST', { type: 'sticky' })).status, 403);
    assert.equal((await app.api(objects, c, 'POST', { type: 'sticky' })).status, 403);
    assert.equal((await app.api(objects, v)).status, 200);
    const create = await app.api(objects, o, 'POST', {
      type: 'sticky',
      x: 0,
      y: 0,
      w: 130,
      h: 100,
      text: 'Improve loading speed',
    });
    assert.equal(create.status, 201);
    const oid = create.data.id;
    const owner = await client(app.base, b, o),
      editor = await client(app.base, b, e),
      viewer = await client(app.base, b, v);
    clients.push(owner, editor, viewer);
    for (let i = 0; i < 8; i++) clients.push(await client(app.base, b, e));
    assert.equal(readObjects(viewer.doc).length, 1);
    owner.edit((m) => setObject(m, oid, { x: 350 }, true));
    editor.edit((m) => setObject(m, oid, { text: 'Improve loading speed and caching' }, true));
    await until(
      () =>
        readObjects(viewer.doc)[0]?.x === 350 &&
        readObjects(viewer.doc)[0]?.text.includes('caching'),
    );
    // 10 concurrent independent writes; all browser replicas converge.
    for (let i = 0; i < 10; i++)
      clients
        .filter((x) => x !== viewer)
        [i].edit((m) =>
          setObject(m, 'concurrent-' + i, { type: 'rect', x: i * 30, y: 100, text: 'client ' + i }),
        );
    await until(() => clients.every((cl) => readObjects(cl.doc).length === 11));
    console.log('10 simultaneous editing sockets converged; viewer saw all edits.');
    viewer.edit((m) => setObject(m, 'forbidden', { type: 'sticky', text: 'forbidden' }));
    await sleep(100);
    assert.equal(
      (await app.api(objects, o)).data.objects.some((x) => x.id === 'forbidden'),
      false,
    );
    assert.ok(viewer.messages.some((x) => x.type === 'error'));
    // Offline editor edits its replica then exchanges vectors on reconnect.
    editor.close();
    await once(editor.ws, 'close');
    editor.edit((m) => setObject(m, oid, { y: 777 }, true));
    assert.equal(
      (await app.api(objects + '/' + oid, o, 'PATCH', { text: 'Online edit' })).status,
      200,
    );
    const reconnected = await client(app.base, b, e, editor.doc);
    clients.push(reconnected);
    await until(
      () =>
        readObjects(owner.doc).find((x) => x.id === oid)?.y === 777 &&
        readObjects(owner.doc).find((x) => x.id === oid)?.text === 'Online edit',
    );
    assert.equal((await app.api(objects + '/' + oid, v, 'PATCH', { text: 'Denied' })).status, 403);
    const checkpoint = await app.api(board + '/history', o, 'POST', { label: 'Before change' });
    assert.equal(checkpoint.status, 201);
    await app.api(objects + '/' + oid, e, 'PATCH', { text: 'Changed' });
    await app.api(board + '/history/' + checkpoint.data.id + '/restore', o, 'POST', {});
    await until(() => readObjects(owner.doc).find((x) => x.id === oid)?.text === 'Online edit');
    assert.equal(
      (await app.api(board + '/comments', v, 'POST', { object_id: oid, text: 'No' })).status,
      403,
    );
    assert.equal(
      (
        await app.api(board + '/comments', c, 'POST', {
          object_id: oid,
          text: '@Eval Owner please review',
        })
      ).status,
      201,
    );
    assert.equal((await app.api('/notifications', o)).data.notifications.length, 1);
    // Worker creates editable CRDT shapes plus linked connectors, clustering and summary.
    await app.api(objects, o, 'POST', {
      type: 'sticky',
      x: 100,
      y: 100,
      w: 160,
      h: 140,
      text: 'Database latency needs monitoring',
    });
    for (const kind of ['cluster', 'diagram', 'summary', 'critique']) {
      const job = await app.api(board + '/ai', o, 'POST', {
        kind,
        prompt: 'draw the architecture of a URL shortener',
      });
      assert.equal(job.status, 202);
      let state;
      for (let i = 0; i < 150; i++) {
        state = (await app.api(board + '/ai/' + job.data.id, o)).data;
        if (['done', 'failed'].includes(state.state)) break;
        await sleep(30);
      }
      assert.equal(state.state, 'done', JSON.stringify(state));
      if (kind !== 'critique') assert.ok(state.result.created_ids.length > 0);
    }
    assert.ok(readObjects(owner.doc).some((x) => x.type === 'connector'));
    const share = await app.api(board + '/share', o, 'POST', { role: 'viewer' });
    const guest = (await app.api('/join/' + share.data.code, null, 'POST', { name: 'QA Guest' }))
      .data;
    assert.equal(guest.role, 'viewer');
    assert.equal((await app.api(objects, guest.token, 'POST', { type: 'rect' })).status, 403);
    // Populate via exact public evaluation API (same CRDT) and measure cold-load separately.
    for (const cl of clients) cl.close();
    await sleep(150);
    const count = (await app.api(objects, o)).data.objects.length;
    const target = 2000;
    const requests = Array.from({ length: target - count }, (_, i) => i);
    while (requests.length) {
      const chunk = requests.splice(0, 50);
      const out = await Promise.all(
        chunk.map((i) =>
          app.api(objects, i % 2 ? o : e, 'POST', {
            type: 'rect',
            x: (i % 50) * 180,
            y: Math.floor(i / 50) * 115,
            w: 150,
            h: 90,
            text: 'Object ' + i,
          }),
        ),
      );
      assert.ok(out.every((x) => x.status === 201));
    }
    assert.equal((await app.api(objects, o)).data.objects.length, target);
    const snapshots = app.service.store.get('SELECT count(*) n FROM snapshots WHERE board_id=?', b);
    assert.equal(snapshots.n, 1);
    assert.ok(app.service.store.get('SELECT count(*) n FROM updates WHERE board_id=?', b).n < 30);
    await app.service.close();
    app = await boot(dir);
    const start = performance.now();
    const loaded = await app.api(objects, o);
    const ms = performance.now() - start;
    assert.equal(loaded.data.objects.length, 2000);
    assert.ok(ms < 2000, 'cold load ' + ms);
    console.log('Cold 2,000-object API load after restart: ' + Math.round(ms) + ' ms');
    assert.ok(loaded.data.objects.some((x) => x.id === oid && x.text === 'Online edit'));
    assert.equal((await app.api('/health')).data.crdt, 'yjs');
  } finally {
    for (const c of clients)
      try {
        c.close();
      } catch {}
    await app.service.close().catch(() => {});
    rmSync(dir, { recursive: true, force: true });
  }
});
test('evaluation hook disabled by default configuration', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirro-noeval-'));
  const app = await boot(dir, false);
  try {
    assert.equal((await app.api('/eval/session', null, 'POST', {})).status, 404);
  } finally {
    await app.service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('account registration, login, workspace creation, templates and role membership', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mirro-auth-'));
  const app = await boot(dir);
  try {
    const registration = await app.api('/auth/register', null, 'POST', {
      name: 'QA Designer',
      email: 'qa@example.test',
      password: 'a-long-test-password',
    });
    assert.equal(registration.status, 201);
    assert.equal(
      (
        await app.api('/auth/login', null, 'POST', {
          email: 'qa@example.test',
          password: 'wrong-password',
        })
      ).status,
      401,
    );
    const login = await app.api('/auth/login', null, 'POST', {
      email: 'qa@example.test',
      password: 'a-long-test-password',
    });
    assert.equal(login.status, 200);
    const token = login.data.token;
    const workspace = await app.api('/workspaces', token, 'POST', { name: 'QA workspace' });
    assert.equal(workspace.status, 201);
    const board = await app.api('/workspaces/' + workspace.data.id + '/boards', token, 'POST', {
      name: 'Retrospective',
      template: 'retro',
    });
    assert.equal(board.status, 201);
    const path = '/boards/' + board.data.id;
    assert.equal((await app.api(path + '/objects', token)).data.objects.length, 6);
    const link = await app.api(path + '/share', token, 'POST', { role: 'commenter' });
    const join = await app.api('/join/' + link.data.code, null, 'POST', {
      name: 'Invited collaborator',
    });
    assert.equal(join.data.role, 'commenter');
    assert.equal(
      (await app.api(path + '/objects', join.data.token, 'POST', { type: 'sticky' })).status,
      403,
    );
    assert.equal(
      (await app.api(path + '/members/' + join.data.user.id, token, 'PATCH', { role: 'editor' }))
        .status,
      200,
    );
    assert.equal(
      (
        await app.api(path + '/objects', join.data.token, 'POST', {
          type: 'sticky',
          text: 'Now editing',
        })
      ).status,
      201,
    );
    assert.equal(
      (
        await app.api('/workspaces/' + workspace.data.id + '/boards', join.data.token, 'POST', {
          name: 'Not a workspace member',
        })
      ).status,
      403,
    );
  } finally {
    await app.service.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
