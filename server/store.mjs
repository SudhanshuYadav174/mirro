import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const id = () => randomUUID();
export const secret = () => randomBytes(32).toString('base64url');
const digest = (t) => createHash('sha256').update(t).digest('hex');
export function makeStore(dataDir = process.env.DATA_DIR || 'data', durable = null) {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(resolve(dataDir, 'mirro.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE, password TEXT, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id), created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS workspace_members(workspace_id TEXT NOT NULL REFERENCES workspaces(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL, PRIMARY KEY(workspace_id,user_id));
CREATE TABLE IF NOT EXISTS boards(id TEXT PRIMARY KEY, workspace_id TEXT NOT NULL REFERENCES workspaces(id), name TEXT NOT NULL, owner_id TEXT NOT NULL REFERENCES users(id), updated INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS board_members(board_id TEXT NOT NULL REFERENCES boards(id), user_id TEXT NOT NULL REFERENCES users(id), role TEXT NOT NULL, PRIMARY KEY(board_id,user_id));
CREATE TABLE IF NOT EXISTS share_links(code TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id), role TEXT NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS snapshots(board_id TEXT PRIMARY KEY REFERENCES boards(id), bytes BLOB NOT NULL, seq INTEGER NOT NULL, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS updates(seq INTEGER PRIMARY KEY AUTOINCREMENT, board_id TEXT NOT NULL REFERENCES boards(id), bytes BLOB NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS updates_board ON updates(board_id,seq);
CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id), label TEXT NOT NULL, bytes BLOB NOT NULL, created INTEGER NOT NULL, author TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS versions_board ON versions(board_id,created DESC);
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id), object_id TEXT NOT NULL, user_id TEXT REFERENCES users(id), author TEXT NOT NULL, text TEXT NOT NULL, parent_id TEXT, resolved INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS comments_board ON comments(board_id,object_id,created);
CREATE TABLE IF NOT EXISTS notifications(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), board_id TEXT NOT NULL, comment_id TEXT NOT NULL, message TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, board_id TEXT NOT NULL REFERENCES boards(id), user_id TEXT NOT NULL REFERENCES users(id), kind TEXT NOT NULL, input TEXT NOT NULL, state TEXT NOT NULL, progress INTEGER NOT NULL, result TEXT, error TEXT, created INTEGER NOT NULL, updated INTEGER NOT NULL); 
`);
  const get = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => {
    const result = db.prepare(sql).run(...args);
    durable?.record(sql, args);
    return result;
  };
  function transaction(fn) {
    const journalMark = durable?.mark();
    db.exec('BEGIN IMMEDIATE');
    try {
      const v = fn();
      db.exec('COMMIT');
      return v;
    } catch (e) {
      db.exec('ROLLBACK');
      if (durable) durable.rollback(journalMark);
      throw e;
    }
  }
  function user(name, email = null, password = null) {
    const uid = id();
    let hash = null;
    if (password) {
      const salt = secret();
      hash = salt + ':' + scryptSync(password, salt, 64).toString('hex');
    }
    run('INSERT INTO users VALUES(?,?,?,?,?)', uid, name, email, hash, Date.now());
    return { id: uid, name, email };
  }
  function login(email, password) {
    const u = get('SELECT * FROM users WHERE email=?', email);
    if (!u?.password) return null;
    const [salt, hash] = u.password.split(':');
    if (!timingSafeEqual(Buffer.from(hash, 'hex'), scryptSync(password, salt, 64))) return null;
    return { id: u.id, name: u.name, email: u.email };
  }
  function token(uid) {
    const t = secret();
    run('INSERT INTO sessions VALUES(?,?,?)', digest(t), uid, Date.now());
    return t;
  }
  function authenticate(t) {
    if (typeof t !== 'string' || t.length > 500) return null;
    return get(
      'SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.hash=?',
      digest(t),
    );
  }
  function workspace(uid, name) {
    const wid = id();
    run('INSERT INTO workspaces VALUES(?,?,?,?)', wid, name, uid, Date.now());
    run('INSERT INTO workspace_members VALUES(?,?,?)', wid, uid, 'owner');
    return { id: wid, name };
  }
  function board(uid, wid, name) {
    const bid = id();
    run('INSERT INTO boards VALUES(?,?,?,?,?)', bid, wid, name, uid, Date.now());
    run('INSERT INTO board_members VALUES(?,?,?)', bid, uid, 'owner');
    return { id: bid, name, workspace_id: wid };
  }
  function role(uid, bid) {
    return (
      get('SELECT role FROM board_members WHERE board_id=? AND user_id=?', bid, uid)?.role || null
    );
  }
  function join(uid, bid, r) {
    run(
      'INSERT INTO board_members VALUES(?,?,?) ON CONFLICT(board_id,user_id) DO NOTHING',
      bid,
      uid,
      r,
    );
  }
  return {
    db,
    durable,
    get,
    all,
    run,
    transaction,
    user,
    login,
    token,
    authenticate,
    workspace,
    board,
    role,
    join,
  };
}
