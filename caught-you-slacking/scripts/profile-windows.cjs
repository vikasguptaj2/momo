'use strict';
// Parent owns disposable profiles. The measured launches use a production build,
// never the development server. A "first" launch does not flush OS caches.
const {spawn, spawnSync} = require('node:child_process');
const {randomUUID} = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const project = path.resolve(__dirname, '..');
const entry = path.join(project, 'out/main/index.js');
const parent = path.resolve(os.tmpdir());
const modes = ['core', 'returning', 'desktop', 'locked'];
const marker = '.scout-disposable';
const mib = bytes => Math.round(bytes / 1048576);
const ns = () => process.hrtime.bigint();

function options(args) {
  const get = key => args.find(arg => arg.startsWith('--' + key + '='))?.split('=')[1];
  const mode = get('profile');
  const pairs = Number(get('pairs') ?? 1);
  const windows = Number(get('idle-windows') ?? 0);
  if (!modes.includes(mode) || !Number.isInteger(pairs) || pairs < 1 || pairs > 10 ||
      !Number.isInteger(windows) || windows < 0 || windows > 3 || windows > pairs || mode === 'locked' && windows) {
    throw new Error('Choose --profile=core|returning|desktop|locked, --pairs=1..10 and --idle-windows=0..3.');
  }
  if (args.includes('--assert-budget')) throw new Error('Run --assert-budget separately with the original probe.');
  const trace = args.includes('--trace-startup-costs');
  const software = args.includes('--compare-software');
  if (software && !trace) throw new Error('Use the software comparison only for a separate trace.');
  return {mode, pairs, windows, ...(trace && {trace,software})};
}

function verify(root, nonce) {
  if (typeof root !== 'string' || !/^[a-f0-9-]{36}$/.test(nonce ?? '') ||
      path.dirname(path.resolve(root)) !== parent || !/^cys-perf-probe-[A-Za-z0-9]{6}$/.test(path.basename(root)) ||
      fs.lstatSync(root).isSymbolicLink() || fs.readFileSync(path.join(root, marker), 'utf8') !== nonce ||
      fs.existsSync(path.join(root,'account.bin'))) throw new Error('Refusing a non-fixture profile.');
}

function fixture(mode) {
  const root = fs.mkdtempSync(path.join(parent, 'cys-perf-probe-'));
  const nonce = randomUUID();
  fs.writeFileSync(path.join(root, marker), nonce, {flag:'wx'});
  const dispose = () => {
    verify(root, nonce);
    fs.rmSync(root, {recursive:true, force:true, maxRetries:10, retryDelay:250});
  };
  try {
    verify(root, nonce);
    if (mode === 'desktop' || mode === 'returning') {
      const {DatabaseSync} = require('node:sqlite');
      const db = new DatabaseSync(path.join(root,'caught-you-slacking.sqlite'));
      try {
        db.exec(fs.readFileSync(path.join(project,'migrations/0001_init.sql'),'utf8'));
        db.exec('BEGIN');
        const pref = db.prepare('INSERT INTO user_settings VALUES (?,?)');
        for (const [key,value] of Object.entries({
          onboardingCompleted:true, showCompanion:mode === 'desktop', trackingEnabled:false, captureWindowTitles:false
        })) pref.run(key, JSON.stringify(value));
        const task = db.prepare('INSERT INTO tasks VALUES (?,?,?,?)');
        const session = db.prepare("INSERT INTO focus_sessions VALUES (?,?,?,?,NULL,?,25,1500,'completed')");
        const anchor = Date.UTC(2025,0,1);
        for (let i=0; i<180; ++i) {
          const id = '56f05a14-5ea4-44e8-9486-' + String(i).padStart(12,'0');
          const title = 'Fixture task ' + i;
          const start = anchor + i * 86400000;
          task.run(id,title,new Date(start).toISOString(),i<150?new Date(start+7200000).toISOString():null);
          for (let j=0; j<4; ++j) {
            const time = start+j*1800000;
            session.run('365d05a4-0000-4ae8-8c01-'+String(4*i+j).padStart(12,'0'),id,title,
              new Date(time).toISOString(),new Date(time+1500000).toISOString());
          }
        }
        db.exec('COMMIT');
      } finally { db.close(); }
    }
    return {root,nonce,dispose};
  } catch (error) { dispose(); throw error; }
}

function launch(config, profile, sampler, idleWindows) {
  verify(profile.root, profile.nonce);
  const env = {...process.env};
  for (const key of Object.keys(env)) {
    if (/^(ELECTRON_|CYS_|NODE_OPTIONS|MAIN_VITE_|SUPABASE_|CLOUDINARY_)/i.test(key)) delete env[key];
  }
  Object.assign(env, {
    CYS_TEST_ROOT:profile.root, CYS_TEST_NONCE:profile.nonce, CYS_TEST_MODE:config.mode,
    ...(config.trace && {CYS_TEST_TRACE:config.software?'software':'hardware-default'}),
    CYS_TEST_COUNTER:sampler.exe, CYS_TEST_IDLE:String(idleWindows)
  });
  const electron = require('electron');
  const freeMiB = mib(os.freemem());
  const started = ns();
  env.CYS_TEST_NS = String(started);
  const child = spawn(electron,[path.join(__dirname,'profile-child.cjs'),'--user-data-dir='+profile.root,
    '--disable-background-networking'],{cwd:project,env,windowsHide:true,stdio:['ignore','pipe','ignore']});
  return new Promise(resolve => {
    let result, stage = 'bootstrap', buffer = '', legacyMs;
    const elapsed = () => Math.round(Number(ns()-started)/1e6);
    const timeout = setTimeout(() => {
      stage = 'timeout-' + stage;
      if (child.pid && child.exitCode === null) spawnSync('taskkill.exe',['/pid',String(child.pid),'/t','/f'],{windowsHide:true,stdio:'ignore'});
    }, 150000 + idleWindows*85000);
    child.stdout.setEncoding('utf8').on('data',chunk => {
      const lines = (buffer+chunk).split(/\r?\n/);
      buffer = lines.pop();
      for (const line of lines) {
        if (line.startsWith('[CYS_PERF_PROBE_READY] ')) legacyMs = elapsed();
        if (/^PROFILE_LINE \d+$/.test(line)) stage += '-' + line.slice(13);
        if (/^PROFILE_STAGE [a-z-]+$/.test(line)) stage = line.split(' ')[1];
        if (line.startsWith('PROFILE_DATA ')) {
          try { result = JSON.parse(line.slice(13)); } catch { stage = 'malformed'; }
        }
      }
    });
    child.once('error',()=>{stage='spawn';});
    child.once('close',code=>{
      clearTimeout(timeout);
      resolve({freeMiB,legacyMs,...result,...(code===0 && result && !stage.startsWith('timeout') ? {} : {failure:stage})});
    });
  });
}

async function run(args) {
  const config = options(args);
  if (!fs.existsSync(entry)) throw new Error('Build the app before profiling.');
  const sampler = require('./profile-metrics.cjs').buildSampler();
  const machine = {os:os.release(),arch:os.arch(),cpu:os.cpus()[0].model,logical:os.cpus().length,
    ramMiB:mib(os.totalmem()),node:process.version,electron:require('electron/package.json').version};
  const list = [];
  try {
    for (let pair=1; pair<=config.pairs; ++pair) {
      const temp = fixture(config.mode);
      try {
        for (const pass of (['core','returning'].includes(config.mode) ? ['first','repeat'] : ['first'])) {
          const idle = (pass==='repeat' || config.mode==='desktop') && pair<=config.windows ? 1 : 0;
          const row = {mode:config.mode,pair,pass,...await launch(config,temp,sampler,idle)};
          list.push(row);
          console.log(JSON.stringify(row));
          if (row.failure && pass==='first') {
            if (['core','returning'].includes(config.mode)) {
              const skipped = {mode:config.mode,pair,pass:'repeat',failure:'skipped-first-failed'};
              list.push(skipped);
              console.log(JSON.stringify(skipped));
            }
            break;
          }
        }
      } finally { temp.dispose(); }
    }
  } finally { sampler.cleanup(); }
  console.log(JSON.stringify({machine,config,failures:list.filter(r=>r.failure).length}));
  if (list.some(row=>row.failure)) process.exitCode=1;
}
// Installed only in disposable test children before the application is loaded.
function isolateIntegrations() {
  const {app, Notification, shell} = require('electron');
  if (!process.versions.electron || app.isReady() || app.isPackaged) throw Error('Invalid test process');
  globalThis.fetch = shell.openExternal = shell.openPath = async () => { throw Error('Fixture offline'); };
  Notification.isSupported = () => false;
  require('node:net').Server.prototype.listen = function () {
    queueMicrotask(() => this.emit('error', Object.assign(Error('Disabled in fixture'),{code:'EADDRINUSE'})));
    return this;
  };
  app.on('session-created', profile => {
    profile.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},(_,done)=>done({cancel:true}));
  });
}
module.exports = {options, verify, fixture, run, modes, project, entry, isolateIntegrations};
