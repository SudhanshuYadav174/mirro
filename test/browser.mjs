import { chromium } from 'playwright';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createMirro } from '../server/index.mjs';
const dir = mkdtempSync(join(tmpdir(), 'mirro-browser-'));
const service = createMirro({ dataDir: dir, evalEnabled: true });
service.server.listen(0, '127.0.0.1');
await once(service.server, 'listening');
const base = 'http://127.0.0.1:' + service.server.address().port;
const browser = await chromium.launch({
  ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
  headless: true,
  args: ['--no-sandbox'],
});
const errors = [];
const screenshots = process.env.SCREENSHOT_DIR;
if (screenshots) mkdirSync(screenshots, { recursive: true });
const api = async (path, token, method = 'GET', body) => {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: {
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const d = await r.json();
  assert.ok(r.ok, JSON.stringify(d));
  return d;
};
const shot = async (page, name) => {
  if (screenshots)
    await page.screenshot({ path: join(screenshots, name + '.png'), fullPage: true });
};
const pageFor = async (options = {}) => {
  const ctx = await browser.newContext(options);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  return { ctx, p };
};
try {
  const { p: home } = await pageFor({ viewport: { width: 1440, height: 900 } });
  await home.goto(base);
  await home.getByRole('button', { name: 'Try the live whiteboard' }).waitFor();
  await shot(home, 'welcome');
  await home.getByRole('button', { name: 'Try the live whiteboard' }).click();
  await home.getByText('Product discovery', { exact: true }).waitFor();
  await home.locator('.sync-status.synced').waitFor();
  await home.locator('[data-object-id]').first().waitFor();
  await home.waitForTimeout(350);
  await shot(home, 'desktop-board');
  // Real toolbar insertion + text edit + undo/redo.
  await home.getByRole('button', { name: 'Sticky note (N)', exact: true }).click();
  await home.locator('.world').click({ position: { x: 700, y: 620 } });
  const editor = home.getByRole('textbox', { name: 'Edit object text' });
  await editor.waitFor();
  await editor.fill('Browser-created sticky');
  await editor.press('Control+Enter');
  await home.getByText('Browser-created sticky', { exact: true }).waitFor();
  await home.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  await home.getByText('Browser-created sticky', { exact: true }).waitFor({ state: 'detached' });
  await home.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)', exact: true }).click();
  await home.getByText('Browser-created sticky', { exact: true }).waitFor();

  // Drag and resize an actual canvas object; verify via the same REST CRDT API.
  const currentSession = await home.evaluate(() =>
    JSON.parse(localStorage.getItem('mirro-session')),
  );
  const demoBoard = '/boards/' + home.url().split('/').pop();
  const getSticky = async () =>
    (await api(demoBoard + '/objects', currentSession.token)).objects.find(
      (o) => o.text === 'Browser-created sticky',
    );
  let prev = await getSticky();
  const sticky = home.locator('[data-object-id="' + prev.id + '"]');
  const bb = await sticky.boundingBox();
  await home.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2);
  await home.mouse.down();
  await home.mouse.move(bb.x + bb.width / 2 + 45, bb.y + bb.height / 2 + 20, { steps: 5 });
  await home.mouse.up();
  await home.waitForTimeout(140);
  let moved = await getSticky();
  assert.ok(moved.x > prev.x && moved.y > prev.y);
  const handle = await home.locator('[aria-label="Resize selection se"]').boundingBox();
  await home.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
  await home.mouse.down();
  await home.mouse.move(handle.x + handle.width / 2 + 45, handle.y + handle.height / 2 + 35, {
    steps: 5,
  });
  await home.mouse.up();
  await home.waitForTimeout(150);
  const resized = await getSticky();
  assert.ok(resized.w > moved.w && resized.h > moved.h);
  await home.getByRole('button', { name: 'Comment on object', exact: true }).click();
  await home
    .getByPlaceholder('Write a comment… use @name to mention')
    .fill('Reviewed by browser QA');
  await home.getByRole('button', { name: 'Send', exact: true }).click();
  await home.getByText('Reviewed by browser QA', { exact: true }).waitFor();
  await home.getByRole('button', { name: 'Close panel' }).click();
  await home.getByRole('button', { name: 'Version history', exact: true }).click();
  await home.getByRole('textbox', { name: 'Checkpoint name' }).fill('QA checkpoint');
  await home.getByRole('button', { name: 'Save checkpoint' }).click();
  await home.getByText('QA checkpoint', { exact: true }).waitFor();
  await home.getByRole('button', { name: 'Close panel' }).click();
  for (const format of ['SVG', 'PNG', 'PDF']) {
    await home.getByRole('button', { name: 'Export board', exact: true }).click();
    const dl = home.waitForEvent('download');
    await home.getByRole('button', { name: 'Export as ' + format, exact: true }).click();
    const file = await dl;
    assert.ok(file.suggestedFilename().endsWith('.' + format.toLowerCase()));
  }
  console.log('Drag, resize, object comments, history checkpoint and SVG/PNG/PDF exports passed.');
  // AI job appears on canvas and user can undo and redo the AI edit.
  await home.getByRole('button', { name: 'Mirro AI', exact: true }).click();
  await home
    .getByRole('textbox', { name: 'Describe your diagram' })
    .fill('draw the architecture of a URL shortener');
  await home.getByRole('button', { name: 'Generate diagram' }).click();
  await home.getByText('Client / Browser', { exact: true }).waitFor({ timeout: 15000 });
  await home.waitForTimeout(500);
  await shot(home, 'ai-diagram');
  await home.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  await home.getByText('Client / Browser', { exact: true }).waitFor({ state: 'detached' });
  await home.getByRole('button', { name: 'Redo (Ctrl+Shift+Z)', exact: true }).click();
  await home.getByText('Client / Browser', { exact: true }).waitFor();
  console.log('Canvas creation, edit, undo/redo and worker-generated CRDT edit undo/redo passed.');
  // Six separate browser contexts with shared board; all see concurrent API and browser writes.
  const s = await api('/eval/session', null, 'POST', {}),
    bid = s.board_id,
    board = '/boards/' + bid;
  const tabs = await Promise.all(
    Array.from({ length: 6 }, (_, i) => pageFor({ viewport: { width: 1100, height: 750 } })),
  );
  await Promise.all(
    tabs.map(({ p }, i) =>
      p.goto(base + '/board/' + bid + '?token=' + (i === 0 ? s.owner_token : s.editor_token)),
    ),
  );
  await Promise.all(tabs.map(({ p }) => p.locator('.sync-status.synced').waitFor()));
  await Promise.all(
    tabs.map(({ p }, i) =>
      p
        .getByRole('button', { name: 'Sticky note (N)', exact: true })
        .click()
        .then(() => p.locator('.world').click({ position: { x: 190 + i * 130, y: 170 } })),
    ),
  );
  await Promise.all(
    tabs.map(({ p }, i) =>
      p
        .getByRole('textbox', { name: 'Edit object text' })
        .fill('Browser ' + i)
        .then(() => p.getByRole('textbox', { name: 'Edit object text' }).press('Control+Enter')),
    ),
  );
  let created;
  for (let i = 0; i < 50; i++) {
    created = await api(board + '/objects', s.owner_token);
    if (created.objects.length === 6 && created.objects.every((o) => o.text.startsWith('Browser ')))
      break;
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(created.objects.length, 6);
  await Promise.all(
    tabs.map(async ({ p }) => {
      await p.getByRole('button', { name: 'Fit to board (0)', exact: true }).click();
      await p.getByText('Browser 5', { exact: true }).waitFor();
    }),
  );
  await api(board + '/objects', s.owner_token, 'POST', {
    type: 'rect',
    x: 200,
    y: 350,
    w: 170,
    h: 100,
    text: 'API live object',
  });
  await Promise.all(
    tabs.map(async ({ p }) => {
      await p.getByRole('button', { name: 'Fit to board (0)', exact: true }).click();
      await p.getByText('API live object', { exact: true }).waitFor();
    }),
  );
  console.log('Six isolated Chromium contexts edited simultaneously and observed API changes.');
  // Disconnect one tab, make a local CRDT edit, modify another field on the server, reconnect.
  const offline = tabs[1].p;
  await offline.getByRole('button', { name: 'More actions' }).click();
  await offline.getByRole('button', { name: 'Work offline' }).click();
  await offline.locator('.sync-status.offline').waitFor();
  await offline.getByRole('button', { name: 'Sticky note (N)', exact: true }).click();
  await offline.locator('.world').click({ position: { x: 600, y: 350 } });
  await offline.getByRole('textbox', { name: 'Edit object text' }).fill('Offline browser note');
  await offline.getByRole('textbox', { name: 'Edit object text' }).press('Control+Enter');
  assert.ok(
    !(await api(board + '/objects', s.owner_token)).objects.some(
      (o) => o.text === 'Offline browser note',
    ),
  );
  await offline.getByRole('button', { name: 'More actions' }).click();
  await offline.getByRole('button', { name: 'Reconnect' }).click();
  await tabs[0].p.getByRole('button', { name: 'Fit to board (0)', exact: true }).click();
  await tabs[0].p.getByText('Offline browser note', { exact: true }).waitFor();
  console.log('Offline browser-created note merged on reconnect.');
  // A different editor (not the initiator) can undo a shared AI transaction.
  const job = await api(board + '/ai', s.owner_token, 'POST', { kind: 'summary' });
  let complete;
  for (let i = 0; i < 100; i++) {
    complete = await api(board + '/ai/' + job.id, s.owner_token);
    if (complete.state === 'done') break;
    await new Promise((r) => setTimeout(r, 40));
  }
  assert.equal(complete.state, 'done');
  const summaryId = complete.result.created_ids[0];
  await tabs[2].p.getByRole('button', { name: 'Fit to board (0)', exact: true }).click();
  await tabs[2].p.locator('[data-object-id="' + summaryId + '"]').waitFor();
  await tabs[2].p.getByRole('button', { name: 'Undo (Ctrl+Z)', exact: true }).click();
  for (let i = 0; i < 50; i++) {
    if (!(await api(board + '/objects', s.owner_token)).objects.some((o) => o.id === summaryId))
      break;
    await new Promise((r) => setTimeout(r, 30));
  }
  assert.ok(
    !(await api(board + '/objects', s.owner_token)).objects.some((o) => o.id === summaryId),
  );
  console.log('A separate connected editor undid the shared AI result.');

  const { p: mobile } = await pageFor({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    deviceScaleFactor: 2,
    hasTouch: true,
  });
  await mobile.goto(base + '/board/' + bid + '?token=' + s.viewer_token);
  await mobile.getByText('Viewer · Shared board').waitFor();
  await mobile.locator('[data-object-id]').first().waitFor();
  await mobile.waitForTimeout(250);
  await shot(mobile, 'mobile-board');
  assert.equal(
    await mobile.getByRole('button', { name: 'Sticky note (N)', exact: true }).isDisabled(),
    true,
  );
  assert.equal(
    await mobile.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  const { p: touchEditor } = await pageFor({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await touchEditor.goto(base + '/board/' + bid + '?token=' + s.editor_token);
  await touchEditor.locator('[data-object-id]').first().waitFor();
  await touchEditor.getByRole('button', { name: 'Sticky note (N)', exact: true }).tap();
  await touchEditor.locator('.world').tap({ position: { x: 130, y: 300 } });
  await touchEditor.getByRole('textbox', { name: 'Edit object text' }).fill('Mobile editable note');
  await touchEditor.getByRole('textbox', { name: 'Edit object text' }).press('Control+Enter');
  await touchEditor.getByText('Mobile editable note', { exact: true }).waitFor();
  const { p: tablet } = await pageFor({
    viewport: { width: 768, height: 1024 },
    isMobile: true,
    hasTouch: true,
  });
  await tablet.goto(base + '/board/' + bid + '?token=' + s.viewer_token);
  await tablet.locator('[data-object-id]').first().waitFor();
  assert.equal(
    await tablet.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    true,
  );
  console.log('Mobile touch editing and tablet viewport passed.');
  // Test browser load for a full 2,000-object board. Use same REST hook as evaluators.
  const load = await api('/eval/session', null, 'POST', {}),
    path = '/boards/' + load.board_id + '/objects';
  for (let i = 0; i < 2000; i += 100)
    await Promise.all(
      Array.from({ length: 100 }, (_, j) =>
        api(path, load.owner_token, 'POST', {
          type: 'rect',
          x: ((i + j) % 50) * 160,
          y: Math.floor((i + j) / 50) * 105,
          w: 145,
          h: 90,
          text: 'Item ' + (i + j),
        }),
      ),
    );
  const { p: large } = await pageFor({ viewport: { width: 1440, height: 900 } });
  const start = performance.now();
  await large.goto(base + '/board/' + load.board_id + '?token=' + load.owner_token, {
    waitUntil: 'domcontentloaded',
  });
  await large.getByText('2,000 objects', { exact: false }).waitFor({ timeout: 10000 });
  const elapsed = performance.now() - start;
  await shot(large, 'large-board');
  console.log('2,000-object browser initial load: ' + Math.round(elapsed) + ' ms');
  assert.ok(elapsed < 2000, 'Browser board load exceeded target: ' + elapsed);
  assert.deepEqual(errors, []);
  console.log('All browser checks passed.');
} finally {
  await browser.close();
  await service.close();
  rmSync(dir, { recursive: true, force: true });
}
