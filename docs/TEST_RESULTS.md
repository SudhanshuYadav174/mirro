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
| Comments, named checkpoint and SVG export via browser UI | Passed |
| 390×844 touchscreen-emulated viewer, no horizontal overflow | Passed |
| 2,000-object cold API retrieval after SQLite restart | 60 ms |
| 2,000-object initial browser load | 362 ms |

Measurements are from the local QA environment, not the public hosting provider. Hosting cold starts, device speed, and network round-trip times are not included. PNG/PDF and browser speech recognition are implemented; the final automated browser run explicitly verified SVG export, not speech microphone input or PDF/PNG downloads. Additional deployment smoke testing is required against the submitted live URL.
