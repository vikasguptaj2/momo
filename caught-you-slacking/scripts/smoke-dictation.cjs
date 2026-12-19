'use strict';
// Test-only provider responses. Chromium supplies synthetic audio, never a hardware microphone.
// Keep the actual renderer, preload, sender checks, permission handler and voice controller.
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const processes = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');

function installProvider(app) {
  assert.ok(!app.isReady(), 'Install synthetic capture before Chromium starts.');
  app.commandLine.appendSwitch('use-fake-device-for-media-stream');
  const original = processes.spawn;
  const mock = { transcript: '', captures: 0, lists: 0, active: 0 };
  processes.spawn = (file, args, options) => {
    if (!/ScoutVoice\.exe$/i.test(file) || args[0] === 'presence') return original(file, args, options);
    mock.active++;
    const child = Object.assign(new EventEmitter(), {
      stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(),
      kill() { child.emit('close', null); return true; }
    });
    child.once('close', () => { mock.active--; });
    let bytes = 0;
    child.stdin.on('data', b => { bytes += b.length; });
    child.stdin.on('end', () => {
      if (args[0] === 'recognizers') child.stdout.write('[{"id":"test-en","locale":"en-IN","name":"Test English"}]');
      if (args[0] === 'voices') mock.lists++;
      if (args[0] === 'listen') {
        assert.ok(bytes > 0 && bytes % 2 === 0 && bytes <= 640000);
        mock.captures++;
        child.stdout.write(mock.transcript);
      }
      child.emit('close', 0);
    });
    return child;
  };
  return mock;
}

module.exports = function install(app) {
  const mock = installProvider(app);
  return async (evaluate, inScout, waitFor) => {
    const field = 'document.querySelector(".scout-form textarea")';
    const mic = 'document.querySelector(".scout-form button[aria-label=\\"Talk to Scout\\"]")';
    const set = async value => evaluate('(() => { const el=' + field + '; Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(el,' +
      JSON.stringify(value) + '); el.dispatchEvent(new Event("input",{bubbles:true})); })()');
    await set('Add a task');
    await evaluate('document.querySelector(".chat-send").click()');
    await waitFor(() => evaluate(field + '.value === "Add a task " && !' + field + '.disabled'), 'task command draft');

    // The profile is unlocked, but neither window has yet reserved a microphone.
    const denied = 'navigator.mediaDevices.getUserMedia({audio:true}).then(s=>{s.getTracks().forEach(t=>t.stop());return false}, e=>e.name==="NotAllowedError")';
    assert.equal(await evaluate(denied), true);
    await evaluate(mic + '.click()');
    await waitFor(() => evaluate('!!document.querySelector(".mic-on")'), 'first window recording');
    assert.equal(await inScout(denied), true);
    await inScout(mic + '.click()');
    await waitFor(() => inScout('document.querySelector(".chat-note")?.textContent.includes("busy")'), 'second window busy');
    const deferred = await inScout('window.cys.scout("Start my study workspace")');
    assert.equal(deferred.work, undefined);
    assert.equal(deferred.draft, 'Start my study workspace');
    assert.equal(await evaluate('!!document.querySelector(".mic-on")'), true);
    await evaluate('window.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape"}))');
    await waitFor(() => evaluate('!' + field + '.disabled && !document.querySelector(".mic-on")'), 'Escape releases mic');
    assert.equal(await evaluate(field + '.value'), 'Add a task ');
    assert.equal(await evaluate(denied), true);
    await inScout(mic + '.click()');
    await waitFor(() => inScout('!!document.querySelector(".mic-on")'), 'mic available after Escape');
    await inScout('window.dispatchEvent(new Event("blur"))');
    await waitFor(() => inScout('!' + field + '.disabled'), 'blur releases mic');
    assert.equal(mock.captures, 0);

    async function dictate(run, text, hold = false) {
      mock.transcript = text;
      const key = type => run('window.dispatchEvent(new KeyboardEvent("' + type + '",{code:"KeyM",altKey:true}))');
      if (hold) await key('keydown');
      else await run(mic + '.click()');
      await waitFor(async () => {
        const state = await run('document.querySelector(".chat-note")?.textContent || ""');
        if (/unavailable|not available|could not|install|failed/i.test(state)) throw new Error(state);
        return run('!!document.querySelector(".mic-on")');
      }, 'capture indicator');
      await delay(550);
      if (hold) await key('keyup');
      else await run('document.querySelector(".mic-on").click()');
      await waitFor(() => run('!!document.querySelector(".chat-send") && !' + field + '.disabled'), 'transcript review');
    }
    await dictate(evaluate, 'Read chapter 3');
    const prefixed = await evaluate(field + '.value');
    await set('');
    const long = 'a'.repeat(503);
    await dictate(evaluate, long, true);
    const full = await evaluate(field + '.value.length');
    assert.deepEqual([prefixed, full], ['Add a task Read chapter 3', 503]);
    assert.equal(await evaluate('document.querySelector(".chat-send").disabled'), true);
    assert.equal(await evaluate("window.cys.getDailyPlan().then(p=>p.items.length)"), 0);
    await evaluate('document.querySelector(".chat-note button").click()');
    assert.equal(await evaluate(field + '.value'), '');
    assert.equal(await evaluate('document.querySelector(".chat-send").disabled'), true);
    await set('Add a task Chapter X today');
    await evaluate(field + '.setSelectionRange(19,20)');
    await dictate(evaluate, 'तीन');
    assert.equal(await evaluate(field + '.value'), 'Add a task Chapter तीन today');
    await set('');
    await dictate(inScout, 'Start my study workspace', true);
    assert.equal(await inScout(field + '.value'), 'Start my study workspace');
    assert.equal(await evaluate('!!document.querySelector(".ws-picker")'), false);
    assert.equal(mock.captures, 4);
    assert.equal(mock.lists, 0);
    return async () => {
      await waitFor(() => evaluate('document.querySelector(".voice-settings")?.textContent.includes("Test English")'), 'installed recognizers');
      assert.equal(await evaluate('document.querySelector(".voice-settings input[type=checkbox]").checked'), false);
      assert.equal(mock.lists, 0);
    };
  };
};
module.exports.installProvider = installProvider;
