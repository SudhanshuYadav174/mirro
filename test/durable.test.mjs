import test from 'node:test';
import assert from 'node:assert/strict';
import { PGlite } from '@electric-sql/pglite';
import { openDurable } from '../server/durable.mjs';
import { createMirro } from '../server/index.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';

const temp = () => mkdtempSync(join(tmpdir(), 'mirro-pg-'));
const listen = async (service) => {
  service.server.listen(0, '127.0.0.1');
  await once(service.server, 'listening');
  const base = 'http://127.0.0.1:' + service.server.address().port;
  return async (path, method = 'GET', body, token) => {
    const response = await fetch(base + '/api' + path, {
      method,
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    return { status: response.status, data: await response.json() };
  };
};
// A real PostgreSQL engine compiled to WASM; same statements as Neon.
const adapter = (pg) => {
  const pool = {
    query: async (sql, args) => {
      const r =
        args === undefined && sql.includes(';')
          ? (await pg.exec(sql)).at(-1)
          : await pg.query(sql, args);
      return { ...r, rowCount: r.affectedRows ?? r.rows.length };
    },
    connect: async () => ({ ...pool, release() {} }),
    end: async () => {},
  };
  return pool;
};
test('Postgres journal restores account, bearer token, synced objects and history on a completely new disk; old writer fenced', async () => {
  const pg = new PGlite();
  await pg.waitReady;
  const dir1 = temp(),
    dir2 = temp();
  let s1, s2;
  try {
    const d1 = await openDurable({ pool: adapter(pg), dataDir: dir1, batchMs: 2 });
    s1 = createMirro({ durable: d1, dataDir: dir1, evalEnabled: true, compactAfter: 30 });
    await d1.checkpoint(true);
    const api = await listen(s1);
    const auth = await api('/auth/register', 'POST', {
      name: 'Durable user',
      email: 'durable@example.test',
      password: 'test-only-password',
    });
    assert.equal(auth.status, 201);
    const token = auth.data.token;
    const ws = await api('/workspaces', 'GET', undefined, token);
    const board = await api(
      '/workspaces/' + ws.data.workspaces[0].id + '/boards',
      'POST',
      { name: 'Persistent board' },
      token,
    );
    assert.equal(board.status, 201);
    const boardId = board.data.id;
    const path = '/boards/' + boardId + '/objects';
    const edits = await Promise.all(
      Array.from({ length: 65 }, (_, i) =>
        api(
          path,
          'POST',
          { type: 'sticky', x: i * 15, y: 100, w: 100, h: 60, text: 'Persist ' + i },
          token,
        ),
      ),
    );
    assert.ok(edits.every((e) => e.status === 201));
    const checkpoint = await api(
      '/boards/' + boardId + '/history',
      'POST',
      { label: 'Persistent checkpoint' },
      token,
    );
    assert.equal(checkpoint.status, 201);
    assert.ok((await pg.query('SELECT COUNT(*) AS count FROM mirro_journal')).rows[0].count > 0);

    // Open a second completely empty disk while the original process still holds
    // its state. No graceful checkpoint is required to recover acknowledged writes.
    const d2 = await openDurable({ pool: adapter(pg), dataDir: dir2, batchMs: 2 });
    s2 = createMirro({ durable: d2, dataDir: dir2, evalEnabled: true });
    const api2 = await listen(s2);
    const oldSession = await api2('/me', 'GET', undefined, token);
    assert.equal(oldSession.status, 200);
    const login = await api2('/auth/login', 'POST', {
      email: 'durable@example.test',
      password: 'test-only-password',
    });
    assert.equal(login.status, 200);
    assert.equal((await api2(path, 'GET', undefined, token)).data.objects.length, 65);
    const versions = await api2('/boards/' + boardId + '/history', 'GET', undefined, token);
    assert.ok(versions.data.versions.some((v) => v.label === 'Persistent checkpoint'));
    const oldWriter = await api(
      path,
      'POST',
      { type: 'sticky', text: 'Old writer must fail' },
      token,
    );
    assert.equal(oldWriter.status, 503);
    assert.equal((await api2(path, 'GET', undefined, token)).data.objects.length, 65);
    await d2.checkpoint(true);
    assert.equal((await pg.query('SELECT COUNT(*) AS count FROM mirro_journal')).rows[0].count, 0);
  } finally {
    await s1?.close().catch(() => {});
    await s2?.close().catch(() => {});
    await pg.close();
    rmSync(dir1, { recursive: true, force: true });
    rmSync(dir2, { recursive: true, force: true });
  }
});
test('Email verification prevents unverified sessions and accepts a verified account only', async () => {
  const dir = temp();
  let verified = false,
    sent = 0;
  const email = 'verified@example.test',
    password = 'test-only-password';
  const emailAuth = {
    register: async () => {
      sent++;
    },
    login: async (e, p) => {
      if (e !== email || p !== password)
        throw Object.assign(new Error('Invalid email or password'), { status: 401 });
      if (!verified)
        throw Object.assign(new Error('Email not verified'), {
          code: 'EMAIL_NOT_VERIFIED',
          status: 403,
        });
      return { user: { email, name: 'Verified person', emailVerified: true } };
    },
    verify: async (e, otp) => {
      if (e !== email || otp !== '123456')
        throw Object.assign(new Error('Invalid code'), { status: 400 });
      verified = true;
    },
    resend: async () => {
      sent++;
    },
  };
  const svc = createMirro({ dataDir: dir, evalEnabled: true, emailAuth });
  try {
    const api = await listen(svc);
    const reg = await api('/auth/register', 'POST', { name: 'Verified person', email, password });
    assert.equal(reg.status, 202);
    assert.equal(reg.data.verification_required, true);
    assert.equal(reg.data.token, undefined);
    const pending = await api('/auth/login', 'POST', { email, password });
    assert.equal(pending.status, 202);
    assert.equal(pending.data.token, undefined);
    assert.equal(
      (await api('/auth/verify', 'POST', { email, password, otp: '111111' })).status,
      400,
    );
    assert.equal((await api('/auth/resend', 'POST', { email })).status, 200);
    assert.equal(sent, 2);
    const valid = await api('/auth/verify', 'POST', { email, password, otp: '123456' });
    assert.equal(valid.status, 200);
    assert.ok(valid.data.token);
    assert.equal((await api('/me', 'GET', undefined, valid.data.token)).status, 200);
    assert.equal((await api('/auth/login', 'POST', { email, password })).status, 200);
    assert.equal(
      (await api('/auth/login', 'POST', { email, password: 'wrong-password' })).status,
      401,
    );
    assert.equal((await api('/eval/session', 'POST', {})).status, 201);
    assert.equal((await api('/demo', 'POST', {})).status, 201);
  } finally {
    await svc.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
