import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { setTimeout as wait } from 'node:timers/promises';
import { bundle, pageEndpoint } from '../launcher.mjs';
const {JSDOM} = createRequire(import.meta.url)('jsdom');

function fixture(t,lang='en') {
  const dom = new JSDOM('<!doctype html><html data-codex-window-type="electron"><head></head><body><div id="root"><main><h2>Appearance</h2></main></div></body></html>',{
    url:'app://-/index.html',runScripts:'outside-only',pretendToBeVisual:true
  });
  const w=dom.window, d=w.document;
  d.documentElement.lang=lang;
  const store = new Map();
  Object.defineProperty(w,'localStorage',{value:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}});
  t.after(()=>{w.__gptCustomTheme?.remove(); w.close();});
  return {w,d,store};
}
function settings(d, label='Appearance') {
  const panel = d.createElement('div');
  panel.setAttribute('role','dialog');
  panel.innerHTML = '<nav><button>Appearance</button></nav><div role="tabpanel"><h2>'+label+'</h2><div>Color scheme</div></div>';
  d.body.append(panel);
  return panel;
}
test('CDP targets are restricted to app windows and the selected local port',()=>{
  const tab={type:'page',id:'BA456',url:'app://-/index.html',webSocketDebuggerUrl:'ws://127.0.0.1:2112/devtools/page/BA456'};
  assert.equal(pageEndpoint(tab,2112),tab.webSocketDebuggerUrl);
  for (const other of [{type:'iframe'},{type:'worker'},{url:'https://chatgpt.com'},{url:'app://other/'},{webSocketDebuggerUrl:'ws://elsewhere'}])
    assert.equal(pageEndpoint({...tab,...other},2112),undefined);
  assert.equal(pageEndpoint(tab,1234),undefined);
});
test('no entry in conversation or inactive settings tabs, late mount and remount', async t=>{
  const {w,d}=fixture(t);
  const code=bundle();
  assert.equal(w.eval(code),'ready');
  assert.equal(w.eval(code),'ready');
  const dialog=settings(d,'General');
  await wait(250);
  assert.equal(d.querySelector('.gct-open'),null);
  dialog.querySelector('h2').textContent='Appearance';
  await wait(250);
  assert.equal(d.querySelectorAll('.gct-open').length,1);
  dialog.remove(); settings(d);
  await wait(250);
  assert.equal(d.querySelectorAll('.gct-open').length,1);
});
test('toggle, presets, custom, file types, slider, persistence, cleanup',t=>{
  const {w,d,store}=fixture(t,'vi');
  settings(d,'Giao diện');
  const code=bundle();
  w.eval(code);
  const find=sel=>d.querySelector(sel);
  const click=key=>find('[data-control="'+key+'"]').click();
  assert.equal(find('.gct-open').textContent,'Giao diện tùy chỉnh');
  find('.gct-open').click();
  assert.equal(find('#gct-wall'),null);
  click('enabled'); assert.equal(d.documentElement.dataset.gct,'dark');
  click('light'); assert.equal(d.documentElement.dataset.gct,'light');
  click('custom');assert.equal(find('select').value,'image');
  find('select').value='video';find('select').dispatchEvent(new w.Event('change'));
  assert.equal(find('[type=file]').accept,'video/mp4,video/webm');
  click('wallpaper');assert.equal(find('select'),null);
  const range=find('[type=range]');range.value='31';range.dispatchEvent(new w.Event('input'));range.dispatchEvent(new w.Event('change'));
  assert.equal(JSON.parse([...store.values()][0]).opacity,31);
  assert.match(d.documentElement.style.getPropertyValue('--gct-glass'),/0\.31/);
  w.__gptCustomTheme.remove();
  assert.equal(find('.gct-entry,#gct-wall,style,[data-gct]'),null);
  w.eval(code);assert.ok(find('#gct-wall'));
  find('.gct-open').click();click('enabled');
  assert.equal(find('#gct-wall'),null);
});
test('storage sync does not write back and rejects invalid CSS values',t=>{
  const {w,d,store}=fixture(t);
  w.eval(bundle());
  const key='chatgpt-custom-theme.v1';
  const raw=JSON.stringify({mode:'custom',enabled:true,accent:'url(bad)',opacity:400});
  store.set(key,raw);
  w.dispatchEvent(new w.StorageEvent('storage',{key}));
  assert.equal(store.get(key),raw);
  assert.equal(d.documentElement.style.getPropertyValue('--gct-accent'),'#a78bfa');
  assert.match(d.documentElement.style.getPropertyValue('--gct-glass'),/,1\)$/);
});
test('other pages and not-yet-mounted views are left alone',t=>{
  const {w,d}=fixture(t);
  delete d.documentElement.dataset.codexWindowType;
  assert.equal(w.eval(bundle()),'waiting');
  assert.equal(w.__gptCustomTheme,undefined);
});
test('plain Appearance row in General keeps controls next to the native selector',async t=>{
  const {w,d}=fixture(t);
  const panel=settings(d,'General');
  const group=d.createElement('div');
  group.innerHTML='<div>Appearance</div><div><button aria-haspopup="menu">System</button></div>';
  panel.append(group);
  w.eval(bundle());
  assert.ok(group.nextElementSibling.matches('.gct-entry'));
  group.remove();
  await wait(260);
  assert.equal(d.querySelector('.gct-entry'),null);
});
test('releasing and reopening stored video never sends the media in preferences',async t=>{
  const {w,d,store}=fixture(t);
  const key='chatgpt-custom-theme.v1';
  const released=[];
  w.URL.createObjectURL=()=> 'blob:preview';
  w.URL.revokeObjectURL=url=>released.push(url);
  w.indexedDB={open(){
    const req={result:{transaction(){
      const tx={objectStore:()=>({get:()=>({result:new w.Blob(['local-media'])})})};
      queueMicrotask(()=>tx.oncomplete());
      return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());
    return req;
  }};
  store.set(key,JSON.stringify({mode:'custom',enabled:true,type:'video',video:'sample.mp4|1'}));
  settings(d);
  w.eval(bundle());
  await wait(20);
  assert.equal(d.querySelector('#gct-wall video').muted,true);
  d.querySelector('.gct-open').click();
  assert.equal(d.querySelectorAll('input[type=range]').length,3);
  d.querySelector('[data-control=wallpaper]').click();
  assert.equal(d.querySelector('#gct-wall video'),null);
  assert.deepEqual(released,['blob:preview']);
  assert.ok(!store.get(key).includes('local-media'));
  d.querySelector('[data-control=wallpaper]').click();
  await wait(20);
  assert.ok(d.querySelector('#gct-wall video'));
});
test('profile marker and browser id must match before enumerating targets',async t=>{
  const {createServer}=await import('node:http');
  const {mkdtempSync,writeFileSync,unlinkSync,rmdirSync}=await import('node:fs');
  const {join}=await import('node:path');
  const {tmpdir}=await import('node:os');
  const {pages}=await import('../launcher.mjs');
  const dir=mkdtempSync(join(tmpdir(),'gct-cdp-'));
  const file=join(dir,'DevToolsActivePort');
  const server=createServer((req,res)=>{
    const ws='ws://127.0.0.1:'+server.address().port;
    res.end(JSON.stringify(req.url==='/json/version'?{webSocketDebuggerUrl:ws+'/devtools/browser/abc'}:[
      {type:'page',url:'app://-/index.html',id:'AB',webSocketDebuggerUrl:ws+'/devtools/page/AB'},
      {type:'page',url:'https://example.org',id:'CD',webSocketDebuggerUrl:ws+'/devtools/page/CD'}]));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>{server.close();unlinkSync(file);rmdirSync(dir);});
  const port=server.address().port;
  writeFileSync(file,port+'\n/devtools/browser/abc');
  assert.deepEqual(await pages(dir),['ws://127.0.0.1:'+port+'/devtools/page/AB']);
  writeFileSync(file,port+'\n/devtools/browser/def');
  await assert.rejects(pages(dir),/mismatch/);
});
test('Windows Appearance inserts a single entry below Theme and follows the app language',async t=>{
  const {w,d}=fixture(t);
  const group=d.createElement('div');
  group.className='group/settings mx-auto';
  group.innerHTML='<div><header><h1>Appearance</h1></header></div><section><div class="@container/settings-row flex"><h2>Theme</h2></div><div>Accent</div></section>';
  group.getClientRects=()=>[{}];
  d.querySelector('main').append(group);
  w.eval(bundle());
  const row=group.querySelector('section > div');
  assert.ok(row.nextElementSibling.matches('.gct-entry'));
  const open=group.querySelector('.gct-open');
  open.click();
  d.documentElement.lang='vi-VN';
  await wait(230);
  assert.equal(open.textContent,'Giao diện tùy chỉnh');
  assert.equal(group.querySelector('[role=switch]').getAttribute('aria-label'),'Bật giao diện tùy chỉnh');
  assert.equal(group.querySelectorAll('.gct-entry').length,1);
  group.querySelector('h1').textContent='General';
  await wait(230);
  assert.equal(group.querySelector('.gct-entry'),null);
});
test('manual accent is restored when hiding a wallpaper with an automatic palette',t=>{
  const {w,d,store}=fixture(t);
  store.set('chatgpt-custom-theme.v1',JSON.stringify({mode:'custom',enabled:true,accent:'#abcdef',
    palette:{primary:'#123456',secondary:'#333333'},auto:true}));
  settings(d);
  w.eval(bundle());
  d.querySelector('.gct-open').click();
  const accent=()=>d.documentElement.style.getPropertyValue('--gct-accent');
  assert.equal(accent(),'#123456');
  d.querySelector('[data-control=wallpaper]').click();
  assert.equal(accent(),'#abcdef');
  assert.equal(d.querySelector('input[type=color]').value,'#abcdef');
  d.querySelector('[data-control=wallpaper]').click();
  assert.equal(accent(),'#123456');
});
