// DOM helpers, modal, toast, small formatting utils.
export function h(tag, attrs = {}, ...kids) {
  const [t, ...cls] = tag.split('.');
  const el = document.createElement(t || 'div');
  if (cls.length) el.className = cls.join(' ');
  if (attrs && (typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs))) { kids.unshift(attrs); attrs = {}; }
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string') el[k] = v;
    else if (k === 'value') el.value = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  append(el, kids);
  return el;
}
export function append(el, kids) {
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue;
    Element.prototype.append.call(el, k instanceof Node ? k : document.createTextNode(String(k)));
  }
}

export const $ = (s, r = document) => r.querySelector(s);

export function toast(msg, ms = 2400) {
  const el = h('div.toast', msg);
  document.body.append(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

// Modal returns a close() function. content can be a Node or (close) => Node
export function modal(content, { wide = false, onClose } = {}) {
  const back = h('div.modal-back');
  const box = h('div.modal' + (wide ? '.wide' : ''));
  const close = () => { back.classList.remove('show'); setTimeout(() => back.remove(), 200); onClose?.(); document.removeEventListener('keydown', esc); };
  const esc = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', esc);
  back.addEventListener('click', e => { if (e.target === back) close(); });
  box.append(h('button.modal-x', { 'aria-label': 'Close', onclick: close }, '×'), typeof content === 'function' ? content(close) : content);
  back.append(box);
  document.body.append(back);
  requestAnimationFrame(() => back.classList.add('show'));
  return close;
}

export function confirmBox(msg, okLabel = 'Delete') {
  return new Promise(res => {
    let done = false;
    const close = modal(c => h('div',
      h('p', msg),
      h('div.row.end',
        h('button.btn.ghost', { onclick: () => { done = true; c(); res(false); } }, 'Cancel'),
        h('button.btn.danger', { onclick: () => { done = true; c(); res(true); } }, okLabel))), { onClose: () => { if (!done) res(false); } });
  });
}

// A simple form builder: fields = [{name,label,type,placeholder,options,hint,rows}]
export function form(fields, values = {}, { submit = 'Save', onSubmit, extra } = {}) {
  const f = h('form.form');
  for (const fd of fields) {
    let input;
    const common = { name: fd.name, placeholder: fd.placeholder || '', id: 'f-' + fd.name };
    if (fd.type === 'textarea') input = h('textarea', { ...common, rows: fd.rows || 4 }, values[fd.name] || '');
    else if (fd.type === 'select') input = h('select', common, fd.options.map(o => h('option', { value: o.value ?? o, selected: (values[fd.name] ?? fd.default) === (o.value ?? o) }, o.label ?? o)));
    else input = h('input', { ...common, type: fd.type || 'text', value: values[fd.name] ?? fd.default ?? '', min: fd.min, max: fd.max, step: fd.step });
    f.append(h('label.field', h('span.lbl', fd.label), fd.hint && h('span.hint', fd.hint), input));
  }
  if (extra) f.append(extra);
  f.append(h('div.row.end', h('button.btn.primary', { type: 'submit' }, submit)));
  f.addEventListener('submit', e => {
    e.preventDefault();
    const data = {};
    for (const fd of fields) {
      const v = f.elements[fd.name].value;
      data[fd.name] = fd.type === 'number' ? Number(v) : v.trim();
    }
    onSubmit?.(data);
  });
  return f;
}

export const fmtDate = (ts, opts = { month: 'short', day: 'numeric', year: 'numeric' }) => new Date(ts).toLocaleDateString(undefined, opts);
export const fmtTime = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
export const pick = arr => arr[Math.floor(Math.random() * arr.length)];
export const shuffle = arr => { const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

export function pageHeader(title, sub, ...actions) {
  return h('header.page-head', h('div', h('h1', title), sub && h('p.sub', sub)), actions.length ? h('div.actions', actions) : null);
}

export function empty(icon, title, text, ...actions) {
  return h('div.empty', h('div.empty-icon', icon), h('h3', title), h('p', text), actions);
}

export function tip(text, more) {
  return h('details.tip', h('summary', '🔬 Why this works'), h('p', text), more && h('p.small', more));
}

// Resize an image file to a JPEG blob (keeps storage small on phones)
export async function resizeImage(file, max = 1400, quality = 0.85) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const scale = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise(res => c.toBlob(res, 'image/jpeg', quality));
  } finally { URL.revokeObjectURL(url); }
}

const urlCache = new Map();
export function blobUrl(key, blob) {
  if (urlCache.has(key)) URL.revokeObjectURL(urlCache.get(key));
  const u = URL.createObjectURL(blob);
  urlCache.set(key, u);
  return u;
}
