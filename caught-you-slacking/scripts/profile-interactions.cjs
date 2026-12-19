'use strict';
// Disposable test windows only. No additional renderer bridge or production IPC.
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { installProvider: install } = require('./smoke-dictation.cjs');

// Execute each action and observe its own result in the renderer. The interval
// excludes round trips to the driver and includes layout of the usable control.
function interact(action) {
  const find = selector => document.querySelector(selector);
  const button = (parent, label) => [...document.querySelectorAll(parent + ' button')]
    .find(b => b.textContent.trim() === label && !b.disabled);
  const nav = name => button('.side-rail nav', name);
  const input = () => find('.scout-form textarea:enabled');
  const mic = () => find('.scout-form button[aria-label="Talk to Scout"]:enabled');
  const active = () => find('button.mic-on');
  const review = () => button('.workbench', 'Review launch');
  const compact = () => find('.scout-open');
  const actions = {
    compact: [null, compact],
    expand: [compact, input],
    collapse: [() => find('[aria-label=Collapse]'), compact],
    chat: [() => nav('Scout'), () => find('.voice-settings')?.textContent.includes('Test English') && input()],
    workspace: [() => nav('Workspaces'), review],
    review: [review, () => find('.workbench h1')?.textContent === 'Review your session'
      && find('.ws-sheet')?.textContent.includes('Only your focus timer will start')
      && button('.ws-sheet', 'Confirm and start')],
    record: [mic, active],
    stop: [active, () => input()?.value === 'Synthetic draft' && find('.chat-send:enabled')],
    cancel: [() => find('[aria-label="Cancel voice"]'), () => input()?.value === 'Synthetic draft' && mic()]
  };
  const [trigger, done] = actions[action];
  return new Promise((resolve, reject) => {
    const target = trigger?.();
    if (trigger && !target) return reject(new Error('Missing control for ' + action));
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, characterData: true });
    const timeout = setTimeout(() => {
      observer.disconnect();
      reject(new Error('Timed out waiting for ' + action));
    }, 30000);
    const start = performance.now();
    function check() {
      const ready = done();
      if (!ready || !ready.getClientRects().length) return;
      clearTimeout(timeout);
      observer.disconnect();
      resolve(Math.round((performance.now() - start) * 10) / 10);
    }
    target?.click();
    check();
  });
}

// Installed after idle, before the first expansion. Count newly registered
// global handlers and outstanding timers, without keeping callbacks alive.
// Preload subscriptions and Chromium's internal timers aren't observable here.
function countActivity() {
  const timers = new Set();
  const listeners = new Set();
  const ids = new WeakMap();
  let index = 0;
  for (const host of [document, window]) {
    const key = (type, fn, options) => {
      if (!ids.has(fn)) ids.set(fn, ++index);
      return [host === window, type, ids.get(fn), !!(options === true || options?.capture)].join('/');
    };
    const add = host.addEventListener.bind(host);
    const remove = host.removeEventListener.bind(host);
    host.addEventListener = (type, fn, options) => {
      add(type, fn, options);
      if (fn && !options?.once && !options?.signal) listeners.add(key(type, fn, options));
    };
    host.removeEventListener = (type, fn, options) => {
      remove(type, fn, options);
      if (fn) listeners.delete(key(type, fn, options));
    };
  }
  for (const type of ['Timeout', 'Interval']) {
    const schedule = window['set' + type].bind(window);
    const clear = window['clear' + type].bind(window);
    window['set' + type] = (callback, ms, ...args) => {
      if (typeof callback !== 'function') return schedule(callback, ms, ...args);
      const id = schedule(() => {
        if (type === 'Timeout') timers.delete(id);
        callback.apply(window, args);
      }, ms);
      timers.add(id);
      return id;
    };
    window['clear' + type] = id => { timers.delete(id); clear(id); };
  }
  window.readProfileActivity = () => ({ timers: timers.size, listeners: listeners.size });
}

async function exercise({ main, companion, mode, mock, sample, idle, getHelperCount }) {
  const run = (win, action) => win.webContents.executeJavaScript('(' + interact + ')(' + JSON.stringify(action) + ')');
  if (mode === 'returning') {
    const chatMs = await run(main, 'chat');
    const workspaceMs = await run(main, 'workspace');
    const reviewMs = await run(main, 'review');
    assert.equal(await main.webContents.executeJavaScript('window.cys.getDashboard().then(d => !!d.activeSession)'), false);
    assert.equal(mock.lists, 0);
    return { chatMs, workspaceMs, reviewMs, workspaceReviewMs: +(workspaceMs + reviewMs).toFixed(1) };
  }
  assert.equal(mode, 'desktop');
  const { BrowserWindow } = require('electron');
  const scout = action => {
    console.log('PROFILE_STAGE ' + action);
    return run(companion, action);
  };
  const evaluate = code => companion.webContents.executeJavaScript(code);
  await scout('compact');
  assert.ok(main.isVisible() && companion.isVisible(), 'Expected visible Today and floating Scout.');
  await sample('compact');
  await idle();
  console.log('PROFILE_STAGE activity');
  if (companion.isDestroyed()) throw new Error('companion closed');
  await evaluate('(' + countActivity + ')()');
  const activity = async () => {
    // Let React release listeners and install the next compact idle timer.
    await delay(150);
    return { windows: BrowserWindow.getAllWindows().length, helpers: getHelperCount(),
      ...await evaluate('window.readProfileActivity()') };
  };

  const openMs = [];
  const closeMs = [];
  let first;
  let reserveToReadyMs;
  let stopToDraftMs;
  let retryMs;
  for (let i = 0; i < 10; ++i) {
    openMs.push(await scout('expand'));
    if (!i) {
      await sample('expanded');
      mock.transcript = 'Synthetic draft';
      reserveToReadyMs = await scout('record');
      for (let n = 1; n <= 4; ++n) {
        await delay(250);
        await sample('recording' + n);
      }
      stopToDraftMs = await scout('stop');
      await sample('draft');
      await scout('record');
      await scout('cancel');
      // Another successful reservation proves cancellation gave up ownership.
      retryMs = await scout('record');
      await scout('cancel');
      assert.equal(mock.captures, 1);
      assert.equal(mock.active, 0);
      await delay(1000);
      await sample('released');
    }
    closeMs.push(await scout('collapse'));
    if (!i) {
      first = await activity();
      await sample('collapsed');
    }
  }
  const last = await activity();
  await sample('collapsed10');
  companion.hide();
  await delay(1000);
  assert.ok(!companion.isVisible(), 'Companion remained visible.');
  await sample('hidden');
  companion.showInactive();
  await scout('compact');
  await delay(500);
  assert.ok(companion.isVisible(), 'Companion did not reopen.');
  await sample('reopened');

  return {
    openMs, closeMs, first, last,
    noGrowth: Object.keys(first).every(key => last[key] <= first[key]),
    synthetic: { reserveToReadyMs, stopToDraftMs, retryMs, activeWorkers: mock.active, captures: mock.captures }
  };
}

// A spinner or blank account gate never qualifies. Check controlled state after
// painting, then clear the synthetic edit without sending, signing in or saving.
async function checkControl(screen) {
  const frame = () => new Promise(resolve=>requestAnimationFrame(resolve));
  const selector = screen==='locked' ? '.account-access input[name=email], .account-access details summary'
    : screen==='core' ? '.scout-setup input[autocomplete=nickname]' : '.day .scout-form textarea';
  let el;
  do {
    await frame();
    el = document.querySelector(selector);
  } while (!el || el.disabled || !el.checkVisibility() || el.getBoundingClientRect().width===0);
  await frame();
  const visible = performance.now();
  const kind = el.tagName;
  if (kind==='SUMMARY') {
    el.click();
    await frame();
    if (!el.parentElement.open) throw Error('control');
    el.click();
  } else {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el),'value').set;
    const edit = value => {
      setter.call(el,value);
      el.dispatchEvent(new Event('input',{bubbles:true}));
    };
    const original = el.value;
    el.focus({preventScroll:true});
    edit('x');
    await frame();
    if (!el.isConnected || el.value!=='x' || el.disabled ||
        (kind==='TEXTAREA' && !document.querySelector('.chat-send:enabled'))) throw Error('control');
    edit(original);
  }
  const accepted = performance.now();
  const nav = performance.getEntriesByType('navigation')[0];
  const resources = performance.getEntriesByType('resource').filter(r=>r.name.startsWith('file:'));
  const paint = performance.getEntriesByName('first-contentful-paint')[0];
  const n = value => Math.round(value);
  return { kind, visible:n(visible), accepted:n(accepted), since:n(performance.now()),
    responseStart:n(nav.responseStart),responseEnd:n(nav.responseEnd),interactive:n(nav.domInteractive),
    domContent:n(nav.domContentLoadedEventEnd),fcp:paint?n(paint.startTime):null,
    resources:resources.length, lastResource:n(Math.max(0,...resources.map(r=>r.responseEnd))),
    scriptMs:n(resources.filter(r=>r.initiatorType==='script').reduce((sum,r)=>sum+r.duration,0)) };
}

module.exports = { install, exercise, checkControl };
