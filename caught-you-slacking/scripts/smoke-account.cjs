// Run with Node after the Electron build. Each child gets a fresh, disposable Windows profile.
'use strict';
const { spawnSync } = require('node:child_process');
const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const project = resolve(__dirname, '..');
const entry = join(project, 'out', 'main', 'index.js');

if (!process.versions.electron) {
  assert.ok(existsSync(entry), 'Build the app before running this check.');
  const electron = require('electron');
  const screenshots = process.argv.includes('--capture') ? mkdtempSync(join(tmpdir(), 'cys-preview-')) : '';
  if (screenshots) console.log('Preview folder', screenshots);
  for (const mode of ['locked', 'local', 'setup']) {
    const profile = mkdtempSync(join(tmpdir(), 'cys-account-test-'));
    assert.equal(dirname(profile), resolve(tmpdir()));
    try {
      const env = { ...process.env, CYS_SMOKE_ROOT: profile, CYS_SMOKE_SCREENSHOTS: screenshots };
      for (const key of ['ELECTRON_RUN_AS_NODE', 'CYS_PERF_PROBE', 'CYS_DIAGNOSTICS_USER_DATA', 'ELECTRON_RENDERER_URL']) delete env[key];
      const child = spawnSync(electron, [__filename, mode, '--user-data-dir=' + profile, '--disable-background-networking', '--no-proxy-server'], {
        cwd: project, windowsHide: true, env, timeout: 200000, encoding: 'utf8'
      });
      if (child.error) throw child.error;
      const passed = 'CYS_ACCOUNT_PASS ' + mode;
      if (child.status !== 0 || !child.stdout.includes(passed)) {
        console.error(child.stdout, child.stderr);
        throw new Error('Account smoke test failed on ' + mode);
      }
      console.log(passed);
    } finally {
      rmSync(profile, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 });
    }
  }
} else {
  const { app, BrowserWindow, dialog } = require('electron');
  const mode = process.argv.find(value => ['locked', 'local', 'setup'].includes(value));
  assert.ok(['locked', 'local', 'setup'].includes(mode));
  const profile = process.env.CYS_SMOKE_ROOT;
  assert.equal(dirname(profile), resolve(tmpdir()));
  assert.ok(profile.startsWith(join(tmpdir(), 'cys-account-test-')));
  const sqlite = join(profile, 'caught-you-slacking.sqlite');
  assert.ok(!existsSync(sqlite) && !existsSync(join(profile, 'account.bin')));
  app.setPath('userData', profile);
  app.disableHardwareAcceleration();
  const checkDictation = mode === 'local' && require('./smoke-dictation.cjs')(app);
  app.setPath('sessionData', profile);
  app.setAppLogsPath(profile);
  app.getAppPath = () => project;
  if (mode !== 'locked') {
    // This is the original schema, not an exemption in the shipping auth code.
    const Database = require('better-sqlite3');
    const db = new Database(sqlite);
    try {
      db.exec(readFileSync(join(project, 'migrations', '0001_init.sql'), 'utf8'));
      db.exec("INSERT INTO user_settings VALUES ('onboardingCompleted','true'),('showCompanion','true'),('trackingEnabled','false')");
      if (mode === 'setup') db.exec("UPDATE user_settings SET value='false' WHERE key IN ('onboardingCompleted','showCompanion')");
      if (mode === 'local') db.exec(`INSERT INTO focus_sessions
        (id, task_title, started_at, resumed_at, planned_minutes, accumulated_seconds, status)
        VALUES ('b21bf9cd-ddc2-4408-bb64-2ee654d38a81','Test interruption','2025-01-01T00:00:00Z','2025-01-01T00:01:00Z',25,97,'running')`);
      db.prepare('INSERT INTO tasks(id, title, created_at) VALUES (?, ?, ?)').run(
        '56f05a14-5ea4-44e8-9486-58d476261829', 'Prepare the project outline', new Date().toISOString()
      );
    } finally { db.close(); }
  }

  require('./profile-windows.cjs').isolateIntegrations();
  dialog.showErrorBox = (_title, message) => { console.error(message); app.exit(1); };
  app.on('browser-window-created', (_event, win) => {
    win.show = win.showInactive = win.focus = () => {};
    win.webContents.setBackgroundThrottling(false);
    win.webContents.on('did-start-navigation', e => console.log('Navigation', e.url));
    win.webContents.on('render-process-gone', (_event, details) => console.error('Renderer exited', details.reason));
    win.webContents.on('did-finish-load', () => console.log('Loaded', win.webContents.getURL()));
    win.webContents.on('console-message', details => {
      if (details.level === 'error') console.error('Renderer', details.message);
    });
    win.webContents.on('did-fail-load', (_event, code, message) => console.error('Renderer load failed', code, message));
  });

  const check = async () => {
    const waitFor = async (find, label) => {
      const deadline = Date.now() + 65000;
      do {
        const result = await find();
        if (result) return result;
        await delay(100);
      } while (Date.now() < deadline);
      const windows = BrowserWindow.getAllWindows().map(w => [w.webContents.getURL(), w.webContents.isLoadingMainFrame()]);
      throw new Error('Timed out waiting for ' + label + ' in ' + JSON.stringify(windows));
    };
    const renderer = file => BrowserWindow.getAllWindows().find(win =>
      !win.webContents.isLoadingMainFrame() && win.webContents.getURL().endsWith('/' + file));
    const window = await waitFor(() => renderer('index.html'), 'main window');
    const evaluate = code => window.webContents.executeJavaScript(code);
    const capture = async (win, name) => {
      const folder = process.env.CYS_SMOKE_SCREENSHOTS;
      if (!folder) return;
      // Hidden windows can return the previous surface until a capture requests a frame.
      await win.webContents.capturePage(undefined, { stayHidden: true });
      win.webContents.invalidate();
      await delay(350);
      const image = await win.webContents.capturePage(undefined, { stayHidden: true });
      assert.ok(!image.isEmpty(), 'Expected an image from ' + name);
      writeFileSync(join(folder, name + '.png'), image.toPNG());
    };
    const status = await evaluate("window.cys.account({ action: 'status' })");
    assert.equal(status.mode, mode === 'setup' ? 'local' : mode);
    assert.equal(status.hasLocal, mode !== 'locked');
    assert.ok(!Object.keys(status).some(key => /token|password/i.test(key)));
    if (mode === 'locked') {
      await waitFor(() => evaluate("!!document.querySelector('#account-title')"), 'sign-in screen');
      assert.equal(await evaluate("window.cys.getDashboard().then(() => false, () => true)"), true);
      assert.equal(await evaluate("window.cys.account({action:'openLocal'}).then(value=>value.mode)"), 'locked');
      assert.equal(BrowserWindow.getAllWindows().length, 1);
      assert.ok(!existsSync(sqlite) && !existsSync(join(profile, 'backups')));
    } else if (mode === 'setup') {
      await waitFor(() => evaluate("!!document.querySelector('#setup-title')"), 'first-run setup');
      assert.equal(await evaluate("!!document.querySelector('.side-rail')"), false);
      await capture(window, 'setup');
      await evaluate("window.cys.scout('Add a task called Original priority')");
      const first = await evaluate("window.cys.getDailyPlan().then(p=>p.primaryTaskId)");
      assert.ok(first);
      await evaluate(`localStorage.setItem('cys_onboarding_draft', JSON.stringify({
        step: 5, taskTitle: 'Draft to keep', workspacePreset: 'study', preferredName: 'Sam'
      }))`);
      await new Promise(resolve => {
        window.webContents.once('did-finish-load', resolve);
        window.webContents.reload();
      });
      await waitFor(() => evaluate("document.querySelector('#setup-title') && document.querySelector('form input').value === 'Sam'"), 'previous draft');
      await evaluate("document.querySelector('form .account-submit').click()");
      await waitFor(() => evaluate("document.querySelector('.ws-picker')?.value === 'starter-study'"), 'chosen workspace');
      const plan = await evaluate("window.cys.getDailyPlan()");
      assert.equal(plan.primaryTaskId, first);
      assert.deepEqual(plan.items.map(x=>x.title).sort(), ['Draft to keep','Original priority']);
      assert.equal(await evaluate("window.cys.getSettings().then(s=>s.trackingEnabled || s.captureWindowTitles)"), false);
      assert.equal(await evaluate("window.cys.getDashboard().then(d=>d.activeSession)"), null);
      assert.equal(await evaluate("window.cys.completeSetup(null).then(()=>false,()=>true)"), true);
    } else {
      assert.equal(await evaluate("window.cys.getSettings().then(value=>value.onboardingCompleted)"), true);
      const recovered = await evaluate("window.cys.getDashboard().then(value=>value.activeSession)");
      assert.equal(recovered.status, 'paused');
      assert.equal(recovered.accumulatedSeconds, 112);
      await waitFor(() => evaluate("!!document.querySelector('.side-timer')"), 'recovered timer in Today');
      await evaluate("window.cys.endFocus(false)");
      await waitFor(() => evaluate("!document.querySelector('.side-timer')"), 'ended recovery');
      await waitFor(() => evaluate("!!document.querySelector('nav, #main-content, .app-shell')"), 'workspace');
      const scout = await waitFor(() => renderer('companion.html'), 'desktop Scout');
      assert.equal(scout.webContents.session, window.webContents.session);
      assert.equal(await scout.webContents.executeJavaScript("window.cys.account({action:'status'}).then(()=>false,()=>true)"), true);
      await waitFor(() => evaluate("document.querySelectorAll('.preset-link').length"), 'workspace choices');
      assert.equal(await evaluate("document.querySelectorAll('.side-rail nav button').length"), 7);
      await capture(window, 'local');
      await capture(scout, 'scout');
      const ask = text => evaluate('window.cys.scout(' + JSON.stringify(text) + ')');
      const inScout = code => scout.webContents.executeJavaScript(code);
      await waitFor(() => inScout("!!document.querySelector('.scout-open')"), 'compact Scout');
      await inScout("document.querySelector('.scout-open').click()");
      await waitFor(() => inScout("!!document.querySelector('.scout-form')"), 'Scout editor');
      assert.ok(scout.getBounds().width > 270);
      await capture(scout, 'chat');
      const checkVoiceSettings = await checkDictation(evaluate, inScout, waitFor);
      await inScout("document.querySelector('[aria-label=Collapse]').click()");
      const reply = await ask('Add a task: Sketch the first draft');
      assert.match(reply.message, /Sketch the first draft/);
      const first = await evaluate("window.cys.getDailyPlan().then(p => p.primaryTaskId)");
      assert.ok(first);
      const prep = await ask('Start my study workspace');
      assert.equal(prep.work.taskId, first);
      await waitFor(() => evaluate("!!document.querySelector('.ws-picker')"), 'workspaces page');
      await capture(window, 'workspace');
      await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Review launch')).click()");
      await waitFor(() => evaluate("document.body.textContent.includes('Review your session')"), 'review before launch');
      assert.equal(await evaluate("window.cys.getDashboard().then(d=>d.activeSession)"), null);
      await capture(window, 'review');
      // No resources are configured for this disposable, path-free workspace.
      assert.ok(await evaluate("document.body.textContent.includes('Only your focus timer will start')"));
      await evaluate("Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Confirm and start')).click()");
      const started = await waitFor(() => evaluate("window.cys.getDashboard().then(d=>d.activeSession)"), 'confirmed focus session');
      assert.equal(started.taskId, first);
      await ask('Take a break');
      assert.equal(await evaluate("window.cys.getDashboard().then(d=>d.activeSession.status)"), 'paused');
      await ask('Resume work');
      assert.equal(await evaluate("window.cys.getDashboard().then(d=>d.activeSession.id)"), started.id);
      await evaluate("window.cys.endFocus(false)");
      for (const name of ['Scout','Projects','Planner','Insights','Settings','Today']) {
        await evaluate(`Array.from(document.querySelectorAll('.side-rail nav button')).find(b=>b.textContent==='${name}').click()`);
        await waitFor(() => evaluate(`document.querySelector('.desk-head strong')?.textContent === '${name}' && !document.querySelector('.page-content[role=status]')`), name);
        if (name === 'Scout') await checkVoiceSettings();
      }
      await capture(window, 'today');
      const Database = require('better-sqlite3');
      const db = new Database(sqlite, { readonly: true });
      try {
        assert.equal(db.prepare("SELECT COUNT(*) FROM tasks WHERE title='Prepare the project outline' AND status='todo'").pluck().get(), 1);
      } finally { db.close(); }
    }
    if (mode === 'locked') await capture(window, mode);
    console.log('CYS_ACCOUNT_PASS ' + mode);
    app.quit();
  };

  require(entry);
  app.whenReady().then(check).catch(error => { console.error(error); app.exit(1); });
}
