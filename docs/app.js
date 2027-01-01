'use strict';
let db, D, page = 'dashboard', period = 'today', query = '';
const $ = (s, el=document) => el.querySelector(s);
const app = $('#app'), modal = $('#modal');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => Number(v) || 0;
const r2 = v => Math.round(v*100)/100;
const money = v => `${D.settings.currency} ${r2(v).toLocaleString('en-PK', {maximumFractionDigits:2})}`;
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const android = window.Android;
// In the Windows program, use its native yes/no box.
if (window.desktop) window.confirm = m => window.desktop.confirm(m);

function toast(msg, ms = 4000){ const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', ms); }
function close(){ modal.innerHTML = ''; document.body.classList.remove('printing'); }
function openBox(html){ modal.innerHTML = `<div class="box">${html}</div>`; document.body.classList.add('printing'); return modal.firstChild; }
window.appBack = () => { if (modal.innerHTML){ close(); return true; } if (D && page !== 'dashboard'){ go('dashboard'); return true; } return false; };

const ICONS = {
  dashboard:'<path d="M3 11.5 12 4l9 7.5M5.5 10v10h13V10M10 20v-6h4v6"/>',
  sales:'<path d="M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6"/>',
  customers:'<path d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-4 3-6 7-6s7 2 7 6M16 3.5a4 4 0 0 1 0 7.5M18 15c2.5.7 4 2.800 4 6"/>',
  products:'<path d="m12 3 9 4.500v9L12 21l-9-4.500v-9zM3 7.500l9 4.500 9-4.500M12 12v9"/>',
  credit:'<path d="M3 6h18v13H3zM3 10h18M7 15h4"/>',
  settings:'<path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 7a2 2 0 1 0 4 0 2 2 0 0 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 0 0-4 0"/>'
};
const APP_LOGO = '<svg class="applogo" viewBox="0 0 120 120" aria-hidden="true"><rect width="120" height="120" rx="28" fill="#111827"/><path d="M26 48l8-20h52l8 20a11 11 0 0 1-22 0 12 12 0 0 1-24 0 11 11 0 0 1-22 0z" fill="#f59e0b"/><path d="M34 66v26h52V66" stroke="#fff" stroke-width="7" fill="none"/><rect x="52" y="74" width="16" height="18" fill="#f59e0b"/></svg>';   // the app's own mark
const icon = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

/* ---------- start and setup ---------- */
function setupCode(c){ return btoa(JSON.stringify([c.repo, c.token])); }
function start(){
  const cfg = store.get('kb_config');
  if (!cfg || !(cfg.demo || cfg.repo)) return setupScreen();
  db = cfg.demo ? demoDB() : githubDB(cfg);
  db.onQueued = () => setTimeout(sync, 0);
  refresh().then(sync);
}
// The phone connects with the code made on the computer. The computer only needs the GitHub key.
function setupScreen(){
  const phone = !!android;
  app.innerHTML = `<div class="auth"><div class="card hero"><div class="logo">${APP_LOGO}</div><h1>Karobar Manager</h1><p class="mute">Sales, stock and credit in one place</p><form id="f">
  ${phone ? '<label>Code from computer software<textarea name="code" rows="4" autocapitalize="off" spellcheck="false" required></textarea></label>'
    : '<label>GitHub key<input name="token" type="password" autocomplete="off" required></label>'}
  <button class="btn block">Connect</button></form></div>
  ${phone ? '' : '<button class="btn alt block" id="demo">Try demo</button>'}</div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target, btn = f.querySelector('button');
    btn.disabled = true;
    try {
      let repo, token;
      if (phone){
        try { [repo, token] = JSON.parse(atob(f.code.value.trim())); } catch(x){ throw new Error('This code is not correct. Copy it again from the computer.'); }
        if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) throw new Error('This code is not correct. Copy it again from the computer.');
      } else {
        token = f.token.value.trim();
        repo = await findRepo(token);
      }
      await githubDB({repo, token}).connect();
      store.set('kb_config', {repo, token}); start();
    } catch(x){ toast(x.network ? 'Internet is needed to connect the first time.' : x.message); btn.disabled = false; }
  };
  if (!phone) $('#demo').onclick = () => { store.set('kb_config', {demo:true}); start(); };
}
function disconnect(){ store.del('kb_config'); D = null; db = null; close(); setupScreen(); }
let shown = '';
function status(){
  const el = $('#status');
  if (!el || !db || db.demo) return;
  const n = db.pending(), wait = n ? `${n} ${n === 1 ? 'entry' : 'entries'} waiting to upload` : '';
  const text = db.error ? `Upload problem: ${db.error} ${wait}` : db.offline ? `Offline. ${wait || 'Showing data saved on this device.'}` : wait || 'All entries are saved online';
  el.textContent = text;
  el.className = 'pill ' + (db.error || db.offline || n ? 'warnpill' : 'okpill');
}
// Upload waiting entries and fetch changes from the other device.
async function sync(){
  const current = db;
  if (!current || !current.sync) return;
  status();
  const changed = await current.sync();
  if (current !== db) return;
  // Do not redraw while the user is typing in the page.
  if (changed && D && !/^(INPUT|SELECT|TEXTAREA)$/.test(document.activeElement.tagName)) await refresh(); else status();
}

async function refresh(){
  if (!D) app.innerHTML = '<div class="auth">Loading…</div>';
  try { prepare(await db.load()); render(); }
  catch(x){
    if (!D){
      app.innerHTML = `<div class="auth"><div class="card"><p>${esc(x.message)}</p><button class="btn" id="again">Try again</button> <button class="btn alt" id="chg">Change database</button></div></div>`;
      $('#again').onclick = refresh; $('#chg').onclick = disconnect;
    }
    toast(x.message);
  }
  status();
}

/* ---------- versions and updates ---------- */
let latest = store.get('kb_version');   // {version, apk}
const newer = (a, b) => String(a).localeCompare(String(b), undefined, {numeric:true}) > 0;
const DOWNLOAD = 'https://github.com/Izhar-9715184/karobar-manager/releases/latest/download/';
const APK_URL = DOWNLOAD + 'KarobarManager.apk';
const ONLINE_VERSION = 'https://izhar-9715184.github.io/karobar-manager/version.json';
const fetchJson = async url => (await fetch(url, {cache:'no-store'})).json();
const installed = () => android && android.version ? android.version() : latest ? latest.version : '-';
const apkOutdated = () => !!(android && latest && newer(latest.apk, android.version ? android.version() : '1.1'));
let localVersion = '';
async function checkVersion(){
  try { localVersion = (await fetchJson('version.json')).version; } catch(e){}
  try {
    const v = await fetchJson(android ? ONLINE_VERSION : 'version.json');
    const changed = JSON.stringify(v) !== JSON.stringify(latest);
    latest = v; store.set('kb_version', v);
    if (changed && D && !modal.innerHTML) render(), status();
  } catch(e){}   // offline: keep what we knew
}
let update = {text:'', action:null};   // what the Settings page shows about updates
function setUpdate(text, action = null){
  update = {text, action};
  const box = $('#update');
  if (!box) return;
  box.innerHTML = `<p>${esc(text)}</p>${action ? `<button class="btn" id="updgo">${esc(action.label)}</button>` : ''}`;
  if (action) $('#updgo').onclick = action.run;
}
// Compare with the newest release on GitHub and offer the download.
async function checkDownload(current, key, url){
  const v = await fetchJson(ONLINE_VERSION);
  if (newer(v[key], current)) setUpdate(`Version ${v[key]} is available.`, {label:'Download update', run:() => window.open(url, '_blank')});
  else setUpdate(`You have the latest version (${current}).`);
}
if (window.desktop && window.desktop.onUpdate) window.desktop.onUpdate(u => {
  if (u.state === 'downloading') setUpdate(`Downloading update… ${u.percent || 0}%`);
  else if (u.state === 'ready') setUpdate(`Version ${u.version} is ready.`, {label:'Restart and install', run:() => window.desktop.installUpdate()});
  else if (u.state === 'none') setUpdate('You have the latest version.');
  else if (u.state === 'error') setUpdate('Could not check for updates. Check your internet and try again.');
});
async function checkForUpdate(){
  setUpdate('Checking…');
  try {
    if (android) await checkDownload(android.version ? android.version() : '1.1', 'apk', APK_URL);
    else if (window.desktop && window.desktop.checkUpdate){
      const mode = await window.desktop.checkUpdate();   // the installed program reports back through onUpdate
      if (mode === 'portable') await checkDownload(localVersion, 'version', DOWNLOAD + 'KarobarManagerPortable.exe');
      else if (mode !== 'installed') setUpdate('Updates are checked in the installed program.');
    } else setUpdate('The web version updates by itself.');
  } catch(e){ setUpdate('Could not check for updates. Check your internet and try again.'); }
}

/* ---------- calculations ---------- */
function prepare(d){
  d.settings = d.settings[0];
  const byId = a => Object.fromEntries(a.map(x => [x.id, x]));
  d.P = byId(d.products); d.C = byId(d.parties);
  d.products.forEach(p => p.stock = num(p.opening_stock));
  d.parties.forEach(p => p.balance = num(p.opening_balance));
  const docs = byId(d.docs); d.docs.forEach(x => x.items = []);
  d.doc_items.forEach(i => docs[i.doc_id] && docs[i.doc_id].items.push(i));
  for (const x of d.docs){
    if (x.void) continue;
    for (const i of x.items) if (d.P[i.product_id]) d.P[i.product_id].stock += (x.kind === 'sale' ? -1 : 1) * num(i.qty);
    if (x.party_id && d.C[x.party_id]) d.C[x.party_id].balance += num(x.total) - num(x.paid);
  }
  // Only customer payments are used now.
  d.payments = d.payments.filter(p => d.C[p.party_id] && d.C[p.party_id].type === 'customer');
  for (const p of d.payments) if (!p.void) d.C[p.party_id].balance += p.direction === 'in' ? -num(p.amount) : num(p.amount);
  const newest = (a,b) => b.date.localeCompare(a.date) || String(b.created_at||'').localeCompare(String(a.created_at||''));
  d.docs.sort(newest); d.payments.sort(newest);
  d.products.sort((a,b) => a.name.localeCompare(b.name)); d.parties.sort((a,b) => a.name.localeCompare(b.name));
  d.customers = d.parties.filter(p => p.type === 'customer');
  D = d;
}
function totals(from, to){
  const inR = x => !x.void && x.date >= from && x.date <= to;
  const sales = D.docs.filter(x => x.kind === 'sale' && inR(x));
  const sum = (a, f) => r2(a.reduce((s,x) => s + num(f(x)), 0));
  const sold = sum(sales, x => x.total);
  const collected = r2(sum(sales, x => x.paid) + sum(D.payments.filter(inR), p => p.direction === 'in' ? p.amount : -p.amount));
  const credit = sum(sales, x => x.total - x.paid);
  const profit = r2(sum(sales, x => x.items.reduce((s,i) => s + num(i.qty)*(num(i.price)-num(i.cost)), 0)) - sum(sales, x => x.discount));
  return {sales, sold, collected, credit, profit};
}
const debtors = () => D.customers.filter(p => p.balance > 0.001).sort((a,b) => b.balance - a.balance);
const receivable = () => r2(debtors().reduce((s,p) => s+p.balance, 0));

/* ---------- shared pieces ---------- */
const stat = (label, value, tone='', sub='') => `<div class="stat ${tone}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;
function table(heads, rows, empty='Nothing here yet.'){
  if (!rows.length) return `<p class="empty">${empty}</p>`;
  return `<div class="tablewrap"><table><thead><tr>${heads.map(h => h.startsWith('>') ? `<th class="n">${h.slice(1)}</th>` : `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
const td = v => `<td>${v}</td>`, tdn = v => `<td class="n">${v}</td>`;
const nameOf = id => id && D.C[id] ? D.C[id].name : 'Walk-in';
const who = (name, sub='') => `<div class="who"><i>${esc([...String(name).trim()][0] || '?').toUpperCase()}</i><div>${esc(name)}${sub ? `<div class="mute">${esc(sub)}</div>` : ''}</div></div>`;
const options = (list, sel) => list.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
const field = (label, name, value='', type='text', extra='') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'step="any"' : ''} ${extra}></label>`;
const area = (label, name, value='') => `<label>${label}<textarea name="${name}" rows="3">${esc(value)}</textarea></label>`;
const billNo = x => x.number === 'new' ? 'Pending' : String(x.number).padStart(4, '0');
const niceDate = d => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', {day:'2-digit', month:'short', year:'numeric'});

// A pop-up form. onSave may throw; the form then stays open so nothing is lost.
function form(title, body, onSave){
  const box = openBox(`<h2>${title}</h2><form>${body}<div class="row end"><button type="button" class="btn alt" data-x>Cancel</button><button class="btn">Save</button></div></form>`);
  $('[data-x]', box).onclick = close;
  $('form', box).onsubmit = async e => {
    e.preventDefault(); const btn = $('button.btn:not([type=button])', e.target); btn.disabled = true;
    try { await onSave(Object.fromEntries(new FormData(e.target))); close(); toast('Saved'); await refresh(); }
    catch(x){ toast(x.message); btn.disabled = false; }
  };
  return box;
}
async function voidIt(t, id, what){
  if (!confirm(`Cancel this ${what}? It stays in the list, crossed out, and is not counted.`)) return;
  try { await db.update(t, id, {void:true}); close(); await refresh(); } catch(x){ toast(x.message); }
}

/* ---------- pages ---------- */
const PAGES = {dashboard:'Home', sales:'Sales', customers:'Customers', products:'Stock', credit:'Credit', settings:'Settings'};
function go(p){ page = p; query = ''; render(); window.scrollTo(0,0); status(); sync(); }
function render(){
  const s = D.settings;
  app.innerHTML = `<div class="shell"><nav><div class="brand">${s.logo ? `<img src="${esc(s.logo)}" alt="">` : APP_LOGO}<b>${esc(s.business_name)}</b></div>
  ${Object.keys(PAGES).map(k => `<button data-p="${k}" class="${k===page?'on':''}">${icon(k)}<em>${PAGES[k]}</em></button>`).join('')}</nav>
  <main>${db.demo ? '<div class="note">DEMO MODE: data stays on this device only and is not shared.</div>' : '<p id="status" role="status"></p>'}${apkOutdated() ? `<div class="note">A new Android app (version ${esc(latest.apk)}) is available. <a href="${APK_URL}">Download update</a></div>` : ''}<div id="view"></div></main></div>`;
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => go(b.dataset.p));
  VIEWS[page]($('#view'));
}
function head(title, sub, ...buttons){
  return `<div class="head"><div><h1>${title}</h1><p class="mute">${sub}</p></div><div class="row noprint">${buttons.join('')}<button class="btn alt" data-do="reload">Refresh</button></div></div>`;
}
const button = (act, label, cls='') => `<button type="button" class="btn ${cls}" data-do="${act}">${label}</button>`;
function actions(el, map){
  map.reload = async () => { await sync(); await refresh(); };
  el.querySelectorAll('[data-do]').forEach(b => b.onclick = () => map[b.dataset.do]());
}
function clicks(el, fn){ el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => fn(r.dataset.id)); }
function rowButtons(el, map){
  el.querySelectorAll('[data-row]').forEach(b => b.onclick = e => { e.stopPropagation(); map[b.dataset.row](b.closest('tr').dataset.id); });
}
// Search box that redraws only the list, so the keyboard stays open.
function searchable(el, html, draw){
  el.innerHTML = html + `<div class="card"><input class="search noprint" placeholder="Search…" value="${esc(query)}"><div id="list"></div></div>`;
  const run = () => draw($('#list', el), query.toLowerCase());
  $('.search', el).oninput = e => { query = e.target.value; run(); };
  run();
}
function weekChart(){
  const days = [...Array(7)].map((_, i) => { const d = new Date(today() + 'T12:00:00'); d.setDate(d.getDate() - 6 + i); return d.toISOString().slice(0,10); });
  const values = days.map(d => totals(d, d).sold), max = Math.max(...values, 1);
  const pts = values.map((v,i) => [50 + i*100, 92 - v/max*76]);
  const line = pts.map(([x,y],i) => i ? `C${pts[i-1][0]+50} ${pts[i-1][1]} ${x-50} ${y} ${x} ${y}` : `M${x} ${y}`).join('');
  return `<div class="chart"><svg viewBox="0 0 700 100" preserveAspectRatio="none" aria-hidden="true"><path class="fill" d="${line}L650 100H50Z"/><path class="line" d="${line}" vector-effect="non-scaling-stroke"/></svg>
  <div class="days">${days.map((d,i) => `<div title="${niceDate(d)}: ${money(values[i])}"><small>${values[i] ? Math.round(values[i]).toLocaleString('en-PK') : ''}</small><em>${new Date(d+'T12:00:00').toLocaleDateString('en-GB',{weekday:'short'})}</em></div>`).join('')}</div></div>`;
}

const VIEWS = {
  dashboard(el){
    const from = period === 'today' ? today() : period === 'month' ? today().slice(0,8)+'01' : '0000';
    const t = totals(from, '9999');
    const low = D.products.filter(p => p.active && p.stock <= num(p.low_stock));
    el.innerHTML = head('Home', niceDate(today()), button('sale','+ New sale'), button('receive','+ Receive payment','alt')) +
    `<div class="tabs noprint">${[['today','Today'],['month','This month'],['all','All time']].map(([k,l]) => button(k,l,k===period?'on':'')).join('')}</div>
    <div class="hero-total"><span>Total sale ${{today:'today', month:'this month', all:'all time'}[period]}</span><b>${money(t.sold)}</b></div>
    <div class="stats">${stat('Sold', money(t.sold), 'green', `${t.sales.length} bill${t.sales.length === 1 ? '' : 's'}`)}${stat('Payment received', money(t.collected), 'blue')}
    ${stat('Credit given', money(t.credit), 'amber')}${stat('Profit', money(t.profit), t.profit < 0 ? 'red' : 'violet')}</div>
    <div class="stats two-up">${stat('Total credit customers owe you', money(receivable()), 'red', `${debtors().length} customer${debtors().length === 1 ? '' : 's'}`)}
    ${stat('Stock value (at cost)', money(D.products.reduce((s,p) => s + Math.max(0,p.stock)*num(p.cost_price), 0)), 'blue', `${D.products.filter(p => p.active).length} products`)}</div>
    <div class="cols"><div class="card"><h2>Sales in the last 7 days</h2>${weekChart()}</div>
    <div class="card"><h2>Who owes the most</h2>${table(['Customer','>Balance'], debtors().slice(0,5).map(p => `<tr class="click" data-id="${p.id}">${td(who(p.name, p.phone))}${tdn(money(p.balance))}</tr>`), 'No one owes you anything.')}</div></div>
    ${low.length ? `<div class="card"><h2>Low stock</h2>${table(['Product','>In stock'], low.map(p => `<tr>${td(esc(p.name))}${tdn(`<span class="badge bad">${r2(p.stock)} ${esc(p.unit)}</span>`)}</tr>`))}</div>` : ''}`;
    actions(el, {sale: saleForm, receive: () => payForm(),
      today: () => { period='today'; render(); status(); }, month: () => { period='month'; render(); status(); }, all: () => { period='all'; render(); status(); }});
    clicks(el, ledger);
  },
  sales(el){
    searchable(el, head('Sales', 'All bills', button('add','+ New sale')), (list, q) => {
      list.innerHTML = table(['Bill','Customer','>Total','>Unpaid'], D.docs.filter(x => x.kind === 'sale' && `${x.number} ${nameOf(x.party_id)} ${x.date}`.toLowerCase().includes(q)).slice(0,300)
        .map(x => `<tr class="click ${x.void?'void':''}" data-id="${x.id}">${td(`<b>#${billNo(x)}</b><div class="mute">${niceDate(x.date)}</div>`)}${td(esc(nameOf(x.party_id)))}${tdn(money(x.total))}${tdn(x.total - x.paid > 0 ? `<span class="badge bad">${money(x.total-x.paid)}</span>` : '<span class="badge ok">Paid</span>')}</tr>`), 'No sales yet.');
      clicks(list, id => bill(D.docs.find(x => x.id === id)));
    });
    actions(el, {add: saleForm});
  },
  customers(el){
    searchable(el, head('Customers', `${D.customers.length} saved`, button('add','+ Add customer')), (list, q) => {
      list.innerHTML = table(['Customer','>Balance'], D.customers.filter(p => `${p.name} ${p.phone}`.toLowerCase().includes(q))
        .map(p => `<tr class="click" data-id="${p.id}">${td(who(p.name, p.phone))}${tdn(p.balance > 0 ? `<span class="badge bad">${money(p.balance)}</span>` : p.balance < 0 ? `<span class="badge ok">Advance ${money(-p.balance)}</span>` : money(0))}</tr>`), 'No customers yet.');
      clicks(list, ledger);
    });
    actions(el, {add: () => customerForm()});
  },
  products(el){
    searchable(el, head('Stock', 'Your products', button('add','+ Add product')), (list, q) => {
      list.innerHTML = table(['Product','>In stock','>Price',''], D.products.filter(p => p.name.toLowerCase().includes(q)).map(p => `<tr class="click" data-id="${p.id}">
        ${td(esc(p.name) + (p.active?'':' <span class="mute">(hidden)</span>'))}${tdn(`<span class="badge ${p.stock<=num(p.low_stock)?'bad':'ok'}">${r2(p.stock)} ${esc(p.unit)}</span>`)}${tdn(money(p.sale_price))}${tdn('<button class="btn small alt" data-row="stock">+ Stock</button>')}</tr>`), 'Add your first product: surf, soap, or anything you sell.');
      clicks(list, id => productForm(D.P[id]));
      rowButtons(list, {stock: id => stockForm(D.P[id])});
    });
    actions(el, {add: () => productForm()});
  },
  credit(el){
    searchable(el, head('Credit', 'Money customers still owe you', button('receive','+ Receive payment')) +
      `<div class="stats two-up">${stat('Total outstanding', money(receivable()), 'red')}${stat('Customers with credit', debtors().length, 'amber')}</div>`, (list, q) => {
      list.innerHTML = table(['Customer','>Owes',''], debtors().filter(p => `${p.name} ${p.phone}`.toLowerCase().includes(q))
        .map(p => `<tr class="click" data-id="${p.id}">${td(who(p.name, p.phone))}${tdn(`<b class="bad">${money(p.balance)}</b>`)}${tdn('<button class="btn small" data-row="pay">Receive</button> <button class="btn small alt" data-row="remind">Remind</button>')}</tr>`), 'No credit outstanding.');
      clicks(list, ledger);
      rowButtons(list, {pay: id => payForm(id), remind: id => remind(D.C[id])});
    });
    actions(el, {receive: () => payForm()});
  },
  settings(el){
    const s = D.settings, cfg = store.get('kb_config');
    const line = (label, v) => `<div><dt>${label}</dt><dd>${v ? esc(v) : '<span class="mute">Not set</span>'}</dd></div>`;
    el.innerHTML = head('Settings', 'Company details, updates and devices') +
    `<div class="card"><h2>Company details (printed on the bill)</h2>${s.logo ? `<img class="logoview" src="${esc(s.logo)}" alt="Logo">` : ''}<dl>
    ${line('Company name', s.business_name)}${line('Business line', s.tagline)}${line('Mobile', s.phone)}${line('Second mobile', s.phone2)}${line('Email', s.email)}
    ${line('Address', s.address)}${line('NTN / Registration', s.ntn)}${line('Payment account', s.bank)}${line('Bill terms', s.terms)}${line('Currency', s.currency)}</dl>${button('biz','Edit company details')}</div>
    <div class="card"><h2>App update</h2><p class="mute">Installed version ${esc(android ? installed() : localVersion || installed())}</p><div id="update"></div>${button('check','Check for update','alt')}</div>
    ${!db.demo ? `<div class="card"><h2>Connect your phone</h2><p class="mute">The code contains your secret key. Send it only to yourself and delete the message after use.</p>${button('share','Copy code for phone','alt')}</div>` : ''}
    <div class="card"><h2>This device</h2><div class="row">${button('backup','Save backup','alt')}${db.demo ? button('change','Leave demo / connect database') : button('change','Disconnect this device','del')}</div></div>`;
    setUpdate(update.text, update.action);
    actions(el, {
      biz: companyForm,
      check: checkForUpdate,
      share: () => shareText('Karobar code', setupCode(cfg)),
      backup: () => exportFile(`backup-${today()}.json`, JSON.stringify(Object.fromEntries(['products','parties','docs','payments'].map(k => [k, D[k]]).concat([['settings', D.settings]])), null, 1)),
      change: () => { if (db.demo || confirm(db.pending() ? `${db.pending()} entries are NOT uploaded yet. They stay only on this device until you connect to the same repository again. Disconnect?` : 'Disconnect this device?')) disconnect(); }
    });
  }
};

/* ---------- forms ---------- */
// Shrinks a picked picture so it can be stored with the company details.
function readLogo(file){
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { const k = Math.min(1, 240 / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width*k); c.height = Math.round(img.height*k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); ok(c.toDataURL('image/png')); };
    img.onerror = () => no(new Error('This file is not a picture.'));
    img.src = url;
  });
}
// A QR picture is kept small: it travels with the other settings to the phone.
function readQR(file){
  return new Promise((ok, bad) => {
    const img = new Image(), url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, 480 / Math.max(img.width, img.height)), c = document.createElement('canvas');
      c.width = Math.round(img.width*k); c.height = Math.round(img.height*k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0,0,c.width,c.height); g.drawImage(img,0,0,c.width,c.height);
      const png = c.toDataURL('image/png');
      URL.revokeObjectURL(url); ok(png.length < 150000 ? png : c.toDataURL('image/jpeg', 0.9));
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('This picture could not be opened.')); };
    img.src = url;
  });
}
function companyForm(){
  const s = D.settings;
  let logo = s.logo || '', qr = s.qr || '';
  const box = form('Company details', field('Company name','business_name',s.business_name,'text','required') + field('Business line (e.g. Wholesale detergent dealer)','tagline',s.tagline) +
    `<div class="two">${field('Mobile no.','phone',s.phone,'tel')}${field('Second mobile no.','phone2',s.phone2,'tel')}${field('Email','email',s.email,'email')}${field('NTN / Registration no.','ntn',s.ntn)}</div>` +
    field('Address','address',s.address) + `<h3>Payment details on the bill</h3><div class="two">${field('Bank name (or Easypaisa, JazzCash)','bank_name',s.bank_name)}${field('Account title','account_title',s.account_title)}${field('Account number','account_no',s.account_no)}<label>QR code picture<input type="file" id="qrfile" accept="image/*"></label></div>
    <p class="mute">Crop the picture to the QR code only, so it scans easily.</p>
    <p><img class="logoview" id="qrview" alt="" ${qr ? `src="${esc(qr)}"` : 'hidden'}> <button type="button" class="btn small del" id="noqr">Remove QR code</button></p>` + area('Other payment note (optional)','bank',s.bank) + area('Terms printed at the bottom of the bill','terms',s.terms) +
    `<div class="two">${field('Currency sign','currency',s.currency,'text','required')}<label>Logo (picture)<input type="file" id="logofile" accept="image/*"></label></div>
    <p><img class="logoview" id="logoview" alt="" ${logo ? `src="${esc(logo)}"` : 'hidden'}> <button type="button" class="btn small del" id="nologo">Remove logo</button></p>`,
  v => db.update('settings', 1, Object.assign(v, {logo, qr})));
  $('#qrfile', box).onchange = async e => { try { if (e.target.files[0]){ qr = await readQR(e.target.files[0]); const i = $('#qrview', box); i.src = qr; i.hidden = false; } } catch(x){ toast(x.message); } };
  $('#noqr', box).onclick = () => { qr = ''; $('#qrview', box).hidden = true; };
  $('#logofile', box).onchange = async e => { try { if (e.target.files[0]){ logo = await readLogo(e.target.files[0]); const i = $('#logoview', box); i.src = logo; i.hidden = false; } } catch(x){ toast(x.message); } };
  $('#nologo', box).onclick = () => { logo = ''; $('#logoview', box).hidden = true; };
}
function productForm(p){
  const id = p ? p.id : uid(), old = !!p; p = p || {unit:'pcs', active:true};
  form(old ? 'Edit product' : 'Add product', field('Name','name',p.name,'text','required') + `<div class="two">
    ${field('Unit (kg, bag, carton, pcs…)','unit',p.unit,'text','required')}${field(old ? 'Stock in hand (correct it here)' : 'Stock in hand','stock',old ? r2(p.stock) : 0,'number','required')}
    ${field('Sale price','sale_price',p.sale_price??'','number','required min="0"')}${field('Cost price (what you pay)','cost_price',p.cost_price??'','number','required min="0"')}
    ${field('Warn when stock is at or below','low_stock',p.low_stock??0,'number','required')}
    <label>Status<select name="active"><option value="1">Active</option><option value="0" ${p.active?'':'selected'}>Hidden</option></select></label></div>`,
  v => {
    const row = {name:v.name.trim(), unit:v.unit.trim(), sale_price:num(v.sale_price), cost_price:num(v.cost_price), low_stock:num(v.low_stock), active:v.active === '1'};
    if (!old) return db.insert('products', Object.assign({id, opening_stock:num(v.stock)}, row));
    if (num(v.stock) !== r2(p.stock)) row.opening_stock = r2(num(p.opening_stock) + num(v.stock) - p.stock);
    return db.update('products', id, row);
  });
}
function stockForm(p){
  const id = uid();
  form(`Add stock: ${esc(p.name)}`, `<p class="mute">Now in stock: ${r2(p.stock)} ${esc(p.unit)}</p><div class="two">
    ${field(`Quantity received (${esc(p.unit)})`,'qty','','number','required min="0.001"')}${field('Cost price each','price',p.cost_price,'number','required min="0"')}
    ${field('Date','date',today(),'date','required')}${field('Note','note')}</div>`,
  v => { const qty = num(v.qty), price = num(v.price); return db.saveDoc({id, kind:'purchase', party_id:null, date:v.date, discount:0, paid:Math.round(qty*price*100)/100, note:v.note, items:[{product_id:p.id, qty, price}]}); });
}
function customerForm(p){
  const id = p ? p.id : uid(), old = !!p; p = p || {};
  form(old ? 'Edit customer' : 'Add customer', field('Name','name',p.name,'text','required') + field('Mobile no.','phone',p.phone,'tel') + field('Address','address',p.address) +
    field('Old credit they already owe you','opening_balance',p.opening_balance??0,'number','required'),
  v => {
    const row = {name:v.name.trim(), phone:v.phone.trim(), address:v.address.trim(), opening_balance:num(v.opening_balance)};
    return old ? db.update('parties', id, row) : db.insert('parties', Object.assign({id, type:'customer'}, row));
  });
}
function payForm(customerId){
  const id = uid();
  if (!D.customers.length) return toast('Add a customer first.');
  const box = form('Receive payment',
    `<label>Customer<select name="party_id" required><option value="">Select…</option>${options(D.customers, customerId)}</select></label><p id="bal" class="bad"></p>
    <div class="two">${field('Amount','amount','','number','required min="0.01"')}${field('Date','date',today(),'date','required')}
    <label>Method<select name="method"><option>Cash</option><option>Bank</option><option>Easypaisa</option><option>JazzCash</option><option>Cheque</option></select></label>${field('Note','note')}</div>`,
  v => db.insert('payments', {id, party_id:v.party_id, amount:num(v.amount), date:v.date, method:v.method, note:v.note, direction:'in'}));
  const sel = $('[name=party_id]', box), show = () => $('#bal', box).textContent = sel.value ? 'Current balance: ' + money(D.C[sel.value].balance) : '';
  sel.onchange = show; show();
}
function saleForm(){
  const id = uid(), newId = uid();
  const products = D.products.filter(p => p.active);
  if (!products.length) return toast('Add a product in Stock first.');
  const box = form('New sale',
    `<div class="two"><label>Customer<select name="party_id"><option value="">Walk-in (cash, no credit)</option>${options(D.customers)}</select></label>
    ${field('Date','date',today(),'date','required')}</div>
    <p><button type="button" class="btn small alt" id="newp">+ New customer</button></p>
    <div id="newbox" class="two" hidden>${field('New customer name','new_name')}${field('Mobile no.','new_phone','','tel')}</div>
    <div class="mute">Product · quantity · price</div><div id="items"></div><p><button type="button" class="btn small alt" id="more">+ Add item</button></p>
    <div class="two">${field('Discount','discount',0,'number','min="0"')}${field('Amount received now','paid','','number','min="0" placeholder="Empty = full amount"')}</div>
    ${field('Note','note')}<div class="total" id="sum"></div>`,
  async v => {
    const items = [...box.querySelectorAll('.item')].map(r => ({product_id:$('select',r).value, qty:num($('.q',r).value), price:num($('.pr',r).value)})).filter(i => i.product_id);
    if (!items.length || items.some(i => i.qty <= 0)) throw new Error('Choose a product and a quantity.');
    const total = r2(items.reduce((s,i) => s + r2(i.qty*i.price), 0) - num(v.discount));
    let party = v.party_id;
    if (!$('#newbox', box).hidden && v.new_name.trim()){
      party = newId;
      await db.insert('parties', {id:newId, type:'customer', name:v.new_name.trim(), phone:v.new_phone.trim(), address:'', opening_balance:0});
    }
    const paid = v.paid === '' ? total : num(v.paid);
    const want = {}; items.forEach(i => want[i.product_id] = (want[i.product_id]||0) + i.qty);
    const short = Object.keys(want).filter(k => want[k] > D.P[k].stock).map(k => D.P[k].name);
    if (short.length && !confirm('Not enough stock recorded for: ' + short.join(', ') + '. Save anyway?')) throw new Error('Not saved.');
    await db.saveDoc({id, kind:'sale', party_id:party || null, date:v.date, discount:num(v.discount), paid, note:v.note, items});
  });
  const sum = () => {
    const t = [...box.querySelectorAll('.item')].reduce((s,r) => s + r2(num($('.q',r).value)*num($('.pr',r).value)), 0) - num($('[name=discount]',box).value);
    const paid = $('[name=paid]',box).value;
    $('#sum',box).textContent = `Total: ${money(t)}` + (paid !== '' && t > num(paid) ? ` · On credit: ${money(t-num(paid))}` : '');
  };
  const addItem = () => {
    const row = document.createElement('div'); row.className = 'item';
    row.innerHTML = `<select aria-label="Product"><option value="">Product…</option>${options(products)}</select><input class="q" type="number" step="any" min="0" placeholder="Qty"><input class="pr" type="number" step="any" min="0" placeholder="Price"><button type="button" class="btn del" aria-label="Remove">×</button>`;
    $('select',row).onchange = e => { const p = D.P[e.target.value]; if (p){ $('.pr',row).value = p.sale_price; if (!$('.q',row).value) $('.q',row).value = 1; } sum(); };
    $('button',row).onclick = () => { row.remove(); sum(); };
    row.oninput = sum; $('#items',box).appendChild(row);
  };
  $('#more',box).onclick = addItem;
  $('#newp',box).onclick = () => { const n = $('#newbox',box); n.hidden = !n.hidden; $('[name=party_id]',box).disabled = !n.hidden; };
  $('[name=discount]',box).oninput = sum; $('[name=paid]',box).oninput = sum;
  addItem(); sum();
}

/* ---------- A4 bill pad, statement, sharing ---------- */
function words(n){
  const one = ['','One','Two','Three','Four','Five','Six','Seven','Eight','Nine','Ten','Eleven','Twelve','Thirteen','Fourteen','Fifteen','Sixteen','Seventeen','Eighteen','Nineteen'];
  const ten = ['','','Twenty','Thirty','Forty','Fifty','Sixty','Seventy','Eighty','Ninety'];
  const say = n => n < 20 ? one[n] : n < 100 ? [ten[n/10|0], one[n%10]].filter(Boolean).join(' ')
    : n < 1000 ? [one[n/100|0], 'Hundred', say(n%100)].filter(Boolean).join(' ')
    : n < 100000 ? [say(n/1000|0), 'Thousand', say(n%1000)].filter(Boolean).join(' ')
    : n < 10000000 ? [say(n/100000|0), 'Lakh', say(n%100000)].filter(Boolean).join(' ')
    : [say(Math.floor(n/10000000)), 'Crore', say(n%10000000)].filter(Boolean).join(' ');
  return (say(Math.floor(Math.abs(n))) || 'Zero');
}
// The wave bill pad: coloured heading with a wave under it, and another wave at the foot.
const wave = (cls, box, d, id = cls, from = '#0e7490', to = '#4338ca') => `<svg class="wave ${cls}" viewBox="${box}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}"><stop offset="0" stop-color="${from}"/><stop offset="1" stop-color="${to}"/></linearGradient></defs><path fill="url(#${id})" d="${d}"/></svg>`;
const WAVE_TOP = 'M0 0H420V12C330 -6 240 42 140 28S30 24 0 40Z', WAVE_FOOT = 'M0 36C90 -2 180 48 270 30S380 8 420 0V50H0Z';
function letterhead(title, meta){
  const s = D.settings;
  return `<header>${s.logo ? `<img src="${esc(s.logo)}" alt="">` : ''}<div class="co"><h3>${esc(s.business_name)}</h3>${s.tagline ? `<p class="tag">${esc(s.tagline)}</p>` : ''}
  <p>${[s.address, [s.phone, s.phone2].filter(Boolean).join(' · '), s.email, s.ntn ? 'NTN/Reg: ' + s.ntn : ''].filter(Boolean).map(esc).join('<br>')}</p></div>
  <div class="meta"><h4>${title}</h4>${meta}</div></header>`;
}
const sheetPage = (title, meta, content) => `${letterhead(title, meta)}${wave('wavetop', '0 0 420 40', WAVE_TOP)}
  <div class="pad">${content}${footer()}</div>${wave('wavefoot', '0 0 420 50', WAVE_FOOT)}`;
function payBox(title){
  const s = D.settings;
  const rows = [['Bank', s.bank_name], ['Account title', s.account_title], ['Account no', s.account_no]].filter(r => r[1]);
  if (!rows.length && !s.bank && !s.qr) return '';
  return `<div class="pay"><div class="payinfo"><small>${title}</small>${rows.map(([a,b]) => `<p>${a}: <b>${esc(b)}</b></p>`).join('')}${s.bank ? `<p class="paynote">${esc(s.bank)}</p>` : ''}</div>
  ${s.qr ? `<div class="qr"><img src="${esc(s.qr)}" alt="Payment QR code"><span>Scan to pay</span></div>` : ''}</div>`;
}
const footer = () => { const s = D.settings; return `<footer>${payBox('PAYMENT DETAILS')}${s.terms ? `<div class="box2"><b>Terms</b><p>${esc(s.terms)}</p></div>` : ''}
  <div class="signs"><span>Customer signature</span><span>Authorised signature</span></div><p class="thanks">Thank you for your business</p></footer>`; };
const party = p => p ? `<b>${esc(p.name)}</b><br>${[p.phone, p.address].filter(Boolean).map(esc).join('<br>')}` : '<b>Walk-in customer</b>';
// Shows a sheet with its buttons. The sheet alone is what gets printed.
function paper(html, fileName, extra, map){
  const box = openBox(`<div class="row noprint tools">${button('print', android ? 'Print / Save PDF' : 'Print (A4)')}${window.desktop && window.desktop.savePDF ? button('pdf','Save PDF','alt') : ''}${extra}${button('x','Close','alt')}</div><article class="sheet">${html}</article>`);
  box.classList.add('wide');
  actions(box, Object.assign({print: doPrint, x: close, pdf: async () => { try { if (await window.desktop.savePDF(fileName + '.pdf')) toast('PDF saved'); } catch(e){ toast('Could not save the PDF.'); } }}, map));
  return box;
}
function bill(x){
  const s = D.settings, c = x.party_id && D.C[x.party_id];
  const subtotal = r2(x.items.reduce((a,i) => a + r2(i.qty*i.price), 0)), due = r2(x.total - x.paid);
  const sum = (label, v, cls='') => `<tr class="${cls}"><td>${label}</td><td class="n">${money(v)}</td></tr>`;
  paper(sheetPage('INVOICE', `<p>Bill no: <b>${billNo(x)}</b><br>Date: <b>${niceDate(x.date)}</b></p>${x.void ? '<p class="stamp">CANCELLED</p>' : ''}`,
    `<div class="to"><small>BILL TO</small><p>${party(c)}</p></div>
    <table class="items"><thead><tr><th>#</th><th>Description</th><th class="n">Qty</th><th class="n">Rate</th><th class="n">Amount</th></tr></thead><tbody>
    ${x.items.map((i,n) => `<tr><td>${n+1}</td><td>${esc(i.name)}</td><td class="n">${num(i.qty)} ${esc(D.P[i.product_id] ? D.P[i.product_id].unit : '')}</td><td class="n">${r2(i.price).toLocaleString('en-PK')}</td><td class="n">${r2(i.qty*i.price).toLocaleString('en-PK')}</td></tr>`).join('')}</tbody></table>
    <div class="sumrow"><div class="words"><small>AMOUNT IN WORDS</small><p>${esc(s.currency)} ${words(Math.round(x.total))} only</p>${x.note ? `<small>NOTE</small><p>${esc(x.note)}</p>` : ''}</div>
    <table class="sums">${num(x.discount) ? sum('Subtotal', subtotal) + sum('Discount', x.discount) : ''}${sum('Received', x.paid)}${sum('Balance on this bill', due)}${c ? sum(c.balance < 0 ? 'Advance on account' : 'Total account balance', Math.abs(c.balance), 'acct') : ''}${sum('Total', x.total, 'grand')}</table></div>`),
    'Bill-' + billNo(x), `${button('wa','Send on WhatsApp','alt')}${!x.void ? button('void','Cancel bill','del') : ''}`,
    {void: () => voidIt('docs', x.id, 'bill'),
     wa: () => sendPicture('Bill-' + billNo(x) + '.png', `${s.business_name} - Bill ${billNo(x)}`, c && c.phone)});
}
// The reminder has its own pad: what is owed, and every entry since the account was last clear.
function remind(p){
  const entries = [
    ...D.docs.filter(x => x.party_id === p.id && !x.void).map(x => ({date:x.date, at:x.created_at, add:num(x.total), less:num(x.paid),
      what:`<b>Bill #${billNo(x)}</b>` + (x.items || []).map(i => `<div class="it">${esc(i.name)}: ${num(i.qty)} x ${r2(i.price).toLocaleString('en-PK')}</div>`).join('')})),
    ...D.payments.filter(x => x.party_id === p.id && !x.void).map(x => ({date:x.date, at:x.created_at,
      add:x.direction === 'in' ? 0 : num(x.amount), less:x.direction === 'in' ? num(x.amount) : 0,
      what:`<b>${x.direction === 'in' ? 'Payment received' : 'Money returned'}</b><div class="it">${esc([x.method, x.note].filter(Boolean).join(' - '))}</div>`}))
  ].sort((a,b) => a.date.localeCompare(b.date) || String(a.at||'').localeCompare(String(b.at||'')));
  let bal = num(p.opening_balance), start = 0, forward = bal;
  entries.forEach((e,i) => { bal = r2(bal + e.add - e.less); e.bal = bal; if (bal <= 0.001){ start = i + 1; forward = bal; } });
  const shown = entries.slice(start), n = v => r2(v).toLocaleString('en-PK');
  const added = r2(shown.reduce((s,e) => s + e.add, 0)), paid = r2(shown.reduce((s,e) => s + e.less, 0));
  const box = (label, v) => `<div><small>${label}</small><b>${money(v)}</b></div>`, s = D.settings;
  const html = `${letterhead('PAYMENT REMINDER', `<p>Date: <b>${niceDate(today())}</b></p>`)}${wave('wavetop', '0 0 420 40', WAVE_TOP, 'rtop', '#991b1b', '#d97706')}
  <div class="pad"><div class="to"><small>TO</small><p>${party(p)}</p></div>
  <p>Dear customer, the amount below is due on your account. Kindly arrange the payment at your earliest.</p>
  <div class="amount"><small>AMOUNT DUE</small><b>${money(p.balance)}</b><span>${esc(s.currency)} ${words(Math.round(p.balance))} only</span></div>
  <div class="summary">${box(forward < 0 ? 'ADVANCE BEFORE' : 'OLD BALANCE', Math.abs(forward))}${box('GOODS ON BILL', added)}${box('PAID', paid)}</div>
  <small>CREDIT DETAIL</small>
  <table class="items"><thead><tr><th>Date</th><th>Detail</th><th class="n">Amount</th><th class="n">Paid</th><th class="n">Due</th></tr></thead><tbody>
  ${forward ? `<tr><td></td><td>Balance brought forward</td><td></td><td></td><td class="n">${n(forward)}</td></tr>` : ''}
  ${shown.map(e => `<tr><td>${niceDate(e.date)}</td><td>${e.what}</td><td class="n">${e.add ? n(e.add) : ''}</td><td class="n">${e.less ? n(e.less) : ''}</td><td class="n"><b>${n(e.bal)}</b></td></tr>`).join('')}</tbody></table>
  <footer>${payBox('PLEASE PAY TO')}<p>If you have already paid, please ignore this reminder.</p>
  <div class="signs"><span>Authorised signature</span></div></footer></div>${wave('wavefoot', '0 0 420 50', WAVE_FOOT, 'rfoot', '#991b1b', '#d97706')}`;
  const name = 'Reminder-' + p.name.replace(/[^\w]+/g, '-');
  paper(html, name, button('wa','Send on WhatsApp','alt'),
    {wa: () => sendPicture(name + '.png', `${s.business_name} - Payment reminder. Balance due: ${money(p.balance)}`, p.phone)}).querySelector('.sheet').classList.add('reminder');
}
function ledger(partyId){
  const p = D.C[partyId];
  const rows = [
    ...D.docs.filter(x => x.party_id === p.id).map(x => ({date:x.date, what:`Bill #${billNo(x)}`, add:num(x.total), less:num(x.paid), void:x.void, key:'d:' + x.id, at:x.created_at})),
    ...D.payments.filter(x => x.party_id === p.id).map(x => ({date:x.date, what:`Payment (${x.method}) ${x.note}`, add:x.direction === 'in' ? 0 : num(x.amount), less:x.direction === 'in' ? num(x.amount) : 0, void:x.void, key:'p:' + x.id, at:x.created_at}))
  ].sort((a,b) => a.date.localeCompare(b.date) || String(a.at||'').localeCompare(String(b.at||'')));
  let bal = num(p.opening_balance);
  const lines = rows.map(r => { if (!r.void) bal += r.add - r.less; return `<tr class="${r.void?'void':'click'}" data-id="${r.key}"><td>${niceDate(r.date)}</td><td>${esc(r.what)}</td><td class="n">${r.add ? r2(r.add).toLocaleString('en-PK') : ''}</td><td class="n">${r.less ? r2(r.less).toLocaleString('en-PK') : ''}</td><td class="n">${r2(bal).toLocaleString('en-PK')}</td></tr>`; });
  const box = paper(sheetPage('STATEMENT', `<p>Date: <b>${niceDate(today())}</b></p>`,
    `<div class="to"><small>ACCOUNT OF</small><p>${party(p)}</p></div>
    <table class="items"><thead><tr><th>Date</th><th>Entry</th><th class="n">Bill</th><th class="n">Paid</th><th class="n">Balance</th></tr></thead><tbody>
    <tr><td></td><td>Old balance</td><td></td><td></td><td class="n">${r2(p.opening_balance).toLocaleString('en-PK')}</td></tr>${lines.join('')}</tbody></table>
    <p class="due">${p.balance < 0 ? 'Advance' : 'Balance due'}: <b>${money(Math.abs(p.balance))}</b></p>`),
    'Statement-' + p.name.replace(/[^\w]+/g, '-'), `${button('pay','Receive payment','alt')}${p.balance > 0.001 ? button('due','Reminder','alt') : ''}${button('picture','Send on WhatsApp','alt')}${button('edit','Edit customer','alt')}`,
    {pay: () => payForm(p.id), due: () => remind(p),
     picture: () => sendPicture('Statement-' + p.name.replace(/[^\w]+/g, '-') + '.png', `${D.settings.business_name} - Account statement`, p.phone), edit: () => customerForm(p)});
  clicks(box, key => {
    const [k, id] = key.split(':');
    if (k === 'd') bill(D.docs.find(x => x.id === id));
    else if (k === 'p' && !D.payments.find(x => x.id === id).void) voidIt('payments', id, 'payment');
  });
}
function doPrint(){ if (android) android.print(); else window.print(); }
// Pakistani mobile numbers written as 03.. become 923.. for WhatsApp.
function waNumber(phone){ const n = String(phone||'').replace(/\D/g,''); return n.startsWith('0') ? '92' + n.slice(1) : n; }
// Draws the sheet on screen as a picture, laid out like the A4 page even on a narrow phone.
async function sheetPicture(sheet){
  const W = 794, frame = document.createElement('iframe');
  frame.style.cssText = `position:fixed;left:-10000px;top:0;width:${W}px;height:1123px;border:0`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument, wrap = doc.createElement('div'), style = doc.createElement('style');
    style.textContent = [...document.styleSheets].flatMap(x => [...x.cssRules].map(r => r.cssText)).join('\n');
    wrap.style.cssText = `width:${W}px;background:#fff;color:#111827;font:15px/1.5 "Segoe UI",system-ui,Roboto,sans-serif`;
    wrap.append(style, doc.importNode(sheet, true));
    doc.body.style.margin = '0'; doc.body.append(wrap);
    await Promise.all([...wrap.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
    const H = Math.ceil(wrap.getBoundingClientRect().height);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><foreignObject width="100%" height="100%">${new XMLSerializer().serializeToString(wrap)}</foreignObject></svg>`;
    const img = new Image(); img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    await img.decode();
    const scale = Math.min(2, 8000 / H), canvas = document.createElement('canvas');
    canvas.width = Math.round(W * scale); canvas.height = Math.round(H * scale);
    const g = canvas.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally { frame.remove(); }
}
async function sendPicture(name, caption, phone){
  try {
    const png = await sheetPicture($('#modal .sheet'));
    if (android && android.shareImage) return android.shareImage(png.split(',')[1], name, caption, waNumber(phone));
    if (window.desktop && window.desktop.sendImage){
      await window.desktop.sendImage(png, name, waNumber(phone));
      return toast('Picture copied. In the WhatsApp chat press Ctrl+V, then Enter.', 12000);
    }
    const file = new File([await (await fetch(png)).blob()], name, {type:'image/png'});
    if (navigator.canShare && navigator.canShare({files:[file]})) return await navigator.share({files:[file], text:caption});
    const a = document.createElement('a'); a.href = png; a.download = name; a.click(); toast('Picture saved');
  } catch(e){ if (e.name !== 'AbortError') toast('Could not make the picture.'); }
}
function shareText(title, text, phone){
  const n = waNumber(phone);
  if (n.length >= 11) window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, '_blank');
  else if (android) android.share(title, text);
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copied'), () => prompt(title, text));
  else prompt(title, text);
}
function exportFile(name, text){
  if (android) return android.share(name, text);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], {type:'text/plain'}));
  a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && D) sync(); });
window.addEventListener('online', () => sync());
setInterval(() => { if (!document.hidden && D && !modal.innerHTML) sync(); }, 30000);
if ('serviceWorker' in navigator && !android && !window.desktop) navigator.serviceWorker.register('sw.js').catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
start();
checkVersion();
setInterval(checkVersion, 3600000);
