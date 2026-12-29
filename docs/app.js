'use strict';
let db, D, page = 'dashboard', period = 'today', query = '', range = null;
const $ = (s, el=document) => el.querySelector(s);
const app = $('#app'), modal = $('#modal');
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => Number(v) || 0;
const r2 = v => Math.round(v*100)/100;
const money = v => `${D.settings.currency} ${r2(v).toLocaleString('en-PK', {maximumFractionDigits:2})}`;
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset()*60000).toISOString().slice(0,10); };
const owner = () => D.role === 'owner';
const android = window.Android;
// In the Windows program, use its native yes/no box.
if (window.desktop) window.confirm = m => window.desktop.confirm(m);

function toast(msg){ const t = $('#toast'); t.textContent = msg; t.style.display = 'block'; clearTimeout(t._h); t._h = setTimeout(() => t.style.display = 'none', 4000); }
function close(){ modal.innerHTML = ''; document.body.classList.remove('printing'); }
function open(html){ modal.innerHTML = `<div class="box">${html}</div>`; document.body.classList.add('printing'); return modal.firstChild; }
window.appBack = () => { if (modal.innerHTML){ close(); return true; } if (D && D.role && page !== 'dashboard'){ go('dashboard'); return true; } return false; };

/* ---------- start and setup ---------- */
function setupCode(c){ return btoa(JSON.stringify([c.repo, c.token])); }
function start(){
  const cfg = store.get('kb_config');
  if (!cfg || !(cfg.demo || cfg.repo)) return setupScreen();
  db = cfg.demo ? demoDB() : githubDB(cfg);
  db.onQueued = () => setTimeout(sync, 0);
  refresh().then(sync);
}
function setupScreen(){
  app.innerHTML = `<div class="auth"><div class="card"><h1>Karobar Manager</h1><p>Connect this device to your private data repository on GitHub.</p>
  <form id="f"><label>Setup code (from another connected device)<textarea name="code" rows="3"></textarea></label>
  <p class="mute">Or, the first time:</p>
  <label>Data repository (username/name)<input name="repo" placeholder="username/karobar-data" autocomplete="off" autocapitalize="off"></label>
  <label>GitHub token<input name="token" type="password" autocomplete="off"></label>
  <button class="btn">Connect</button></form></div>
  <button class="btn alt" id="demo">Try demo (saved on this device only)</button></div>`;
  $('#f').onsubmit = async e => {
    e.preventDefault();
    const f = e.target; let repo = f.repo.value.trim(), token = f.token.value.trim();
    if (f.code.value.trim()){
      try { [repo, token] = JSON.parse(atob(f.code.value.trim())); } catch(x){ return toast('This setup code is not valid.'); }
    }
    repo = String(repo).replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/*$/, '');
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo) || !token) return toast('Enter a setup code, or the repository and token.');
    const test = githubDB({repo, token});
    f.querySelector('button').disabled = true;
    try { await test.connect(); store.set('kb_config', {repo, token}); start(); }
    catch(x){ toast(x.network ? 'Internet is needed to connect the first time.' : x.message); f.querySelector('button').disabled = false; }
  };
  $('#demo').onclick = () => { store.set('kb_config', {demo:true}); start(); };
}
function disconnect(){ store.del('kb_config'); D = null; db = null; close(); setupScreen(); }
let shown = '';
function status(){
  const el = $('#status');
  if (!el || !db || db.demo) return;
  const n = db.pending(), wait = n ? `${n} ${n === 1 ? 'entry' : 'entries'} waiting to upload` : '';
  const text = db.error ? `Upload problem: ${db.error} ${wait}` : db.offline ? `Offline. ${wait || 'Showing data saved on this device.'}` : wait || 'All entries are saved online';
  el.textContent = text;
  el.className = db.error || db.offline || n ? 'demo' : 'mute';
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
      app.innerHTML = `<div class="auth card"><p>${esc(x.message)}</p><button class="btn" id="again">Try again</button> <button class="btn alt" id="chg">Change database</button></div>`;
      $('#again').onclick = refresh; $('#chg').onclick = disconnect;
    }
    toast(x.message);
  }
  status();
}

/* ---------- versions ---------- */
let latest = store.get('kb_version');   // {version, apk}
const newer = (a, b) => String(a).localeCompare(String(b), undefined, {numeric:true}) > 0;
const APK_URL = 'https://github.com/Izhar-9715184/karobar-manager/releases/latest/download/KarobarManager.apk';
// Screens update by themselves. Only the Android app itself needs a new download.
const apkOutdated = () => !!(android && latest && newer(latest.apk, android.version ? android.version() : '1.1'));
async function checkVersion(){
  try {
    const v = await (await fetch(android ? 'https://izhar-9715184.github.io/karobar-manager/version.json' : 'version.json', {cache:'no-store'})).json();
    const changed = JSON.stringify(v) !== JSON.stringify(latest);
    latest = v; store.set('kb_version', v);
    if (changed && D && !modal.innerHTML) render(), status();
  } catch(e){}   // offline: keep what we knew
}

/* ---------- calculations ---------- */
function prepare(d){
  d.expenses = d.expenses || [];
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
    if (x.party_id) d.C[x.party_id].balance += num(x.total) - num(x.paid);
  }
  for (const p of d.payments){
    if (p.void) continue;
    const c = d.C[p.party_id];
    // customer: money in lowers what they owe. supplier: money out lowers what we owe.
    const lowers = c.type === 'customer' ? p.direction === 'in' : p.direction === 'out';
    c.balance += lowers ? -num(p.amount) : num(p.amount);
  }
  const newest = (a,b) => b.date.localeCompare(a.date) || String(b.created_at||'').localeCompare(String(a.created_at||'')) || num(b.number)-num(a.number);
  d.docs.sort(newest); d.payments.sort(newest); d.expenses.sort(newest);
  d.products.sort((a,b) => a.name.localeCompare(b.name)); d.parties.sort((a,b) => a.name.localeCompare(b.name));
  D = d;
}
function totals(from, to){
  const inR = x => !x.void && x.date >= from && x.date <= to;
  const sales = D.docs.filter(x => x.kind === 'sale' && inR(x));
  const sum = (a, f) => r2(a.reduce((s,x) => s + num(f(x)), 0));
  const custPays = D.payments.filter(p => inR(p) && D.C[p.party_id].type === 'customer');
  const sold = sum(sales, x => x.total);
  const collected = r2(sum(sales, x => x.paid) + sum(custPays, p => p.direction === 'in' ? p.amount : -p.amount));
  const credit = sum(sales, x => x.total - x.paid);
  const gross = r2(sum(sales, x => x.items.reduce((s,i) => s + num(i.qty)*(num(i.price)-num(i.cost)), 0)) - sum(sales, x => x.discount));
  const spent = sum(D.expenses.filter(inR), x => x.amount);
  const bought = sum(D.docs.filter(x => x.kind === 'purchase' && inR(x)), x => x.total);
  return {sales, sold, collected, credit, gross, spent, bought, profit: r2(gross - spent)};
}
const receivable = () => r2(D.parties.filter(p => p.type === 'customer' && p.balance > 0).reduce((s,p) => s+p.balance, 0));
const payable = () => r2(D.parties.filter(p => p.type === 'supplier' && p.balance > 0).reduce((s,p) => s+p.balance, 0));

/* ---------- shared pieces ---------- */
const stat = (label, value, cls='') => `<div class="stat"><span>${label}</span><b class="${cls}">${value}</b></div>`;
function table(heads, rows, empty='Nothing here yet.'){
  if (!rows.length) return `<p class="mute">${empty}</p>`;
  return `<div class="tablewrap"><table><thead><tr>${heads.map(h => h.startsWith('>') ? `<th class="n">${h.slice(1)}</th>` : `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>`;
}
const td = v => `<td>${v}</td>`, tdn = v => `<td class="n">${v}</td>`;
const nameOf = id => id ? D.C[id].name : 'Walk-in';
const options = (list, sel) => list.map(x => `<option value="${x.id}" ${x.id === sel ? 'selected' : ''}>${esc(x.name)}</option>`).join('');
const field = (label, name, value='', type='text', extra='') => `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${type === 'number' ? 'step="any"' : ''} ${extra}></label>`;

// A pop-up form. onSave may throw; the form then stays open so nothing is lost.
function form(title, body, onSave){
  const box = open(`<h2>${title}</h2><form>${body}<div class="row"><button class="btn">Save</button><button type="button" class="btn alt" data-x>Cancel</button></div></form>`);
  $('[data-x]', box).onclick = close;
  $('form', box).onsubmit = async e => {
    e.preventDefault(); const btn = $('button.btn', e.target); btn.disabled = true;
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
const PAGES = {dashboard:'Home', sales:'Sales', customers:'Customers', products:'Stock', purchases:'Purchases', suppliers:'Suppliers', expenses:'Expenses', reports:'Reports', settings:'Settings'};
const OWNER_ONLY = ['purchases','suppliers','expenses','reports'];
function go(p){ page = p; query = ''; render(); window.scrollTo(0,0); status(); sync(); }
function render(){
  const keys = Object.keys(PAGES).filter(k => owner() || !OWNER_ONLY.includes(k));
  app.innerHTML = `<div class="shell"><nav><b>${esc(D.settings.business_name)}</b>${keys.map(k => `<button data-p="${k}" class="${k===page?'on':''}">${PAGES[k]}</button>`).join('')}</nav>
  <main>${db.demo ? '<div class="demo">DEMO MODE: data stays on this device only and is not shared.</div>' : '<p id="status" role="status"></p>'}${apkOutdated() ? `<div class="demo">A new Android app (version ${esc(latest.apk)}) is available. <a href="${APK_URL}">Download update</a></div>` : ''}<div id="view"></div></main></div>`;
  app.querySelectorAll('[data-p]').forEach(b => b.onclick = () => go(b.dataset.p));
  VIEWS[page]($('#view'));
}
function head(title, ...buttons){
  return `<div class="head"><h1>${title}</h1><div class="row noprint">${buttons.join('')}<button class="btn alt" data-do="reload">Refresh</button></div></div>`;
}
const button = (act, label, cls='') => `<button class="btn ${cls}" data-do="${act}">${label}</button>`;
function actions(el, map){
  map.reload = async () => { await sync(); await refresh(); };
  el.querySelectorAll('[data-do]').forEach(b => b.onclick = () => map[b.dataset.do]());
}
function clicks(el, fn){ el.querySelectorAll('tr[data-id]').forEach(r => r.onclick = () => fn(r.dataset.id)); }
// Search box that redraws only the list, so the keyboard stays open.
function searchable(el, html, draw){
  el.innerHTML = html + `<div class="card"><input class="search noprint" placeholder="Search…" value="${esc(query)}"><div id="list"></div></div>`;
  const run = () => draw($('#list', el), query.toLowerCase());
  $('.search', el).oninput = e => { query = e.target.value; run(); };
  run();
}

const VIEWS = {
  dashboard(el){
    const from = period === 'today' ? today() : period === 'month' ? today().slice(0,8)+'01' : '0000';
    const t = totals(from, '9999');
    const low = D.products.filter(p => p.active && p.stock <= num(p.low_stock));
    const due = D.parties.filter(p => p.type === 'customer' && p.balance > 0).sort((a,b) => b.balance-a.balance).slice(0,8);
    el.innerHTML = head('Home', button('sale','+ New sale'), button('receive','+ Receive payment','alt')) +
    `<div class="row noprint" style="margin-bottom:10px">${[['today','Today'],['month','This month'],['all','All time']].map(([k,l]) => button(k,l,k===period?'':'alt')).join('')}</div>
    <div class="stats">${stat('Sold', money(t.sold))}${stat('Payment received', money(t.collected))}${stat('New credit given', money(t.credit), t.credit ? 'warn' : '')}
    ${owner() ? stat('Profit after expenses', money(t.profit), t.profit < 0 ? 'bad' : '') : ''}</div>
    <div class="stats">${stat('Total credit customers owe you', money(receivable()), 'bad')}
    ${owner() ? stat('You owe suppliers', money(payable())) + stat('Stock value (at cost)', money(D.products.reduce((s,p) => s + Math.max(0,p.stock)*num(p.cost_price), 0))) : ''}</div>
    <div class="card"><h2>Who owes the most</h2>${table(['Customer','Phone','>Balance'], due.map(p => `<tr class="click" data-id="${p.id}">${td(esc(p.name))}${td(esc(p.phone))}${tdn(money(p.balance))}</tr>`), 'No one owes you anything.')}</div>
    ${low.length ? `<div class="card"><h2 class="warn">Low stock</h2>${table(['Product','>In stock'], low.map(p => `<tr>${td(esc(p.name))}${tdn(r2(p.stock)+' '+esc(p.unit))}</tr>`))}</div>` : ''}`;
    actions(el, {sale: () => docForm('sale'), receive: () => payForm('customer'),
      today: () => { period='today'; render(); }, month: () => { period='month'; render(); }, all: () => { period='all'; render(); }});
    clicks(el, ledger);
  },
  sales(el){ docList(el, 'sale', 'Sales', '+ New sale'); },
  purchases(el){ docList(el, 'purchase', 'Purchases (stock in)', '+ New purchase'); },
  customers(el){ partyList(el, 'customer'); },
  suppliers(el){ partyList(el, 'supplier'); },
  products(el){
    searchable(el, head('Stock', owner() ? button('add','+ Add product') : ''), (list, q) => {
      list.innerHTML = table(['Product','>In stock','>Sale price', ...(owner()?['>Cost']:[])],
        D.products.filter(p => p.name.toLowerCase().includes(q)).map(p => `<tr ${owner()?`class="click" data-id="${p.id}"`:''}>
        ${td(esc(p.name) + (p.active?'':' <span class="mute">(hidden)</span>'))}${tdn(`<span class="${p.stock<=num(p.low_stock)?'bad':''}">${r2(p.stock)} ${esc(p.unit)}</span>`)}${tdn(money(p.sale_price))}${owner()?tdn(money(p.cost_price)):''}</tr>`), 'Add your first product: surf, soap, or anything you sell.');
      clicks(list, id => productForm(D.P[id]));
    });
    actions(el, {add: () => productForm()});
  },
  expenses(el){
    el.innerHTML = head('Expenses', button('add','+ Add expense')) + `<div class="card">${table(['Date','Type','Note','>Amount'],
      D.expenses.map(x => `<tr class="click ${x.void?'void':''}" data-id="${x.id}">${td(x.date)}${td(esc(x.category))}${td(esc(x.note))}${tdn(money(x.amount))}</tr>`))}</div>`;
    actions(el, {add: () => { const id = uid(); form('Add expense', field('Date','date',today(),'date','required') + field('Type (rent, transport, salary…)','category','','text','required') + field('Amount','amount','','number','required min="0.01"') + field('Note','note'),
      v => db.insert('expenses', {id, date:v.date, category:v.category.trim(), amount:num(v.amount), note:v.note})); }});
    clicks(el, id => { if (!D.expenses.find(x => x.id === id).void) voidIt('expenses', id, 'expense'); });
  },
  reports(el){
    range = range || {from: today().slice(0,8)+'01', to: today()};
    const t = totals(range.from, range.to), prod = {}, cust = {};
    for (const s of t.sales){
      for (const i of s.items){ const p = prod[i.product_id] = prod[i.product_id] || {name:i.name, qty:0, amt:0, profit:0}; p.qty += num(i.qty); p.amt += num(i.qty)*num(i.price); p.profit += num(i.qty)*(num(i.price)-num(i.cost)); }
      const c = cust[s.party_id||''] = cust[s.party_id||''] || {name:nameOf(s.party_id), sold:0, credit:0}; c.sold += num(s.total); c.credit += num(s.total)-num(s.paid);
    }
    el.innerHTML = head('Reports', button('print','Print / PDF','alt'), button('csv','Export sales (CSV)','alt')) +
    `<div class="row card">From <input class="date" type="date" id="from" value="${range.from}"> to <input class="date" type="date" id="to" value="${range.to}"></div>
    <div class="stats">${stat('Sold',money(t.sold))}${stat('Payment received',money(t.collected))}${stat('Credit given on bills',money(t.credit))}${stat('Purchases',money(t.bought))}${stat('Gross profit',money(t.gross))}${stat('Expenses',money(t.spent))}${stat('Net profit',money(t.profit), t.profit<0?'bad':'')}</div>
    <div class="card"><h2>Product wise</h2>${table(['Product','>Qty','>Sales','>Profit*'], Object.values(prod).sort((a,b)=>b.amt-a.amt).map(p => `<tr>${td(esc(p.name))}${tdn(r2(p.qty))}${tdn(money(p.amt))}${tdn(money(p.profit))}</tr>`))}<p class="mute">*Before bill discounts.</p></div>
    <div class="card"><h2>Customer wise</h2>${table(['Customer','>Bought','>Left on credit'], Object.values(cust).sort((a,b)=>b.sold-a.sold).map(c => `<tr>${td(esc(c.name))}${tdn(money(c.sold))}${tdn(money(c.credit))}</tr>`))}</div>`;
    for (const k of ['from','to']) $('#'+k, el).onchange = e => { if (e.target.value){ range[k] = e.target.value; render(); } };
    actions(el, {print: doPrint, csv: () => exportFile(`sales-${range.from}-to-${range.to}.csv`, csv([['Bill','Date','Customer','Total','Paid at sale','Credit'],
      ...t.sales.map(s => [s.number, s.date, nameOf(s.party_id), num(s.total), num(s.paid), r2(s.total-s.paid)])]))});
  },
  settings(el){
    const s = D.settings, cfg = store.get('kb_config');
    el.innerHTML = head('Settings') +
    (owner() ? `<div class="card"><h2>Business</h2><p class="mute">${esc(s.business_name)} · ${esc(s.phone)} · ${esc(s.address)} · ${esc(s.currency)}</p>${button('biz','Edit details','alt')}</div>` : '') +
    (!db.demo ? `<div class="card"><h2>Connect your phone or computer</h2><p class="mute">The setup code contains your secret token. Send it only to yourself, and delete the message after use.</p>${button('share','Copy / share code','alt')}</div>` : '') +
    `<div class="card"><h2>This device</h2><p class="mute">Version ${esc(android && android.version ? android.version() : latest ? latest.version : '-')}</p><div class="row">${owner()?button('backup','Save backup','alt'):''}${db.demo ? button('change','Leave demo / connect database') : button('change','Disconnect this device','del')}</div></div>`;
    actions(el, {
      biz: () => form('Business details', field('Business name','business_name',s.business_name,'text','required') + field('Phone','phone',s.phone) + field('Address','address',s.address) + field('Currency sign','currency',s.currency,'text','required'), v => db.update('settings', 1, v)),
      share: () => shareText('Karobar setup code', setupCode(cfg)),
      backup: () => exportFile(`backup-${today()}.json`, JSON.stringify(Object.fromEntries(['products','parties','docs','payments','expenses'].map(k => [k, D[k]]).concat([['settings', D.settings]])), null, 1)),
      change: () => { if (db.demo || confirm(db.pending() ? `${db.pending()} entries are NOT uploaded yet. They stay only on this device until you connect to the same repository again. Disconnect?` : 'Disconnect this device?')) disconnect(); }
    });
  }
};

function docList(el, kind, title, addLabel){
  searchable(el, head(title, button('add', addLabel)), (list, q) => {
    list.innerHTML = table(['Bill','Name','>Total','>Unpaid'], D.docs.filter(x => x.kind === kind && `${x.number} ${nameOf(x.party_id)} ${x.date}`.toLowerCase().includes(q)).slice(0,300)
      .map(x => `<tr class="click ${x.void?'void':''}" data-id="${x.id}">${td(`#${x.number}<div class="mute">${x.date}</div>`)}${td(esc(nameOf(x.party_id)))}${tdn(money(x.total))}${tdn(money(x.total-x.paid))}</tr>`));
    clicks(list, id => receipt(D.docs.find(x => x.id === id)));
  });
  actions(el, {add: () => docForm(kind)});
}
function partyList(el, type){
  const label = type === 'customer' ? 'Customers' : 'Suppliers';
  searchable(el, head(label, button('add','+ Add '+type)), (list, q) => {
    list.innerHTML = table(['Name','Phone', type === 'customer' ? '>Owes you' : '>You owe'],
      D.parties.filter(p => p.type === type && `${p.name} ${p.phone}`.toLowerCase().includes(q))
      .map(p => `<tr class="click" data-id="${p.id}">${td(esc(p.name))}${td(esc(p.phone))}${tdn(`<span class="${p.balance>0?'bad':''}">${p.balance<0?'Advance '+money(-p.balance):money(p.balance)}</span>`)}</tr>`));
    clicks(list, ledger);
  });
  actions(el, {add: () => partyForm(type)});
}

/* ---------- forms ---------- */
function productForm(p){
  const id = p ? p.id : uid(); p = p || {unit:'pcs', active:true};
  form(D.P[id] ? 'Edit product' : 'Add product', field('Name','name',p.name,'text','required') + `<div class="two">
    ${field('Unit (kg, bag, carton, pcs…)','unit',p.unit,'text','required')}${field('Opening stock','opening_stock',p.opening_stock??0,'number','required')}
    ${field('Sale price','sale_price',p.sale_price??'','number','required min="0"')}${field('Cost price (what you pay)','cost_price',p.cost_price??'','number','required min="0"')}
    ${field('Warn when stock is at or below','low_stock',p.low_stock??0,'number','required')}
    <label>Status<select name="active"><option value="1">Active</option><option value="0" ${p.active?'':'selected'}>Hidden</option></select></label></div>`,
  v => {
    const row = {name:v.name.trim(), unit:v.unit.trim(), opening_stock:num(v.opening_stock), sale_price:num(v.sale_price), cost_price:num(v.cost_price), low_stock:num(v.low_stock), active:v.active === '1'};
    return D.P[id] ? db.update('products', id, row) : db.insert('products', Object.assign({id}, row));
  });
}
function partyForm(type, p){
  const id = p ? p.id : uid(); p = p || {};
  form((D.C[id] ? 'Edit ' : 'Add ') + type, field('Name','name',p.name,'text','required') + field('Phone','phone',p.phone,'tel') + field('Address','address',p.address) +
    (owner() ? field(type === 'customer' ? 'Old credit they already owe you' : 'Old amount you already owe them','opening_balance',p.opening_balance??0,'number','required') : ''),
  v => {
    const row = {name:v.name.trim(), phone:v.phone.trim(), address:v.address.trim(), opening_balance:num(v.opening_balance)};
    return D.C[id] ? db.update('parties', id, row) : db.insert('parties', Object.assign({id, type}, row));
  });
}
function payForm(type, partyId){
  const list = D.parties.filter(p => p.type === type), id = uid();
  if (!list.length) return toast(`Add a ${type} first.`);
  const dir = type === 'customer' ? 'in' : 'out';
  const box = form(type === 'customer' ? 'Receive payment' : 'Pay supplier',
    `<label>Name<select name="party_id" required><option value="">Select…</option>${options(list, partyId)}</select></label><p id="bal" class="bad"></p>
    <div class="two">${field('Amount','amount','','number','required min="0.01"')}${field('Date','date',today(),'date','required')}
    <label>Method<select name="method"><option>Cash</option><option>Bank</option><option>Easypaisa</option><option>JazzCash</option><option>Cheque</option></select></label>${field('Note','note')}</div>`,
  v => db.insert('payments', {id, party_id:v.party_id, amount:num(v.amount), date:v.date, method:v.method, note:v.note, direction:dir}));
  const sel = $('[name=party_id]', box), show = () => $('#bal', box).textContent = sel.value ? 'Current balance: ' + money(D.C[sel.value].balance) : '';
  sel.onchange = show; show();
}
function docForm(kind){
  const sale = kind === 'sale', type = sale ? 'customer' : 'supplier', id = uid();
  const products = D.products.filter(p => p.active);
  if (!products.length) return toast(owner() ? 'Add a product in Stock first.' : 'Ask the owner to add products.');
  const box = form(sale ? 'New sale' : 'New purchase',
    `<div class="two"><label>${sale?'Customer':'Supplier'}<select name="party_id"><option value="">${sale?'Walk-in (cash, no credit)':'Cash purchase (no credit)'}</option>${options(D.parties.filter(p => p.type === type))}</select></label>
    ${field('Date','date',today(),'date','required')}</div>
    <p><button type="button" class="btn alt" id="newp">+ New ${type}</button></p>
    <div id="newbox" class="two" hidden>${field(`New ${type} name`,'new_name')}${field('Phone','new_phone','','tel')}</div>
    <div class="mute">Product · quantity · price</div><div id="items"></div><p><button type="button" class="btn alt" id="more">+ Add item</button></p>
    <div class="two">${field('Discount','discount',0,'number','min="0"')}${field(sale?'Amount received now':'Amount paid now','paid','','number','min="0" placeholder="Empty = full amount"')}</div>
    ${field('Note','note')}<p><b id="sum"></b></p>`,
  async v => {
    const items = [...box.querySelectorAll('.item')].map(r => ({product_id:$('select',r).value, qty:num($('.q',r).value), price:num($('.pr',r).value)})).filter(i => i.product_id);
    if (!items.length || items.some(i => i.qty <= 0)) throw new Error('Choose a product and a quantity.');
    const total = r2(items.reduce((s,i) => s + r2(i.qty*i.price), 0) - num(v.discount));
    let party = v.party_id;
    if (!$('#newbox', box).hidden && v.new_name.trim()){
      party = newId;
      await db.insert('parties', {id:newId, type, name:v.new_name.trim(), phone:v.new_phone.trim(), address:'', opening_balance:0});
    }
    const paid = v.paid === '' ? total : num(v.paid);
    if (sale){
      const want = {}; items.forEach(i => want[i.product_id] = (want[i.product_id]||0) + i.qty);
      const short = Object.keys(want).filter(k => want[k] > D.P[k].stock).map(k => D.P[k].name);
      if (short.length && !confirm('Not enough stock recorded for: ' + short.join(', ') + '. Save anyway?')) throw new Error('Not saved.');
    }
    await db.saveDoc({id, kind, party_id:party || null, date:v.date, discount:num(v.discount), paid, note:v.note, items});
  });
  const newId = uid();
  const sum = () => {
    const t = [...box.querySelectorAll('.item')].reduce((s,r) => s + r2(num($('.q',r).value)*num($('.pr',r).value)), 0) - num($('[name=discount]',box).value);
    const paid = $('[name=paid]',box).value;
    $('#sum',box).textContent = `Total: ${money(t)}` + (paid !== '' && t > num(paid) ? ` · On credit: ${money(t-num(paid))}` : '');
  };
  const addItem = () => {
    const row = document.createElement('div'); row.className = 'item';
    row.innerHTML = `<select aria-label="Product"><option value="">Product…</option>${options(products)}</select><input class="q" type="number" step="any" min="0" placeholder="Qty"><input class="pr" type="number" step="any" min="0" placeholder="Price"><button type="button" class="btn del" aria-label="Remove">×</button>`;
    $('select',row).onchange = e => { const p = D.P[e.target.value]; if (p){ $('.pr',row).value = sale ? p.sale_price : p.cost_price; if (!$('.q',row).value) $('.q',row).value = 1; } sum(); };
    $('button',row).onclick = () => { row.remove(); sum(); };
    row.oninput = sum; $('#items',box).appendChild(row);
  };
  $('#more',box).onclick = addItem;
  $('#newp',box).onclick = () => { const n = $('#newbox',box); n.hidden = !n.hidden; $('[name=party_id]',box).disabled = !n.hidden; };
  $('[name=discount]',box).oninput = sum; $('[name=paid]',box).oninput = sum;
  addItem(); sum();
}

/* ---------- bill, ledger, sharing ---------- */
function receipt(x){
  const s = D.settings, party = x.party_id && D.C[x.party_id];
  const box = open(`<h2>${esc(s.business_name)}</h2><p class="mute">${esc(s.phone)} ${esc(s.address)}</p>
  <p><b>${x.kind === 'sale' ? 'Bill' : 'Purchase'} #${x.number}</b> · ${x.date}${x.void?' · <span class="bad">CANCELLED</span>':''}<br>${esc(nameOf(x.party_id))}</p>
  ${table(['Item','>Qty','>Price','>Amount'], x.items.map(i => `<tr>${td(esc(i.name))}${tdn(num(i.qty))}${tdn(r2(i.price))}${tdn(r2(i.qty*i.price))}</tr>`))}
  <p>Discount: ${money(x.discount)}<br><b>Total: ${money(x.total)}</b><br>Paid: ${money(x.paid)}<br>Unpaid on this bill: ${money(x.total-x.paid)}
  ${party ? `<br><b>Account balance today: ${money(party.balance)}</b>` : ''}</p>${x.note?`<p class="mute">${esc(x.note)}</p>`:''}
  <div class="row noprint">${button('print','Print / PDF')}${button('wa','Share','alt')}${owner() && !x.void ? button('void','Cancel bill','del') : ''}${button('x','Close','alt')}</div>`);
  actions(box, {print: doPrint, x: close, void: () => voidIt('docs', x.id, 'bill'),
    wa: () => shareText('Bill #'+x.number, [s.business_name, `Bill #${x.number}  ${x.date}`, nameOf(x.party_id),
      ...x.items.map(i => `${i.name}: ${num(i.qty)} x ${r2(i.price)} = ${r2(i.qty*i.price)}`),
      `Total: ${money(x.total)}`, `Paid: ${money(x.paid)}`, ...(party ? [`Balance: ${money(party.balance)}`] : [])].join('\n'), party && party.phone)});
}
function ledger(partyId){
  const p = D.C[partyId], cust = p.type === 'customer';
  const rows = [
    ...D.docs.filter(x => x.party_id === p.id).map(x => ({date:x.date, what:`Bill #${x.number}`, add:num(x.total), less:num(x.paid), void:x.void, doc:x.id, at:x.created_at})),
    ...D.payments.filter(x => x.party_id === p.id).map(x => { const lowers = cust === (x.direction === 'in'); return {date:x.date, what:`Payment (${x.method}) ${x.note}`, add:lowers?0:num(x.amount), less:lowers?num(x.amount):0, void:x.void, pay:x.id, at:x.created_at}; })
  ].sort((a,b) => a.date.localeCompare(b.date) || String(a.at||'').localeCompare(String(b.at||'')));
  let bal = num(p.opening_balance);
  const lines = rows.map(r => { if (!r.void) bal += r.add - r.less; return `<tr class="${r.void?'void':''} ${r.doc || (owner() && !r.void)?'click':''}" data-id="${r.doc ? 'd:'+r.doc : 'p:'+r.pay}">${td(r.date)}${td(esc(r.what))}${tdn(r.add?r2(r.add):'')}${tdn(r.less?r2(r.less):'')}${tdn(r2(bal))}</tr>`; });
  const box = open(`<h2>${esc(p.name)}</h2><p class="mute">${esc(p.phone)} ${esc(p.address)}</p>
  <p><b>${cust?'Owes you':'You owe'}: ${money(p.balance)}</b> <span class="mute">(old balance ${money(p.opening_balance)})</span></p>
  ${table(['Date','Entry','>Bill','>Paid','>Balance'], lines, 'No entries yet.')}
  <div class="row noprint">${button('pay', cust?'Receive payment':'Pay supplier')}${button('print','Print / PDF','alt')}${cust?button('wa','Send reminder','alt'):''}${owner()?button('edit','Edit','alt'):''}${button('x','Close','alt')}</div>`);
  actions(box, {pay: () => payForm(p.type, p.id), print: doPrint, edit: () => partyForm(p.type, p), x: close,
    wa: () => shareText('Payment reminder', `Assalam o Alaikum ${p.name}, your balance with ${D.settings.business_name} is ${money(p.balance)}. Thank you.`, p.phone)});
  clicks(box, key => {
    const [k, id] = key.split(':');
    if (k === 'd') receipt(D.docs.find(x => x.id === id));
    else if (owner() && !D.payments.find(x => x.id === id).void) voidIt('payments', id, 'payment');
  });
}
function doPrint(){ if (android) android.print(); else window.print(); }
function shareText(title, text, phone){
  let n = String(phone||'').replace(/\D/g,'');
  if (n.startsWith('0')) n = '92' + n.slice(1);
  if (n.length >= 11) window.open(`https://wa.me/${n}?text=${encodeURIComponent(text)}`, '_blank');
  else if (android) android.share(title, text);
  else if (navigator.clipboard) navigator.clipboard.writeText(text).then(() => toast('Copied'), () => prompt(title, text));
  else prompt(title, text);
}
// Cells starting with = + - @ are prefixed so a spreadsheet does not run them as formulas.
const csv = rows => rows.map(r => r.map(c => { c = String(c); if (typeof c === 'string' && /^[=+\-@]/.test(c) && isNaN(c)) c = "'" + c; return `"${c.replace(/"/g,'""')}"`; }).join(',')).join('\r\n');
function exportFile(name, text){
  if (android) return android.share(name, text);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([(name.endsWith('.csv') ? '\ufeff' : '') + text], {type:'text/plain'}));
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
