import { CATALOG } from '../assets/js/catalog.js';
import { ITEMS, SECTIONS, itemByKey, itemState } from './items.js';
import { API_URL } from './config.js';
import { buildCourseFile, photosToPdf } from './export.js';

const params = new URLSearchParams(location.search);
const LOCAL = ['localhost', '127.0.0.1'].includes(location.hostname);
const ENDPOINT = (LOCAL && params.get('api')) || API_URL;      // ?api=... is only honoured on localhost (testing)

const KINDS = { pptx: 'slides', ppt: 'slides', ppsx: 'slides', pps: 'slides', docx: 'doc', doc: 'doc', pdf: 'pdf' };
const PHOTOS = ['jpg', 'jpeg', 'png', 'webp'];
const MAX_FILE = 300 * 1024 * 1024;
const UP_CHUNK = 4 * 1024 * 1024;       // multiple of 256 KB (Drive resumable upload rule)
const DOWN_CHUNK = 6 * 1024 * 1024;
const BASE_YEAR = '2026-2027';
const LEVELS = { 2: 'المستوى الثاني', 3: 'المستوى الثالث', 4: 'المستوى الرابع' };
const TERMS = { 1: 'الترم الأول', 2: 'الترم التاني' }, TO_TERM = { 1: 'للترم الأول', 2: 'للترم التاني' };
const STATE = { done: 'كامل', part: 'ناقص', none: 'فاضي', na: 'لا ينطبق' };
const ORDER = ['edu', 'quality', 'control'];

const app = document.getElementById('app'), dlg = document.getElementById('dlg'), tray = document.getElementById('tray');
const $ = (sel, el = document) => el.querySelector(sel);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ico = n => `<svg class="ico" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const ext = n => (/\.([A-Za-z0-9]+)$/.exec(n) || [, ''])[1].toLowerCase();
const fmtSize = b => b >= 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
const fmtDate = t => new Date(t).toLocaleDateString('ar-EG-u-nu-latn', { day: 'numeric', month: 'short' });
const fmtYear = y => '\u2066' + y.replace('-', '–') + '\u2069';        // isolated, so right-to-left text doesn't flip the two years
const byName = (a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' });
const byOrder = (a, b) => (a.o || 1e9) - (b.o || 1e9) || byName(a.name, b.name);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const msgOf = e => (e && e.error && e.message) || 'حصل خطأ غير متوقع';
const nextYear = y => { const n = Number(y.slice(0, 4)) + 1; return n + '-' + (n + 1); };

/* ---------------- state ---------------- */
let me = null;                    // {token, role, name}
let over = null;                  // {years, terms, na, counts, root}
let overErr = '';
let view = { page: 'home' };
let q = '', homeYear = '';
const files = {};                 // 'CODE|year' -> [file]
const loadErr = {};
let jobs = [], working = 0;       // upload queue
const fresh = new Map(), gone = new Map();   // changes Drive search may not show yet

try { me = JSON.parse(localStorage.getItem('ecc-course-files') || 'null'); } catch (e) {}
const keepMe = v => { me = v; try { v ? localStorage.setItem('ecc-course-files', JSON.stringify(v)) : localStorage.removeItem('ecc-course-files'); } catch (e) {} };
const isAdmin = () => !!me && me.role === 'admin';
const locked = item => item.section === 'control' && !isAdmin();

function toast(msg, bad) {
  const t = document.createElement('div');
  t.className = 'toast' + (bad ? ' bad' : ''); t.textContent = msg;
  $('#toasts').append(t);
  setTimeout(() => t.remove(), bad ? 7000 : 3500);
}

/* ---------------- server ---------------- */
async function call(action, args = {}, timeout = 120000) {
  const ctl = new AbortController(), tm = setTimeout(() => ctl.abort(), timeout);
  let res, r;
  try {
    // text/plain keeps this a "simple" request (no CORS preflight), which Apps Script requires
    res = await fetch(ENDPOINT, { method: 'POST', redirect: 'follow', signal: ctl.signal, headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify({ action, args, token: me && me.token }) });
  } catch (e) {
    throw { error: 'net', message: e.name === 'AbortError' ? 'الخادم اتأخر في الرد، جرّب تاني' : 'تعذّر الاتصال بالخادم — اتأكد من الإنترنت وجرّب تاني' };
  } finally { clearTimeout(tm); }
  try { r = await res.json(); } catch (e) { throw { error: 'net', message: 'رد غير متوقع من الخادم (' + res.status + ')' }; }
  if (r && r.ok) return r.data;
  if (r && r.error === 'auth' && me && action !== 'login') { keepMe(null); if (dlg.open) dlg.close(); render(); }
  throw (r && r.error) ? r : { error: 'server', message: 'حصل خطأ غير متوقع' };
}

/** Repeats a call that is safe to repeat when the line drops or the server is busy. */
async function sure(action, args, timeout) {
  for (let i = 0; ; i++) {
    try { return await call(action, args, timeout); }
    catch (e) { if (!['net', 'busy'].includes(e.error) || i >= 3) throw e; await sleep(1500 * (i + 1)); }
  }
}

async function loadOverview() {
  try { over = await sure('overview'); overErr = ''; } catch (e) { overErr = msgOf(e); }
  render();
}

const keyOf = (code, year) => code + '|' + year;

async function loadFiles(code, year) {
  const key = keyOf(code, year);
  try {
    const list = await sure('list', { code, year }), now = Date.now();
    delete loadErr[key];
    for (const [id, t] of gone) if (now - t > 90000) gone.delete(id);
    for (const [id, f] of fresh) if (now - f.t > 90000) fresh.delete(id);
    const have = new Set(list.map(f => f.id));
    files[key] = list.filter(f => !gone.has(f.id)).concat([...fresh.values()].filter(f => f.key === key && !have.has(f.file.id) && !gone.has(f.file.id)).map(f => f.file));
    recount(code, year);
  } catch (e) { loadErr[key] = msgOf(e); }
  render();
}

/** The counts on every page follow the open file list, so they are right before the server's own count catches up. */
function recount(code, year) {
  if (!over) return;
  const c = {};
  (files[keyOf(code, year)] || []).forEach(f => { (c[f.item] = c[f.item] || {})[f.slot] = (c[f.item][f.slot] || 0) + 1; });
  (over.counts[code] = over.counts[code] || {})[year] = c;
}

/* ---------------- lookups ---------------- */
const courseOf = code => CATALOG.find(c => c.code === code);
// Electives have no term in the curriculum; their codes (311E…, 411E…) carry the first term's digit.
const termOf = c => (over && over.terms[c.code]) || c.term || 1;
const yearsOf = code => (over && over.years[code]) || [BASE_YEAR];
const countsOf = (code, year, item) => (((over && over.counts[code] || {})[year] || {})[item]) || {};
const naOf = (code, year) => (over && over.na[code + '_' + year]) || [];
const stateOf = (code, year, item) => itemState(item, countsOf(code, year, item.key), naOf(code, year).includes(item.key));
function progress(code, year, list = ITEMS) {
  const st = list.map(i => stateOf(code, year, i)), total = st.filter(s => s !== 'na').length;
  return { done: st.filter(s => s === 'done').length, total };
}
const bar = p => `<div class="bar ${p.total && p.done === p.total ? 'full' : ''}"><i style="width:${p.total ? p.done / p.total * 100 : 0}%"></i></div>`;
const mark = s => `<span class="mark ${s}" role="img" aria-label="${STATE[s]}" title="${STATE[s]}">${s === 'done' ? ico('check') : ''}</span>`;
const link = (code, year, item) => '#/' + [code, year, item].filter(Boolean).join('/');
const slotFiles = (code, year, item, slot) => (files[keyOf(code, year)] || []).filter(f => f.item === item && f.slot === slot).sort(byOrder);
const missing = (code, year, item) => item.slots.filter(s => !countsOf(code, year, item.key)[s.key]).map(s => s.label);

/* ---------------- routes ---------------- */
addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
addEventListener('beforeunload', e => { if (jobs.some(j => ['wait', 'up'].includes(j.state))) { e.preventDefault(); e.returnValue = ''; } });

function route() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('setup=')) { view = { page: 'setup', key: h.slice(6) }; return render(); }
  const p = h.split('/').filter(Boolean), c = p[0] && courseOf(p[0].toUpperCase());
  if (c) {
    const year = /^20\d\d-20\d\d$/.test(p[1] || '') ? p[1] : '', item = year && itemByKey(p[2]);
    view = { page: year ? 'year' : 'course', c, year, item };
    if (year && me) loadFiles(c.code, year);
  } else view = { page: p[0] === 'follow' ? 'follow' : 'home', term: Number(p[p.length - 1]) === 2 ? 2 : 1 };
  render();
}

function render() {
  const who = $('#who');
  who.innerHTML = !me ? '' : `<span class="nm">${esc(me.name)} <span class="role">· ${isAdmin() ? 'المسؤول' : 'عضو قسم'}</span></span>
    ${isAdmin() ? `<button class="icon-btn" data-act="settings" title="الإعدادات" aria-label="الإعدادات">${ico('gear')}</button>` : ''}
    <button class="icon-btn" data-act="logout" title="خروج" aria-label="خروج">${ico('out')}</button>`;
  if (view.page === 'setup') return renderSetup();
  if (!me) return renderGate();
  if (!over) {
    app.innerHTML = overErr ? `<div class="banner">${esc(overErr)} <button class="btn sm" data-act="retry">جرّب تاني</button></div>` : '<div class="empty"><span class="spin"></span></div>';
    return;
  }
  const f = document.activeElement, focus = f && f.dataset ? f.dataset.keep : '';
  ({ home: renderHome, follow: renderFollow, course: renderCourse, year: renderYear })[view.page]();
  if (focus) { const el = $(`[data-keep="${CSS.escape(focus)}"]`); if (el) { el.focus({ preventScroll: true }); if (el.type === 'search') el.setSelectionRange(el.value.length, el.value.length); } }
}

/* ---------------- sign-in ---------------- */
function renderGate() {
  if ($('#gate')) return;
  app.innerHTML = `<form class="gate" id="gate">
    <h1>دخول أعضاء القسم</h1><p>كل اللي ترفعه بيتحفظ في ملف المقرر على طول.</p>
    <label class="field"><span>اسمك</span><input name="name" autocomplete="name" maxlength="40" required></label>
    <label class="field"><span>كود الدخول</span><input name="code" type="password" autocomplete="current-password" required></label>
    <p class="err" role="alert" hidden></p>
    <button class="btn primary">دخول</button></form>`;
  $('#gate').onsubmit = submitWith('login', f => ({ name: f.name.value, code: f.code.value }), 'دخول');
}

function renderSetup() {
  if ($('#setup')) return;
  app.innerHTML = `<form class="gate" id="setup">
    <h1>تجهيز الموقع لأول مرة</h1><p>اختار كودين. تقدر تغيّرهم بعدين من الإعدادات.</p>
    <label class="field"><span>اسمك</span><input name="name" autocomplete="name" maxlength="40" required></label>
    <label class="field"><span>كود أعضاء القسم</span><input name="staff" minlength="6" autocomplete="off" required>
      <small>توزّعه على الزملاء: يرفعوا كل البنود ويفتحوا كل حاجة ما عدا الكنترول.</small></label>
    <label class="field"><span>كود المسؤول</span><input name="admin" minlength="6" autocomplete="off" required>
      <small>ليك إنت (واللي مسؤول عن الكنترول): بيفتح كل حاجة بما فيها الامتحان النهائي والدرجات.</small></label>
    <p class="err" role="alert" hidden></p>
    <button class="btn primary">حفظ ودخول</button></form>`;
  $('#setup').onsubmit = submitWith('setup', f => ({ key: view.key, name: f.name.value, staff: f.staff.value, admin: f.admin.value }), 'حفظ ودخول');
}

function submitWith(action, read, label) {
  return async e => {
    e.preventDefault();
    const f = e.target.elements, btn = $('button.primary', e.target), err = $('.err', e.target);
    const args = read(f);
    btn.disabled = true; btn.innerHTML = '<span class="spin"></span>'; err.hidden = true;
    try {
      keepMe(await call(action, args));
      app.innerHTML = '';
      if (view.page === 'setup') history.replaceState(null, '', location.pathname + location.search);
      over = null; route(); loadOverview();
    } catch (x) { err.textContent = msgOf(x); err.hidden = false; btn.disabled = false; btn.textContent = label; }
  };
}

/* ---------------- home & follow-up ---------------- */
function allYears() { return [...new Set(Object.values(over.years).flat())].sort(); }
function currentYear() {
  const list = allYears();
  if (homeYear && list.includes(homeYear)) return homeYear;
  const d = new Date(), a = d.getMonth() >= 8 ? d.getFullYear() : d.getFullYear() - 1, y = a + '-' + (a + 1);
  return list.includes(y) ? y : BASE_YEAR;
}

function homeHead(isFollow) {
  const t = view.term, list = allYears(), y = currentYear();
  return `<nav class="terms" aria-label="الترم">${[1, 2].map(n => `<a href="#/${isFollow ? 'follow' : 'term'}/${n}" ${t === n ? 'aria-current="page"' : ''}>${TERMS[n]}</a>`).join('')}</nav>
    <div class="tools">
      <div class="seg"><a href="#/term/${t}" ${isFollow ? '' : 'aria-current="page"'}>المواد</a><a href="#/follow/${t}" ${isFollow ? 'aria-current="page"' : ''}>المتابعة</a></div>
      ${list.length > 1 ? `<select class="pick" data-act="homeyear" data-keep="hy" aria-label="السنة الدراسية">${list.map(x => `<option value="${x}" ${x === y ? 'selected' : ''}>${fmtYear(x)}</option>`).join('')}</select>` : ''}
      <span class="grow"></span>
      <label class="search"><input id="q" data-keep="q" type="search" placeholder="بحث باسم المادة أو الكود" value="${esc(q)}" aria-label="بحث">${ico('search')}</label>
    </div>${overErr ? `<div class="banner" style="margin-top:16px">${esc(overErr)} <button class="btn sm" data-act="retry">جرّب تاني</button></div>` : ''}`;
}

function groups() {
  const n = q.trim().toLowerCase();
  // A search looks in both terms, so a course is found wherever it sits.
  const hit = c => n ? c.code.toLowerCase().includes(n) || c.name.toLowerCase().includes(n) : termOf(c) === view.term;
  return [2, 3, 4].map(l => [LEVELS[l], CATALOG.filter(c => c.level === l && !c.elective && hit(c))])
    .concat([['مواد اختيارية', CATALOG.filter(c => c.elective && hit(c))]]).filter(g => g[1].length);
}

function renderHome() {
  const y = currentYear();
  app.innerHTML = homeHead(false) + (groups().map(([name, list]) => `<div class="level">${name}</div><div class="grid">${list.map(c => {
    const p = progress(c.code, y);
    return `<a class="course" href="${link(c.code)}"><div class="t"><span class="code ltr">${c.code}</span><span class="name ltr">${esc(c.name)}</span></div>
      <div class="p">${bar(p)}<b class="ltr">${p.done}/${p.total}</b></div></a>`;
  }).join('')}</div>`).join('') || '<div class="empty">مفيش مادة بالاسم ده</div>');
}

function renderFollow() {
  const y = currentYear(), cols = ORDER.map(s => [s, ITEMS.filter(i => i.section === s)]), list = groups();
  app.innerHTML = homeHead(true) + `<div style="height:18px"></div>` + (list.length ? `<div class="scroll"><table class="follow">
    <thead><tr><th class="c"></th>${cols.map(([s, its]) => `<th class="s-${s} first" colspan="${its.length}">${SECTIONS[s].ar}</th>`).join('')}</tr>
    <tr><th class="c">${fmtYear(y)}</th>${cols.map(([s, its]) => its.map((i, k) => `<th class="s-${s} ${k ? '' : 'first'}" title="${esc(i.title)}">${i.no}</th>`).join('')).join('')}</tr></thead>
    <tbody>${list.flatMap(g => g[1]).map(c => {
      const p = progress(c.code, y);
      return `<tr><th class="c" scope="row"><a href="${link(c.code, y)}"><b class="ltr">${c.code}</b><span class="ltr">${esc(c.name)}</span></a></th>${cols.map(([, its]) => its.map((i, k) => {
        const s = stateOf(c.code, y, i);
        return `<td class="${k ? '' : 'first'}"><a href="${link(c.code, y, i.key)}" title="${c.code} · ${esc(i.title)} · ${STATE[s]}">${mark(s)}</a></td>`;
      }).join('')).join('')}</tr>`;
    }).join('')}</tbody></table></div>
    <div class="legend">${['done', 'part', 'none', 'na'].map(s => `<span>${mark(s)}${STATE[s]}</span>`).join('')}</div>
    <div class="key">${cols.map(([s, its]) => `<p class="s-${s}"><b>${SECTIONS[s].ar}</b> ${its.map(i => `<span><i>${i.no}</i> ${i.ar}</span>`).join('')}</p>`).join('')}</div>` : '<div class="empty">مفيش مادة بالاسم ده</div>');
}

/* ---------------- course: years ---------------- */
function crumbs(...more) {
  const c = view.c;
  return `<nav class="crumbs"><a href="#/term/${termOf(c)}">${TERMS[termOf(c)]}</a>${more.map(m => `<span>‹</span>${m}`).join('')}</nav>`;
}

function renderCourse() {
  const c = view.c, t = termOf(c);
  app.innerHTML = crumbs(`<span class="ltr">${c.code}</span>`) + `
    <div class="title-line"><span class="code ltr">${c.code}</span><h2 class="ltr">${esc(c.name)}</h2>
      ${isAdmin() ? `<div class="side"><button class="btn sm" data-act="term">نقل ${TO_TERM[3 - t]}</button></div>` : ''}</div>
    <div class="years">${yearsOf(c.code).map(y => {
      const p = progress(c.code, y);
      return `<a class="year" href="${link(c.code, y)}"><b class="ltr">${fmtYear(y)}</b><div class="p"><span>${p.done} من ${p.total} بند كامل</span>${bar(p)}</div></a>`;
    }).join('')}
      <button class="year new" data-act="addyear">${ico('plus')}سنة دراسية جديدة</button></div>`;
}

function askYear() {
  const code = view.c.code, have = yearsOf(code), next = nextYear(have[have.length - 1]), old = [];
  for (let a = 2022; a < Number(have[have.length - 1].slice(0, 4)); a++) { const y = a + '-' + (a + 1); if (!have.includes(y)) old.push(y); }
  openDlg(`<h3>إضافة سنة دراسية</h3><p class="sub">هيتعمل فولدر جديد فاضي بنفس البنود لمادة <span class="ltr">${code}</span>.</p>
    <label class="field"><span>السنة</span><select id="ny"><option value="${next}">${fmtYear(next)} (الجاية)</option>${old.reverse().map(y => `<option value="${y}">${fmtYear(y)}</option>`).join('')}</select></label>
    ${isAdmin() ? '<label class="tick"><input type="checkbox" id="nall"><span>ضيفها لكل مواد القسم مرة واحدة</span></label>' : ''}
    <div class="go"><button class="btn primary" id="nok">إضافة</button><button class="btn" data-act="close">إلغاء</button></div>`);
  $('#nok').onclick = async e => {
    const year = $('#ny').value, all = !!($('#nall') && $('#nall').checked);
    busyBtn(e.currentTarget);
    try {
      await call('addYear', { code, year, all });
      const put = k => { over.years[k] = [...new Set((over.years[k] || [BASE_YEAR]).concat(year))].sort(); };
      if (all) CATALOG.forEach(c => put(c.code)); else put(code);
      dlg.close(); render(); toast('اتضافت سنة ' + fmtYear(year));
    } catch (x) { dlg.close(); toast(msgOf(x), true); }
  };
}

/* ---------------- one course file ---------------- */
function renderYear() {
  const { c, year, item } = view, key = keyOf(c.code, year), p = progress(c.code, year), ys = yearsOf(c.code);
  if (!ys.includes(year)) { app.innerHTML = crumbs(`<a class="ltr" href="${link(c.code)}">${c.code}</a>`) + `<div class="empty">سنة ${fmtYear(year)} مش متضافة للمادة دي. <a class="link" href="${link(c.code)}">افتح سنين المادة</a></div>`; return; }
  app.innerHTML = crumbs(`<a class="ltr" href="${link(c.code)}">${c.code}</a>`, item ? `<a class="ltr" href="${link(c.code, year)}">${fmtYear(year)}</a>` : `<span class="ltr">${fmtYear(year)}</span>`) + `
    <div class="title-line"><span class="code ltr">${c.code}</span><h2 class="ltr">${esc(c.name)}</h2>
      <div class="side">${ys.length > 1 ? `<select class="pick" data-act="goyear" aria-label="السنة الدراسية">${ys.map(y => `<option value="${y}" ${y === year ? 'selected' : ''}>${fmtYear(y)}</option>`).join('')}</select>` : ''}
        <button class="btn accent" data-act="export">${ico('pdf')}تصدير Course File</button></div></div>
    ${loadErr[key] ? `<div class="banner">${esc(loadErr[key])} <button class="btn sm" data-act="reload">جرّب تاني</button></div>` : ''}
    <div class="binder ${item ? 'has-item' : ''}">
      <nav class="rail" aria-label="بنود ملف المقرر">${ORDER.map(s => {
        const its = ITEMS.filter(i => i.section === s), sp = progress(c.code, year, its);
        return `<section class="s-${s}"><h3>${SECTIONS[s].ar}<span>${s === 'control' && !isAdmin() ? ico('lock') : ''}<b class="ltr" style="font-weight:500">${sp.done}/${sp.total}</b></span></h3>
          ${its.map(i => `<a class="tab" href="${link(c.code, year, i.key)}" ${item === i ? 'aria-current="page"' : ''}><span class="no">${i.no}</span>
            <span class="n"><b>${i.ar}</b><small class="ltr" title="${esc(i.title)}">${esc(i.title)}</small></span>${mark(stateOf(c.code, year, i))}</a>`).join('')}</section>`;
      }).join('')}</nav>
      <section class="pane ${item ? 's-' + item.section : ''}">${item ? itemPane(c, year, item, key) : overviewPane(c, year, p)}</section>
    </div>`;
}

function overviewPane(c, year, p) {
  return `<div class="sum"><div class="big ltr">${p.done}<small> / ${p.total}</small></div>
      <div class="x"><p>${p.done === p.total ? 'ملف المقرر كامل وجاهز للتصدير.' : p.done ? 'بند كامل. اختار بند وارفع ملفاته على طول.' : 'اختار بند وارفع ملفاته على طول.'}</p>${bar(p)}</div></div>
    <div class="secs">${ORDER.map(s => {
      const its = ITEMS.filter(i => i.section === s), left = its.filter(i => ['none', 'part'].includes(stateOf(c.code, year, i)));
      return `<div class="sec s-${s}"><h4>${SECTIONS[s].ar}${left.length ? `<span>ناقص ${left.length}</span>` : ''}</h4>${left.length ? `<div class="miss">${left.map(i =>
        `<a href="${link(c.code, year, i.key)}">${i.ar}${stateOf(c.code, year, i) === 'part' ? `<small>ناقص: ${missing(c.code, year, i).join('، ')}</small>` : ''}</a>`).join('')}</div>` : '<p class="all">كل البنود كاملة</p>'}</div>`;
    }).join('')}</div>`;
}

function itemPane(c, year, item, key) {
  const st = stateOf(c.code, year, item), lk = locked(item), i = ITEMS.indexOf(item), prev = ITEMS[i - 1], next = ITEMS[i + 1];
  const others = lk ? [] : yearsOf(c.code).filter(y => y !== year && item.slots.some(s => s.key !== 'samples' && countsOf(c.code, y, item.key)[s.key]));
  return `<div class="pane-head"><span class="no">${item.no}</span>
      <div class="tt"><h3>${item.ar}</h3><p class="ltr">${esc(item.title)}</p></div>
      <div class="side">${mark(st)}<span style="margin-inline-start:3px">${STATE[st]}</span>
        ${lk || st === 'done' || st === 'part' ? '' : `<button class="btn sm" style="margin-inline-start:8px" data-act="na">${st === 'na' ? 'رجّع البند' : 'لا ينطبق'}</button>`}</div></div>
    ${lk ? `<div class="note">${ico('lock')}<span>تقدر ترفع هنا عادي، بس فتح الملفات وتصديرها ومسحها بكود المسؤول.</span></div>` : ''}
    ${st === 'na' ? '<div class="empty">البند ده متعلّم "لا ينطبق" على المادة دي، ومش محسوب في النواقص.</div>'
      : !files[key] ? (loadErr[key] ? '' : '<div class="empty"><span class="spin"></span></div>')
      : item.slots.map(s => slotBlock(c, year, item, s, lk)).join('')}
    ${st !== 'na' && others.length ? `<div class="from"><span>انسخ نفس الملفات من سنة تانية:</span>${others.map(y => `<button class="btn sm" data-act="copy" data-year="${y}">${ico('copy')}<span class="ltr">${fmtYear(y)}</span></button>`).join('')}</div>` : ''}
    <div class="pager">${prev ? `<a class="btn sm" href="${link(c.code, year, prev.key)}">${ico('back')}${prev.ar}</a>` : '<span></span>'}
      <a class="btn sm only-m" href="${link(c.code, year)}">كل البنود</a>
      ${next ? `<a class="btn sm" href="${link(c.code, year, next.key)}">${next.ar}${ico('next')}</a>` : '<span></span>'}</div>`;
}

function slotBlock(c, year, item, slot, lk) {
  const list = slotFiles(c.code, year, item.key, slot.key), mine = jobs.filter(j => j.code === c.code && j.year === year && j.item === item.key && j.slot === slot.key && ['wait', 'up', 'err'].includes(j.state)), turning = new Set(jobs.filter(j => j.code === c.code && j.year === year && j.item === item.key && j.slot === slot.key && j.state === 'pdf').map(j => j.name));
  const accept = '.pdf,.doc,.docx,.ppt,.pptx,.pps,.ppsx' + (slot.photos ? ',image/jpeg,image/png' : ''), slim = list.length || mine.length;
  const row = (f, i) => {
    const kind = KINDS[f.ext], name = `<bdi>${esc(f.name)}</bdi>`;
    return `<div class="row"><span class="badge ${kind}">${esc(f.ext.toUpperCase())}</span>
      <div class="info">${lk ? `<span class="fname" title="${esc(f.name)}">${name}</span>` : `<button class="fname" data-act="open" data-id="${f.id}" title="${esc(f.name)}">${name}</button>`}
        <div class="meta"><span class="ltr">${fmtSize(f.size)}</span><span>${fmtDate(f.at)}${f.by ? ' · ' + esc(f.by) : ''}</span>${kind === 'pdf' || lk ? '' : f.pdf ? '<span class="chip">نسخة PDF جاهزة</span>' : turning.has(f.name) ? '<span>بيتعمله نسخة PDF…</span>' : `<button class="link" data-act="conv" data-id="${f.id}">اعمل نسخة PDF</button>`}</div></div>
      ${lk ? '' : `<div class="acts">
        ${list.length > 1 ? `<button class="icon-btn" data-act="up" data-id="${f.id}" data-keep="up${f.id}" aria-label="قدّم في الترتيب" title="قدّم في الترتيب" ${i ? '' : 'disabled'}>${ico('up')}</button><button class="icon-btn" data-act="down" data-id="${f.id}" data-keep="dn${f.id}" aria-label="أخّر في الترتيب" title="أخّر في الترتيب" ${i < list.length - 1 ? '' : 'disabled'}>${ico('down')}</button>` : ''}
        <button class="icon-btn" data-act="open" data-id="${f.id}" aria-label="عرض" title="عرض">${ico('eye')}</button>
        <button class="icon-btn" data-act="down1" data-id="${f.id}" aria-label="تحميل الأصل" title="تحميل الأصل">${ico('download')}</button>
        <button class="icon-btn del" data-act="del" data-id="${f.id}" aria-label="مسح" title="مسح">${ico('trash')}</button></div>`}</div>`;
  };
  return `<div class="slot"><h4>${slot.label}${list.length ? `<span>${list.length}</span>` : ''}</h4>
    ${slot.hint ? `<p class="hint">${slot.hint}</p>` : ''}
    <div class="rows">${list.map(row).join('')}${mine.map(j => `<div class="row ${j.state === 'err' ? 'err' : ''}"><div class="info"><span class="fname"><bdi>${esc(j.name)}</bdi></span><div class="meta" data-st="${j.id}">${jobText(j)}</div>${j.state === 'err' ? '' : `<div class="bar"><i data-pct="${j.id}" style="width:${j.pct}%"></i></div>`}</div></div>`).join('')}</div>
    <button class="drop ${slim ? 'slim' : ''}" data-act="pick" data-slot="${slot.key}" data-accept="${accept}">${ico('upload')}<span><b>${slim ? 'ارفع ملفات كمان' : 'اسحب الملفات هنا أو اضغط واختارها'}</b><small>Word أو PDF أو PowerPoint${slot.photos ? ' أو صور' : ''}، ملف أو أكتر. بيترفع أول ما تختاره.</small></span></button></div>`;
}

/* ---------------- uploads ---------------- */
let jobId = 0;
const picker = document.createElement('input');
picker.type = 'file'; picker.multiple = true; picker.hidden = true; document.body.append(picker);

function pick(slot, accept) {
  const at = { code: view.c.code, year: view.year, item: view.item.key, slot };
  picker.accept = accept; picker.value = '';
  picker.onchange = () => addFiles(at, picker.files);
  picker.click();
}

function addFiles(at, list) {
  const slot = itemByKey(at.item).slots.find(s => s.key === at.slot), photos = [], bad = [];
  for (const f of Array.from(list)) {
    const e = ext(f.name);
    if (slot.photos && (PHOTOS.includes(e) || /^image\/(jpeg|png|webp)$/.test(f.type))) { photos.push(f); continue; }
    if (!KINDS[e]) { bad.push(['xls', 'xlsx', 'csv'].includes(e) ? f.name + ': احفظه PDF من Excel الأول' : f.name + ': النوع ده مش مسموح'); continue; }
    if (!f.size) { bad.push(f.name + ': الملف فاضي'); continue; }
    if (f.size > MAX_FILE) { bad.push(f.name + ': أكبر من 300 ميجا'); continue; }
    queue(at, f.name, f);
  }
  if (photos.length) {
    const d = new Date(), pad = n => String(n).padStart(2, '0');
    photos.sort((a, b) => byName(a.name, b.name));
    queue(at, `Evaluated samples ${pad(d.getDate())}-${pad(d.getMonth() + 1)} ${pad(d.getHours())}.${pad(d.getMinutes())}.${pad(d.getSeconds())}.pdf`, null, photos);
  }
  if (bad.length) toast(bad.slice(0, 3).join('\n') + (bad.length > 3 ? ` و${bad.length - 3} كمان` : ''), true);
  render(); pump();
}

function queue(at, name, file, photos) {
  jobs = jobs.filter(j => !(j.state === 'err' && j.name === name && j.slot === at.slot && j.item === at.item && j.code === at.code && j.year === at.year));
  jobs.push({ ...at, id: ++jobId, name, file, photos, state: 'wait', pct: 0, note: '' });
}

const jobText = j => esc({ wait: 'مستني دوره', up: j.photos && !j.file ? 'بيجهّز الصور…' : `بيترفع… ${j.pct}%`, pdf: 'اترفع، بيتعمله نسخة PDF…', ok: 'اتحفظ', warn: j.note, err: j.note }[j.state]);

function paintJob(j) {
  document.querySelectorAll(`[data-st="${j.id}"]`).forEach(e => { e.textContent = new DOMParser().parseFromString(jobText(j), 'text/html').body.textContent; });
  document.querySelectorAll(`[data-pct="${j.id}"]`).forEach(e => { e.style.width = j.pct + '%'; });
}

function paintTray() {
  tray.hidden = !jobs.length;
  if (!jobs.length) return;
  const left = jobs.filter(j => ['wait', 'up', 'pdf'].includes(j.state)).length, bad = jobs.filter(j => j.state === 'err').length;
  tray.innerHTML = `<header>${left ? '<span class="spin"></span>' : ''}<span>${left ? `باقي ${left} ملف. سيب الصفحة مفتوحة` : bad ? `${bad} ملف مترفعش` : 'كل الملفات اترفعت'}</span>
    ${left ? '' : `<button class="icon-btn" data-act="cleartray" aria-label="إغلاق">${ico('x')}</button>`}</header>
    <div class="list">${jobs.slice().reverse().map(j => `<div class="job ${j.state}"><span class="fname"><bdi>${esc(j.name)}</bdi></span>
      <div class="st"><span class="ltr">${j.code} · ${itemByKey(j.item).no}</span><span data-st="${j.id}">${jobText(j)}</span>${j.state === 'err' ? `<button class="link" data-act="again" data-id="${j.id}">ارفع تاني</button>` : ''}</div>
      ${j.state === 'up' ? `<div class="bar"><i data-pct="${j.id}" style="width:${j.pct}%"></i></div>` : ''}</div>`).join('')}</div>`;
}

const toB64 = blob => new Promise((ok, no) => {
  const r = new FileReader();
  r.onload = () => ok(String(r.result).slice(String(r.result).indexOf(',') + 1));
  r.onerror = () => no({ error: 'file', message: 'تعذّرت قراءة الملف من الجهاز' });
  r.readAsDataURL(blob);
});

function pump() {
  paintTray();
  while (working < 2) {                                   // two at a time
    const j = jobs.find(x => x.state === 'wait');
    if (!j) break;
    working++; j.state = 'up';
    runJob(j).finally(() => { working--; pump(); });
  }
  paintTray();
}

async function runJob(j) {
  const show = () => { paintTray(); if (view.page === 'year' && view.c.code === j.code && view.year === j.year) render(); };
  show();
  try {
    if (!j.file) j.file = new Blob([await photosToPdf(j.photos)], { type: 'application/pdf' });
    const { uploadId } = await sure('start', { code: j.code, year: j.year, item: j.item, slot: j.slot, name: j.name, size: j.file.size });
    let off = 0, fails = 0, r;
    while (true) {
      try { r = await call('chunk', { uploadId, offset: off, data: await toB64(j.file.slice(off, off + UP_CHUNK)) }, 300000); fails = 0; }
      catch (e) {
        if (['missing', 'input', 'file', 'auth'].includes(e.error) || ++fails > 4) throw e;
        await sleep(1500 * fails);
        try { r = await call('chunk', { uploadId }); } catch (e2) { if (e2.error === 'missing') throw e2; continue; }   // ask Drive where to resume
      }
      if (r.done) break;
      off = r.next; j.pct = Math.min(99, Math.round(off / j.file.size * 100)); paintJob(j);
    }
    const f = r.file, key = keyOf(j.code, j.year);
    let counted = false;
    const put = () => {
      if (f.id) fresh.set(f.id, { t: Date.now(), key, file: f });
      if (files[key]) {
        // the server replaced any older file with the same name in the same place
        files[key].filter(x => x.id && x.id !== f.id && x.item === f.item && x.slot === f.slot && x.name === f.name).forEach(x => gone.set(x.id, Date.now()));
        files[key] = files[key].filter(x => f.id ? !(x.item === f.item && x.slot === f.slot && x.name === f.name) : x !== f).concat(f);
        recount(j.code, j.year);
      } else if (over && !counted) {
        const y = (over.counts[j.code] = over.counts[j.code] || {}), i = (y[j.year] = y[j.year] || {}), n = (i[j.item] = i[j.item] || {});
        n[j.slot] = (n[j.slot] || 0) + 1;
      }
      counted = true;
    };
    put();
    if (KINDS[f.ext] !== 'pdf') {
      j.state = 'pdf'; show();
      try { f.pdf = await call('convert', { uploadId }, 400000); put(); j.state = 'ok'; }
      catch (e) { j.state = 'warn'; j.note = 'اتحفظ، بس متحوّلش PDF. ' + msgOf(e); }
    } else {
      j.state = 'ok';
      const ends = await new Blob([j.file.slice(0, 4096), j.file.slice(-8192)]).text();
      if (/\/Encrypt\s/.test(ends)) { j.state = 'warn'; j.note = 'اتحفظ، بس الـ PDF عليه حماية ومش هيدخل في التصدير. اطبعه PDF من جديد وارفعه'; }
    }
    j.file = j.photos = null;
  } catch (e) { j.state = 'err'; j.note = msgOf(e); }
  show();
}

/* ---------------- file actions ---------------- */
const findFile = id => (files[keyOf(view.c.code, view.year)] || []).find(f => f.id === id);

async function fetchBytes(id, size, onPct) {
  const out = new Uint8Array(size), offs = [];
  for (let o = 0; o < size; o += DOWN_CHUNK) offs.push(o);
  let got = 0;
  const worker = async () => {
    while (offs.length) {
      const o = offs.shift(), r = await sure('read', { id, offset: o, length: DOWN_CHUNK }, 300000), bin = atob(r.data);
      if (bin.length !== Math.min(DOWN_CHUNK, size - o)) throw { error: 'net', message: 'الملف ماتحمّلش كامل — جرّب تاني' };
      for (let i = 0; i < bin.length; i++) out[o + i] = bin.charCodeAt(i);
      got += bin.length; if (onPct) onPct(Math.round(got / size * 100));
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  return out;
}

function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 120000);
}

async function pdfOf(f) {
  if (!f.pdf) f.pdf = await call('convert', { id: f.id }, 400000);
  return f.pdf;
}

async function openFile(f) {
  let url = '', shut = false;
  openDlg(`<div class="vh"><h3 title="${esc(f.name)}"><bdi>${esc(f.name)}</bdi></h3><button class="btn sm" id="vd" disabled>${ico('download')}PDF</button><button class="icon-btn" data-act="close" aria-label="إغلاق">${ico('x')}</button></div>
    <div class="empty" id="vb" style="margin:auto"><span class="spin"></span><p id="vs">${f.pdf ? 'بيتفتح…' : 'بيتعمله نسخة PDF…'}</p></div>`, 'wide', true);
  dlg.addEventListener('close', () => { shut = true; if (url) URL.revokeObjectURL(url); }, { once: true });
  try {
    const p = await pdfOf(f), bytes = await fetchBytes(p.id, p.size, n => { const s = $('#vs'); if (s && !shut) s.textContent = `بيتفتح… ${n}%`; });
    if (shut) return;
    const blob = new Blob([bytes], { type: 'application/pdf' }), btn = $('#vd');
    url = URL.createObjectURL(blob);
    btn.disabled = false; btn.onclick = () => saveBlob(blob, f.name.replace(/\.[^.]+$/, '') + '.pdf');
    // Phones don't show a PDF inside a page, so there it opens on its own.
    if (navigator.pdfViewerEnabled === false || matchMedia('(pointer:coarse)').matches) $('#vb').innerHTML = `<a class="btn primary" href="${url}" target="_blank" rel="noopener">${ico('eye')}افتح الملف</a>`;
    else { const fr = document.createElement('iframe'); fr.src = url; fr.title = f.name; $('#vb').replaceWith(fr); }
  } catch (e) { if (!shut) $('#vb').innerHTML = `<p>${esc(msgOf(e))}</p>`; }
}

async function downloadFile(f, btn) {
  busyBtn(btn);
  try { saveBlob(new Blob([await fetchBytes(f.id, f.size)]), f.name); } catch (e) { toast(msgOf(e), true); }
  render();
}

function askDelete(f) {
  const { code } = view.c, year = view.year;
  openDlg(`<h3>مسح الملف؟</h3><p class="sub"><bdi>${esc(f.name)}</bdi></p><p class="sub">هيفضل 30 يوم في سلة Google Drive قبل ما يتمسح نهائي.</p>
    <div class="go"><button class="btn primary" id="dok" style="background:var(--bad);border-color:var(--bad)">مسح</button><button class="btn" data-act="close">إلغاء</button></div>`);
  $('#dok').onclick = async e => {
    busyBtn(e.currentTarget);
    try {
      await call('remove', { id: f.id });
      gone.set(f.id, Date.now());
      const key = keyOf(code, year); files[key] = files[key].filter(x => x.id !== f.id); recount(code, year);
    } catch (x) { toast(msgOf(x), true); }
    dlg.close(); render();
  };
}

let orderTimer = null;
function move(f, by) {
  const at = { code: view.c.code, year: view.year, item: f.item, slot: f.slot }, list = slotFiles(at.code, at.year, f.item, f.slot), i = list.indexOf(f);
  if (!list[i + by]) return;
  [list[i], list[i + by]] = [list[i + by], list[i]];
  list.forEach((x, k) => { x.o = k + 1; });
  render();
  clearTimeout(orderTimer);
  orderTimer = setTimeout(() => sure('order', { ...at, ids: list.map(x => x.id) }).catch(e => toast('الترتيب ماتحفظش: ' + msgOf(e), true)), 900);
}

async function copyFrom(from, btn) {
  const code = view.c.code, year = view.year, item = view.item.key, key = keyOf(code, year);
  busyBtn(btn);
  try {
    const made = await call('copyItem', { code, from, to: year, item }, 360000);
    made.forEach(f => fresh.set(f.id, { t: Date.now(), key, file: f }));
    files[key] = (files[key] || []).concat(made); recount(code, year);
    toast(made.length ? `اتنسخ ${made.length} ملف من ${fmtYear(from)}` : 'كل ملفات السنة دي موجودة هنا بالفعل');
  } catch (e) { toast(msgOf(e), true); }
  render();
}

async function toggleNa(btn) {
  const code = view.c.code, year = view.year, item = view.item.key, on = !naOf(code, year).includes(item);
  busyBtn(btn);
  try { over.na[code + '_' + year] = await call('setNa', { code, year, item, on }); } catch (e) { toast(msgOf(e), true); }
  render();
}

/* ---------------- export ---------------- */
function askExport() {
  const { c, year } = view, key = keyOf(c.code, year);
  if (!files[key]) return toast('استنى لما الملفات تظهر', true);
  const busy = jobs.some(j => j.code === c.code && j.year === year && ['wait', 'up', 'pdf'].includes(j.state));
  const miss = ITEMS.filter(i => !locked(i) && ['none', 'part'].includes(stateOf(c.code, year, i)));
  openDlg(`<h3>تصدير Course File في PDF واحد</h3><p class="sub">غلاف وفهرس بأرقام الصفحات، وقبل كل بند فاصل زي قالب القسم.</p>
    <label class="opt"><input type="radio" name="ex" value="digital" checked><span><b>نسخة رقمية</b><small>للعرض والإرسال، من غير صفحات فاضية.</small></span></label>
    <label class="opt"><input type="radio" name="ex" value="print"><span><b>نسخة للطباعة وش وضهر</b><small>كل فاصل لوحده على ورقة، وكل ملف بيبدأ على ورقة جديدة.</small></span></label>
    <label class="field"><span>المحاضرات</span><select id="eper"><option value="1">شريحة في كل صفحة</option><option value="2">شريحتين في الصفحة</option><option value="4">4 شرايح في الصفحة</option><option value="6">6 شرايح في الصفحة</option></select></label>
    ${miss.length ? `<p class="sub" style="margin-top:14px">فيه ${miss.length} بند ناقص. فواصلهم هتظهر من غير الملفات الناقصة.</p>` : ''}
    ${isAdmin() ? '' : '<p class="sub" style="margin-top:8px">بنود الكنترول مش هتدخل في النسخة دي. محتاجة كود المسؤول.</p>'}
    ${busy ? '<p class="sub" style="margin-top:8px;color:var(--warn)">فيه ملفات لسه بتترفع. استنى تخلص عشان تدخل في التصدير.</p>' : ''}
    <div class="go"><button class="btn accent" id="ego">${ico('pdf')}تصدير</button><button class="btn" data-act="close">إلغاء</button></div>`);
  $('#ego').onclick = () => runExport(c, year, $('input[name=ex]:checked').value === 'print', Number($('#eper').value));
}

async function runExport(c, year, print, perSheet) {
  const all = files[keyOf(c.code, year)], term = termOf(c), na = naOf(c.code, year);
  const spec = {
    code: c.code, title: c.name, level: 'Level ' + c.level, semester: `${term === 1 ? 'First Semester (Fall)' : 'Second Semester (Spring)'} ${year}`, print, perSheet,
    items: ITEMS.map(i => ({ ...i, na: na.includes(i.key), locked: locked(i), slots: i.slots.map(s => ({ key: s.key, files: slotFiles(c.code, year, i.key, s.key) })) }))
  };
  let stop = false;
  const body = html => { $('.in', dlg).innerHTML = html; };
  body(`<h3>بيتجهّز الـ Course File…</h3><p class="sub" id="es">بيبدأ…</p><div class="bar" style="margin-top:14px"><i id="eb"></i></div>
    <p class="sub" style="margin-top:12px">سيب الصفحة مفتوحة لحد ما يخلص.</p><div class="go"><button class="btn" data-act="close">إلغاء</button></div>`);
  dlg.addEventListener('close', () => { stop = true; }, { once: true });
  // Files come down three at a time, ahead of the merge, which takes them in order.
  const need = spec.items.filter(i => !i.na && !i.locked).flatMap(i => i.slots.flatMap(s => s.files)), got = new Map();
  let ptr = 0, merged = 0;
  const ahead = async () => {
    while (ptr < need.length && !stop) {
      while (ptr - merged > 5 && !stop) await sleep(120);
      const f = need[ptr++]; if (!f) return;
      const job = (async () => { const p = await pdfOf(f); return fetchBytes(p.id, p.size); })();
      job.catch(() => {}); got.set(f, job);
      await job.catch(() => {});
    }
  };
  const take = async f => {
    while (!got.has(f)) { if (stop) throw { stop: true }; await sleep(60); }
    if (stop) throw { stop: true };
    try { return await got.get(f); } finally { got.set(f, null); merged++; }
  };
  try {
    const logo = new Uint8Array(await (await fetch(new URL('./img/logo.png', import.meta.url))).arrayBuffer());
    ahead(); ahead(); ahead();
    const out = await buildCourseFile({ ...spec, logo }, take, s => {
      if (stop) throw { stop: true };
      if ($('#es')) { $('#es').innerHTML = s.done < s.total ? `ملف ${s.done + 1} من ${s.total}: <bdi>${esc(s.name)}</bdi>` : 'بيتجمّع الملف…'; $('#eb').style.width = (s.total ? s.done / s.total * 96 : 96) + '%'; }
    });
    if (stop) return;
    const blob = new Blob([out.bytes], { type: 'application/pdf' }), name = `${c.code} - Course File ${year}${print ? ' (print)' : ''}.pdf`;
    saveBlob(blob, name);
    body(`<h3>الـ Course File جاهز</h3><p class="sub">${out.pages} صفحة، <span class="ltr">${fmtSize(blob.size)}</span>. التحميل بدأ على جهازك.</p>
      ${out.problems.length ? `<div class="banner" style="display:block;margin:14px 0 0"><b>ملفات مدخلتش في الـ PDF:</b><ul>${out.problems.map(p => `<li><bdi>${esc(p.name)}</bdi>: ${esc(p.why)}</li>`).join('')}</ul></div>` : ''}
      <div class="go"><button class="btn" id="eagain">${ico('download')}تحميل تاني</button><button class="btn primary" data-act="close">تمام</button></div>`);
    $('#eagain').onclick = () => saveBlob(blob, name);
  } catch (e) {
    if (stop || (e && e.stop)) return;
    console.error(e);
    body(`<h3>التصدير ماكملش</h3><p class="sub">${esc(e && e.error ? msgOf(e) : 'الملفات ممكن تكون كبيرة على ذاكرة الجهاز. جرّب من كمبيوتر، أو قلّل حجم ملفات المحاضرات.')}</p><div class="go"><button class="btn primary" data-act="close">تمام</button></div>`);
  }
}

/* ---------------- settings ---------------- */
function askSettings() {
  openDlg(`<h3>الإعدادات</h3>
    ${over && over.root ? `<p style="margin-top:12px"><a class="btn" href="https://drive.google.com/drive/folders/${esc(over.root)}" target="_blank" rel="noopener">افتح فولدر الملفات على Google Drive</a></p>` : ''}
    <form id="codes"><p style="font-weight:600;margin-top:22px">تغيير الأكواد</p><p class="sub">كل الأجهزة هتخرج وتدخل بالكود الجديد.</p>
      <label class="field"><span>كود أعضاء القسم</span><input name="staff" minlength="6" autocomplete="off" required></label>
      <label class="field"><span>كود المسؤول</span><input name="admin" minlength="6" autocomplete="off" required></label>
      <div class="go"><button class="btn primary">حفظ الأكواد</button><button type="button" class="btn" data-act="close">إغلاق</button></div></form>`);
  $('#codes').onsubmit = async e => {
    e.preventDefault();
    const f = e.target.elements, args = { staff: f.staff.value, admin: f.admin.value }, btn = $('.primary', e.target);
    busyBtn(btn);
    try { keepMe(await call('setCodes', args)); dlg.close(); toast('الأكواد اتغيرت'); }
    catch (x) { btn.disabled = false; btn.textContent = 'حفظ الأكواد'; toast(msgOf(x), true); }
  };
}

function askTerm() {
  const c = view.c, to = 3 - termOf(c);
  openDlg(`<h3>نقل المادة ${TO_TERM[to]}؟</h3><p class="sub"><span class="ltr">${c.code}</span> هتظهر مع مواد ${TERMS[to]}، والغلاف هيتكتب عليه نفس الترم. الملفات مش هتتأثر.</p>
    <div class="go"><button class="btn primary" id="tok">نقل</button><button class="btn" data-act="close">إلغاء</button></div>`);
  $('#tok').onclick = async e => {
    busyBtn(e.currentTarget);
    try { await call('setTerm', { code: c.code, term: to }); over.terms[c.code] = to; } catch (x) { toast(msgOf(x), true); }
    dlg.close(); render();
  };
}

/* ---------------- dialogs & events ---------------- */
function openDlg(html, cls = '', bare) {
  if (dlg.open) dlg.close();
  dlg.className = 'dlg ' + cls;
  dlg.innerHTML = `${bare ? '' : `<button class="icon-btn close" data-act="close" aria-label="إغلاق">${ico('x')}</button>`}<div class="in">${html}</div>`;
  dlg.showModal();
}

function busyBtn(b) { if (!b) return; b.disabled = true; b.innerHTML = '<span class="spin"></span>'; }

const ACTS = {
  retry: () => { overErr = ''; over = null; render(); loadOverview(); },
  reload: () => { delete loadErr[keyOf(view.c.code, view.year)]; render(); loadFiles(view.c.code, view.year); },
  logout: () => { if (jobs.some(j => ['wait', 'up'].includes(j.state))) return toast('استنى لما الرفع يخلص', true); keepMe(null); over = null; Object.keys(files).forEach(k => delete files[k]); jobs = []; paintTray(); render(); },
  settings: askSettings, term: askTerm, addyear: askYear, export: askExport,
  close: () => dlg.close(),
  pick: b => pick(b.dataset.slot, b.dataset.accept),
  open: b => openFile(findFile(b.dataset.id)),
  down1: b => downloadFile(findFile(b.dataset.id), b),
  del: b => askDelete(findFile(b.dataset.id)),
  up: b => move(findFile(b.dataset.id), -1),
  down: b => move(findFile(b.dataset.id), 1),
  conv: async b => { busyBtn(b); try { await pdfOf(findFile(b.dataset.id)); } catch (e) { toast(msgOf(e), true); } render(); },
  copy: b => copyFrom(b.dataset.year, b),
  na: b => toggleNa(b),
  cleartray: () => { jobs = jobs.filter(j => ['wait', 'up', 'pdf'].includes(j.state)); paintTray(); render(); },
  again: b => { const j = jobs.find(x => x.id === Number(b.dataset.id)); if (j) { j.state = 'wait'; j.pct = 0; j.note = ''; pump(); } }
};

document.addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b && ACTS[b.dataset.act]) ACTS[b.dataset.act](b); });
document.addEventListener('change', e => {
  const s = e.target;
  if (s.dataset.act === 'homeyear') { homeYear = s.value; render(); }
  if (s.dataset.act === 'goyear') location.hash = link(view.c.code, s.value, view.item && view.item.key);
});
document.addEventListener('input', e => { if (e.target.id === 'q') { q = e.target.value; render(); } });

const dropOf = e => e.target.closest && e.target.closest('.drop');
document.addEventListener('dragover', e => { if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return; e.preventDefault(); document.querySelectorAll('.drop.over').forEach(d => d.classList.remove('over')); const d = dropOf(e); if (d) d.classList.add('over'); });
document.addEventListener('dragleave', e => { const d = dropOf(e); if (d && !d.contains(e.relatedTarget)) d.classList.remove('over'); });
document.addEventListener('drop', e => {
  if (!e.dataTransfer || !e.dataTransfer.files.length) return;
  e.preventDefault();                                     // a file dropped beside the box must not replace the page
  const d = dropOf(e);
  if (d) { d.classList.remove('over'); addFiles({ code: view.c.code, year: view.year, item: view.item.key, slot: d.dataset.slot }, e.dataTransfer.files); }
});

route();
if (me) loadOverview();
