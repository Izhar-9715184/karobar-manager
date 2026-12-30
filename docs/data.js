'use strict';
// Data layer: Cloud (Supabase, shared by all devices) or Demo (this device only).
const store = {
  get(k){ try { return JSON.parse(localStorage.getItem(k)); } catch(e){ return null; } },
  set(k,v){ try { localStorage.setItem(k, JSON.stringify(v)); } catch(e){} },
  del(k){ try { localStorage.removeItem(k); } catch(e){} }
};
function uid(){
  if (crypto.randomUUID) return crypto.randomUUID();
  return ([1e7]+-1e3+-4e3+-8e3+-1e11).replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16));
}
// A bigger store than localStorage, for the offline copy of the data.
const disk = (() => {
  const open = () => new Promise((ok, no) => { const r = indexedDB.open('karobar', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const run = async (mode, fn) => { const db = await open(); return new Promise((ok, no) => { const t = db.transaction('kv', mode), q = fn(t.objectStore('kv')); t.oncomplete = () => { db.close(); ok(q.result); }; t.onerror = t.onabort = () => { db.close(); no(t.error); }; }); };
  return {
    get: k => run('readonly', s => s.get(k)).catch(() => null),
    set: (k,v) => run('readwrite', s => s.put(v, k)).catch(() => {})
  };
})();
// Records live in small JSON files: master.json (settings, products, parties) and one file per month.
const MASTER = ['settings','products','parties'], MONTHLY = ['docs','doc_items','payments','expenses'];
const blank = name => name === 'master.json'
  ? {settings:[{id:1,business_name:'My Business',phone:'',address:'',currency:'Rs'}], products:[], parties:[]}
  : {docs:[], doc_items:[], payments:[], expenses:[]};
const monthFile = date => { if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter a valid date'); return date.slice(0,7) + '.json'; };

// Shared rules. "files" reads all files and changes one file at a time.
function fileDB(files, demo){
  const merged = all => {
    const master = all['master.json'] || blank('master.json'), d = {role:'owner'};
    MASTER.forEach(t => d[t] = master[t] || []);
    MONTHLY.forEach(t => d[t] = Object.keys(all).filter(n => n !== 'master.json').sort().flatMap(n => all[n][t] || []));
    return JSON.parse(JSON.stringify(d));
  };
  return {
    demo,
    async load(){ return merged(await files.all()); },
    async insert(t, row){
      const name = MASTER.includes(t) ? 'master.json' : monthFile(row.date);
      await files.change(name, f => {
        if (f[t].some(r => r.id === row.id)) return false;   // already saved on an earlier try
        f[t].push(Object.assign({void:false, active:true, created_at:new Date().toISOString()}, row));
      });
    },
    async update(t, id, patch){
      let name = 'master.json';
      if (MONTHLY.includes(t)){
        const all = await files.all();
        name = Object.keys(all).find(n => (all[n][t] || []).some(r => r.id === id));
      }
      if (!name) throw new Error('Record not found. Press Refresh.');
      await files.change(name, f => {
        const row = f[t].find(r => String(r.id) === String(id));
        if (!row) throw new Error('Record not found. Press Refresh.');
        Object.assign(row, patch);
      });
    },
    async saveDoc(p){
      let d = merged(await files.all());
      if (d.docs.some(x => x.id === p.id)) return;
      if (!p.items.length) throw new Error('Add at least one item');
      if (p.items.some(i => !(i.qty > 0) || !(i.price >= 0))) throw new Error('Check quantity and price');
      if (!(p.discount >= 0) || !(p.paid >= 0)) throw new Error('Amounts cannot be negative');
      const total = Math.round((p.items.reduce((s,i) => s + Math.round(i.qty*i.price*100)/100, 0) - p.discount)*100)/100;
      if (total < 0) throw new Error('Discount is more than the bill');
      if (p.paid > total) throw new Error('Paid amount is more than the bill');
      if (!p.party_id && p.paid !== total) throw new Error('Select a name to keep a balance on credit');
      const items = p.items.map(i => {
        const pr = d.products.find(x => x.id === i.product_id);
        if (!pr) throw new Error('Product not found');
        return {id:uid(), doc_id:p.id, product_id:pr.id, name:pr.name, qty:i.qty, price:i.price, cost: p.kind === 'sale' ? pr.cost_price : i.price};
      });
      if (p.kind === 'purchase') await files.change('master.json', f => {
        p.items.forEach(i => { const pr = f.products.find(x => x.id === i.product_id); if (pr) pr.cost_price = i.price; });
      });
      const highest = d.docs.reduce((m,x) => Math.max(m, x.number), 0);
      await files.change(monthFile(p.date), f => {
        if (f.docs.some(x => x.id === p.id)) return false;
        const number = f.docs.reduce((m,x) => Math.max(m, x.number), highest) + 1;
        f.docs.push({id:p.id, number, kind:p.kind, party_id:p.party_id||null, date:p.date, discount:p.discount, total, paid:p.paid, note:p.note, void:false, created_at:p.at || new Date().toISOString()});
        f.doc_items.push(...items);
      });
    }
  };
}

function demoDB(){
  const all = store.get('kb_demo2') || {'master.json': blank('master.json')};
  all['master.json'].settings[0].business_name = all['master.json'].settings[0].business_name.replace(/^My/, 'Demo');
  return fileDB({
    async all(){ return all; },
    async change(name, fn){ const f = all[name] || blank(name); if (fn(f) !== false){ all[name] = f; store.set('kb_demo2', all); } }
  }, true);
}

// Which private repository does this key open? Normally "karobar-data".
async function findRepo(token){
  let res;
  try { res = await fetch('https://api.github.com/user/repos?visibility=private&per_page=100&sort=updated', {cache:'no-store', headers:{Authorization:'Bearer ' + token, Accept:'application/vnd.github+json'}}); }
  catch(e){ throw Object.assign(new Error('No internet connection.'), {network:true}); }
  if (!res.ok) throw new Error(res.status === 401 ? 'This GitHub key is wrong or has expired.' : 'GitHub error ' + res.status);
  const list = (await res.json()).filter(r => r.private && (!r.permissions || r.permissions.push));
  const found = list.find(r => r.name.toLowerCase() === 'karobar-data') || (list.length === 1 ? list[0] : null);
  if (!found) throw new Error('Make a PRIVATE repository named karobar-data and give this key access to it.');
  return found.full_name;
}

// Storage in a PRIVATE GitHub repository, through GitHub's API.
function githubDB(cfg){
  const base = 'https://api.github.com/repos/' + cfg.repo;
  let cache = {};       // file name -> {sha, data}: last copy seen on GitHub, also kept on this device
  let checked = false, restored = null;
  const restore = () => restored = restored || disk.get('cache:' + cfg.repo).then(c => { if (c) cache = c; });
  const persist = () => disk.set('cache:' + cfg.repo, cache);
  async function api(path, opts = {}){
    let res;
    try {
      res = await fetch(base + path, {method: opts.method || 'GET', cache:'no-store', body: opts.body && JSON.stringify(opts.body),
        headers: {Authorization:'Bearer ' + cfg.token, Accept:'application/vnd.github+json'}});
    } catch(e){ throw Object.assign(new Error('No internet connection.'), {network:true}); }
    if (res.ok) return res.json();
    const msg = res.status === 401 ? 'The token is wrong or has expired. Connect again with a new token.'
      : res.status === 404 ? 'Repository not found, or the token has no access to it.'
      : res.status === 403 || res.status === 429 ? 'GitHub refused. Check the token permission (Contents: Read and write) or wait a few minutes.'
      : 'GitHub error ' + res.status;
    throw Object.assign(new Error(msg), {status: res.status});
  }
  async function check(){
    if (checked) return;
    const r = await api('');
    if (!r.private) throw new Error('This repository is PUBLIC. Anyone could read your sales. Use a private repository.');
    checked = true;
  }
  const decode = b64 => JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g,'')), c => c.charCodeAt(0))));
  function encode(obj){   // one record per line, so GitHub history stays small and readable
    const text = '{\n' + Object.entries(obj).map(([k,v]) => JSON.stringify(k) + ':[\n' + v.map(r => JSON.stringify(r)).join(',\n') + '\n]').join(',\n') + '\n}\n';
    const bytes = new TextEncoder().encode(text); let bin = '';
    for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode.apply(null, bytes.subarray(i, i+32768));
    return btoa(bin);
  }
  const blob = async sha => decode((await api('/git/blobs/' + sha)).content);
  async function pull(){
    await restore(); await check();
    let list = [];
    try { list = await api('/contents/data'); } catch(e){ if (e.status !== 404) throw e; }   // 404: no data yet
    const next = {};
    for (const f of list.filter(f => /^(master|\d{4}-\d{2})\.json$/.test(f.name)))
      next[f.name] = cache[f.name] && cache[f.name].sha === f.sha ? cache[f.name] : {sha:f.sha, data: await blob(f.sha)};
    const changed = JSON.stringify(Object.entries(next).map(([n,f]) => [n,f.sha]).sort()) !== JSON.stringify(Object.entries(cache).map(([n,f]) => [n,f.sha]).sort());
    cache = next; await persist();
    return changed;
  }
  const files = () => Object.fromEntries(Object.entries(cache).map(([n,f]) => [n, f.data]));
  async function write(name, fn){
    await check();
    for (let attempt = 0; attempt < 5; attempt++){
      let sha, data = blank(name);
      try {
        const f = await api('/contents/data/' + name);
        sha = f.sha; data = f.content ? decode(f.content) : await blob(sha);   // files over 1 MB come without content
      } catch(e){ if (e.status !== 404) throw e; }
      if (fn(data) === false){ cache[name] = {sha, data}; await persist(); return; }
      try {
        const out = await api('/contents/data/' + name, {method:'PUT', body:{message:'Update ' + name, content: encode(data), sha}});
        cache[name] = {sha: out.content.sha, data}; await persist();
        return;
      } catch(e){
        if (e.status !== 409 && e.status !== 422) throw e;   // another device saved first: read again and retry
        await new Promise(r => setTimeout(r, 300 * (attempt+1)));
      }
    }
    throw new Error('Could not upload because another device is saving. It will be tried again.');
  }
  const remote = fileDB({async all(){ return files(); }, change: write}, false);

  /* Offline support: every entry is first written to an outbox on this device, then uploaded in order. */
  const boxKey = 'kb_outbox:' + cfg.repo;
  const outbox = () => store.get(boxKey) || [];
  function keepOutbox(list){
    try { localStorage.setItem(boxKey, JSON.stringify(list)); }
    catch(e){ throw new Error('This device is out of storage. The entry was NOT saved.'); }
  }
  // The last GitHub copy plus the entries still waiting.
  async function local(ops){
    await restore();
    const copy = JSON.parse(JSON.stringify(files()));
    const view = fileDB({async all(){ return copy; }, async change(name, fn){ const f = copy[name] || blank(name); if (fn(f) !== false) copy[name] = f; }}, false);
    const problems = [];
    for (const op of ops) try { await view[op.type](...op.args); } catch(e){ problems.push(e); }
    return {view, problems};
  }
  async function add(type, args){
    const op = {id:uid(), type, args}, {view} = await local(outbox());
    await view[type](...args);               // throws if the entry is not valid
    keepOutbox([...outbox(), op]);
    api_.onQueued();
  }
  let running = null;
  async function upload(){
    api_.error = '';
    let changed = false;
    try {
      await restore();
      for (let op; (op = outbox()[0]); ){
        await remote[op.type](...JSON.parse(JSON.stringify(op.args)));
        keepOutbox(outbox().filter(x => x.id !== op.id));
        changed = true;
      }
      if (await pull()) changed = true;
      api_.offline = false;
    } catch(e){
      api_.offline = !!e.network;
      if (!e.network) api_.error = e.message;
      if (e.network) restored = null;
    }
    return changed;
  }
  const api_ = {
    demo: false, offline: false, error: '', onQueued(){},
    pending: () => outbox().length,
    async load(){
      const ops = outbox(), {view} = await local(ops), d = await view.load();
      const waiting = new Set(ops.filter(o => o.type === 'saveDoc').map(o => o.args[0].id));
      d.docs.forEach(x => { if (waiting.has(x.id)) x.number = 'new'; });   // final bill number is given on upload
      return d;
    },
    insert(t, row){ return add('insert', [t, Object.assign({created_at:new Date().toISOString()}, row)]); },
    update(t, id, patch){ return add('update', [t, id, patch]); },
    saveDoc(p){ return add('saveDoc', [Object.assign({at:new Date().toISOString()}, p)]); },
    sync(){ return running = running || upload().finally(() => running = null); },
    async connect(){ await pull(); }
  };
  return api_;
}
