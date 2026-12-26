# Mirro: architecture and trade-offs

Mirro is a React/Vite SVG canvas with an Express API, authenticated WebSocket synchronization, a SQLite persistence layer, and an independent Node worker thread for asynchronous facilitation. The modules are deployed together in one origin; the worker has its own execution context.

## Service diagram

```mermaid
flowchart LR
    UI[React canvas] <-->|Yjs updates and live presence| SYNC[WebSocket sync]
    UI <-->|Bearer REST| API[Express API]
    UI <--> IDB[(IndexedDB)]
    API --> ROOM[Canonical board Y.Doc]
    SYNC <--> ROOM
    ROOM --> DB[(SQLite WAL)]
    API --> DB
    API --> QUEUE[Durable async job queue]
    QUEUE --> WORKER[AI worker thread]
    WORKER -->|Validated structured result| ROOM
    ROOM --> SYNC
```

## Data model

| Table / structure | Purpose |
| --- | --- |
| users, sessions | Account identity, salted password hashes and hashed bearer tokens |
| workspaces, workspace_members | Workspace ownership and memberships |
| boards, board_members, share_links | Board identity, roles and role-scoped invitation links |
| Y.Doc.objects | Map from object ID to nested Y.Map fields: type, x, y, w, h, text, styling and connector endpoints |
| snapshots | Compacted binary Yjs state, one record per board including covered update sequence |
| updates | Incremental binary updates, monotonic sequence, indexed by board and sequence |
| versions | Immutable encoded checkpoints for named/automatic history and restoration |
| comments, notifications | Object threads, mentions, read/resolved state |
| jobs | User, board, kind, input, state, progress, result/error and timestamps |

Each board belongs to a workspace. Membership grants a board role. Objects are not stored as competing REST JSON rows: both REST and socket mutations converge on the same authoritative document.

## Collaboration and persistence

* Authentication and roles are checked server-side. Owners/editors may create or mutate canvas objects; commenters may comment; viewers may read. Share codes grant the associated role.
* The browser keeps a Yjs replica in IndexedDB and sends state vectors on reconnect. Yjs merges concurrent edits to distinct fields; concurrent same-field edits resolve deterministically by CRDT ordering rather than wall-clock time. Updates may be replayed idempotently.
* Accepted updates are persisted as binary incrementals. Every 150 updates, the room compacts into a binary snapshot and removes the covered update prefix in one SQLite transaction. Cold loading reconstructs the document with the snapshot plus the remaining updates.
* A history restore diffs the saved object set into the existing document instead of replacing the running room. Live clients receive the resulting normal CRDT transaction; restore is non-destructive to older checkpoints.
* Presence is ephemeral; cursors and selections are never mixed into document storage. Canvas viewport culling reduces visible SVG work.

## AI jobs and undo

The API queues durable jobs and returns a job ID without blocking on inference. The worker can use an optional external model API, with deterministic local NLP and structured graph generation as the no-key fallback. The result becomes regular object mutations in a single server-side transaction, tagged as AI. Clients track that origin separately in Yjs UndoManager and synchronize undo like an ordinary edit. Ordinary peer edits do not enter another editor's undo stack. Undo history is session-local; version checkpoints survive reload on durable storage.

## Trade-offs and known deployment constraints

* Single Node service simplifies deployment and the authoritative document; a multi-instance deployment would need shared durable storage and cross-instance update/presence coordination such as Redis. It is not implemented.
* SQLite WAL provides durable storage when the underlying filesystem is persistent. Free Render has ephemeral storage and possible cold starts; the upgraded PostgreSQL journal restores the local database on startup when configured. Docker Compose supplies a named volume for local or VM deployments.
* The current free hosted deployment uses the local facilitator, not an external LLM. Model-backed generation is configurable via the environment without exposing credentials.
* Browser speech recognition depends on platform support. Full concurrency and latency measurements are local; hosted latency and cold starts are not covered by those measurements.
* Evaluation endpoints are enabled only when EVAL_ENABLED=true. Production outside the competition should disable them.

## Code map and verification

- `src/Canvas.jsx`: SVG canvas interaction, camera, selection and tools.
- `src/sync.js`: local Y.Doc, IndexedDB, socket/state-vector exchange and undo.
- `server/index.mjs`: REST, auth, roles, job orchestration and WebSocket.
- `server/crdt.mjs`: room state, validation, persisted updates, compaction and versions.
- `server/store.mjs`: SQLite schema and storage primitives.
- `server/ai-worker.mjs`, `server/graph-layout.mjs`: facilitator logic and editable diagram layout.
- `test/integration.test.mjs`, `test/browser.mjs`: integration and browser verification.

See [README.md](README.md) for setup, test identities, feature status and AI-use disclosure; [test results](docs/TEST_RESULTS.md) and [walkthrough](docs/WALKTHROUGH.md) for the measured checks and reasoning.

## Durable hosted storage and email verification

When DATABASE_URL is configured, PostgreSQL becomes the durable source of recovery; SQLite remains the fast local materialized store. `mirro_state` contains the latest binary SQLite checkpoint, covered journal sequence and current writer generation; `mirro_journal` stores ordered batches of the SQLite writes with binary CRDT parameters encoded losslessly. Each unique batch ID makes retries idempotent. The new deployment claims the writer generation before recovery, so overlapping old instances cannot acknowledge stale writes. After recovery, periodic and graceful-shutdown checkpoints compact the remote journal. HTTP responses and socket acknowledgements wait for durable batch commit. Pending unacknowledged writes can fail if remote storage is unavailable and clients should retry/reconnect. This remains a single-writer design, not horizontally scaled active-active sync.

With NEON_AUTH_BASE_URL set, Managed Better Auth sends and validates email OTP codes and authenticates passwords. Only a provider-confirmed verified email yields a Mirro local user/session. Local board roles and evaluation hooks remain unchanged. The dedicated Neon free project avoids dependence on the ephemeral Render disk; free compute, storage and shared-email quotas still apply. See server/durable.mjs and server/email-auth.mjs.
