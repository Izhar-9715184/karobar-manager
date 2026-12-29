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
const TABLES = ['members','settings','products','parties','docs','doc_items','payments','expenses'];

function cloudDB(cfg){
  const base = cfg.url.replace(/\/+$/,'');
  let ses = store.get('kb_session');
  async function call(path, {method='GET', body, headers={}, auth=true}={}, retried){
    const h = Object.assign({apikey: cfg.key, 'Content-Type':'application/json'}, headers);
    if (auth && ses) h.Authorization = 'Bearer ' + ses.access_token;
    let res;
    try { res = await fetch(base + path, {method, headers:h, body: body && JSON.stringify(body)}); }
    catch(e){ throw new Error('No connection. Check your internet and try again.'); }
    if (res.status === 401 && auth && ses && !retried){ await refresh(); return call(path, {method, body, headers, auth}, true); }
    const text = await res.text();
    let data = null; try { data = text ? JSON.parse(text) : null; } catch(e){}
    if (!res.ok){
      const err = new Error((data && (data.message || data.msg || data.error_description || data.error)) || ('Server error ' + res.status));
      err.status = res.status; err.code = data && data.code; throw err;
    }
    return data;
  }
  function keep(s){ ses = {access_token:s.access_token, refresh_token:s.refresh_token}; store.set('kb_session', ses); }
  let refreshing = null;
  function refresh(){
    if (!refreshing) refreshing = call('/auth/v1/token?grant_type=refresh_token', {method:'POST', auth:false, body:{refresh_token: ses.refresh_token}})
      .then(keep, e => { if (e.status === 400 || e.status === 401 || e.status === 403){ ses = null; store.del('kb_session'); e.message = 'Please sign in again.'; } throw e; })
      .finally(() => refreshing = null);
    return refreshing;
  }
  async function all(t){
    const out = [], order = t === 'members' ? 'user_id' : 'id';
    for (;;){
      const page = await call(`/rest/v1/${t}?select=*&order=${order}&limit=1000&offset=${out.length}`);
      out.push(...page);
      if (page.length < 1000) return out;
    }
  }
  return {
    demo: false,
    signedIn: () => !!ses,
    async signIn(email, password){ keep(await call('/auth/v1/token?grant_type=password', {method:'POST', auth:false, body:{email, password}})); },
    async signUp(email, password){
      const s = await call('/auth/v1/signup', {method:'POST', auth:false, body:{email, password}});
      if (!s.access_token) throw new Error('Account created. Confirm it from your email, then sign in.');
      keep(s);
    },
    signOut(){ ses = null; store.del('kb_session'); },
    async load(name){
      const role = await call('/rest/v1/rpc/join_business', {method:'POST', body:{p_name: name || ''}});
      if (role !== 'owner' && role !== 'staff') return {role};
      const rows = await Promise.all(TABLES.map(all));
      const d = {role}; TABLES.forEach((t,i) => d[t] = rows[i]);
      return d;
    },
    async insert(t, row){
      try { await call('/rest/v1/' + t, {method:'POST', body:row, headers:{Prefer:'return=minimal'}}); }
      catch(e){ if (e.code !== '23505') throw e; }   // already saved on an earlier try
    },
    update(t, id, patch){ return call(`/rest/v1/${t}?id=eq.${id}`, {method:'PATCH', body:patch, headers:{Prefer:'return=minimal'}}); },
    saveDoc(p){ return call('/rest/v1/rpc/save_doc', {method:'POST', body:{p}}); },
    setRole(user, role){ return call('/rest/v1/rpc/set_role', {method:'POST', body:{p_user:user, p_role:role}}); }
  };
}

function demoDB(){
  const db = store.get('kb_demo') || {settings:[{id:1,business_name:'Demo Business',phone:'',address:'',currency:'Rs'}]};
  TABLES.forEach(t => db[t] = db[t] || []);
  const save = () => store.set('kb_demo', db);
  return {
    demo: true,
    signedIn: () => true,
    signOut(){},
    async load(){ return Object.assign({role:'owner'}, JSON.parse(JSON.stringify(db))); },
    async insert(t, row){ if (!db[t].some(r => r.id === row.id)) db[t].push(Object.assign({void:false, active:true}, row)); save(); },
    async update(t, id, patch){ Object.assign(db[t].find(r => String(r.id) === String(id)), patch); save(); },
    async saveDoc(p){   // same rules as save_doc() in setup.sql
      if (db.docs.some(d => d.id === p.id)) return;
      if (!p.items.length) throw new Error('Add at least one item');
      const sum = p.items.reduce((s,i) => s + Math.round(i.qty*i.price*100)/100, 0);
      const total = Math.round((sum - p.discount)*100)/100;
      if (total < 0) throw new Error('Discount is more than the bill');
      if (p.paid > total) throw new Error('Paid amount is more than the bill');
      if (!p.party_id && p.paid !== total) throw new Error('Select a name to keep a balance on credit');
      const number = db.docs.reduce((m,d) => Math.max(m,d.number), 0) + 1;
      db.docs.push({id:p.id, number, kind:p.kind, party_id:p.party_id||null, date:p.date, discount:p.discount, total, paid:p.paid, note:p.note, void:false});
      for (const i of p.items){
        const pr = db.products.find(x => x.id === i.product_id);
        db.doc_items.push({id:uid(), doc_id:p.id, product_id:pr.id, name:pr.name, qty:i.qty, price:i.price, cost: p.kind==='sale' ? pr.cost_price : i.price});
        if (p.kind === 'purchase') pr.cost_price = i.price;
      }
      save();
    },
    async setRole(){}
  };
}
