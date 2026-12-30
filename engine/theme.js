const KEY = 'chatgpt-custom-theme.v1';
const defaults = {
  enabled: false, mode: 'dark', accent: '#a78bfa', wallpaper: true, type: 'image',
  dim: 48, blur: 6, opacity: 68, auto: true, image: '', video: '', palette: null
};
const [dark, light] = Object.values(presets);
const hex = s => typeof s === 'string' && /^#[a-f0-9]{6}$/i.test(s);
function load() {
  const out = { ...defaults };
  let raw;
  try { raw = JSON.parse(localStorage.getItem(KEY)); } catch { return out; }
  if (!raw) return out;
  for (const key of ['enabled','wallpaper','auto']) if (typeof raw[key] === 'boolean') out[key] = raw[key];
  if (['dark','light','custom'].includes(raw.mode)) out.mode = raw.mode;
  if (raw.type === 'video') out.type = 'video';
  for (const [key, min, max] of [['dim',15,92],['blur',0,16],['opacity',20,100]]) {
    if (Number.isFinite(raw[key])) out[key] = Math.max(min, Math.min(max, raw[key]));
  }
  for (const key of ['image','video']) if (typeof raw[key] === 'string') out[key] = raw[key].slice(0,150);
  if (hex(raw.accent)) out.accent = raw.accent;
  if (hex(raw.palette?.primary) && hex(raw.palette.secondary))
    out.palette = {primary:raw.palette.primary,secondary:raw.palette.secondary,isLight:raw.palette.isLight === true};
  return out;
}

const el = (name, cls, text) => {
  const n = document.createElement(name);
  if (cls) n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const vi = () => /^vi/i.test(document.documentElement.lang || navigator.language);
const t = (en, vn) => vi() ? vn : en;
const style = el('style', '', stylesheet);
const layer = el('div');
layer.id = 'gct-wall';
layer.setAttribute('aria-hidden','true');
const html = document.documentElement;
const ui = el('section','gct-ui');
const modal = el('dialog','gct-dialog');
const alert = el('div','gct-alert');
alert.setAttribute('role','status');
let state = load(), active = true, timer, dbPromise, revision = 0, asset, opening = false;
const save = () => {
  clearTimeout(timer); timer = 0;
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch { alert.textContent = t('Cannot save preferences.', 'Không lưu được tùy chọn.'); }
};

// Keep large files out of localStorage and out of the CDP connection.
async function media(action, kind, file) {
  dbPromise ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(KEY, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('media');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  const db = await dbPromise;
  return new Promise((resolve, reject) => {
    const tx = db.transaction('media', action === 'get' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('media');
    const req = action === 'put' ? store.put(file,kind) : store[action](kind);
    tx.oncomplete = () => resolve(req.result);
    tx.onabort = () => reject(tx.error);
  });
}
function release() {
  revision++;
  const video = layer.querySelector('video');
  if (video) {
    if (!video.paused) video.pause();
    video.removeAttribute('src');
  }
  if (asset) URL.revokeObjectURL(asset.url);
  asset = null;
  layer.replaceChildren();
}
async function refreshMedia() {
  release();
  const {type} = state;
  if (!state[type] || !state.enabled || state.mode !== 'custom' || !state.wallpaper) return;
  const token = revision;
  try {
    const blob = await media('get',type);
    if (token !== revision || !active || !blob) return;
    asset = {url:URL.createObjectURL(blob),type};
    paint();
    preview();
  } catch { alert.textContent = t('Cannot load wallpaper.', 'Không tải được hình nền.'); }
}
function paint() {
  const custom = state.mode === 'custom';
  const palette = custom && state.wallpaper && state.auto && state.type === 'image' && state.palette;
  const base = state.mode === 'light' || palette?.isLight ? light : dark;
  const accent = custom ? palette?.primary || state.accent : base.primary;
  ui.style.setProperty('--gct-accent',accent);

  const show = state.enabled && custom && state.wallpaper && asset?.type === state.type;
  if (!show) layer.replaceChildren();
  if (!state.enabled) {
    html.removeAttribute('data-gct');
    clearVariables();
    layer.remove();
    return;
  }
  if (!layer.isConnected) document.body.prepend(layer);
  html.setAttribute('data-gct',base === light ? 'light' : 'dark');
  const surface = base === light ? '248, 250, 255' : '15, 18, 30';
  const vars = {
    accent, text:base.textColor, muted:base === light ? '#495a70' : '#b1bbcb',
    surface:'rgb(' + surface + ')', glass:'rgba(' + surface + ',' + state.opacity/100 + ')',
    border:'color-mix(in srgb, ' + accent + ' 23%, transparent)',
    hover:'color-mix(in srgb, ' + accent + ' 16%, transparent)'
  };
  for (const [key,value] of Object.entries(vars)) html.style.setProperty('--gct-'+key,value);
  layer.style.background = custom
    ? 'radial-gradient(ellipse at 80% 5%, ' + accent + '47, transparent 58%), radial-gradient(ellipse at 5% 95%, ' + (palette?.secondary || accent) + '26, transparent 55%), ' + vars.surface
    : base.pureBg;
  layer.style.setProperty('--shade',show ? state.dim/100 : 0);
  layer.style.setProperty('--blur',state.blur+'px');
  if (show && layer.firstChild?.src !== asset.url) {
    const node = el(state.type === 'video' ? 'video' : 'img');
    if (state.type === 'video') {
      node.muted = true; node.loop = true; node.playsInline = true; node.autoplay = !document.hidden;
      node.disablePictureInPicture = true;
    } else node.alt = '';
    node.onerror = () => { if (node.isConnected) alert.textContent = t('Unsupported media.', 'Không phát được tệp này.'); };
    node.src = asset.url;
    layer.replaceChildren(node);
  }
}
function playback() {
  const video = layer.querySelector('video');
  if (!video) return;
  if (document.hidden) video.pause();
  else video.play().catch(() => {});
}

async function choose(file) {
  if (!file || opening) return;
  const kind = state.type;
  const isImage = kind === 'image';
  const valid = isImage ? /^image\/(jpeg|png|webp)$/ : /^video\/(mp4|webm)$/;
  if (!valid.test(file.type) || file.size > 50*1024*1024) {
    alert.textContent = t('Choose a supported file up to 50 MB.', 'Chọn đúng định dạng, tối đa 50 MB.');
    return;
  }
  opening = true;
  try {
    let blob = file, palette = null;
    if (isImage) {
      const image = await createImageBitmap(file);
      const scale = Math.min(1, 2560/Math.max(image.width,image.height));
      const canvas = el('canvas');
      canvas.width = Math.max(1,Math.round(image.width*scale));
      canvas.height = Math.max(1,Math.round(image.height*scale));
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      image.close();
      blob = await new Promise(resolve => canvas.toBlob(resolve,'image/webp',0.9));
      if (!blob) throw Error('Invalid image');
      const url = URL.createObjectURL(blob);
      try { palette = await new Promise(resolve => AGY.mod.palette.extractFromImage(url,resolve)); }
      finally { URL.revokeObjectURL(url); }
    }
    if (!active) return;
    await media('put',kind,blob);
    if (!active) return;
    if (isImage) state.palette = palette && {primary:palette.primary,secondary:palette.secondary,isLight:palette.isLight};
    state[kind] = file.name.slice(0,110) + '|' + Date.now();
    alert.textContent = '';
    save(); await refreshMedia(); render();
  } catch { alert.textContent = t('Cannot store this file.', 'Không lưu được tệp này.'); }
  finally { opening = false; }
}
const title = () => t('Custom theme','Giao diện tùy chỉnh');
const button = (label, action, cls = 'gct-button') => {
  const b = el('button',cls,label);
  b.type = 'button'; b.onclick = action;
  return b;
};
function row(label, control, hint) {
  const line = el('div','gct-row');
  const caption = el('div','gct-caption',label);
  if (hint) caption.append(el('small','',hint));
  control.setAttribute('aria-label',label);
  line.append(caption,control);
  ui.append(line);
}
function set(key,value) {
  if (state[key] === value) return;
  state[key] = value;
  if (['enabled','mode','wallpaper','type'].includes(key)) refreshMedia();
  save(); paint(); render();
}
function toggle(key,label) {
  const b = button('',() => set(key,!state[key]),'gct-switch');
  b.setAttribute('role','switch');
  b.setAttribute('aria-checked',String(state[key]));
  b.dataset.control = key;
  row(label,b);
}
function range(key,label,min,max,unit) {
  const wrap = el('div','gct-range');
  const input = el('input'), out = el('output','',state[key]+unit);
  Object.assign(input,{type:'range',min,max,value:state[key]});
  input.dataset.control = key;
  input.setAttribute('aria-label',label);
  input.oninput = () => {
    state[key] = input.valueAsNumber;
    out.textContent = state[key]+unit;
    if (key === 'opacity') paint();
    else layer.style.setProperty(key === 'dim' ? '--shade' : '--blur',key === 'dim' ? state.dim/100 : state.blur+'px');
    clearTimeout(timer); timer = setTimeout(save,150);
  };
  input.onchange = save;
  wrap.append(input,out);
  row(label,wrap);
}
function preview() {
  const box = ui.querySelector('.gct-preview');
  if (!box) return;
  box.replaceChildren();
  if (asset?.type === 'image' && state.type === 'image') {
    const thumb = el('img');
    thumb.src = asset.url; thumb.alt = '';
    box.append(thumb);
  }
}
function mediaControls() {
  const select = el('select','gct-button');
  select.add(new Option(t('Image','Ảnh'),'image'));
  select.add(new Option('Video','video'));
  select.value = state.type;
  select.onchange = () => set('type',select.value);
  row(t('Background','Loại nền'),select);
  const file = el('input');
  const image = state.type === 'image';
  file.type = 'file'; file.hidden = true;
  file.accept = image ? 'image/png,image/jpeg,image/webp' : 'video/mp4,video/webm';
  file.onchange = () => choose(file.files[0]);
  const bar = el('div','gct-files');
  const name = state[state.type];
  if (name) {
    if (image) bar.append(el('div','gct-preview'));
    bar.append(button(t('Remove','Xóa'),async () => {
      if (opening) return;
      const kind = state.type;
      try {
        await media('delete',kind); state[kind] = '';
        if (kind === 'image') state.palette = null;
        save(); await refreshMedia(); paint(); render();
      } catch { alert.textContent = t('Cannot remove file.', 'Không xóa được tệp.'); }
    },'gct-link'));
  }
  bar.append(file,button(name ? t('Replace','Thay') : t('Choose file','Chọn tệp'),() => file.click()));
  row(name ? name.split('|')[0] : t('Wallpaper file','Tệp hình nền'),bar,
    image ? 'PNG, JPG, WebP · 50 MB' : 'MP4, WebM · 50 MB');
  preview();
  if (name) {
    if (image) toggle('auto',t('Match colors to image','Lấy màu tự động từ ảnh'));
    range('blur',t('Blur','Độ mờ'),0,16,' px');
    range('dim',t('Dimming','Độ tối'),15,92,'%');
  }
}
async function reset() {
  if (opening || !confirm(t('Reset the theme and delete saved wallpapers?', 'Đặt lại giao diện và xóa hình nền đã lưu?'))) return;
  try {
    await media('clear');
    state = {...defaults,enabled:true};
    release(); save(); paint(); render();
  } catch { alert.textContent = t('Cannot reset theme.', 'Không đặt lại được giao diện.'); }
}
function render() {
  const focusKey = ui.contains(document.activeElement) && document.activeElement.dataset.control;
  ui.replaceChildren();
  toggle('enabled',t('Enable custom theme','Bật giao diện tùy chỉnh'));
  if (state.enabled) {
    const choices = el('div','gct-choices');
    for (const [key,label,base] of [['dark',t('Dark','Tối'),dark],['light',t('Light','Sáng'),light],['custom',t('Custom','Tùy chỉnh'),null]]) {
      const b = button('',() => set('mode',key),'gct-choice');
      b.dataset.control = key;
      const swatch = el('span','gct-swatch');
      if (base) swatch.style.background = base.pureBg;
      swatch.style.color = base?.textColor || '#fff';
      swatch.append(el('i'),el('i'),el('i'));
      b.setAttribute('aria-pressed',String(state.mode === key));
      b.append(swatch,el('span','',label));
      choices.append(b);
    }
    row(t('Color mode','Chế độ màu'),choices);
    if (state.mode === 'custom') {
      if (!(state.wallpaper && state.auto && state.palette && state.type === 'image')) {
        const color = el('input','gct-color');
        color.type = 'color'; color.value = state.accent;
        color.onchange = save;
        const picker = el('label','gct-picker');
        const code = el('span','',state.accent.toUpperCase());
        color.setAttribute('aria-label',t('Accent color','Màu nhấn'));
        color.oninput = () => {
          state.accent = color.value;
          code.textContent = color.value.toUpperCase();
          paint();
        };
        picker.append(color,code);
        row(t('Accent color','Màu nhấn'),picker);
      }
      toggle('wallpaper',t('Show wallpaper','Bật hình nền'));
      if (state.wallpaper) mediaControls();
      range('opacity',t('Panel opacity','Độ đậm bảng điều khiển'),20,100,'%');
    }
  }
  ui.append(alert);
  row(t('Reset to defaults','Khôi phục mặc định'),button(t('Reset','Đặt lại'),reset));
  if (focusKey) ui.querySelector('[data-control="'+focusKey+'"]')?.focus({preventScroll:true});
}
const entry = el('div','gct-entry');
const open = button(title(),() => {
  if (ui.parentNode === entry) { ui.remove(); open.setAttribute('aria-expanded','false'); }
  else {
    render(); entry.append(ui); open.setAttribute('aria-expanded','true');
    entry.scrollIntoView?.({block:'nearest'});
  }
},'gct-open');
open.setAttribute('aria-expanded','false');
open.setAttribute('aria-controls','gct-options');
ui.id = 'gct-options';
entry.append(open);
const header = el('div','gct-heading',title());
const close = button('×',() => modal.close(),'gct-close');
close.setAttribute('aria-label',t('Close','Đóng'));
header.append(close);
modal.setAttribute('aria-label',title());
modal.append(header);
function shortcut(event) {
  if (event.code !== 'KeyT' || !event.ctrlKey || !event.altKey || event.shiftKey || event.repeat) return;
  event.preventDefault();
  if (modal.open) {modal.close();return;}
  if (entry.isConnected && entry.getClientRects().length) {
    open.click(); entry.scrollIntoView?.({block:'center'}); return;
  }
  render(); modal.append(ui); document.body.append(modal); modal.showModal();
}
modal.onclose = () => { modal.remove(); if (ui.parentNode === modal) ui.remove(); };
const appearance = /^(appearance|giao diện|diện mạo|hình thức|ngoại hình|giao diện và chủ đề)$/i;
function anchor() {
  for (const group of document.querySelectorAll('[class~="group/settings"]')) {
    if (group.closest('[hidden],[inert],[aria-hidden="true"]') || !group.getClientRects().length) continue;
    const heading = group.querySelector('header h1');
    if (!appearance.test(heading?.textContent.trim())) continue;
    const theme = [...group.querySelectorAll('h2')].find(h => /^(theme|chủ đề|giao diện)$/i.test(h.textContent.trim()));
    return theme?.closest('[class~="@container/settings-row"]') || heading.closest('header').parentElement;
  }
  const route = /settings[\/#?].*appearance/i.test(location.pathname+location.hash+location.search);
  const scopes = document.querySelectorAll('[role="dialog"],dialog[open],[role="tabpanel"],[data-testid*="settings" i], [data-settings-section="appearance"]');
  const roots = [...scopes];
  const nav = document.querySelector('a[href*="settings/appearance" i][aria-current], [data-testid="settings-appearance"][aria-selected="true"]');
  if (nav) {
    const active = nav.closest('[role="dialog"],[data-testid*="settings" i]')?.querySelector('[role="tabpanel"],main') || document.querySelector('main');
    if (active) roots.push(active);
  }
  if (route) roots.push(document.querySelector('main') || document.body);
  for (const scope of roots) {
    if (scope.closest('.gct-dialog,[hidden],[aria-hidden="true"],[role="tabpanel"][data-state="inactive"]')) continue;
    const labels = scope.querySelectorAll('h1,h2,h3,h4,[role="heading"],legend,label,[data-slot="label"]');
    for (const label of labels) {
      if (label.closest('nav,button,[role="tab"],[hidden],[aria-hidden="true"],[role="tabpanel"][data-state="inactive"]')) continue;
      if (!appearance.test(label.textContent.trim())) continue;
      const row = label.closest('[data-setting], [data-testid*="setting-row"], [role="group"]');
      if (row && row.contains(label) && row.querySelector('select,button')) return row;
      const parent = label.parentElement;
      if (parent.matches('header') || parent.querySelector(':scope > [role="combobox"],:scope > select')) return parent;
      return label;
    }
    // Some Settings versions render the Appearance label as a plain div.
    if (scope.matches('[role="dialog"],[role="tabpanel"],dialog,main')) {
      for (const control of scope.querySelectorAll('select,[role="combobox"],button[aria-haspopup]')) {
        if (control.closest('.gct-entry,nav,[hidden],[aria-hidden="true"]')) continue;
        let row = control.parentElement;
        for (let i = 0; i < 3 && row && row !== scope; i++,row = row.parentElement) {
          if ([...row.children].some(n => !n.contains(control) && appearance.test(n.textContent.trim()))) return row;
        }
      }
    }
    if (scope.matches('[data-settings-section="appearance"]') || (route || nav) && scope.matches('main,[role="tabpanel"]')) return scope.firstElementChild;
    const activeTab = [...scope.querySelectorAll('[aria-selected="true"],[aria-current="page"],[data-state="active"]')].find(n => appearance.test(n.textContent.trim()));
    if (activeTab) {
      const panel = document.getElementById(activeTab.getAttribute('aria-controls')) || scope.querySelector('[role="tabpanel"],main');
      if (panel?.firstElementChild) return panel.firstElementChild;
    }
  }
}
let pending;
function mount() {
  pending = 0;
  if (!active) return;
  const target = anchor();
  if (!target) {
    entry.remove();
    if (ui.parentNode === entry) { ui.remove(); open.setAttribute('aria-expanded','false'); }
    return;
  }
  if (target !== entry && !entry.contains(target) && target.nextElementSibling !== entry) target.after(entry);
}
const settingsScope = '[class~="group/settings"],[role="dialog"],dialog,[role="tabpanel"],[data-testid*="settings" i],[data-settings-section]';
const observer = new MutationObserver(records => {
  if (records.some(r => r.attributeName === 'lang')) {
    open.textContent = title();
    header.firstChild.nodeValue = title();
    close.setAttribute('aria-label',t('Close','Đóng'));
    modal.setAttribute('aria-label',title());
    alert.textContent = '';
    if (ui.isConnected) render();
  }
  if (pending) return;
  // Ignore streamed chat tokens. Remount on new Settings surfaces and tab changes.
  if (records.some(r => {
    if (entry.contains(r.target) || modal.contains(r.target) || layer.contains(r.target)) return false;
    if (r.target.closest?.('article,.thread-scroll-container,[data-message-author-role],[contenteditable="true"]')) return false;
    if (r.target.closest?.(settingsScope)) return true;
    if (r.type === 'attributes') return true;
    return [...r.addedNodes,...r.removedNodes].some(n => n.nodeType === 1 &&
      (n.matches(settingsScope) || n.querySelector(settingsScope)));
  })) pending = setTimeout(mount,180);
});
function sync(event) {
  if (event.key !== KEY || event.storageArea && event.storageArea !== localStorage) return;
  clearTimeout(timer); timer = 0;
  const prior = state;
  state = load();
  if (['enabled','mode','wallpaper','type',state.type].some(k => prior[k] !== state[k])) refreshMedia();
  paint();
  if (ui.isConnected) render();
}
function flush() { if (timer) save(); }
function clearVariables() {
  for (const k of ['accent','text','muted','surface','glass','border','hover']) html.style.removeProperty('--gct-'+k);
}
function remove() {
  active = false; flush(); observer.disconnect(); clearTimeout(pending);
  document.removeEventListener('keydown',shortcut,true);
  document.removeEventListener('visibilitychange',playback);
  window.removeEventListener('storage',sync);
  window.removeEventListener('pagehide',flush);
  release();
  for (const n of [modal,entry,layer,style]) n.remove();
  html.removeAttribute('data-gct');
  clearVariables();
  dbPromise?.then(db => db.close()).catch(() => {});
  delete window.__gptCustomTheme;
}
document.head.append(style);
document.addEventListener('keydown',shortcut,true);
document.addEventListener('visibilitychange',playback);
window.addEventListener('storage',sync);
window.addEventListener('pagehide',flush);
observer.observe(html,{attributes:true,attributeFilter:['lang']});
observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['aria-selected','aria-current','hidden','inert']});
window.__gptCustomTheme = { remove };
paint(); refreshMedia(); mount();
