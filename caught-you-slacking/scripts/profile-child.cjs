'use strict';
// Test launcher only. No bypasses or test IPC in the shipped application.
const now = () => Math.round(Number(process.hrtime.bigint() - BigInt(process.env.CYS_TEST_NS)) / 1e6);
const phases = { bootstrap: now() };
const { app, BrowserWindow, ipcMain, dialog, Tray } = require('electron');
const { join } = require('node:path');
const { freemem } = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { project, entry, modes, verify } = require('./profile-windows.cjs');
const { CYS_TEST_ROOT: root, CYS_TEST_MODE: mode, CYS_TEST_IDLE: idleCount } = process.env;
const stage = name => console.log('PROFILE_STAGE ' + name);
verify(root, process.env.CYS_TEST_NONCE);
if (app.isPackaged || !modes.includes(mode) || app.getPath('userData') !== root) throw Error('Invalid fixture');
app.setPath('sessionData',root);
app.setAppLogsPath(root);
app.getAppPath = () => project;
if (mode === 'core' || mode === 'returning') Object.assign(process.env,{
  CYS_PERF_PROBE:'1', CYS_DIAGNOSTICS_USER_DATA:root, CYS_PERF_PROBE_HOLD_MS:'120000'
});
const metrics = require('./profile-metrics.cjs').createMetrics(app, process.env.CYS_TEST_COUNTER);
const interactions = require('./profile-interactions.cjs');
const mock = ['desktop','returning'].includes(mode) ? interactions.install(app) : null;
const report = {phases, ipc:{}, samples:[], idle:[]};
// Extra experiments are kept out of matched runs. Capture only bounded numeric
// samples and allowlisted package labels; no raw Chromium trace or filenames.
if (process.env.CYS_TEST_TRACE) {
  if (process.env.CYS_TEST_TRACE==='software') app.disableHardwareAcceleration();
  report.trace = {backend:process.env.CYS_TEST_TRACE, frames:[], packages:{}};
  const tick = setInterval(()=>{
    if (!app.isReady()) return;
    if (phases.dom || report.trace.frames.length >= 180) return clearInterval(tick);
    const frame = {ms:now(),free:Math.round(freemem()/1048576)};
    for (const type of ['Browser','GPU','Tab','Utility']) {
      const rows=app.getAppMetrics().filter(p=>p.type===type);
      if (rows.length) frame[type]=rows.map(p=>[Math.round(p.memory.workingSetSize/1024),
        p.cpu.cumulativeCPUUsage == null ? null : Math.round(p.cpu.cumulativeCPUUsage*1000)]);
    }
    report.trace.frames.push(frame);
  },250).unref();
}
const setMenu = Tray.prototype.setContextMenu;
Tray.prototype.setContextMenu = function (...args) {
  const result = setMenu.apply(this,args);
  report.tray = true;
  return result;
};
const mark = label => { phases[label] ??= now(); };
const fail = reason => { stage(reason); app.exit(1); };
dialog.showErrorBox = () => fail('dialog');
require('./profile-windows.cjs').isolateIntegrations();
app.on('session-created', profile => {
  profile.webRequest.onCompleted({urls:['file://*/*']},info=>{
    if (info.webContentsId !== main?.webContents.id || phases.dom) return;
    const group = ['mainFrame','stylesheet','script'].includes(info.resourceType) ? info.resourceType : 'other';
    const asset = (report.files ??= {})[group] ??= {first:now(),count:0};
    asset.last=now();
    ++asset.count;
  });
  profile.registerPreloadScript({type:'frame', filePath:join(__dirname,'profile-preload.cjs')});
});
const calls = report.ipc;
const record = (key,start) => {
  const group = calls[key] ??= {first:start,count:0,ms:0};
  ++group.count;
  group.ms += now()-start;
};
const handle = ipcMain.handle.bind(ipcMain);
const watched = new Set(['account:request','dashboard:get','settings:get','scout:preferences','profile:get',
  'companion:state','diagnostics:interactive','diagnostics:performance','p2:customization-effective']);
let main;
ipcMain.handle = (channel, handler) => {
  if (channel==='account:request') mark('profileSelected');
  if (!watched.has(channel)) return handle(channel,handler);
  handle(channel,(event,...args)=>{
    const start = now();
    if (channel==='diagnostics:interactive') mark('reactSignal');
    try { return handler(event,...args); }
    finally { record(channel,start); }
  });
};
const database = require('better-sqlite3');
const pragma = database.prototype.pragma;
database.prototype.pragma = function (name,...args) {
  const start = now();
  try { return pragma.call(this,name,...args); }
  finally { if (/^(integrity_check|quick_check)$/.test(name)) record(name,start); }
};
ipcMain.on('profile:preload',(event,ms)=>{
  if (event.sender !== main?.webContents) return;
  mark('preload');
  report.preloadFromNavigationMs = Math.round(ms);
});
app.on('browser-window-created',(_,win)=>{
  win.show = win.showInactive.bind(win);
  if (main) {
    win.once('closed',()=>mark('companionClosed'));
    win.webContents.once('render-process-gone',()=>mark('companionRendererGone'));
    return;
  }
  main = win;
  mark('window');
  const wc = win.webContents;
  wc.once('did-start-navigation',()=>mark('navigation'));
  wc.once('did-frame-navigate',()=>{
    mark('commit');
    const created=app.getAppMetrics().find(m=>m.pid===wc.getOSProcessId())?.creationTime;
    if (created) phases.rendererProcess = Math.round(now() - (Date.now()-created));
  });
  wc.once('dom-ready',()=>mark('dom'));
  wc.once('did-finish-load',()=>mark('load'));
  wc.once('render-process-gone',()=>fail('renderer-exit'));
  win.once('ready-to-show',()=>{mark('readyToShow'); if(mode==='returning') win.showInactive();});
});

async function measure() {
  stage('navigation');
  while (!main || !phases.load) await delay(10);
  const execute = code => main.webContents.executeJavaScript(code);
  stage('control');
  const renderer = await execute('('+interactions.checkControl+')('+JSON.stringify(mode)+')');
  const received = now();
  report.renderer = renderer;
  // Translate renderer-relative marks by the measured reply time. This adds
  // at most the IPC delivery delay; navigation timings remain on their own clock.
  phases.usable = received - renderer.since + renderer.visible;
  phases.input = received - renderer.since + renderer.accepted;
  report.maxLoopGapMs = maxGap;
  clearInterval(timer);
  report.freeAtInputMiB = Math.round(freemem()/1048576);
  const sample = async label => {const r=await metrics.sample(label); report.samples.push(r); return r;};
  await sample('input');
  report.startupIpc = structuredClone(calls);
  if (mode !== 'locked') {
    stage('diagnostics');
    const snapshot = await execute('window.cys.getPerformanceDiagnostics()');
    report.integrity = snapshot.database.integrity;
    if (report.integrity!=='ok') throw Error('integrity');
    report.main = snapshot.startup.phases;
    report.queryCount = snapshot.database.queryPerformance.totalQueries;
  }
  const idle = async () => {
    if (!Number(idleCount)) return;
    stage('idle');
    await delay(15000);
    await sample('settled');
    for (let i=0; i<Number(idleCount); ++i) {
      const window = await metrics.idle(60000);
      report.idle.push(window);
      if (!Number.isFinite(window.cpuPercent.total)) report.failure = 'incomplete-counters';
    }
  };
  if (mode!=='desktop') await idle();
  if (mock) {
    stage('exercise');
    const companion = BrowserWindow.getAllWindows().find(w=>w!==main);
    if(mode==='desktop') {
      if(!companion || !report.tray) throw Error('companion');
      while (companion.webContents.isLoadingMainFrame()) await delay(25);
    }
    report.actions = await interactions.exercise({main,companion,mode,mock,sample,idle,getHelperCount:()=>metrics.getHelperCount()});
    if (report.actions.noGrowth===false) report.failure='activity-growth';
    if (mode==='desktop' && !report.samples.every(s=>s.presence.count===1)) report.failure='incomplete-counters';
  }
  if (report.samples.some(s => !Number.isFinite(s.total.wsMiB))) report.failure='incomplete-counters';
  await metrics.close();
  console.log('PROFILE_DATA '+JSON.stringify(report));
  app.quit();
}

let last=now(),maxGap=0;
const timer=setInterval(()=>{const t=now();maxGap=Math.max(maxGap,t-last-50);last=t;},50);
app.whenReady().then(()=>{mark('electronReady');return measure();}).catch(async err=>{
  // Only emit fixed stage names or source line numbers. Errors can contain paths.
  const lines = Array.from(String(err.stack).matchAll(/profile-(?:interactions|child)\.cjs:(\d+)/g), m=>m[1]);
  const issues = ['destroyed','closed','script failed','timed out','syntax','cannot','assertion','typeerror','referenceerror'];
  report.failureInfo = {lines, kind:issues.find(part=>String(err).toLowerCase().includes(part))??'other'};
  await metrics.close().catch(()=>{});
  console.log('PROFILE_DATA '+JSON.stringify(report));
  app.exit(1);
});
stage('entry');
mark('entry');
if (report.trace) {
  const Module = require('node:module');
  const original = Module.prototype.require;
  Module.prototype.require = function (id) {
    if (!['drizzle-orm/better-sqlite3','drizzle-orm','drizzle-orm/sqlite-core','zod','better-sqlite3'].includes(id)) {
      return original.call(this,id);
    }
    const count=Object.keys(require.cache).length, start=now();
    const value=original.call(this,id);
    report.trace.packages[id] ??= {ms:now()-start, modules:Object.keys(require.cache).length-count};
    return value;
  };
  try { require(entry); } finally { Module.prototype.require=original; }
} else require(entry);
mark('moduleLoaded');
