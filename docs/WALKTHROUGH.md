# 20-minute walkthrough preparation

## 1. Demo (3 minutes)

- Open two browser sessions using a shared editor invite.
- Create a sticky note in one and show it appearing in the other.
- Move an object, double-click edit text, select multiple with Shift and generate a cluster.
- Open the AI panel and generate an architecture diagram; Undo and Redo.
- Click More > Work offline. Make a note, reconnect, and show it arriving in the second client.
- Save a named checkpoint, change an object, restore. Open a comment thread and mention a collaborator.

## 2. Code map (3 minutes)

| File | Why it exists |
| --- | --- |
| src/main.jsx | Routes, auth, workspace dashboard, panels, controls |
| src/Canvas.jsx | Infinite SVG world, pointer gestures, selection, editing, culling |
| src/sync.js | Y.Doc, IndexedDB, WebSocket handshake and UndoManager |
| src/export.js | Bounds, connector geometry and image/PDF export |
| server/index.mjs | Express routes, authentication/roles, WebSocket transport, job queue and AI application |
| server/crdt.mjs | Per-board Y.Doc, nested Y.Map objects, updates, snapshots, history |
| server/store.mjs | SQLite schema, sessions, authentication, workspace and role operations |
| server/graph-layout.mjs | Topological graph layering for editable AI architecture diagrams |
| server/ai-worker.mjs | Isolated asynchronous worker, local NLP/model-backed facilitator |
| test/integration.test.mjs | Automated backend protocol and persistence tests |
| test/browser.mjs | Actual browser UI/multi-tab tests |

## 3. CRDT explanations (5 minutes)

**Why Yjs?** Its document updates are commutative and idempotent. Every participant can edit independently, then exchange missing operations. No global lock or last-write-whole-document API.

**How do conflicts resolve?** Every object is a nested Y.Map keyed by stable UUID. Alice moves x while Bob edits text: both survive because they're distinct fields. If both write x, Yjs uses deterministic item ordering; all replicas converge even when message arrival order differs. It is not based on wall-clock timestamps.

**Why not replace a plain JSON object?** Concurrent writes to separate properties would overwrite each other because the entire object is a single register. Nested Y.Map solves this.

**How does offline work?** Browser IndexedDB stores local Yjs updates. On reconnect server sends its full current state and state vector; the client applies server data, then encodes the diff missing on the server. The server accepts only owner/editor updates. Yjs deduplicates repeated deliveries.

**How are comments different?** Comments are relational threads stored in SQLite, with server-side commenter/owner/editor policy and WebSocket invalidation; they are not part of the object CRDT, so undoing a shape does not undo its discussion.

## 4. History and persistence (4 minutes)

- Every accepted Yjs update appends binary bytes to SQLite with a monotonically increasing sequence. WAL offers reliable atomic writes.
- A transaction atomically writes an encoded full-state snapshot and deletes the covered incremental prefix. Opening a board reads the snapshot and tail updates. This avoids replaying an unbounded log.
- Immutable version checkpoints are separate from compaction snapshots. Restore converts the saved state to object values and applies it to the existing Y.Doc in a new transaction, so all clients see the restore. Save a pre-restore checkpoint to avoid destructive loss.
- A 2,000-object board is loaded once, and the SVG renderer culls out-of-viewport objects; small objects at low zoom skip text rendering. The minimap groups shapes into compact paths.
- SQLite must be on a persistent volume in a deployed host. Free ephemeral plans are demos, not durable production.

## 5. AI and permissions (5 minutes)

**Why asynchronous?** Inference can be slow. The API persists a job, immediately responds 202, and delegates to a worker thread. Worker progress is sent to every board client; completed jobs generate normal CRDT objects. A local deterministic strategy remains available if a model provider fails. Explain honestly which mode is active.

**How is AI undoable?** An AI result is committed as one transaction with a distinct origin. Connected editors track LOCAL and AI origins with Yjs UndoManager, separated by stopCapturing. Remote human updates are not tracked by another user's undo. When an editor undoes the AI transaction, the inverse Yjs update is broadcast and persisted like other updates. Undo stack state is local to the current browser session; durable checkpoints are available across reloads.

**How is permission enforced?** Authentication validates opaque session token against a hashed database entry. Each board mutation checks board membership and role on the server. WebSocket updates independently re-check current membership on every mutation. Viewer reads; commenter reads and comments; editor edits, comments, AI and history; owner may create shares and change member roles.

**Scaling tradeoff:** Current app runs one authoritative document service. To scale to two instances, use a shared durable database with board-level ordering, Redis pub/sub fanout and per-instance room caches. That extension is not implemented; do not claim it.
