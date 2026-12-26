import { Pool } from 'pg';
import { mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

// SQLite is the hot read model; PostgreSQL stores an ordered, durable copy of
// every accepted write and periodic complete SQLite checkpoints.
const schema = `
CREATE TABLE IF NOT EXISTS mirro_state (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  generation TEXT NOT NULL,
  snapshot BYTEA,
  snapshot_seq BIGINT NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mirro_journal (
  seq BIGSERIAL PRIMARY KEY,
  batch_id TEXT UNIQUE NOT NULL,
  operations JSONB NOT NULL
);
INSERT INTO mirro_state (id, generation) VALUES (1, '') ON CONFLICT (id) DO NOTHING;
`;
const pack = (v) =>
  Buffer.isBuffer(v) || v instanceof Uint8Array
    ? { bytes: Buffer.from(v).toString('base64') }
    : typeof v === 'bigint'
      ? { bigint: v.toString() }
      : v;
export const unpack = (v) =>
  v && typeof v === 'object' && 'bytes' in v
    ? Buffer.from(v.bytes, 'base64')
    : v && typeof v === 'object' && 'bigint' in v
      ? BigInt(v.bigint)
      : v;

export async function openDurable({
  databaseUrl,
  dataDir,
  pool = new Pool({
    connectionString: databaseUrl,
    max: 3,
    connectionTimeoutMillis: 12000,
    idleTimeoutMillis: 10000,
  }),
  batchMs = 10,
} = {}) {
  const generation = randomUUID();
  pool.on?.('error', () => {
    /* A later flush retries on a new connection. */
  });
  try {
    await pool.query(schema);
  } catch (e) {
    await pool.end();
    throw e;
  }
  const c = await pool.connect();
  let initial;
  try {
    await c.query('BEGIN');
    const {
      rows: [state],
    } = await c.query(
      'UPDATE mirro_state SET generation=$1 WHERE id=1 RETURNING snapshot,snapshot_seq',
      [generation],
    );
    const { rows } = await c.query(
      'SELECT seq,operations FROM mirro_journal WHERE seq>$1 ORDER BY seq',
      [state.snapshot_seq],
    );
    initial = { snapshot: state.snapshot, rows, seq: rows.at(-1)?.seq ?? state.snapshot_seq };
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
  mkdirSync(dataDir, { recursive: true });
  const file = resolve(dataDir, 'mirro.sqlite');
  if (initial.snapshot || initial.rows.length) {
    // Never replay a journal into a stale local file.
    for (const suffix of ['', '-wal', '-shm']) rmSync(file + suffix, { force: true });
    if (initial.snapshot) writeFileSync(file, initial.snapshot, { mode: 0o600 });
  }
  let pending = [],
    active = null,
    inflight = null,
    db,
    closed = false;
  let lastSeq = String(initial.seq || 0),
    batches = 0,
    checkpointing = null;
  let retryTimer,
    fatal = false;
  const record = (sql, args) => {
    pending.push({ sql, args: args.map(pack) });
  };
  const mark = () => pending.length;
  const rollback = (n) => pending.splice(n);
  function restore(store) {
    db = store.db;
    for (const row of initial.rows) {
      const ops = typeof row.operations === 'string' ? JSON.parse(row.operations) : row.operations;
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { sql, args } of ops) db.prepare(sql).run(...args.map(unpack));
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    }
    initial.rows.length = 0;
  }
  async function drain() {
    // Debounce a burst of REST/sync requests into one round trip.
    await new Promise((r) => setTimeout(r, batchMs));
    while (active || pending.length) {
      if (fatal) throw new Error('Writer fenced');
      if (!active) active = { id: randomUUID(), ops: pending.splice(0) };
      const result = await pool.query(
        `WITH writer AS (
           SELECT generation FROM mirro_state WHERE id=1 AND generation=$1 FOR UPDATE
         )
         INSERT INTO mirro_journal (batch_id,operations)
         SELECT $2,$3::jsonb FROM writer
         ON CONFLICT (batch_id) DO UPDATE SET batch_id=EXCLUDED.batch_id
         RETURNING seq`,
        [generation, active.id, JSON.stringify(active.ops)],
      );
      if (!result.rows.length) {
        fatal = true;
        throw new Error('Writer fenced');
      }
      lastSeq = String(result.rows[0].seq);
      active = null;
      batches++;
    }
  }
  function flush() {
    if (fatal) return Promise.reject(new Error('Writer fenced'));
    if (inflight) return inflight;
    if (!active && !pending.length) return Promise.resolve();
    inflight = drain().finally(() => {
      inflight = null;
    });
    return inflight;
  }
  async function checkpoint(force = false) {
    if (!db || fatal || closed) return;
    if (!force && batches < 250) return;
    if (checkpointing) return checkpointing;
    checkpointing = (async () => {
      await flush();
      if (pending.length || active || fatal) return;
      // VACUUM INTO runs synchronously, so the state and lastSeq are identical.
      const seq = lastSeq;
      const snapshotPath = resolve(dataDir, '.snapshot-' + randomUUID() + '.sqlite');
      let bytes;
      try {
        db.exec("VACUUM INTO '" + snapshotPath.replaceAll("'", "''") + "'");
        bytes = readFileSync(snapshotPath);
      } finally {
        rmSync(snapshotPath, { force: true });
      }
      const connection = await pool.connect();
      try {
        await connection.query('BEGIN');
        const result = await connection.query(
          'UPDATE mirro_state SET snapshot=$1,snapshot_seq=$2 WHERE id=1 AND generation=$3',
          [bytes, seq, generation],
        );
        if (!result.rowCount) {
          fatal = true;
          throw new Error('Writer fenced');
        }
        await connection.query('DELETE FROM mirro_journal WHERE seq<=$1', [seq]);
        await connection.query('COMMIT');
        batches = 0;
      } catch (e) {
        await connection.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        connection.release();
      }
    })().finally(() => {
      checkpointing = null;
    });
    return checkpointing;
  }
  function start() {
    retryTimer = setInterval(() => {
      if (fatal || closed) return;
      // AI jobs and housekeeping can mutate without an HTTP response.
      flush()
        .then(() => checkpoint())
        .catch(() => {});
    }, 200);
    retryTimer.unref?.();
  }
  async function close() {
    clearInterval(retryTimer);
    try {
      await flush();
      await checkpoint(true);
    } finally {
      closed = true;
      await pool.end();
    }
  }
  return {
    record,
    mark,
    rollback,
    restore,
    flush,
    checkpoint,
    start,
    close,
    healthy: () => !fatal,
    get pending() {
      return pending.length + (active?.ops.length || 0);
    },
  };
}
