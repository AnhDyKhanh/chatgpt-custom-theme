import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, connect } from 'node:net';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { spawn, fork, execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';

const read = file => readFileSync(new URL('./engine/' + file, import.meta.url), 'utf8');
export function bundle() {
  const presets = JSON.parse(read('presets.json'));
  return [
    '(() => {',
    'if (location.protocol !== "app:" || location.hostname !== "-" || self !== top ||',
    ' document.documentElement?.dataset.codexWindowType !== "electron" || !document.body || !document.querySelector("#root")) return "waiting";',
    'if (window.__gptCustomTheme) return "ready";',
    'const AGY = {mod:{}};',
    read('palette.js'),
    'const presets = ' + JSON.stringify(presets) + ';',
    'const stylesheet = ' + JSON.stringify(read('theme.css')) + ';',
    read('theme.js'),
    'return "ready"; })()'
  ].join('\n');
}

export function pageEndpoint(tab, port) {
  if (tab.type !== 'page' || !/^app:\/\/-\//.test(tab.url) || !/^[a-f0-9]+$/i.test(tab.id)) return;
  const url = 'ws://127.0.0.1:' + port + '/devtools/page/' + tab.id;
  if (url === tab.webSocketDebuggerUrl) return url;
}

export async function pages(profile) {
  const [port, path] = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').trim().split(/\r?\n/);
  if (!/^\d{1,5}$/.test(port) || !/^\/devtools\/browser\/[\da-f-]+$/i.test(path)) throw Error('Invalid CDP marker');
  const api = async route => {
    const result = await fetch('http://127.0.0.1:' + port + '/json/' + route,
      { redirect: 'error', signal: AbortSignal.timeout(1800) });
    if (!result.ok) throw Error('CDP unavailable');
    return result.json();
  };
  if ((await api('version')).webSocketDebuggerUrl !== 'ws://127.0.0.1:' + port + path)
    throw Error('CDP profile mismatch');
  return (await api('list')).map(t => pageEndpoint(t, port)).filter(Boolean);
}

export function evaluate(url, expression) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const timer = setTimeout(() => finish(Error('CDP timeout')), 6000);
    function finish(error, value) {
      clearTimeout(timer);
      socket.close();
      if (error) reject(error);
      else resolve(value);
    }
    socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate',
      params: { expression, returnByValue: true, awaitPromise: true, allowUnsafeEvalBlockedByCSP: false } }));
    socket.onmessage = event => {
      const { id, result, error } = JSON.parse(event.data);
      if (id !== 1) return;
      if (error || result.exceptionDetails) finish(Error(error?.message || result.exceptionDetails.exception?.description || 'Evaluation failed'));
      else finish(null, result.result.value);
    };
    socket.onerror = () => finish(Error('CDP disconnected'));
    socket.onclose = () => { clearTimeout(timer); reject(Error('CDP closed')); };
  });
}

const home = resolve(process.env.CHATGPT_THEME_HOME || join(process.env.LOCALAPPDATA || '.', 'ChatGPT-Custom-Theme'));
const profile = join(home, 'Profile');
const pipe = '\\\\.\\pipe\\gct-' + createHash('sha256').update(home.toLowerCase()).digest('hex').slice(0,24);
const ready = 'Theme ready. Settings > Appearance > Custom theme  |  Ctrl+Alt+T';

async function startApp() {
  const child = spawn('chatgpt-desktop.exe', ['--user-data-dir=' + profile,
    '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1'], {
    env: { ...process.env, CODEX_ELECTRON_USER_DATA_PATH: profile }, stdio: 'ignore'
  });
  await once(child,'spawn');
  child.unref();
}

// Keep one connection per window. Reload events trigger injection without polling its DOM.
function watchPage(url, payload, onReady) {
  const socket = new WebSocket(url);
  let retry, attempts = 0;
  function inject() {
    clearTimeout(retry);
    retry = null;
    if (socket.readyState !== WebSocket.OPEN) return;
    socket.send(JSON.stringify({id:2,method:'Runtime.evaluate',params:{
      expression:payload, returnByValue:true, allowUnsafeEvalBlockedByCSP:false
    }}));
  }
  socket.onopen = () => {
    socket.send(JSON.stringify({id:1,method:'Page.enable'}));
    inject();
  };
  socket.onmessage = ({data}) => {
    const {id,method,result} = JSON.parse(data);
    if (method === 'Page.domContentEventFired') {
      attempts = 0;
      inject();
    }
    if (id !== 2) return;
    if (result?.result?.value === 'ready') onReady();
    else if (!retry && ++attempts < 12) retry = setTimeout(inject, 1000);
  };
  socket.onclose = () => clearTimeout(retry);
  socket.onerror = () => socket.close();
  return socket;
}

async function watch() {
  const payload = bundle();
  const windows = new Map();
  const abort = new AbortController();
  const stop = () => abort.abort();
  const server = createServer(client => {
    client.setTimeout(10000, () => client.destroy());
    client.on('error', () => {});
    client.once('data', data => {
      if (data.toString() === 'stop') {
        server.once('stopped', () => client.end('Stopped'));
        stop();
      } else client.end('Running');
    });
  });
  await once(server.listen(pipe),'listening');
  process.on('SIGINT',stop);
  process.on('SIGTERM',stop);
  let started = false, failures = 0;
  function onReady() {
    if (started) return;
    started = true;
    if (process.send) process.send(ready);
    else console.log(ready);
  }
  try {
    if (!(await pages(profile).catch(() => [])).length) await startApp();
    const deadline = Date.now() + 45000;
    while (!abort.signal.aborted) {
      if (!started && Date.now() > deadline) throw Error('No compatible ChatGPT window in the theme profile.');
      try {
        const urls = await pages(profile);
        failures = 0;
        for (const [url, socket] of windows) {
          if (urls.includes(url) && socket.readyState <= WebSocket.OPEN) continue;
          socket.close();
          windows.delete(url);
        }
        for (const url of urls) {
          if (!windows.has(url)) windows.set(url,watchPage(url,payload,onReady));
        }
      } catch (error) {
        if (started && ++failures >= 3) break;
        if (!started && error.message.includes('mismatch')) throw error;
      }
      await wait(started ? 3000 : 500, null, {signal:abort.signal}).catch(() => {});
    }
  } finally {
    for (const socket of windows.values()) socket.close();
    await Promise.allSettled([...windows.keys()].map(url => evaluate(url,'window.__gptCustomTheme?.remove()')));
    server.emit('stopped');
    server.close();
  }
}

async function command(action) {
  const client = connect(pipe);
  client.setTimeout(12000, () => client.destroy(Error('Theme watcher did not respond.')));
  try {
    await once(client,'connect');
    client.write(action);
    const [reply] = await once(client,'data');
    return reply.toString();
  } catch (error) {
    if (error.code !== 'ENOENT' && error.code !== 'ECONNREFUSED') throw error;
  } finally { client.destroy(); }
}

function shortcut(action) {
  execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',
    fileURLToPath(new URL('./scripts/shortcut.ps1',import.meta.url)),action],{stdio:'inherit',windowsHide:true});
}

async function launch(action = 'watch') {
  if (typeof WebSocket !== 'function') throw Error('Node.js >= 22.4 required');
  if (action === 'stop' || action === 'uninstall') {
    console.log(await command('stop') || 'Not running.');
    if (action === 'uninstall') shortcut(action);
    return;
  }
  if (!['start','install','watch'].includes(action)) throw Error('Usage: chatgpt-theme.cmd [--install | --start | --stop | --uninstall]');
  if (action === 'install') shortcut(action);
  if (await command('status')) {
    if (!(await pages(profile).catch(() => [])).length) await startApp();
    console.log('Theme watcher already running.');
    return;
  }
  if (action === 'watch') return watch();
  const child = fork(fileURLToPath(import.meta.url),[],{detached:true,windowsHide:true,stdio:'ignore'});
  await new Promise((resolve,reject) => {
    child.once('error',reject);
    child.once('exit',() => reject(Error('Theme watcher exited before startup.')));
    child.once('message',message => {
      child.disconnect();
      child.unref();
      if (message.error) reject(Error(message.error));
      else { console.log(message); resolve(); }
    });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  launch(process.argv[2]?.replace(/^--/,'').toLowerCase()).catch(error => {
    if (process.connected) process.send({error:error.message});
    else console.error(error.message);
    process.exitCode = 1;
  });
