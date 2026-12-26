# Local verification — 26 December 2026

Commands executed: `npm run build`, `npm test`, and `CHROMIUM_PATH=/tmp/chromium node test/browser.mjs`.

| Check | Result |
| --- | --- |
| Production build | Passed |
| Integration tests | 3 passed, 0 failed |
| 10 simultaneous editing WebSocket clients | All replicas converged |
| Concurrent edits to distinct fields | Both changes preserved |
| REST object create/patch -> realtime browser replicas | Passed |
| Forged viewer socket update | Rejected |
| Commenter/viewer object mutations | HTTP 403 |
| Auth registration/login, workspace and role updates | Passed |
| Offline replica reconnect and merge | Passed |
| Checkpoint restore | Passed |
| Database snapshot compaction and durable process restart | Passed |
| AI cluster, diagram, summary, critique async jobs | Passed |
| Real Chromium canvas creation, edit, move, resize, undo/redo | Passed |
| Shared AI undo by a different connected editor | Passed |
| Six separate Chromium browser contexts editing simultaneously | Passed |
| Browser offline note -> reconnect -> other browser | Passed |
| Comments, named checkpoint and SVG/PNG/PDF export via browser UI | Passed |
| 390×844 touchscreen-emulated editor and viewer; 768×1024 tablet, no horizontal overflow | Passed |
| 2,000-object cold API retrieval after SQLite restart | 60 ms |
| 2,000-object initial browser load | 362–547 ms across repeated runs |

Measurements are from the local QA environment, not the public hosting provider. Hosting cold starts, device speed, and network round-trip times are not included. Browser speech recognition is implemented, but the final automated run did not verify physical microphone input. Additional deployment smoke testing is required against the submitted live URL.

## Durable cloud and OTP upgrade verification

- Production build, dependency audit (zero reported runtime vulnerabilities), all five integration tests and the original browser suite passed again.
- PostgreSQL journal test uses a real PostgreSQL WASM engine (PGlite): initial checkpoint, concurrent writes, compaction, replay onto a completely new filesystem, persistent registered account and bearer session, 65 objects, named version, and stale-writer rejection passed.
- Verification tests use a mocked managed email provider: pending signup, no token until verified, invalid code, resend, valid code, correct and incorrect password, unchanged guest/eval routes.
- Chromium mobile OTP registration UI: form, invalid code message, verified workspace and responsive layout passed; real email delivery needs a deployed test with an owned email address.
