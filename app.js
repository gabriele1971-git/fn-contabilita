'use strict';
/* ==
   FN Contabilità — gestionale per FN Prime S.r.l.
   App locale (nessun server). I dati vivono in un file separato
   "FNPrime-dati.json" nella cartella dati scelta dall'utente, con backup
   automatici giornalieri in /backup e allegati in /allegati.
   == */

const DATA_FILE = 'FNPrime-dati.json';
const LS_KEY = 'fnbusinessflow.db.v1';
const PAG_CARTA = 'Carta di credito aziendale';
const PAG_SOCIO = 'Anticipata da socio (da rimborsare)';
const IVA_OPTS = [22, 10, 5, 4, 0];
const COLLS = ['clienti', 'fornitori', 'offerte', 'ordini', 'fatture', 'passive', 'spese', 'partecipazioni', 'dividendi', 'movbanca', 'ricorrenti'];

/* -- utilità -- */
const $ = (s, r = document) => r.querySelector(s);
const qsa = (s, r = document) => [...r.querySelectorAll(s)];
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => { const n = parseFloat(String(v ?? '').replace(',', '.')); return isFinite(n) ? n : 0; };
const r2 = n => Math.round(n * 100) / 100;
let EUR; try { EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR', useGrouping: 'always' }); } catch (e) { EUR = new Intl.NumberFormat('it-IT', { style: 'currency', currency: 'EUR' }); }
const eur = n => EUR.format(n || 0);
const today = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const fd = s => s ? s.split('-').reverse().join('/') : '';
const yearOf = s => s ? +String(s).slice(0, 4) : 0;
const sum = (a, fn) => r2(a.reduce((s, x) => s + fn(x), 0));
const tot = r => r2(num(r.imponibile) * (1 + num(r.ivaPct) / 100));
const speseImp = s => s.tipoDoc === 'Fattura' ? r2(num(s.totale) / (1 + num(s.ivaPct) / 100)) : num(s.totale);
const strip = h => String(h).replace(/<[^>]+>/g, ' ');
const badge = (t, cls) => t ? `<span class="badge ${cls || 'b-mute'}">${esc(t)}</span>` : '';
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const ymLabel = ym => `${MESI[+ym.slice(5, 7) - 1]} ${ym.slice(0, 4)}`;

function toast(msg, kind) {
  const t = document.createElement('div');
  t.className = 'toast ' + (kind || ''); t.innerHTML = `<svg class="i"><use href="#${kind === 'err' ? 'alert' : 'check'}"/></svg><span>${esc(msg)}</span>`;
  $('#toasts').appendChild(t); setTimeout(() => t.remove(), kind === 'err' ? 6000 : 2800);
}
const DEMO = !!window.__FNBF_DEMO__;
const SEED = DEMO && window.__FNBF_SEED__ ? window.__FNBF_SEED__ : null;
const demoOff = () => toast('Nella versione di prova online questa funzione è disattivata: usala nell\'app sul Mac.', 'err');
function uiDialog({ title, msg, ok = 'Conferma', cancel = 'Annulla', danger, input }) {
  return new Promise(res => {
    const bg = document.createElement('div'); bg.className = 'dlg-bg';
    bg.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><span class="dlg-i ${danger ? 'd' : ''}">${ic(danger ? 'alert' : input ? 'pen' : 'check')}</span><b>${esc(title)}</b></div>${msg ? `<p>${esc(msg).replace(/\n/g, '<br>')}</p>` : ''}${input ? `<input id="dlgIn" type="text" placeholder="${esc(input.placeholder || '')}" value="${esc(input.value || '')}">` : ''}<div class="dlg-f">${cancel ? `<button class="btn ghost" data-r="0">${esc(cancel)}</button>` : ''}<button class="btn ${danger ? 'dangerp' : 'primary'}" data-r="1">${esc(ok)}</button></div></div>`;
    document.body.appendChild(bg);
    const inp = bg.querySelector('#dlgIn');
    setTimeout(() => (inp || bg.querySelector('[data-r="1"]')).focus(), 30);
    const val = yes => input ? (yes ? inp.value : null) : yes;
    const key = e => { if (e.key === 'Escape') { e.stopPropagation(); done(val(false)); } else if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); done(val(true)); } };
    const done = v => { bg.remove(); document.removeEventListener('keydown', key, true); res(v); };
    document.addEventListener('keydown', key, true);
    bg.addEventListener('click', e => { const b = e.target.closest('[data-r]'); if (b) done(val(b.dataset.r === '1')); });
  });
}
const uiConfirm = (title, msg, o = {}) => uiDialog({ title, msg, ...o });
const uiPrompt = (title, msg, o = {}) => uiDialog({ title, msg, input: o, ok: o.ok || 'OK' });
const uiAlert = (title, msg) => uiDialog({ title, msg, ok: 'Ho capito', cancel: null });
function download(name, content, type) {
  if (DEMO) return demoOff();
  const b = content instanceof Blob ? content : new Blob([content], { type });
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const blobToDataURL = b => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
function dataURLToBlob(du) {
  const [h, d] = du.split(','); const type = (h.match(/data:([^;]+)/) || [])[1] || 'application/octet-stream';
  const bin = atob(d); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return new Blob([u], { type });
}

/* -- IndexedDB (handle cartella + allegati senza cartella) -- */
const idb = {
  _db: null,
  open() {
    if (this._db) return Promise.resolve(this._db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('fnbusinessflow', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(this._db = r.result); r.onerror = () => rej(r.error);
    });
  },
  async tx(mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction('kv', mode); const req = fn(t.objectStore('kv'));
      t.oncomplete = () => res(req && req.result); t.onerror = () => rej(t.error);
    });
  },
  get(k) { return this.tx('readonly', s => s.get(k)); },
  set(k, v) { return this.tx('readwrite', s => s.put(v, k)); },
  del(k) { return this.tx('readwrite', s => s.delete(k)); },
};

/* -- File System Access helpers -- */
async function resolveDir(root, path, create) {
  const parts = path.split('/'); const name = parts.pop(); let d = root;
  for (const p of parts) d = await d.getDirectoryHandle(p, { create });
  return { dir: d, name };
}
async function writeFileAt(root, path, data) {
  const { dir, name } = await resolveDir(root, path, true);
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable(); await w.write(data); await w.close();
}
async function readFileAt(root, path) {
  const { dir, name } = await resolveDir(root, path, false);
  return (await dir.getFileHandle(name)).getFile();
}

/* -- modello dati -- */
const DEF_SETTINGS = {
  ragione: 'FN Prime S.r.l.', piva: '', cf: '', sede: '', pec: '', sdi: '', iban: '', email: '', telefono: '',
  soci: ['Socio 1', 'Socio 2'],
  categorie: ['Carburante', 'Pedaggi e parcheggi', 'Viaggi e trasferte', 'Vitto e alloggio', 'Materiale di consumo',
    'Cancelleria', 'Software e abbonamenti', 'Telefonia e internet', 'Consulenze professionali', 'Spese bancarie',
    'Spese di rappresentanza', 'Imposte e tasse', 'Spese societarie (libri, notaio, CCIAA)', 'Altro'],
  carta: 'Carta di credito aziendale', commercialista: '', emailComm: '', ivaDefault: 22,
  condOfferta: 'Pagamento: bonifico bancario a 30 gg data fattura.\nPrezzi IVA esclusa.',
  ivaRegime: 'Trimestrale', ivaCreditoIniziale: '', ivaCreditoAnno: '',
  lastAutoBackup: '', lastBackup: '',
};
function emptyDb() {
  return {
    meta: { app: 'FN Contabilità', version: 1, created: new Date().toISOString(), updated: '' },
    settings: structuredClone(DEF_SETTINGS),
    clienti: [], fornitori: [], offerte: [], ordini: [], fatture: [], passive: [], spese: [],
    partecipazioni: [], dividendi: [], movbanca: [], saldoBanca: null, ricorrenti: [],
    estratti: {}, rendiconti: [], ivaVers: {},
  };
}
function normalize(d) {
  const e = emptyDb();
  for (const k in e) if (d[k] === undefined) d[k] = e[k];
  d.settings = { ...DEF_SETTINGS, ...d.settings };
  return d;
}
const hasData = d => COLLS.some(c => (d[c] || []).length);
let db = emptyDb();

/* -- unione dati (archivio condiviso: app, altri computer, Claude) --
   base = il file così com'era all'ultima lettura/scrittura di questo computer
   local = i dati in memoria in questo computer
   remote = il file così com'è adesso su disco/OneDrive
   Regola: vince la modifica più recente fatta su ogni singola registrazione; ciò che uno dei due
   non ha toccato viene preso dall'altro. Nessuna registrazione aggiunta da altri va persa. */
const J = v => JSON.stringify(v === undefined ? null : v);
function mergeDb(base, local, remote) {
  const out = { ...remote, meta: { ...remote.meta } };
  const keys = new Set([...Object.keys(base || {}), ...Object.keys(local), ...Object.keys(remote)]);
  for (const k of keys) {
    if (k === 'meta') continue;
    const b = base ? base[k] : undefined, l = local[k], r = remote[k];
    if (Array.isArray(l) || Array.isArray(r)) {
      const isRec = a => Array.isArray(a) && a.every(x => x && typeof x === 'object' && 'id' in x);
      if (!isRec(l || []) || !isRec(r || [])) { out[k] = J(l) !== J(b) ? l : r; continue; }
      const bm = new Map((b || []).map(x => [x.id, x])), lm = new Map((l || []).map(x => [x.id, x])), rm = new Map((r || []).map(x => [x.id, x]));
      const res = [];
      for (const x of r || []) {
        const bx = bm.get(x.id), lx = lm.get(x.id);
        if (lx) {
          const lch = J(lx) !== J(bx), rch = J(x) !== J(bx);
          if (lch && rch && bx) { // modificato da entrambi → unione campo per campo
            const o = { ...x };
            for (const kk of new Set([...Object.keys(lx), ...Object.keys(bx)])) if (J(lx[kk]) !== J(bx[kk])) { if (lx[kk] === undefined) delete o[kk]; else o[kk] = lx[kk]; }
            res.push(o);
          } else res.push(lch ? lx : x);
        }
        else if (bx && J(x) === J(bx)) continue; // cancellato qui e non toccato altrove → resta cancellato
        else res.push(x); // nuovo o modificato altrove → si tiene
      }
      for (const x of l || []) if (!rm.has(x.id) && !bm.has(x.id)) res.push(x); // aggiunto qui
      out[k] = res;
    } else if (l && r && typeof l === 'object' && typeof r === 'object' && ['settings', 'estratti', 'ivaVers'].includes(k)) {
      const o = { ...r };
      for (const kk of new Set([...Object.keys(l), ...Object.keys(b || {})])) {
        if (J(l[kk]) !== J((b || {})[kk])) { if (l[kk] === undefined) delete o[kk]; else o[kk] = l[kk]; }
      }
      out[k] = o;
    } else out[k] = J(l) !== J(b) ? l : r;
  }
  return out;
}

/* -- archiviazione -- */
const DEVICE = (() => { try { let d = localStorage.getItem('fnc.device'); if (!d) { d = 'web-' + Math.random().toString(36).slice(2, 8); localStorage.setItem('fnc.device', d); } return d; } catch (e) { return 'web'; } })();
const Store = {
  dir: null, connected: false, q: Promise.resolve(), base: null, stamp: 0, lastSync: '', syncing: false,
  supported: () => 'showDirectoryPicker' in window,
  async init() {
    try { const s = localStorage.getItem(LS_KEY); if (s) db = normalize(JSON.parse(s)); } catch (e) { console.error(e); }
    try { this.dir = (await idb.get('dir')) || null; } catch (e) { this.dir = null; }
    if (this.dir) {
      try { if (await this.dir.queryPermission({ mode: 'readwrite' }) === 'granted') await this.attach(false); } catch (e) { console.warn(e); }
      if (!this.connected && !DEMO) { this.armAutoReconnect(); this.gate(); }
    }
  },
  async connect() {
    if (DEMO) return uiAlert('Versione di prova', 'Questa è la versione di prova online: i dati restano in questo browser.\nIl salvataggio su file nella cartella dati funziona nell\'app installata sul Mac.');
    if (!this.supported()) { uiAlert('Browser non adatto', 'Il tuo browser non permette di salvare in una cartella.\nApri FN Contabilità con Google Chrome o Microsoft Edge.'); return; }
    let h;
    try { h = await showDirectoryPicker({ id: 'fnbusinessflow', mode: 'readwrite', startIn: 'documents' }); }
    catch (e) { return; }
    this.dir = h; await idb.set('dir', h); await this.attach(true);
  },
  gate() {
    if (document.getElementById('gate')) return;
    const g = document.createElement('div'); g.id = 'gate'; g.className = 'dlg-bg';
    g.innerHTML = `<div class="dlg" role="dialog" aria-modal="true"><div class="dlg-h"><span class="dlg-i">${ic('folder')}</span><b>Apri l'archivio di FN Prime</b></div>
      <p>Per sicurezza Chrome chiede di confermare l'accesso alla cartella <b>${esc(this.dir.name)}</b> ogni volta che apri l'app. Premi il pulsante e poi <b>Consenti</b>.</p>
      <div class="dlg-f"><button class="btn ghost" data-g="0">Più tardi</button><button class="btn primary" data-g="1">${ic('folder')}Apri archivio</button></div></div>`;
    document.body.appendChild(g);
    g.addEventListener('click', async e => {
      const b = e.target.closest('[data-g]'); if (!b) return;
      if (b.dataset.g === '1') { await this.reconnect(); }
      g.remove();
    });
    setTimeout(() => { const b = g.querySelector('[data-g="1"]'); if (b) b.focus(); }, 50);
  },
  armAutoReconnect() {
    // Chrome concede il permesso solo dopo un gesto dell'utente: al primo clic/tasto nell'app chiediamo di ricollegare la cartella
    const once = async () => {
      document.removeEventListener('pointerdown', once, true); document.removeEventListener('keydown', once, true);
      if (this.connected || !this.dir || this.pending) return;
      this.pending = this.dir.requestPermission({ mode: 'readwrite' });
      try { if (await this.pending === 'granted') await this.attach(false); else renderBanner(); } catch (e) { console.warn(e); }
      this.pending = null;
    };
    document.addEventListener('pointerdown', once, true); document.addEventListener('keydown', once, true);
  },
  async reconnect() {
    if (this.pending) return;
    if (!this.dir) return this.connect();
    try { if (await this.dir.requestPermission({ mode: 'readwrite' }) === 'granted') return this.attach(false); } catch (e) { }
    return this.connect();
  },
  async attach(interactive) {
    let fileDb = null;
    try { const t = await (await readFileAt(this.dir, DATA_FILE)).text(); if (t.trim()) fileDb = normalize(JSON.parse(t)); } catch (e) { }
    if (fileDb) {
      const fileNewer = (fileDb.meta.updated || '') >= (db.meta.updated || '');
      if (!hasData(db) || fileNewer) db = fileDb;
      else if (interactive && !(await uiConfirm('Due versioni dei dati', 'Nella cartella esiste già un file dati, ma i dati nel browser sono più recenti. Quali vuoi tenere?', { ok: 'Tieni i dati del browser', cancel: 'Carica il file dalla cartella' }))) db = fileDb;
    }
    this.base = fileDb ? JSON.parse(JSON.stringify(fileDb)) : null;
    this.connected = true;
    await this.migrateIdb();
    await this.save();
    if (interactive) toast('Cartella dati collegata: ' + this.dir.name);
    this.watch();
    render();
  },
  async readRemote() {
    const f = await readFileAt(this.dir, DATA_FILE);
    return { file: f, text: await f.text() };
  },
  watch() {
    if (this.watching) return; this.watching = true;
    const tick = () => { if (this.connected && document.visibilityState === 'visible') this.pull(); };
    setInterval(tick, 20000);
    window.addEventListener('focus', tick);
    document.addEventListener('visibilitychange', tick);
  },
  // controlla se il file è stato cambiato da fuori (Claude, altro computer, OneDrive) e lo unisce
  pull() {
    this.q = this.q.then(async () => {
      if (!this.connected || FORM) return;
      let rr; try { rr = await this.readRemote(); } catch (e) { return; }
      if (rr.file.lastModified === this.stamp) return;
      let remote; try { remote = normalize(JSON.parse(rr.text)); } catch (e) { return; }
      if (this.base && remote.meta.updated === this.base.meta.updated) { this.stamp = rr.file.lastModified; return; }
      db = normalize(mergeDb(this.base, db, remote));
      this.base = JSON.parse(rr.text); this.stamp = rr.file.lastModified; this.lastSync = new Date().toISOString();
      try { localStorage.setItem(LS_KEY, JSON.stringify(db)); } catch (e) { }
      render(); toast('Dati aggiornati: sono arrivate modifiche dall\'archivio condiviso');
    }).catch(e => console.error(e));
    return this.q;
  },
  async migrateIdb() {
    for (const a of allAtts()) {
      if (a.store !== 'idb') continue;
      try { const b = await idb.get('att:' + a.key); if (b) { await writeFileAt(this.dir, a.key, b); await idb.del('att:' + a.key); } a.store = 'dir'; } catch (e) { console.warn(e); }
    }
  },
  save() { this.q = this.q.then(() => this._save()).catch(e => console.error(e)); return this.q; },
  async _save() {
    db.meta.updated = new Date().toISOString();
    const t = today(); let doBackup = false;
    if (this.connected && db.settings.lastAutoBackup !== t) { db.settings.lastAutoBackup = t; doBackup = true; }
    const json = JSON.stringify(db, null, 1);
    try { localStorage.setItem(LS_KEY, json); } catch (e) { toast('Memoria del browser piena: collega la cartella dati', 'err'); }
    if (this.connected && this.dir) {
      try {
        // prima di scrivere rilegge il file: se qualcuno l'ha cambiato nel frattempo, unisce invece di sovrascrivere
        let out = json, merged = false;
        try {
          const rr = await this.readRemote();
          if (rr.text.trim()) {
            const remote = normalize(JSON.parse(rr.text));
            if (!this.base || remote.meta.updated !== this.base.meta.updated) {
              const keepTs = db.meta.updated;
              db = normalize(mergeDb(this.base, db, remote)); db.meta.updated = keepTs; merged = true;
              out = JSON.stringify(db, null, 1);
            }
          }
        } catch (e) { if (e && e.name !== 'NotFoundError') console.warn('lettura prima del salvataggio', e); }
        db.meta.writer = DEVICE; out = JSON.stringify(db, null, 1);
        await writeFileAt(this.dir, DATA_FILE, out);
        try { localStorage.setItem(LS_KEY, out); } catch (e) { }
        this.base = JSON.parse(out); this.lastSync = new Date().toISOString();
        try { this.stamp = (await readFileAt(this.dir, DATA_FILE)).lastModified; } catch (e) { }
        if (merged) { render(); toast('Unite le modifiche arrivate dall\'archivio condiviso'); }
        if (doBackup) { await writeFileAt(this.dir, `backup/FNPrime-backup-${t}.json`, out); await this.prune(); }
      } catch (e) {
        console.error(e); this.connected = false;
        toast('Impossibile scrivere nella cartella dati: ricollegala', 'err');
      }
    }
    renderStorage();
  },
  async prune() {
    const { dir } = await resolveDir(this.dir, 'backup/x', true); const names = [];
    for await (const [n] of dir.entries()) if (n.startsWith('FNPrime-backup-')) names.push(n);
    names.sort(); while (names.length > 90) await dir.removeEntry(names.shift());
  },
};

/* -- allegati -- */
function* allAtts() { for (const c of COLLS) for (const r of db[c]) if (r.allegato && r.allegato.key) yield r.allegato; }
const Att = {
  async put(file, prefix) {
    const safe = file.name.replace(/[^\w.\-]+/g, '_').slice(-80);
    const key = `allegati/${today().slice(0, 4)}/${prefix}-${uid().slice(-6)}-${safe}`;
    const a = { name: file.name, key, size: file.size, type: file.type };
    if (Store.connected) { await writeFileAt(Store.dir, key, file); a.store = 'dir'; }
    else { await idb.set('att:' + key, file); a.store = 'idb'; }
    return a;
  },
  async get(a) {
    if (a.store === 'dir') { if (!Store.connected) throw new Error('Cartella dati non collegata'); return readFileAt(Store.dir, a.key); }
    return idb.get('att:' + a.key);
  },
  async open(a) {
    if (DEMO) return demoOff();
    try {
      const b = await this.get(a); if (!b) return toast('Allegato non trovato', 'err');
      const u = URL.createObjectURL(b); window.open(u, '_blank'); setTimeout(() => URL.revokeObjectURL(u), 120000);
    } catch (e) { toast(e.message || 'Allegato non disponibile', 'err'); }
  },
  async del(a) {
    try {
      if (a.store === 'dir' && Store.connected) { const { dir, name } = await resolveDir(Store.dir, a.key, false); await dir.removeEntry(name); }
      else if (a.store === 'idb') await idb.del('att:' + a.key);
    } catch (e) { }
  },
};

/* -- logiche di dominio -- */
const nameOf = (coll, id) => { const x = db[coll].find(r => r.id === id); return x ? ENT[coll].label(x) : ''; };
const ordFatt = o => sum(db.fatture.filter(f => f.ordineId === o.id), f => num(f.imponibile));
const ordRes = o => r2(num(o.imponibile) - ordFatt(o));
function ordStato(o) {
  if (o.annullato) return ['Annullato', 'b-mute'];
  const f = ordFatt(o), i = num(o.imponibile);
  if (f > 0 && f >= i - 0.005) return ['Fatturato', 'b-ok'];
  if (f > 0) return ['Fatt. parziale', 'b-warn'];
  return ['Da fatturare', 'b-info'];
}
function fattStato(f) { if (f.incassata) return ['Incassata', 'b-ok']; if (f.scadenza && f.scadenza < today()) return ['Scaduta', 'b-err']; return ['Da incassare', 'b-warn']; }
function pasStato(p) { if (isPro(p) && p.pagata) return ['Pagato, attesa fattura', 'b-info']; if (p.pagata) return ['Pagata', 'b-ok']; if (p.scadenza && p.scadenza < today()) return ['Scaduta', 'b-err']; return ['Da pagare', 'b-warn']; }
const OFF_CLS = { Bozza: 'b-mute', Inviata: 'b-info', Accettata: 'b-ok', Rifiutata: 'b-err', Scaduta: 'b-mute' };
const rendBadge = r => isPro(r) ? '<span class="muted">—</span>' : r.rendicontoId ? badge('Inviata al comm.', 'b-ok') : badge('Da rendicontare', 'b-warn');
const clip = r => r.allegato ? `<span class="clip" title="${esc(r.allegato.name)}">${ic('file')}</span>` : '';

function nextNum(coll, date) {
  const y = yearOf(date || today()); let max = 0;
  for (const r of db[coll]) {
    if (yearOf(r.data) !== y) continue;
    const m = coll === 'fatture' ? String(r.numero || '').match(/^\s*(\d+)/) : String(r.numero || '').match(/(\d+)\s*$/);
    if (m) max = Math.max(max, +m[1]);
  }
  const n = max + 1;
  if (coll === 'fatture') return `${n}/${y}`;
  return `${coll === 'offerte' ? 'OFF' : 'ORD'}-${y}-${String(n).padStart(3, '0')}`;
}

function cardMoves() {
  const out = [];
  for (const s of db.spese) if (s.pagamento === PAG_CARTA)
    out.push({ coll: 'spese', r: s, data: s.data, desc: s.descrizione || s.categoria, cat: s.categoria, imp: num(s.totale), chi: s.socio });
  for (const p of db.passive) if (p.pagamento === PAG_CARTA)
    out.push({ coll: 'passive', r: p, data: p.dataPagamento || p.data, desc: `Fatt. ${p.numero || ''} · ${nameOf('fornitori', p.fornitoreId)}`, cat: p.categoria, imp: tot(p), chi: '' });
  return out.sort((a, b) => (a.data || '').localeCompare(b.data || ''));
}

/* -- definizione entità -- */
const ic = n => `<svg class="i"><use href="#${n}"/></svg>`;
const f = (k, l, t = 'text', o = {}) => ({ k, l, t, ...o });
const S = (sec) => ({ sec });
const c = (l, v, cls) => ({ l, v, cls });
const socOpts = () => db.settings.soci.filter(Boolean);
const catOpts = () => db.settings.categorie.filter(Boolean);
const CAT_IC = {
  'Carburante': 'fuel', 'Pedaggi e parcheggi': 'road', 'Viaggi e trasferte': 'plane', 'Vitto e alloggio': 'food', 'Materiale di consumo': 'box',
  'Cancelleria': 'pen', 'Software e abbonamenti': 'laptop', 'Telefonia e internet': 'phone', 'Consulenze professionali': 'users',
  'Spese bancarie': 'bank', 'Spese di rappresentanza': 'star', 'Imposte e tasse': 'building', 'Spese societarie (libri, notaio, CCIAA)': 'file', 'Altro': 'dots',
};
const catIcon = n => CAT_IC[n] || (/carbur|benz|gasol/i.test(n || '') ? 'fuel' : 'tag');
const catShort = n => ({ 'Pedaggi e parcheggi': 'Pedaggi', 'Viaggi e trasferte': 'Viaggi', 'Vitto e alloggio': 'Vitto e alloggio', 'Materiale di consumo': 'Materiale', 'Software e abbonamenti': 'Software', 'Telefonia e internet': 'Telefonia', 'Consulenze professionali': 'Consulenze', 'Spese bancarie': 'Banca', 'Spese di rappresentanza': 'Rappresentanza', 'Imposte e tasse': 'Imposte' }[n] || n);
const catCell = n => n ? `<span class="cc"><i>${ic(catIcon(n))}</i>${esc(n)}</span>` : '<span class="muted">—</span>';
const SEG = {
  [PAG_CARTA]: ['card', 'Carta aziendale', () => (db.settings.carta && db.settings.carta !== DEF_SETTINGS.carta) ? db.settings.carta : 'carta di credito'], [PAG_SOCIO]: ['user', 'Anticipata da socio', () => 'da rimborsare'],
  'Contanti di cassa': ['cash', 'Contanti', () => 'cassa società'], 'Contanti': ['cash', 'Contanti', () => ''], 'Bonifico': ['bank', 'Bonifico', () => 'bancario'],
  'Addebito in conto (RID/SDD)': ['bank', 'Addebito RID', () => 'in conto corrente'],
  'Scontrino': ['receipt', 'Scontrino'], 'Fattura': ['inv', 'Fattura'], 'Ricevuta': ['file', 'Ricevuta'], 'Biglietto / titolo di viaggio': ['plane', 'Biglietto'], 'Altro': ['dots', 'Altro'],
  'Bozza': ['pen', 'Bozza'], 'Inviata': ['send', 'Inviata'], 'Accettata': ['check', 'Accettata'], 'Rifiutata': ['x', 'Rifiutata'], 'Scaduta': ['clock', 'Scaduta'],
};
const pagShort = p => (SEG[p] && SEG[p][1]) || p || '—';
const pagCell = r => r.pagamento === PAG_SOCIO ? (r.rimborsato ? badge('Socio · rimborsata', 'b-ok') : badge('Socio · da rimborsare', 'b-warn'))
  : r.pagamento ? `<span class="cc"><i style="background:var(--mutebg);color:var(--label)">${ic((SEG[r.pagamento] || ['dots'])[0])}</i>${esc(pagShort(r.pagamento))}</span>` : '';
const sumRow = (k, v) => [k, v || '—'];

/* dividendi: regime PEX (art. 89 TUIR) — 95% esclusi, 5% tassato IRES */
const PEX_TASSABILE = 0.05, IRES = 0.24, RIT_SOCI = 0.26;
const DEST_TRATT = 'Trattenuto in FN Prime', DEST_DISTR = 'Distribuito ai soci';
const divImp = r => r2(num(r.importo) * PEX_TASSABILE);
const divTax = r => r2(num(r.importo) * PEX_TASSABILE * IRES);
const divNet = r => r2(num(r.importo) - divTax(r));
const divRit = r => r2(divNet(r) * RIT_SOCI);
const partQuota = id => { const x = db.partecipazioni.find(p => p.id === id); return x ? num(x.quota) : 0; };
const pctIt = n => String(n).replace('.', ',') + '%';
const DIV_MODES = { utile: ['Anno dell\'utile', 'esercizio della partecipata da cui proviene'], delibera: ['Competenza', 'data della delibera: bilancio di FN Prime'], cassa: ['Cassa', 'data di incasso: tasse (IRES 1,2%)'] };
const divMode = () => DIV_MODES[db.settings.divMode] ? db.settings.divMode : 'cassa';
const divYear = (r, m = divMode()) => m === 'utile' ? (num(r.esercizio) || 0) : m === 'delibera' ? yearOf(r.dataDelibera || r.data) : yearOf(r.data);
function divInPeriod(r, from, to, m = divMode()) {
  if (m === 'utile') { const e = num(r.esercizio); return !!e && `${e}-12-31` >= from && `${e}-01-01` <= to; }
  const d = m === 'delibera' ? (r.dataDelibera || r.data) : r.data; return d >= from && d <= to;
}
function divStato(r) { if (r.incassato) return ['Incassato', 'b-ok']; if (r.dataDelibera) return ['Deliberato', 'b-warn']; return ['Previsto', 'b-mute']; }
function partStato(p) { return p.stato === 'Ceduta' ? ['Ceduta', 'b-mute'] : p.stato === 'Attiva' ? ['Attiva', 'b-ok'] : ['In acquisizione', 'b-info']; }
Object.assign(SEG, {
  [DEST_TRATT]: ['building', 'Trattenuto in holding', () => 'imposta effettiva 1,2%'], [DEST_DISTR]: ['users', 'Distribuito ai soci', () => '+ 26% in capo ai soci'],
  'In acquisizione': ['clock', 'In acquisizione'], 'Attiva': ['check', 'Attiva'], 'Ceduta': ['x', 'Ceduta'],
});
function divCalc(r) {
  const l = num(r.importo); if (!l) return '<span class="muted">Inserisci l\'importo del dividendo</span>';
  let h = `${eur(l)} lordo · esente 95% ${eur(l - divImp(r))} · tassabile 5% ${eur(divImp(r))} · IRES 24% <b>${eur(divTax(r))}</b> · netto in holding <b>${eur(divNet(r))}</b>`;
  if (r.destinazione === DEST_DISTR) h += `<br><span style="color:var(--warn)">Se distribuito ai soci persone fisiche: ritenuta 26% ≈ ${eur(divRit(r))}, ai soci ≈ ${eur(r2(divNet(r) - divRit(r)))}</span>`;
  return h;
}

/* conto corrente: movimenti manuali (+1 entrata, -1 uscita) */
const MB_TIPI = {
  'Versamento capitale sociale': 1, 'Versamento soci in conto capitale': 1, 'Finanziamento soci': 1, 'Assegno versato': 1, 'Interessi attivi': 1, 'Altra entrata': 1,
  'Spese tenuta conto': -1, 'Imposta di bollo': -1, 'Commissioni bancarie': -1, 'Interessi passivi': -1, 'Imposte e F24 (non IVA)': -1, 'F24 IVA di periodi precedenti all\'app': -1, 'Restituzione finanziamento soci': -1, 'Prelievo / giroconto': -1, 'Altra uscita': -1,
};
const MB_COSTI = ['Spese tenuta conto', 'Imposta di bollo', 'Commissioni bancarie', 'Interessi passivi'];
const mbSign = r => MB_TIPI[r.tipo] || 1;
const mbCost = r => MB_COSTI.includes(r.tipo) ? num(r.importo) : 0;

/* abbonamenti ricorrenti */
const FREQ = { Mensile: 1, Bimestrale: 2, Trimestrale: 3, Semestrale: 6, Annuale: 12 };
const RIC_FATT = 'Fattura fornitore';
const isRicFatt = r => r.registra === RIC_FATT;
const ricImporto = r => isRicFatt(r) ? tot(r) : num(r.totale);
const ricAnnuo = r => r2(ricImporto(r) * 12 / (FREQ[r.frequenza] || 1));
function ricOccurrences(r, upto, max = 600) {
  const out = []; if (!r.dataInizio) return out;
  const [y0, m0, d0] = r.dataInizio.split('-').map(Number), step = FREQ[r.frequenza] || 1, pad = n => String(n).padStart(2, '0');
  for (let i = 0; i < max; i++) {
    const mm = m0 - 1 + i * step, y = y0 + Math.floor(mm / 12), m = mm % 12, d = Math.min(d0, new Date(y, m + 1, 0).getDate());
    const iso = `${y}-${pad(m + 1)}-${pad(d)}`;
    if (iso > upto || (r.dataFine && iso > r.dataFine)) break;
    out.push(iso);
  }
  return out;
}
const ricNext = r => { const t = today(); return ricOccurrences(r, '9999-12-31', 800).find(d => d > t) || ''; };
const ricPending = r => ricOccurrences(r, today()).filter(d => !(r.generati || []).includes(d) && !(r.saltati || []).includes(d));
function ricPreview(r) {
  if (!r.dataInizio) return '<span class="muted">Indica la data del primo addebito</span>';
  const t = today(), nxt = ricOccurrences(r, '9999-12-31', 800).filter(d => d > t).slice(0, 3), pend = r.attivo ? ricPending(r).length : 0;
  let h = nxt.length ? `Prossimi: ${nxt.map(fd).join(' · ')}` : 'Nessun addebito futuro (data di fine raggiunta)';
  if (pend) h += `<br><span style="color:var(--warn)">Al salvataggio verranno registrati ${pend} addebiti già avvenuti (dal ${fd(ricPending(r)[0])})</span>`;
  if (ricImporto(r)) h += `<br><span class="muted">Costo annuo ${eur(ricAnnuo(r))} · mensile medio ${eur(r2(ricAnnuo(r) / 12))}</span>`;
  return h;
}
function ricCreate(r, d) {
  const base = { id: uid(), data: d, categoria: r.categoria, ricorrenteId: r.id, ivaPct: num(r.ivaPct), detr: r.detr, note: 'Registrata automaticamente dall\'abbonamento "' + (r.descrizione || '') + '". Allega la ricevuta quando arriva.' };
  const desc = `${r.descrizione || 'Abbonamento'} · ${MESI[+d.slice(5, 7) - 1].toLowerCase()} ${d.slice(0, 4)}`;
  if (isRicFatt(r)) {
    const paid = r.pagamento === PAG_CARTA || r.pagamento === 'Addebito in conto (RID/SDD)';
    db.passive.push({ ...base, fornitoreId: r.fornitoreId, numero: '', descrizione: desc, imponibile: num(r.imponibile), pagamento: r.pagamento, scadenza: d, pagata: paid, dataPagamento: paid ? d : '' });
  } else db.spese.push({ ...base, descrizione: desc, esercente: r.esercente, socio: r.socio, tipoDoc: r.tipoDoc || 'Fattura', totale: num(r.totale), pagamento: r.pagamento });
}
async function runRecurring() {
  let n = 0;
  for (const r of db.ricorrenti) {
    if (!r.attivo) continue; r.generati ||= [];
    for (const d of ricPending(r)) { ricCreate(r, d); r.generati.push(d); n++; }
  }
  if (n) { await Store.save(); toast(`Registrati ${n} ${n === 1 ? 'addebito' : 'addebiti'} di abbonamenti ricorrenti`); }
  return n;
}
Object.assign(SEG, {
  'Spesa': ['receipt', 'Spesa', () => 'ricevuta o scontrino'], [RIC_FATT]: ['truck', 'Fattura fornitore', () => 'con numero e IVA'],
  'Mensile': ['cal', 'Mensile'], 'Bimestrale': ['cal', 'Bimestrale'], 'Trimestrale': ['cal', 'Trimestrale'], 'Semestrale': ['cal', 'Semestrale'], 'Annuale': ['cal', 'Annuale'],
});
const ricBadge = r => r.ricorrenteId ? ` <span class="badge b-info" title="Generata da un abbonamento ricorrente">ricorrente</span>` : '';

/* natura dell'operazione quando l'IVA è 0% */
const NATURE_IVA = ['Escluso art. 15 (spese anticipate)', 'Esente art. 10', 'Non imponibile (art. 8/9, esportazioni)', 'Fuori campo IVA', 'Reverse charge (inversione contabile)', 'Regime forfettario / minimi'];
const PRO = 'Pro forma';
const isPro = r => r.docTipo === PRO;
Object.assign(SEG, { [PRO]: ['file', 'Pro forma', () => 'documento non fiscale, la fattura arriva dopo il pagamento'], 'Fattura': ['inv', 'Fattura', () => 'documento fiscale (elettronica)'] });
const causaleDef = r => `Saldo ${isPro(r) ? 'pro forma' : 'fattura'} n. ${r.numero || '…'} del ${fd(r.data) || '…'} – ${db.settings.ragione}`;
function bonInfo(r) {
  const fo = db.fornitori.find(x => x.id === r.fornitoreId) || {};
  return `Beneficiario: <b>${esc(fo.nome || '—')}</b><br>IBAN: ${fo.iban ? `<b>${esc(fo.iban.replace(/\s+/g, '').replace(/(.{4})/g, m => m + ' ').trim())}</b>` : '<span style="color:var(--warn)">manca: inseriscilo nell\'anagrafica del fornitore</span>'}<br>Importo: <b>${eur(tot(r))}</b><br>Causale: <b>${esc(r.causale || causaleDef(r))}</b>`;
}
async function proformaToFattura(r) {
  const n = await uiPrompt('Fattura ricevuta', `Numero della fattura elettronica che sostituisce il pro forma n. ${r.numero}.`, { placeholder: 'Es. 128/2026', ok: 'Avanti' }); if (!n || !n.trim()) return;
  const d = await uiPrompt('Data della fattura', 'Data riportata sulla fattura (gg/mm/aaaa).', { value: fd(r.dataPagamento || today()), ok: 'Registra fattura' }); if (d == null) return;
  const m = d.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/), x = db.passive.find(p => p.id === r.id); if (!x) return;
  Object.assign(x, { proformaRif: `${x.numero} del ${fd(x.data)}`, numero: n.trim(), data: m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : today(), docTipo: 'Fattura' });
  await Store.save(); render(); toast('Registrata come fattura: allega il PDF o l\'XML della fattura');
  openForm('passive', x);
}

const DETR_OPTS = ['100%', '40% (auto uso promiscuo)', '0% (indetraibile)'];
const detrDefault = cat => ['Carburante', 'Pedaggi e parcheggi'].includes(cat) ? DETR_OPTS[1] : DETR_OPTS[0];

const ENT = {
  clienti: {
    title: 'Clienti', one: 'cliente', nuovo: 'Nuovo cliente', noYear: true, icon: 'users',
    desc: 'Anagrafica del cliente: verrà proposta in offerte, ordini e fatture.',
    label: r => r.nome || '(senza nome)',
    sort: (a, b) => (a.nome || '').localeCompare(b.nome || ''),
    summary: r => ({ l: 'Fatturato totale', v: eur(sum(db.fatture.filter(x => x.clienteId === r.id), x => num(x.imponibile))), rows: [sumRow('Offerte', String(db.offerte.filter(x => x.clienteId === r.id).length)), sumRow('Ordini', String(db.ordini.filter(x => x.clienteId === r.id).length))] }),
    fields: [S('Anagrafica'), f('nome', 'Ragione sociale', 'text', { req: 1, w: 2, ic: 'building' }), f('piva', 'P.IVA / C.F.'), f('sdi', 'Codice SDI / PEC'), f('indirizzo', 'Indirizzo', 'text', { w: 2, ic: 'pin' }),
      S('Contatti'), f('referente', 'Referente', 'text', { ic: 'user' }), f('email', 'Email', 'text', { ic: 'mail' }), f('telefono', 'Telefono', 'text', { ic: 'phone' }),
      S('Note'), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Ragione sociale', r => `<span class="cc"><i>${ic('building')}</i><b>${esc(r.nome)}</b></span>`), c('P.IVA', r => esc(r.piva)), c('Email', r => esc(r.email)), c('Referente', r => esc(r.referente)),
      c('Fatturato (tot.)', r => eur(sum(db.fatture.filter(x => x.clienteId === r.id), x => num(x.imponibile))), 'num')],
    refs: r => db.offerte.some(x => x.clienteId === r.id) || db.ordini.some(x => x.clienteId === r.id) || db.fatture.some(x => x.clienteId === r.id),
  },
  fornitori: {
    title: 'Fornitori', one: 'fornitore', nuovo: 'Nuovo fornitore', noYear: true, icon: 'building',
    desc: 'Anagrafica del fornitore. La categoria abituale viene proposta in automatico sulle sue fatture.',
    label: r => r.nome || '(senza nome)',
    sort: (a, b) => (a.nome || '').localeCompare(b.nome || ''),
    summary: r => ({ l: 'Acquisti totali', v: eur(sum(db.passive.filter(x => x.fornitoreId === r.id), x => num(x.imponibile))), rows: [sumRow('Categoria', r.categoria), sumRow('Fatture', String(db.passive.filter(x => x.fornitoreId === r.id).length))] }),
    fields: [S('Anagrafica'), f('nome', 'Ragione sociale', 'text', { req: 1, w: 2, ic: 'building' }), f('piva', 'P.IVA / C.F.'), f('iban', 'IBAN', 'text', { ic: 'bank' }), f('indirizzo', 'Indirizzo', 'text', { w: 2, ic: 'pin' }),
      S('Categoria abituale'), f('categoria', 'Categoria', 'tiles', { opts: catOpts, w: 2 }),
      S('Contatti'), f('email', 'Email', 'text', { ic: 'mail', w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Ragione sociale', r => `<span class="cc"><i>${ic('building')}</i><b>${esc(r.nome)}</b></span>`), c('P.IVA', r => esc(r.piva)), c('Categoria', r => catCell(r.categoria)), c('Email', r => esc(r.email)),
      c('Acquisti (tot.)', r => eur(sum(db.passive.filter(x => x.fornitoreId === r.id), x => num(x.imponibile))), 'num')],
    refs: r => db.passive.some(x => x.fornitoreId === r.id),
  },
  offerte: {
    title: 'Offerte', one: 'offerta', nuovo: 'Nuova offerta', autoNum: true, icon: 'file',
    desc: 'Prepara l\'offerta per il cliente. Quando arriva l\'ordine usa "Registra ordine" per collegarlo.',
    label: r => `${r.numero} · ${nameOf('clienti', r.clienteId)}`,
    defaults: () => ({ stato: 'Bozza', ivaPct: db.settings.ivaDefault, descrizione: db.settings.condOfferta }),
    summary: r => ({ l: 'Totale offerta', v: eur(tot(r)), rows: [sumRow('Cliente', nameOf('clienti', r.clienteId)), sumRow('Data', fd(r.data)), sumRow('Stato', r.stato)] }),
    fields: [S('Dati offerta'), f('numero', 'Numero', 'text', { req: 1, ic: 'tag' }), f('data', 'Data', 'date', { req: 1 }), f('clienteId', 'Cliente', 'ref', { ref: 'clienti', req: 1, w: 2, ic: 'users' }),
      f('oggetto', 'Oggetto', 'text', { req: 1, w: 2 }), f('descrizione', 'Descrizione e condizioni', 'textarea', { w: 2, rows: 5 }),
      S('Importi'), f('imponibile', 'Imponibile', 'money', { big: 1 }), f('ivaPct', 'IVA', 'iva'), f('_tot', 'Totale offerta', 'calc', { calc: r => eur(tot(r)) }), f('validita', 'Valida fino al', 'date'),
      S('Stato'), f('stato', 'Stato dell\'offerta', 'seg', { opts: ['Bozza', 'Inviata', 'Accettata', 'Rifiutata', 'Scaduta'], req: 1, w: 2, compact: 1 }),
      S('Documento'), f('allegato', 'Documento offerta (PDF)', 'file', { w: 2 }), f('note', 'Note interne', 'textarea', { w: 2 })],
    cols: [c('Numero', r => `<b>${esc(r.numero)}</b>`), c('Data', r => fd(r.data)), c('Cliente', r => esc(nameOf('clienti', r.clienteId))), c('Oggetto', r => esc(r.oggetto)),
      c('Imponibile', r => eur(num(r.imponibile)), 'num'), c('Stato', r => badge(r.stato, OFF_CLS[r.stato])), c('', clip)],
    chips: [['Tutte', () => true], ['Aperte', r => ['Bozza', 'Inviata'].includes(r.stato)], ['Accettate', r => r.stato === 'Accettata']],
    foot: rows => `<td colspan="4">${rows.length} offerte</td><td class="num">${eur(sum(rows, r => num(r.imponibile)))}</td><td colspan="2"></td>`,
    actions: [{ l: 'Stampa / PDF', i: 'print', fn: printOfferta }, { l: 'Registra ordine', i: 'arrow', fn: offertaToOrdine }],
  },
  ordini: {
    title: 'Ordini clienti (OdA)', one: 'ordine', nuovo: 'Nuovo ordine', autoNum: true, icon: 'cart',
    desc: 'Registra l\'ordine d\'acquisto ricevuto dal cliente e allega il PDF. Da qui emetti le fatture, anche parziali.',
    label: r => `${r.numero}${r.numeroOdA ? ' · OdA ' + r.numeroOdA : ''} · ${nameOf('clienti', r.clienteId)}`,
    defaults: () => ({ ivaPct: db.settings.ivaDefault }),
    summary: r => { const saved = db.ordini.some(o => o.id === r.id); return { l: 'Importo ordine', v: eur(num(r.imponibile)), rows: [sumRow('Cliente', nameOf('clienti', r.clienteId)), sumRow('OdA', r.numeroOdA), sumRow('Fatturato', saved ? eur(ordFatt(r)) : '—'), sumRow('Da fatturare', saved ? eur(ordRes(r)) : eur(num(r.imponibile)))] }; },
    fields: [S('Ordine ricevuto'), f('numero', 'N. interno', 'text', { req: 1, ic: 'tag' }), f('numeroOdA', 'N. ordine del cliente (OdA)', 'text', { req: 1, ic: 'file' }),
      f('data', 'Data ordine', 'date', { req: 1 }), f('clienteId', 'Cliente', 'ref', { ref: 'clienti', req: 1, ic: 'users' }),
      f('offertaId', 'Offerta di riferimento', 'ref', { ref: 'offerte', w: 2, ic: 'file' }), f('oggetto', 'Oggetto', 'text', { req: 1, w: 2 }),
      S('Importi'), f('imponibile', 'Importo ordine (imponibile)', 'money', { req: 1, big: 1 }), f('ivaPct', 'IVA', 'iva'),
      f('consegna', 'Data consegna / scadenza', 'date'), f('_st', 'Situazione fatturazione', 'calc', { calc: r => db.ordini.some(o => o.id === r.id) ? `${eur(ordFatt(r))} fatturati · residuo ${eur(ordRes(r))}` : 'Nessuna fattura' }),
      S('Documento'), f('allegato', 'PDF ordine ricevuto', 'file', { w: 2, hint: 'Carica qui l\'OdA del cliente quando arriva.' }),
      f('annullato', 'Ordine annullato', 'check'), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('N.', r => `<b>${esc(r.numero)}</b>`), c('OdA cliente', r => esc(r.numeroOdA)), c('Data', r => fd(r.data)), c('Cliente', r => esc(nameOf('clienti', r.clienteId))),
      c('Oggetto', r => esc(r.oggetto)), c('Importo', r => eur(num(r.imponibile)), 'num'), c('Da fatturare', r => r.annullato ? '—' : eur(ordRes(r)), 'num'),
      c('Stato', r => badge(...ordStato(r))), c('', clip)],
    chips: [['Tutti', () => true], ['Da fatturare', r => !r.annullato && ordRes(r) > 0.005], ['Fatturati', r => ordStato(r)[0] === 'Fatturato']],
    foot: rows => `<td colspan="5">${rows.length} ordini</td><td class="num">${eur(sum(rows, r => num(r.imponibile)))}</td><td class="num">${eur(sum(rows.filter(r => !r.annullato), ordRes))}</td><td colspan="2"></td>`,
    actions: [{ l: 'Emetti fattura', i: 'arrow', fn: ordineToFattura, show: r => !r.annullato }],
    refs: r => db.fatture.some(x => x.ordineId === r.id),
  },
  fatture: {
    title: 'Fatture emesse', one: 'fattura', nuovo: 'Nuova fattura', autoNum: true, icon: 'inv',
    desc: 'Registra la fattura emessa (inviata allo SDI col tuo programma) e segui l\'incasso.',
    label: r => `Fatt. ${r.numero} · ${nameOf('clienti', r.clienteId)}`,
    defaults: () => ({ ivaPct: db.settings.ivaDefault }),
    summary: r => ({ l: 'Totale documento', v: eur(tot(r)), rows: [sumRow('Cliente', nameOf('clienti', r.clienteId)), sumRow('Imponibile', eur(num(r.imponibile))), sumRow('Scadenza', fd(r.scadenza)), sumRow('Stato', fattStato(r)[0])] }),
    fields: [S('Fattura'), f('numero', 'Numero fattura', 'text', { req: 1, ic: 'tag' }), f('data', 'Data', 'date', { req: 1 }),
      f('clienteId', 'Cliente', 'ref', { ref: 'clienti', req: 1, ic: 'users' }), f('ordineId', 'Ordine (OdA) di riferimento', 'ref', { ref: 'ordini', ic: 'cart' }),
      f('descrizione', 'Descrizione', 'textarea', { w: 2 }),
      S('Importi'), f('imponibile', 'Imponibile', 'money', { req: 1, big: 1 }), f('ivaPct', 'IVA', 'iva'),
      f('natura', 'Motivo IVA 0%', 'select', { opts: NATURE_IVA, show: r => !num(r.ivaPct) }),
      f('_tot', 'Totale documento', 'calc', { calc: r => eur(tot(r)) }), f('scadenza', 'Scadenza pagamento', 'date'),
      S('Stato'), f('inviataSdi', 'Trasmessa allo SDI', 'check'), f('incassata', 'Incassata', 'check'),
      f('dataIncasso', 'Data incasso', 'date', { show: r => r.incassata }),
      S('Documento'), f('allegato', 'PDF / XML fattura', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('N.', r => `<b>${esc(r.numero)}</b>`), c('Data', r => fd(r.data)), c('Cliente', r => esc(nameOf('clienti', r.clienteId))),
      c('Rif. ordine', r => { const o = db.ordini.find(x => x.id === r.ordineId); return o ? esc(o.numeroOdA || o.numero) : '<span class="muted">—</span>'; }),
      c('Imponibile', r => eur(num(r.imponibile)), 'num'), c('IVA', r => eur(ivaOf(r)), 'num'), c('Totale', r => eur(tot(r)), 'num'), c('Scadenza', r => fd(r.scadenza)),
      c('Stato', r => badge(...fattStato(r))), c('', clip)],
    chips: [['Tutte', () => true], ['Da incassare', r => !r.incassata], ['Incassate', r => r.incassata]],
    foot: rows => `<td colspan="4">${rows.length} fatture</td><td class="num">${eur(sum(rows, r => num(r.imponibile)))}</td><td class="num">${eur(sum(rows, ivaOf))}</td><td class="num">${eur(sum(rows, tot))}</td><td colspan="3"></td>`,
  },
  passive: {
    title: 'Fatture fornitori', one: 'fattura fornitore', nuovo: 'Nuova fattura fornitore', icon: 'truck',
    desc: 'Registra la fattura ricevuta dal fornitore, come è stata pagata e allega il PDF/XML.',
    label: r => `${isPro(r) ? 'Pro forma' : 'Fatt.'} ${r.numero || ''} · ${nameOf('fornitori', r.fornitoreId)}`,
    defaults: () => ({ ivaPct: db.settings.ivaDefault, pagamento: 'Bonifico', docTipo: 'Fattura' }),
    summary: r => ({ l: 'Totale da pagare', v: eur(tot(r)), rows: [sumRow('Fornitore', nameOf('fornitori', r.fornitoreId)), sumRow('Categoria', r.categoria), sumRow('Pagamento', pagShort(r.pagamento)), sumRow('IVA a credito', eur(r2(ivaOf(r) * detrOf(r) / 100))), sumRow('Stato', pasStato(r)[0])] }),
    fields: [S('Fornitore e documento'), f('fornitoreId', 'Fornitore', 'ref', { ref: 'fornitori', req: 1, w: 2, ic: 'building' }),
      f('docTipo', 'Tipo di documento', 'seg', { opts: ['Fattura', PRO], w: 2 }),
      f('_pf', 'Pro forma', 'calc', { w: 2, show: isPro, calc: () => '<span style="color:var(--info)">Documento non fiscale: non entra nella liquidazione IVA né nel rendiconto. Quando arriva la fattura elettronica usa il pulsante <b>«Ricevuta la fattura»</b> qui sotto.</span>' }),
      f('numero', 'Numero documento', 'text', { req: 1, ic: 'tag' }), f('data', 'Data documento', 'date', { req: 1 }),
      f('proformaRif', 'Sostituisce il pro forma', 'text', { ic: 'file', show: r => !isPro(r) && !!r.proformaRif }),
      f('descrizione', 'Descrizione', 'text', { w: 2 }),
      S('Categoria'), f('categoria', 'Categoria di costo', 'tiles', { opts: catOpts, w: 2 }),
      S('Importi'), f('imponibile', 'Imponibile (o importo non imponibile)', 'money', { req: 1, big: 1 }), f('ivaPct', 'IVA', 'iva'),
      f('natura', 'Motivo IVA 0%', 'select', { opts: NATURE_IVA, show: r => !num(r.ivaPct) }),
      f('_tot', 'Totale da pagare', 'calc', { calc: r => eur(tot(r)) }), f('scadenza', 'Scadenza', 'date'),
      f('detr', 'IVA detraibile', 'select', { opts: DETR_OPTS, noBlank: 1, show: r => num(r.ivaPct) > 0 }), f('_ivad', 'IVA a credito', 'calc', { show: r => num(r.ivaPct) > 0, calc: r => eur(r2(ivaOf(r) * detrOf(r) / 100)) }),
      S('Pagamento'), f('pagamento', 'Modalità di pagamento', 'seg', { opts: ['Bonifico', PAG_CARTA, 'Addebito in conto (RID/SDD)', 'Contanti'], w: 2 }),
      f('causale', 'Causale del bonifico', 'text', { w: 2, show: r => r.pagamento === 'Bonifico', hint: 'Se la lasci vuota viene proposta quella standard (vedi sotto).' }),
      f('_bon', 'Dati per il bonifico', 'calc', { w: 2, show: r => r.pagamento === 'Bonifico' && !r.pagata, calc: bonInfo }),
      f('pagata', 'Pagata', 'check'), f('dataPagamento', 'Data pagamento', 'date', { show: r => r.pagata }),
      S('Documento'), f('allegato', 'PDF / XML del documento', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    actions: [{ l: 'Ricevuta la fattura', i: 'inv', fn: proformaToFattura, show: r => isPro(r) && db.passive.some(x => x.id === r.id) }],
    cols: [c('Data', r => fd(r.data)), c('N.', r => (r.numero ? `<b>${esc(r.numero)}</b>` : '<span class="muted">da inserire</span>') + (isPro(r) ? ' ' + badge('pro forma', 'b-info') : '') + ricBadge(r)), c('Fornitore', r => esc(nameOf('fornitori', r.fornitoreId))), c('Categoria', r => catCell(r.categoria)),
      c('Imponibile', r => eur(num(r.imponibile)), 'num'), c('IVA', r => `${eur(ivaOf(r))}${ivaOf(r) && detrOf(r) < 100 ? `<br><small class="muted">detraibile ${detrOf(r)}%</small>` : ''}`, 'num'), c('Totale', r => eur(tot(r)), 'num'),
      c('Pagamento', pagCell), c('Stato', r => badge(...pasStato(r))), c('Comm.', rendBadge), c('', clip)],
    chips: [['Tutte', () => true], ['Da pagare', r => !r.pagata], ['Pagate', r => r.pagata], ['Da rendicontare', r => !r.rendicontoId && !isPro(r)], ['Pro forma', isPro]],
    foot: rows => `<td colspan="4">${rows.length} fatture</td><td class="num">${eur(sum(rows, r => num(r.imponibile)))}</td><td class="num">${eur(sum(rows, ivaOf))}</td><td class="num">${eur(sum(rows, tot))}</td><td colspan="4"></td>`,
    onChange: (r, fl) => { if (fl === 'fornitoreId' && !r.categoria) { const fo = db.fornitori.find(x => x.id === r.fornitoreId); if (fo && fo.categoria) return { categoria: fo.categoria, detr: detrDefault(fo.categoria) }; } if (fl === 'categoria') return { detr: detrDefault(r.categoria) }; if (fl === 'pagamento' && r.pagamento === PAG_CARTA) return { pagata: true, dataPagamento: r.dataPagamento || r.data }; },
  },
  spese: {
    title: 'Spese e rimborsi', one: 'spesa', nuovo: 'Nuova spesa', icon: 'receipt', iconOf: r => catIcon(r.categoria),
    desc: 'Registra uno scontrino o una fattura pagata con la carta o anticipata da un socio.',
    label: r => `${fd(r.data)} · ${r.descrizione || r.categoria}`,
    defaults: () => ({ categoria: 'Carburante', tipoDoc: 'Scontrino', pagamento: PAG_CARTA, socio: socOpts()[0] || '', ivaPct: 0, detr: DETR_OPTS[1] }),
    onChange: (r, fl) => { if (fl === 'categoria') return { detr: detrDefault(r.categoria) }; if (fl === 'tipoDoc' && r.tipoDoc === 'Fattura' && !num(r.ivaPct)) return { ivaPct: 22 }; },
    summary: r => ({ l: 'Riepilogo', v: eur(num(r.totale)), rows: [[catShort(r.categoria) || '—', fd(r.data)], sumRow('Pagata con', pagShort(r.pagamento)), sumRow('Socio', r.socio), sumRow('Documento', r.allegato || FORM && FORM.file ? 'allegato ✓' : 'mancante')] }),
    fields: [S('Importo e data'), f('totale', 'Importo pagato', 'money', { req: 1, big: 1, suffix: 'IVA inclusa' }), f('data', 'Data', 'date', { req: 1 }),
      S('Categoria'), f('categoria', 'Categoria', 'tiles', { opts: catOpts, req: 1, w: 2 }),
      S('Dettagli'), f('descrizione', 'Descrizione', 'text', { w: 2, req: 1, hint: 'Es. "Rifornimento – trasferta Milano, incontro cliente X"' }),
      f('esercente', 'Esercente / fornitore', 'text', { ic: 'pin' }), f('socio', 'Socio / persona', 'select', { opts: socOpts, ic: 'user' }),
      f('veicolo', 'Veicolo / targa', 'text', { ic: 'car', show: r => r.categoria === 'Carburante' }), f('km', 'Km percorsi', 'number', { show: r => r.categoria === 'Carburante', suffix: 'km' }),
      S('Pagamento'), f('pagamento', 'Pagata con', 'seg', { opts: [PAG_CARTA, PAG_SOCIO, 'Contanti di cassa', 'Bonifico'], w: 2 }),
      f('rimborsato', 'Rimborsato al socio', 'check', { show: r => r.pagamento === PAG_SOCIO }), f('dataRimborso', 'Data rimborso', 'date', { show: r => r.pagamento === PAG_SOCIO && r.rimborsato }),
      S('Documento'), f('tipoDoc', 'Tipo di documento', 'seg', { opts: ['Scontrino', 'Fattura', 'Ricevuta', 'Biglietto / titolo di viaggio', 'Altro'], w: 2, compact: 1 }),
      f('numeroDoc', 'N. documento', 'text', { ic: 'tag' }), f('ivaPct', 'IVA (se fattura)', 'iva', { show: r => r.tipoDoc === 'Fattura' }),
      f('detr', 'IVA detraibile', 'select', { opts: DETR_OPTS, noBlank: 1, show: r => r.tipoDoc === 'Fattura' && num(r.ivaPct) > 0 }), f('_ivad', 'IVA a credito', 'calc', { show: r => r.tipoDoc === 'Fattura' && num(r.ivaPct) > 0, calc: r => eur(r2(ivaSpesa(r) * detrOf(r) / 100)) }),
      f('allegato', 'Foto / PDF scontrino o fattura', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Data', r => fd(r.data)), c('Categoria', r => catCell(r.categoria)), c('Descrizione', r => esc(r.descrizione) + ricBadge(r)), c('Socio', r => esc(r.socio)),
      c('Doc.', r => esc(pagShort(r.tipoDoc))), c('Pagamento', pagCell),
      c('Importo', r => eur(num(r.totale)), 'num'), c('Comm.', rendBadge), c('', clip)],
    chips: [['Tutte', () => true], ['Con carta', r => r.pagamento === PAG_CARTA], ['Rimborsi da fare', r => r.pagamento === PAG_SOCIO && !r.rimborsato],
      ['Da rendicontare', r => !r.rendicontoId], ['Senza allegato', r => !r.allegato]],
    foot: rows => `<td colspan="6">${rows.length} spese</td><td class="num">${eur(sum(rows, r => num(r.totale)))}</td><td colspan="2"></td>`,
  },
  ricorrenti: {
    title: 'Abbonamenti ricorrenti', one: 'abbonamento', nuovo: 'Nuovo abbonamento', noYear: true, icon: 'refresh',
    desc: 'Una spesa che si ripete (abbonamento Claude, software, telefono, affitto…). L\'app registra da sola ogni addebito alla scadenza. Puoi sospenderla quando vuoi.',
    label: r => r.descrizione || '(senza nome)',
    sort: (a, b) => (b.attivo ? 1 : 0) - (a.attivo ? 1 : 0) || (ricNext(a) || '9').localeCompare(ricNext(b) || '9'),
    defaults: () => ({ attivo: true, registra: 'Spesa', frequenza: 'Mensile', dataInizio: today(), categoria: 'Software e abbonamenti', tipoDoc: 'Fattura', ivaPct: 0, detr: DETR_OPTS[0], pagamento: PAG_CARTA, socio: socOpts()[0] || '' }),
    summary: r => ({ l: 'Costo annuo', v: eur(ricAnnuo(r)), rows: [sumRow('Ogni addebito', eur(ricImporto(r))), sumRow('Frequenza', r.frequenza), sumRow('Prossimo', r.attivo ? fd(ricNext(r)) : 'sospeso'), sumRow('Già registrati', String((r.generati || []).length))] }),
    fields: [S('Abbonamento'), f('descrizione', 'Nome dell\'abbonamento', 'text', { req: 1, w: 2, ic: 'refresh', hint: 'Es. "Claude Pro", "Microsoft 365", "Fibra ufficio"' }),
      f('registra', 'Registra ogni addebito come', 'seg', { opts: ['Spesa', RIC_FATT], w: 2 }),
      f('esercente', 'Fornitore', 'text', { ic: 'pin', show: r => !isRicFatt(r), hint: 'Es. Anthropic' }), f('fornitoreId', 'Fornitore', 'ref', { ref: 'fornitori', ic: 'building', show: isRicFatt }),
      f('categoria', 'Categoria', 'select', { opts: catOpts }),
      S('Importo'), f('totale', 'Importo addebitato (IVA inclusa)', 'money', { big: 1, show: r => !isRicFatt(r) }), f('imponibile', 'Imponibile', 'money', { big: 1, show: isRicFatt }),
      f('ivaPct', 'IVA', 'iva', { hint: 'Fornitori esteri (Claude, Google, Microsoft…): di solito 0%, reverse charge.' }), f('detr', 'IVA detraibile', 'select', { opts: DETR_OPTS, noBlank: 1, show: r => num(r.ivaPct) > 0 }),
      S('Ricorrenza'), f('frequenza', 'Frequenza', 'seg', { opts: Object.keys(FREQ), w: 2, compact: 1 }),
      f('dataInizio', 'Data del primo addebito', 'date', { req: 1, hint: 'Se è nel passato, vengono registrati anche gli addebiti già avvenuti.' }), f('dataFine', 'Ultimo addebito (facoltativo)', 'date'),
      f('_next', 'Addebiti', 'calc', { w: 2, calc: ricPreview }),
      S('Pagamento'), f('pagamento', 'Pagato con', 'seg', { opts: [PAG_CARTA, 'Addebito in conto (RID/SDD)', 'Bonifico'], w: 2 }),
      f('socio', 'Socio di riferimento', 'select', { opts: socOpts, show: r => !isRicFatt(r) }), f('tipoDoc', 'Documento ricevuto', 'select', { opts: ['Fattura', 'Ricevuta', 'Altro'], show: r => !isRicFatt(r) }),
      S('Stato'), f('attivo', 'Attivo: registra automaticamente gli addebiti', 'check', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Abbonamento', r => `<span class="cc"><i>${ic(catIcon(r.categoria))}</i><b>${esc(r.descrizione)}</b></span>`),
      c('Fornitore', r => esc(isRicFatt(r) ? nameOf('fornitori', r.fornitoreId) : r.esercente)), c('Frequenza', r => esc(r.frequenza)),
      c('Importo', r => eur(ricImporto(r)), 'num'), c('Costo annuo', r => eur(ricAnnuo(r)), 'num'),
      c('Prossimo addebito', r => r.attivo ? (ricNext(r) ? fd(ricNext(r)) : '<span class="muted">terminato</span>') : '<span class="muted">—</span>'),
      c('Pagamento', pagCell), c('Registrati', r => String((r.generati || []).length), 'num'),
      c('Attivo', r => `<button type="button" class="sw ${r.attivo ? 'on' : ''}" data-rictoggle="${r.id}" title="${r.attivo ? 'Sospendi' : 'Riattiva'}" aria-label="${r.attivo ? 'Sospendi' : 'Riattiva'}"><i></i></button>`)],
    chips: [['Tutti', () => true], ['Attivi', r => r.attivo], ['Sospesi', r => !r.attivo]],
    foot: rows => `<td colspan="4">${rows.filter(r => r.attivo).length} attivi su ${rows.length}</td><td class="num">${eur(sum(rows.filter(r => r.attivo), ricAnnuo))}</td><td colspan="4"></td>`,
    header: () => ricHeader(),
  },
  movbanca: {
    title: 'Movimenti banca', one: 'movimento', nuovo: 'Nuovo movimento banca', icon: 'bank',
    desc: 'Movimenti del conto che non nascono da fatture o spese: versamenti dei soci, assegni, spese di tenuta conto, bolli, interessi.',
    label: r => `${fd(r.data)} · ${r.tipo}`,
    defaults: () => ({ tipo: db.movbanca.length ? 'Spese tenuta conto' : 'Versamento capitale sociale' }),
    summary: r => ({ l: mbSign(r) > 0 ? 'Entrata in conto' : 'Uscita dal conto', v: (mbSign(r) > 0 ? '+ ' : '− ') + eur(num(r.importo)), rows: [sumRow('Tipo', r.tipo), sumRow('Data', fd(r.data)), sumRow('Socio', r.socio)] }),
    fields: [S('Movimento'), f('tipo', 'Tipo di movimento', 'select', { opts: Object.keys(MB_TIPI), req: 1, w: 2, ic: 'bank' }),
      f('importo', 'Importo', 'money', { req: 1, big: 1 }), f('data', 'Data valuta', 'date', { req: 1 }),
      f('_segno', 'Effetto sul saldo', 'calc', { w: 2, calc: r => mbSign(r) > 0 ? `<span style="color:var(--ok)">Entrata: aumenta il saldo del conto</span>` : `<span style="color:var(--err)">Uscita: riduce il saldo del conto</span>${MB_COSTI.includes(r.tipo) ? ' · conteggiata tra i costi' : ''}` }),
      f('socio', 'Socio', 'select', { opts: socOpts, show: r => /soci|capitale|assegno/i.test(r.tipo || '') }), f('descrizione', 'Descrizione', 'text', { w: 2, hint: 'Es. "Assegno n. 0012345 di Socio A" o "Bollo estratto conto 4° trim."' }),
      S('Documento'), f('allegato', 'Contabile / estratto conto', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Data', r => fd(r.data)), c('Tipo', r => esc(r.tipo)), c('Importo', r => eur(mbSign(r) * num(r.importo)), 'num')],
  },
  partecipazioni: {
    title: 'Partecipazioni', one: 'partecipazione', nuovo: 'Nuova partecipazione', noYear: true, icon: 'pie',
    desc: 'Società di cui FN Prime detiene quote. I dividendi ricevuti vengono collegati qui.',
    label: r => `${r.societa || '(senza nome)'} · ${pctIt(num(r.quota))}`,
    sort: (a, b) => num(b.quota) - num(a.quota),
    defaults: () => ({ stato: 'In acquisizione' }),
    summary: r => ({ l: 'Quota posseduta', v: pctIt(num(r.quota)), rows: [sumRow('Società', r.societa), sumRow('Stato', partStato(r)[0]), sumRow('Valore di carico', num(r.costo) ? eur(num(r.costo)) : ''), sumRow('Dividendi ricevuti', eur(sum(db.dividendi.filter(d => d.partecipazioneId === r.id), d => num(d.importo))))] }),
    fields: [S('Società partecipata'), f('societa', 'Ragione sociale', 'text', { req: 1, w: 2, ic: 'building' }), f('piva', 'P.IVA / C.F.'), f('sede', 'Sede', 'text', { ic: 'pin' }),
      S('Quota'), f('quota', 'Percentuale posseduta', 'number', { req: 1, suffix: '%' }), f('dataIngresso', 'Data di ingresso nel capitale', 'date'),
      f('stato', 'Stato', 'seg', { opts: ['In acquisizione', 'Attiva', 'Ceduta'], w: 2, compact: 1 }),
      f('costo', 'Valore di carico / prezzo pagato', 'money', { hint: 'Costo della partecipazione per FN Prime (utile anche per la futura PEX in caso di cessione).' }), f('dataCessione', 'Data cessione', 'date', { show: r => r.stato === 'Ceduta' }),
      S('Documenti'), f('allegato', 'Atto / visura / patti parasociali', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    cols: [c('Società', r => `<b>${esc(r.societa)}</b>`), c('Quota', r => pctIt(num(r.quota)), 'num'), c('Stato', r => badge(...partStato(r)))],
    refs: r => db.dividendi.some(d => d.partecipazioneId === r.id),
  },
  dividendi: {
    title: 'Partecipazioni e dividendi', one: 'dividendo', nuovo: 'Nuovo dividendo', icon: 'pie',
    desc: 'Dividendo ricevuto da una partecipata. Tenuto separato dai ricavi: in holding è tassato solo sul 5% (1,2% effettivo).',
    label: r => `Dividendo ${nameOf('partecipazioni', r.partecipazioneId)}${r.esercizio ? ' · utile ' + r.esercizio : ''}`,
    defaults: () => ({ partecipazioneId: (db.partecipazioni.find(p => p.stato !== 'Ceduta') || {}).id || '', esercizio: new Date().getFullYear() - 1, destinazione: DEST_TRATT }),
    summary: r => ({ l: 'Dividendo lordo', v: eur(num(r.importo)), rows: [sumRow('Società', nameOf('partecipazioni', r.partecipazioneId)), sumRow('Utile esercizio', r.esercizio ? String(r.esercizio) : ''), sumRow('Imposta 1,2%', eur(divTax(r))), sumRow('Netto in holding', eur(divNet(r)))] }),
    fields: [S('Dividendo'), f('partecipazioneId', 'Società partecipata', 'ref', { ref: 'partecipazioni', req: 1, w: 2, ic: 'pie' }),
      f('esercizio', 'Utile dell\'esercizio', 'number'), f('dataDelibera', 'Data delibera assemblea', 'date'),
      f('data', 'Data incasso (o prevista)', 'date', { req: 1 }), f('incassato', 'Incassato', 'check'),
      S('Importi'), f('utileDistribuito', 'Utile distribuito dalla partecipata (totale)', 'money', { hint: 'Facoltativo: l\'importo spettante viene calcolato con la tua quota.' }),
      f('importo', 'Dividendo spettante a FN Prime (lordo)', 'money', { req: 1, big: 1 }),
      f('_tax', 'Tassazione in holding (PEX)', 'calc', { w: 2, calc: divCalc }),
      S('Destinazione'), f('destinazione', 'Cosa ne fa FN Prime', 'seg', { opts: [DEST_TRATT, DEST_DISTR], w: 2 }),
      S('Documento'), f('allegato', 'Delibera / contabile bancaria', 'file', { w: 2 }), f('note', 'Note', 'textarea', { w: 2 })],
    yearOf: r => divYear(r),
    cols: [c('Società', r => `<span class="cc"><i>${ic('pie')}</i>${esc(nameOf('partecipazioni', r.partecipazioneId))}</span>`), c('Utile', r => esc(r.esercizio || '—')),
      c('Delibera', r => r.dataDelibera ? fd(r.dataDelibera) : '<span class="muted">—</span>'), c('Incasso', r => `${fd(r.data)}${r.incassato ? '' : ' <span class="muted">(prev.)</span>'}`),
      c('Lordo', r => eur(num(r.importo)), 'num'), c('Tassabile 5%', r => eur(divImp(r)), 'num'), c('IRES (1,2%)', r => eur(divTax(r)), 'num'), c('Netto', r => `<b>${eur(divNet(r))}</b>`, 'num'),
      c('Destinazione', r => r.destinazione === DEST_DISTR ? badge('Ai soci', 'b-warn') : badge('In holding', 'b-info')), c('Stato', r => badge(...divStato(r))), c('', clip)],
    sort: (a, b) => divYear(b) - divYear(a) || (b.data || '').localeCompare(a.data || ''),
    chips: [['Tutti', () => true], ['Da incassare', r => !r.incassato], ['Trattenuti in holding', r => r.destinazione !== DEST_DISTR], ['Distribuiti ai soci', r => r.destinazione === DEST_DISTR]],
    foot: rows => `<td colspan="4">${rows.length} dividendi</td><td class="num">${eur(sum(rows, r => num(r.importo)))}</td><td class="num">${eur(sum(rows, divImp))}</td><td class="num">${eur(sum(rows, divTax))}</td><td class="num">${eur(sum(rows, divNet))}</td><td colspan="3"></td>`,
    onChange: (r, fl) => { if ((fl === 'utileDistribuito' || fl === 'partecipazioneId') && num(r.utileDistribuito) > 0 && partQuota(r.partecipazioneId)) return { importo: r2(num(r.utileDistribuito) * partQuota(r.partecipazioneId) / 100) }; },
    header: () => divHeader(),
  },
};

/* azioni di collegamento */
async function offertaToOrdine(o) {
  if (o.stato !== 'Accettata') { o.stato = 'Accettata'; await Store.save(); }
  openForm('ordini', null, { clienteId: o.clienteId, offertaId: o.id, oggetto: o.oggetto, imponibile: o.imponibile, ivaPct: o.ivaPct });
}
async function ordineToFattura(o) {
  const res = ordRes(o);
  if (res <= 0.005 && !(await uiConfirm('Ordine già fatturato', 'L\'ordine risulta già interamente fatturato. Vuoi creare comunque un\'altra fattura?', { ok: 'Crea fattura' }))) return;
  openForm('fatture', null, {
    clienteId: o.clienteId, ordineId: o.id, ivaPct: o.ivaPct, imponibile: res > 0.005 ? res : '',
    descrizione: `${o.oggetto || ''}\nRif. Vs. ordine n. ${o.numeroOdA || o.numero} del ${fd(o.data)}`.trim(),
  });
}
function printOfferta(o) {
  if (DEMO) return demoOff();
  const s = db.settings, cl = db.clienti.find(x => x.id === o.clienteId) || {};
  const logo = new URL('assets/logo-fnprime.png', location.href).href;
  const w = window.open('', '_blank'); if (!w) return toast('Consenti i popup per stampare', 'err');
  w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Offerta ${esc(o.numero)}</title><style>
  body{font:13px/1.5 "Segoe UI",Arial,sans-serif;color:#0f1b3d;margin:40px 48px}
  .h{display:flex;justify-content:space-between;align-items:flex-start;border-bottom:3px solid #1d4ed8;padding-bottom:18px}
  .h img{width:300px}.az{text-align:right;font-size:12px;color:#445}
  h1{font-size:22px;color:#0b1a4a;margin:28px 0 4px}.meta{color:#556}
  .to{margin:22px 0;padding:14px 16px;background:#f3f6fb;border-radius:8px}
  table{width:100%;border-collapse:collapse;margin-top:18px}td{padding:8px 0;border-bottom:1px solid #e3e8f2}td.n{text-align:right}
  tr.t td{font-weight:700;font-size:15px;border-bottom:0;color:#0b1a4a}
  .d{white-space:pre-wrap;margin-top:14px}.f{margin-top:60px;display:flex;justify-content:space-between;color:#556}
  @media print{body{margin:16mm}}</style></head><body>
  <div class="h"><img src="${logo}"><div class="az"><b>${esc(s.ragione)}</b><br>${esc(s.sede)}<br>${s.piva ? 'P.IVA ' + esc(s.piva) + '<br>' : ''}${esc(s.pec || s.email)}</div></div>
  <h1>Offerta n. ${esc(o.numero)}</h1><div class="meta">Data ${fd(o.data)}${o.validita ? ' · Valida fino al ' + fd(o.validita) : ''}</div>
  <div class="to">Spett.le<br><b>${esc(cl.nome || '')}</b><br>${esc(cl.indirizzo || '')}${cl.piva ? '<br>P.IVA ' + esc(cl.piva) : ''}${cl.referente ? '<br>Alla c.a. ' + esc(cl.referente) : ''}</div>
  <b>Oggetto: ${esc(o.oggetto)}</b><div class="d">${esc(o.descrizione)}</div>
  <table><tr><td>Imponibile</td><td class="n">${eur(num(o.imponibile))}</td></tr>
  <tr><td>IVA ${num(o.ivaPct)}%</td><td class="n">${eur(tot(o) - num(o.imponibile))}</td></tr>
  <tr class="t"><td>Totale</td><td class="n">${eur(tot(o))}</td></tr></table>
  <div class="f"><div>${s.iban ? 'IBAN ' + esc(s.iban) : ''}</div><div>${esc(s.ragione)}<br><br>${'_'.repeat(20)}</div></div>
  <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
}

/* -- stato UI -- */
const state = { view: 'controllo', year: String(new Date().getFullYear()), q: '', chip: {}, rend: null };
const TITLES = { controllo: 'Panoramica', dashboard: 'Panoramica (numeri)', carta: 'Carta di credito', rendiconto: 'Rendiconto per il commercialista', iva: 'Liquidazione IVA', banca: 'Conto corrente', impostazioni: 'Impostazioni e backup' };

function go(v) { state.view = v; state.q = ''; $('#q').value = ''; location.hash = v; $('#side').classList.remove('open'); render(); }

function render() {
  const v = state.view, E = ENT[v];
  qsa('#nav a').forEach(a => a.classList.toggle('on', a.dataset.v === v));
  $('#title').textContent = E ? E.title : TITLES[v];
  const nb = $('#newBtn');
  const newFor = E ? v : v === 'carta' ? 'spese' : v === 'banca' ? 'movbanca' : null;
  nb.hidden = !newFor; if (newFor) { nb.innerHTML = ic('plus') + ENT[newFor].nuovo; nb.onclick = () => openForm(newFor, null, v === 'carta' ? { pagamento: PAG_CARTA } : {}); }
  $('#srch').hidden = !E; $('#q').placeholder = E ? 'Cerca in ' + E.title.toLowerCase() + '…' : '';
  $('#year').hidden = v === 'impostazioni' || v === 'rendiconto' || v === 'controllo' || (E && E.noYear);
  renderYears(); renderStorage(); renderBanner(); renderCounts();
  const el = $('#view');
  if (E) el.innerHTML = listView(v);
  else if (v === 'controllo') el.innerHTML = ccView();
  else if (v === 'dashboard') el.innerHTML = dashView();
  else if (v === 'carta') el.innerHTML = cartaView();
  else if (v === 'rendiconto') el.innerHTML = rendView();
  else if (v === 'iva') el.innerHTML = ivaView();
  else if (v === 'banca') el.innerHTML = bancaView();
  else if (v === 'impostazioni') el.innerHTML = settingsView();
  bindView();
}

function renderYears() {
  const ys = new Set([new Date().getFullYear()]);
  for (const c of COLLS) for (const r of db[c]) if (r.data) ys.add(yearOf(r.data));
  if (state.view === 'dividendi') for (const r of db.dividendi) { const dy = divYear(r); if (dy) ys.add(dy); }
  const sel = $('#year');
  sel.innerHTML = [...ys].sort((a, b) => b - a).map(y => `<option ${String(y) === state.year ? 'selected' : ''}>${y}</option>`).join('') + `<option value="all" ${state.year === 'all' ? 'selected' : ''}>Tutti gli anni</option>`;
}
function renderStorage() {
  const el = $('#storage'); if (!el) return;
  const bs = $('#brandSub'); if (bs) bs.textContent = db.settings.ragione || 'FN Prime S.r.l.';
  if (DEMO) { el.innerHTML = `<b><span class="dot w"></span>Versione online</b><div style="margin-top:4px;opacity:.75">${SEED ? 'Dati dal file del ' + fd(SEED.meta.updated.slice(0, 10)) : 'Dati d\'esempio'}, modifiche solo in questo browser</div>`; return; }
  if (Store.connected) el.innerHTML = `<b><span class="dot"></span>Archivio collegato</b><div style="margin-top:4px;opacity:.75">${esc(Store.dir.name)} · salvato ${db.meta.updated ? agoIt(db.meta.updated) : '—'}<br>controllo aggiornamenti ogni 20 s</div>`;
  else el.innerHTML = Store.dir
    ? `<b><span class="dot w"></span>Archivio da ricollegare</b><div style="margin:4px 0;opacity:.75">${esc(Store.dir.name)} · un clic per riaprirlo</div><button class="btn sm primary" data-act="connect">${ic('folder')}Apri archivio</button>`
    : `<b><span class="dot w"></span>Dati solo nel browser</b><button class="btn sm primary" data-act="connect">${ic('folder')}Scegli cartella dati</button>`;
}
function agoIt(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 6e4);
  return m < 1 ? 'adesso' : m < 60 ? m + ' min fa' : m < 1440 ? Math.round(m / 60) + ' h fa' : new Date(iso).toLocaleDateString('it-IT');
}
function renderCounts() {
  { const el = $('[data-count="controllo"]'); if (el) { const t = today(), n = ccItems().filter(i => i.date < t).length; el.textContent = n || ''; el.classList.toggle('r', n > 0); } }
  const set = (k, n, red) => { const el = $(`[data-count="${k}"]`); if (el) { el.textContent = n || ''; el.classList.toggle('r', !!red); } };
  const scad = db.fatture.filter(x => !x.incassata && x.scadenza && x.scadenza < today()).length;
  set('offerte', db.offerte.filter(o => o.stato === 'Inviata').length);
  set('ordini', db.ordini.filter(o => !o.annullato && ordRes(o) > 0.005).length);
  set('fatture', scad || db.fatture.filter(x => !x.incassata).length, scad);
  set('passive', db.passive.filter(p => !p.pagata).length, db.passive.some(p => !p.pagata && p.scadenza && p.scadenza < today()));
  set('spese', db.spese.filter(x => x.pagamento === PAG_SOCIO && !x.rimborsato).length);
  set('rendiconto', [...db.passive, ...db.spese].filter(r => !r.rendicontoId).length);
  set('iva', ivaDue().length, true);
  set('dividendi', db.dividendi.filter(d => !d.incassato && d.dataDelibera).length);
}
function renderBanner() {
  const b = $('#banner'); let h = '';
  if (SEED) { b.innerHTML = `<div class="banner info"><span>${ic('folder')}Versione online con i dati caricati dal file del ${fd(SEED.meta.updated.slice(0, 10))}. Le modifiche fatte qui restano solo in questo browser e non arrivano all'app sul Mac.</span><button class="btn sm" data-act="demoReset">${ic('refresh')}Ricarica dati dal file</button></div>`; return; }
  if (DEMO) { b.innerHTML = `<div class="banner info"><span>${ic('star')}Versione di prova online con dati d'esempio. Puoi inserire e modificare liberamente: i dati restano solo in questo browser. Backup, esportazioni, stampa e allegati funzionano nell'app sul Mac.</span><button class="btn sm" data-act="demoReset">${ic('refresh')}Ripristina esempi</button></div>`; return; }
  if (!Store.connected) h = Store.dir
    ? `<div class="banner"><span>${ic('folder')}Per ricollegare la cartella dati clicca in un punto qualsiasi dell'app e conferma <b>Consenti</b> nella finestra di Chrome (se c'è, scegli <b>Consenti a ogni visita</b>).</span>`
    : `<div class="banner"><span>${ic('alert')}I dati sono salvati solo nel browser. Scegli la cartella <b>FN App/dati</b> per salvarli su file con backup automatici.</span>`;
  if (!Store.connected) h += `<button class="btn sm primary" data-act="connect">${ic('folder')}${Store.dir ? 'Ricollega' : 'Scegli cartella'}</button></div>`;
  else {
    const lb = db.settings.lastBackup; const days = lb ? (Date.now() - new Date(lb)) / 864e5 : 999;
    if (days > 30 && hasData(db)) h = `<div class="banner"><span>${ic('save')}Nessun backup completo esportato ${lb ? 'dal ' + fd(lb) : 'finora'}. Conservane una copia fuori dal PC (chiavetta, cloud).</span><button class="btn sm" data-act="backup">${ic('download')}Scarica backup</button></div>`;
  }
  b.innerHTML = h;
}

function ricHeader() {
  const act = db.ricorrenti.filter(r => r.attivo), ann = sum(act, ricAnnuo);
  const nx = act.map(r => [ricNext(r), r]).filter(x => x[0]).sort((a, b) => a[0].localeCompare(b[0]))[0];
  const in30 = act.flatMap(r => ricOccurrences(r, (() => { const d = new Date(); d.setDate(d.getDate() + 30); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); })()).filter(d => d > today()).map(() => ricImporto(r)));
  return `<div class="kpis">
    ${kpiBox('Costo mensile medio', eur(r2(ann / 12)), act.length + ' abbonamenti attivi', '', 'refresh', 1)}
    ${kpiBox('Costo annuo', eur(ann), 'somma degli abbonamenti attivi', '#c0262d', 'cal')}
    ${kpiBox('Prossimi 30 giorni', eur(sum(in30, x => x)), in30.length + ' addebiti previsti', '#d97706', 'clock')}
    ${kpiBox('Prossimo addebito', nx ? fd(nx[0]) : '—', nx ? esc(nx[1].descrizione) + ' · ' + eur(ricImporto(nx[1])) : 'nessuno', '#0b1a4a', 'card')}
  </div>
  <div class="note" style="background:var(--infobg);border-color:#d5e1ff;color:var(--navy)"><b>Come funziona.</b> Alla data di ogni addebito l'app crea da sola la spesa (o la fattura fornitore) con importo, categoria e pagamento dell'abbonamento, segnata come <b>ricorrente</b>: tu devi solo allegare la ricevuta e correggere l'importo se è cambiato (es. cambio dollaro/euro). Con l'interruttore <b>Attivo</b> sospendi o riattivi l'abbonamento; gli addebiti già registrati restano.</div>`;
}
function divHeader() {
  const y = state.year === 'all' ? null : +state.year, m = divMode(), rows = db.dividendi.filter(r => !y || divYear(r) === y);
  const ml = { utile: 'sull\'utile ', delibera: 'di competenza ', cassa: 'incassati nel ' }[m];
  const lordo = sum(rows, r => num(r.importo)), tax = sum(rows, divTax);
  const parts = [...db.partecipazioni].sort(ENT.partecipazioni.sort);
  const card = p => `<div class="pcard" data-edit="partecipazioni:${p.id}"><div class="pq" style="--q:${num(p.quota)}">${pctIt(num(p.quota))}</div><div class="pn"><b>${esc(p.societa)}</b>${badge(...partStato(p))}
    <small>${p.dataIngresso ? (p.dataIngresso > today() ? 'ingresso previsto il ' : 'socio dal ') + fd(p.dataIngresso) : 'data di ingresso da definire'}${num(p.costo) ? ' · valore di carico ' + eur(num(p.costo)) : ''}</small>
    <small>Dividendi ricevuti: <b>${eur(sum(db.dividendi.filter(d => d.partecipazioneId === p.id && d.incassato), d => num(d.importo)))}</b></small></div></div>`;
  return `<div class="card"><div class="mh"><h3><span class="hi">${ic('pie')}</span>Partecipazioni di FN Prime</h3><button class="btn sm" data-new="partecipazioni">${ic('plus')}Nuova partecipazione</button></div>
    ${parts.length ? `<div class="pgrid">${parts.map(card).join('')}</div>` : '<div class="muted">Nessuna partecipazione registrata.</div>'}</div>
  <div class="card modebar"><span class="ml">Anno riferito a</span><div class="segs compact" style="--n:3">${Object.entries(DIV_MODES).map(([k, v]) => `<button type="button" class="seg ${k === m ? 'on' : ''}" data-divmode="${k}"><span><b>${v[0]}</b><small>${v[1]}</small></span></button>`).join('')}</div></div>
  <div class="kpis">
    ${kpiBox('Dividendi ' + (y ? ml + y : 'totali'), eur(lordo), rows.length + ' dividendi · lordo', '', 'pie', 1)}
    ${kpiBox('Quota esente (95%)', eur(r2(lordo - sum(rows, divImp))), 'esclusa dal reddito della holding', '#0f8a4b', 'check')}
    ${kpiBox('IRES stimata (1,2%)', eur(tax), '24% sul 5% tassabile', '#c0262d', 'percent')}
    ${kpiBox('Netto in holding', eur(r2(lordo - tax)), sum(rows.filter(r => !r.incassato), r => num(r.importo)) ? eur(sum(rows.filter(r => !r.incassato), r => num(r.importo))) + ' ancora da incassare' : 'tutto incassato', '#0b1a4a', 'building')}
  </div>
  <div class="note"><b>Le tre date.</b> L'<b>anno dell'utile</b> indica da quale esercizio della partecipata proviene il dividendo (es. utile 2026). In bilancio FN Prime lo rileva per <b>competenza</b> alla data della delibera di distribuzione (di solito l'anno dopo). Ai fini IRES il dividendo è tassato per <b>cassa</b>, nell'anno dell'incasso: per il calcolo dell'imposta usa questo criterio.<br><b>Come sono tassati.</b> I dividendi che FN Prime riceve da società partecipate sono esclusi dal reddito per il 95% (art. 89 TUIR): l'IRES al 24% si applica solo sul 5%, cioè un'imposta effettiva dell'1,2%, finché restano in holding. Se poi FN Prime li distribuisce ai soci persone fisiche, su quella distribuzione si applica in più la ritenuta del 26%. Stima indicativa: verifica col commercialista.</div>`;
}

/* -- viste -- */
function listView(key) {
  const E = ENT[key];
  let rows = db[key].filter(r => E.noYear || state.year === 'all' || (E.yearOf ? E.yearOf(r) : yearOf(r.data)) === +state.year);
  const chipI = state.chip[key] || 0;
  if (E.chips) rows = rows.filter(E.chips[chipI][1]);
  if (state.q) { const q = state.q.toLowerCase(); rows = rows.filter(r => E.cols.map(c => strip(c.v(r))).join(' ').toLowerCase().includes(q)); }
  rows.sort(E.sort || ((a, b) => (b.data || '').localeCompare(a.data || '') || String(b.numero || '').localeCompare(String(a.numero || ''), 'it', { numeric: true })));
  const head = E.header ? E.header(rows) : '';
  const chips = head + (E.chips ? `<div class="chips">${E.chips.map((ch, i) => `<button class="chip ${i === chipI ? 'on' : ''}" data-chip="${i}">${ch[0]}</button>`).join('')}</div>` : '');
  if (!rows.length) return chips + `<div class="card empty"><div class="ei">${ic(E.icon)}</div><b>${state.q ? 'Nessun risultato' : 'Ancora niente qui'}</b>${state.q ? 'Prova con un\'altra ricerca.' : 'Registra il primo elemento per iniziare.'}<br><br><button class="btn primary" data-new="${key}">${ic('plus')}${E.nuovo}</button></div>`;
  return chips + `<div class="tbl"><table><thead><tr>${E.cols.map(c => `<th class="${c.cls || ''}">${c.l}</th>`).join('')}</tr></thead><tbody>
  ${rows.map(r => `<tr class="click" data-edit="${key}:${r.id}">${E.cols.map(c => `<td class="${c.cls || ''}">${c.v(r)}</td>`).join('')}</tr>`).join('')}
  </tbody>${E.foot ? `<tfoot><tr>${E.foot(rows)}</tr></tfoot>` : ''}</table></div>`;
}

const TODO_C = { fatture: ['#d97706', '#fff3df'], ordini: ['#0891b2', '#e0f7fb'], offerte: ['#1d4ed8', '#eef3ff'], passive: ['#c0262d', '#fde8e9'], spese: ['#a15c00', '#fff3df'], rendiconto: ['#0b1a4a', '#eef1f6'], iva: ['#7c3aed', '#f1ebff'], dividendi: ['#7c3aed', '#f1ebff'] };
function dashView() {
  const y = state.year === 'all' ? null : +state.year, inY = r => !y || yearOf(r.data) === y;
  const F = db.fatture.filter(inY), P = db.passive.filter(inY), S = db.spese.filter(inY);
  const fatturato = sum(F, x => num(x.imponibile)), incassato = sum(F.filter(x => x.incassata), tot);
  const daInc = db.fatture.filter(x => !x.incassata), scad = daInc.filter(x => x.scadenza && x.scadenza < today());
  const costi = r2(sum(P, x => num(x.imponibile)) + sum(S, speseImp) + sum(db.movbanca.filter(inY), mbCost));
  const ordAperti = db.ordini.filter(o => !o.annullato && ordRes(o) > 0.005);
  const ym = today().slice(0, 7), cartaMese = sum(cardMoves().filter(m => (m.data || '').startsWith(ym)), m => m.imp);
  const daRend = [...db.passive, ...db.spese].filter(r => !r.rendicontoId);
  const rimb = db.spese.filter(s => s.pagamento === PAG_SOCIO && !s.rimborsato);
  const DV = db.dividendi.filter(inY), divDaInc = db.dividendi.filter(d => !d.incassato && d.dataDelibera);
  const daPagare = db.passive.filter(p => !p.pagata);
  const offAperte = db.offerte.filter(o => o.stato === 'Inviata');
  const kpi = (l, v, s, col, i, hero) => `<div class="kpi ${hero ? 'hero' : ''}" style="--c:${col || '#1d4ed8'}"><div class="kh"><span class="l">${l}</span><span class="ki">${ic(i || 'chart')}</span></div><div class="v">${v}</div><div class="s">${s || '&nbsp;'}</div></div>`;
  const todo = [];
  if (scad.length) todo.push([`<b>${scad.length}</b> fatture emesse scadute non incassate`, eur(sum(scad, tot)), 'fatture', 1]);
  if (daInc.length - scad.length > 0) todo.push([`${daInc.length - scad.length} fatture emesse da incassare`, eur(sum(daInc.filter(x => !scad.includes(x)), tot)), 'fatture', 1]);
  if (ordAperti.length) todo.push([`${ordAperti.length} ordini con importo da fatturare`, eur(sum(ordAperti, ordRes)), 'ordini', 1]);
  if (offAperte.length) todo.push([`${offAperte.length} offerte inviate in attesa di risposta`, eur(sum(offAperte, x => num(x.imponibile))), 'offerte', 1]);
  if (daPagare.length) todo.push([`${daPagare.length} fatture fornitori da pagare`, eur(sum(daPagare, tot)), 'passive', 1]);
  if (rimb.length) todo.push([`${rimb.length} spese anticipate dai soci da rimborsare`, eur(sum(rimb, x => num(x.totale))), 'spese', 2]);
  { const pf = db.passive.filter(isPro); if (pf.length) todo.push([`${pf.length} pro forma in attesa della fattura${pf.some(x => !x.pagata) ? ' (da pagare)' : ''}`, eur(sum(pf, tot)), 'passive', 4]); }
  if (divDaInc.length) todo.push([`${divDaInc.length} dividendi deliberati da incassare`, eur(sum(divDaInc, d => num(d.importo))), 'dividendi', 1]);
  for (const p of ivaDue()) todo.push([`Versamento IVA ${p.label}${p.scad < today() ? ' <b style="color:var(--err)">scaduto</b>' : ''} · entro il ${fd(p.scad)}`, eur(p.daVersare), 'iva']);
  if (daRend.length) todo.push([`${daRend.length} documenti passivi da inviare al commercialista`, '', 'rendiconto']);
  const last = [...db.fatture.map(r => ['fatture', r, 'Fattura emessa ' + r.numero, tot(r)]), ...db.passive.map(r => ['passive', r, 'Fatt. fornitore · ' + nameOf('fornitori', r.fornitoreId), -tot(r)]),
    ...db.spese.map(r => ['spese', r, r.descrizione || r.categoria, -num(r.totale)]), ...db.ordini.map(r => ['ordini', r, 'Ordine ' + (r.numeroOdA || r.numero) + ' · ' + nameOf('clienti', r.clienteId), null])]
    .sort((a, b) => (b[1].data || '').localeCompare(a[1].data || '')).slice(0, 9);
  const lr = db.rendiconti[db.rendiconti.length - 1];
  return `<div class="kpis">
    ${kpi('Fatturato ' + (y || 'totale'), eur(fatturato), F.length + ' fatture · imponibile', '', 'chart', 1)}
    ${kpi('Incassato', eur(incassato), 'IVA inclusa', '#0f8a4b', 'check')}
    ${kpi('Da incassare', eur(sum(daInc, tot)), scad.length ? `<span style="color:var(--err);font-weight:600">${scad.length} scadute</span>` : 'nessuna scaduta', '#d97706', 'clock')}
    ${kpi('Costi ' + (y || 'totali'), eur(costi), 'fornitori + spese, al netto IVA', '#c0262d', 'truck')}
    ${db.movbanca.length || db.fatture.some(x => x.incassata) ? kpi('Saldo conto corrente', eur(saldoAl(bankMoves(), today())), 'a oggi, dai movimenti', '#0e7490', 'bank') : ''}
    ${kpi('Risultato indicativo', eur(fatturato - costi), 'ricavi − costi (imponibili)', '#0b1a4a', 'star')}
    ${kpi('Ordini da fatturare', eur(sum(ordAperti, ordRes)), ordAperti.length + ' ordini aperti', '#0891b2', 'cart')}
    ${kpi('Carta · ' + MESI[new Date().getMonth()], eur(cartaMese), 'movimenti registrati', '#4f46e5', 'card')}
    ${kpi('Rimborsi soci', eur(sum(rimb, x => num(x.totale))), rimb.length + ' spese da rimborsare', '#a15c00', 'user')}
    ${db.partecipazioni.length || DV.length ? kpi('Dividendi ' + (y || 'totali'), eur(sum(DV, d => num(d.importo))), `fuori dai ricavi · IRES 1,2%: ${eur(sum(DV, divTax))}`, '#7c3aed', 'pie') : ''}
  </div>
  <div class="grid2">
    <div class="card"><h3><span class="hi">${ic('list')}</span>Da fare</h3>${todo.length ? `<ul class="list">${todo.map(t => `<li><span class="li"><i style="background:${TODO_C[t[2]][1]};color:${TODO_C[t[2]][0]}">${ic(ENT[t[2]] ? ENT[t[2]].icon : t[2] === 'iva' ? 'percent' : 'chart')}</i><a data-go="${t[2]}" ${t[3] ? `data-chipset="${t[3]}"` : ''} style="cursor:pointer">${t[0]}</a></span><span class="num">${t[1]}</span></li>`).join('')}</ul>` : `<div class="muted" style="display:flex;gap:8px;align-items:center">${ic('check')}Tutto in ordine.</div>`}
      <hr><div class="muted">Ultimo rendiconto inviato: ${lr ? `${fd(lr.data)} (periodo ${fd(lr.from)} – ${fd(lr.to)})` : 'nessuno'}</div></div>
    <div class="card"><h3><span class="hi">${ic('clock')}</span>Ultimi movimenti</h3>${last.length ? `<ul class="list">${last.map(l => `<li><span class="li"><i style="background:${l[3] == null ? 'var(--infobg)' : l[3] < 0 ? 'var(--warnbg)' : 'var(--okbg)'};color:${l[3] == null ? 'var(--blue)' : l[3] < 0 ? 'var(--warn)' : 'var(--ok)'}">${ic(l[0] === 'spese' ? catIcon(l[1].categoria) : ENT[l[0]].icon)}</i><a data-edit="${l[0]}:${l[1].id}" style="cursor:pointer">${esc(l[2])}<br><small class="muted">${fd(l[1].data)}</small></a></span><span class="num" style="color:${l[3] == null ? 'var(--muted)' : l[3] < 0 ? 'var(--err)' : 'var(--ok)'}">${l[3] == null ? 'ordine' : eur(l[3])}</span></li>`).join('')}</ul>` : `<div class="muted">Nessun movimento. Inizia da <a data-go="impostazioni" style="cursor:pointer">Impostazioni</a> e poi registra la prima offerta o spesa.</div>`}</div>
  </div>`;
}

function cartaView() {
  const moves = cardMoves().filter(m => state.year === 'all' || yearOf(m.data) === +state.year);
  if (!moves.length) return `<div class="card empty"><div class="ei">${ic('card')}</div><b>Nessun movimento con ${esc(db.settings.carta || 'carta di credito')} nel periodo</b><small>Le spese e le fatture fornitori pagate con "${PAG_CARTA}" compaiono qui, raggruppate per mese, per il controllo con l'estratto conto.</small><br><br><button class="btn primary" data-new="spese" data-carta="1">${ic('plus')}Nuova spesa con carta</button></div>`;
  const byM = {}; for (const m of moves) (byM[(m.data || '').slice(0, 7)] ||= []).push(m);
  const yearTot = sum(moves, m => m.imp);
  return `<div class="kpis"><div class="kpi hero"><div class="kh"><span class="l">${esc(db.settings.carta || 'Carta di credito')}</span><span class="ki">${ic('card')}</span></div><div class="v">${eur(yearTot)}</div><div class="s">${moves.length} movimenti nel periodo</div></div>
    <div class="kpi" style="--c:#0f8a4b"><div class="kh"><span class="l">Verificati su estratto conto</span><span class="ki">${ic('check')}</span></div><div class="v">${moves.filter(m => m.r.verificato).length} / ${moves.length}</div><div class="s">spunta i movimenti trovati</div></div>
    <div class="kpi" style="--c:#d97706"><div class="kh"><span class="l">Senza documento</span><span class="ki">${ic('alert')}</span></div><div class="v">${moves.filter(m => !m.r.allegato).length}</div><div class="s">da allegare per il commercialista</div></div></div>` +
    Object.keys(byM).sort().reverse().map(ym => {
      const ms = byM[ym], t = sum(ms, m => m.imp), ec = db.estratti[ym], ok = ms.every(m => m.r.verificato);
      const diff = ec === undefined || ec === '' ? null : r2(num(ec) - t);
      return `<div class="card"><div class="mh"><h3><span class="hi">${ic('cal')}</span>${ymLabel(ym)} ${ok ? badge('Tutto verificato', 'b-ok') : ''}</h3>
      <div class="row"><span class="muted">Addebito da estratto conto</span><input type="number" step="0.01" style="width:130px" data-ec="${ym}" value="${ec ?? ''}">
      ${diff == null ? '' : `<span class="${Math.abs(diff) < 0.01 ? 'diff-ok' : 'diff-ko'}">${Math.abs(diff) < 0.01 ? '✓ quadra' : 'Differenza ' + eur(diff)}</span>`}</div></div>
      <div class="tbl"><table><thead><tr><th>✓</th><th>Data</th><th>Descrizione</th><th>Categoria</th><th>Socio</th><th class="num">Importo</th><th></th></tr></thead><tbody>
      ${ms.map(m => `<tr><td><input type="checkbox" style="width:auto" data-ver="${m.coll}:${m.r.id}" ${m.r.verificato ? 'checked' : ''}></td><td>${fd(m.data)}</td>
        <td><a data-edit="${m.coll}:${m.r.id}" style="cursor:pointer;font-weight:500;text-decoration:none">${esc(m.desc)}</a></td><td>${catCell(m.cat)}</td><td>${esc(m.chi)}</td><td class="num">${eur(m.imp)}</td><td>${m.r.allegato ? clip(m.r) : badge('manca doc.', 'b-warn')}</td></tr>`).join('')}
      </tbody><tfoot><tr><td colspan="5">Totale registrato</td><td class="num">${eur(t)}</td><td></td></tr></tfoot></table></div></div>`;
    }).join('');
}

/* rendiconto */
function rendPeriod(kind) {
  const d = new Date(), y = d.getFullYear(), m = d.getMonth();
  const iso = (Y, M, D) => `${Y}-${String(M + 1).padStart(2, '0')}-${String(D).padStart(2, '0')}`;
  const last = (Y, M) => new Date(Y, M + 1, 0).getDate();
  if (kind === 'mese') return [iso(y, m, 1), iso(y, m, last(y, m))];
  if (kind === 'meseprec') { const Y = m ? y : y - 1, M = m ? m - 1 : 11; return [iso(Y, M, 1), iso(Y, M, last(Y, M))]; }
  if (kind === 'trim') { const q = Math.floor(m / 3) * 3; return [iso(y, q, 1), iso(y, q + 2, last(y, q + 2))]; }
  if (kind === 'trimprec') { let q = Math.floor(m / 3) * 3 - 3, Y = y; if (q < 0) { q = 9; Y--; } return [iso(Y, q, 1), iso(Y, q + 2, last(Y, q + 2))]; }
  if (kind === 'anno') return [iso(y, 0, 1), iso(y, 11, 31)];
  if (kind === 'annoprec') return [iso(y - 1, 0, 1), iso(y - 1, 11, 31)];
}
function rendData() {
  const R = state.rend, inP = r => r.data >= R.from && r.data <= R.to, nuovo = r => !R.solo || !r.rendicontoId;
  return {
    fatt: db.fatture.filter(inP).sort((a, b) => a.data.localeCompare(b.data)),
    pas: db.passive.filter(r => inP(r) && nuovo(r) && !isPro(r)).sort((a, b) => a.data.localeCompare(b.data)),
    pro: db.passive.filter(isPro),
    spe: db.spese.filter(r => inP(r) && nuovo(r)).sort((a, b) => a.data.localeCompare(b.data)),
    div: db.dividendi.filter(r => divInPeriod(r, R.from, R.to)).sort((a, b) => a.data.localeCompare(b.data)),
    mb: db.movbanca.filter(inP).sort((a, b) => a.data.localeCompare(b.data)),
  };
}
function rendView() {
  if (!state.rend) { const [from, to] = rendPeriod('meseprec'); state.rend = { from, to, solo: true }; }
  const R = state.rend, D = rendData();
  const byCat = {}; for (const s of D.spe) byCat[s.categoria] = r2((byCat[s.categoria] || 0) + num(s.totale));
  for (const p of D.pas) byCat[p.categoria || 'Fatture fornitori'] = r2((byCat[p.categoria || 'Fatture fornitori'] || 0) + tot(p));
  const byPag = {}; for (const s of D.spe) byPag[s.pagamento] = r2((byPag[s.pagamento] || 0) + num(s.totale));
  for (const p of D.pas) byPag[p.pagamento] = r2((byPag[p.pagamento] || 0) + tot(p));
  const noDoc = [...D.pas, ...D.spe].filter(r => !r.allegato).length, nPro = D.pro.length;
  const tbl = (head, rows, foot) => rows.length ? `<div class="tbl"><table><thead><tr>${head}</tr></thead><tbody>${rows.join('')}</tbody><tfoot><tr>${foot}</tr></tfoot></table></div>` : '<div class="muted">Nessun documento nel periodo.</div>';
  return `<div class="card"><div class="per">
    <label>Dal <input type="date" data-rend="from" value="${R.from}" style="width:auto"></label>
    <label>Al <input type="date" data-rend="to" value="${R.to}" style="width:auto"></label>
    ${[['mese', 'Mese corrente'], ['meseprec', 'Mese precedente'], ['trim', 'Trimestre'], ['trimprec', 'Trim. precedente'], ['anno', 'Anno'], ['annoprec', 'Anno prec.']].map(p => `<button class="chip" data-per="${p[0]}">${p[1]}</button>`).join('')}
    <label class="row" style="gap:6px"><input type="checkbox" data-rend="solo" ${R.solo ? 'checked' : ''} style="width:auto"> Solo documenti non ancora inviati</label></div>
    <hr><div class="row end">
    ${nPro ? `<span class="badge b-info" title="I pro forma non sono documenti fiscali: entrano nel rendiconto quando li registri come fattura">${nPro} pro forma in attesa di fattura</span>` : ''}
    ${noDoc ? `<span class="badge b-warn">${noDoc} documenti senza allegato</span>` : ''}
    <button class="btn" data-act="xlsx">${ic('download')}Scarica Excel (.xlsx)</button>
    <button class="btn" data-act="rprint">${ic('print')}Stampa / PDF</button>
    <button class="btn" data-act="rcopy" title="Crea nella cartella dati una sottocartella con CSV e tutti gli allegati del periodo">${ic('folder')}Prepara cartella per commercialista</button>
    ${db.settings.emailComm ? `<button class="btn" data-act="rmail">${ic('mail')}Email</button>` : ''}
    <button class="btn primary" data-act="rsend">${ic('send')}Segna come inviato</button></div></div>
  <div class="kpis">
    <div class="kpi" style="--c:#0f8a4b"><div class="kh"><span class="l">Fatture emesse</span><span class="ki">${ic('inv')}</span></div><div class="v">${eur(sum(D.fatt, tot))}</div><div class="s">${D.fatt.length} doc. · imponibile ${eur(sum(D.fatt, x => num(x.imponibile)))}</div></div>
    <div class="kpi" style="--c:#c0262d"><div class="kh"><span class="l">Fatture fornitori</span><span class="ki">${ic('truck')}</span></div><div class="v">${eur(sum(D.pas, tot))}</div><div class="s">${D.pas.length} documenti</div></div>
    <div class="kpi" style="--c:#a15c00"><div class="kh"><span class="l">Spese varie</span><span class="ki">${ic('receipt')}</span></div><div class="v">${eur(sum(D.spe, x => num(x.totale)))}</div><div class="s">${D.spe.length} scontrini / ricevute</div></div>
    ${(() => { const d = ivaDocs(R.from, R.to), deb = sum(d.vend, x => x.iva), cr = sum(d.acq, x => x.iva * x.det / 100), sl = r2(deb - cr); return kpiBox('Saldo IVA del periodo', eur(Math.abs(sl)), `${sl > 0 ? 'a debito' : 'a credito'} · debito ${eur(deb)} − credito ${eur(cr)}`, '#7c3aed', 'percent'); })()}
  </div>
  <div class="grid2"><div class="card"><h3><span class="hi">${ic('tag')}</span>Per categoria</h3><ul class="list">${Object.entries(byCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li><span>${esc(k)}</span><span class="num">${eur(v)}</span></li>`).join('') || '<li class="muted">—</li>'}</ul></div>
  <div class="card"><h3><span class="hi">${ic('card')}</span>Per modalità di pagamento</h3><ul class="list">${Object.entries(byPag).map(([k, v]) => `<li><span>${esc(k || '—')}</span><span class="num">${eur(v)}</span></li>`).join('') || '<li class="muted">—</li>'}</ul></div></div>
  <div class="card"><h3><span class="hi">${ic('inv')}</span>Fatture emesse</h3>${tbl('<th>Data</th><th>N.</th><th>Cliente</th><th class="num">Imponibile</th><th class="num">IVA</th><th class="num">Totale</th><th>Stato</th>',
    D.fatt.map(r => `<tr class="click" data-edit="fatture:${r.id}"><td>${fd(r.data)}</td><td>${esc(r.numero)}</td><td>${esc(nameOf('clienti', r.clienteId))}</td><td class="num">${eur(num(r.imponibile))}</td><td class="num">${eur(tot(r) - num(r.imponibile))}</td><td class="num">${eur(tot(r))}</td><td>${badge(...fattStato(r))}</td></tr>`),
    `<td colspan="3">Totale</td><td class="num">${eur(sum(D.fatt, x => num(x.imponibile)))}</td><td class="num">${eur(sum(D.fatt, x => tot(x) - num(x.imponibile)))}</td><td class="num">${eur(sum(D.fatt, tot))}</td><td></td>`)}</div>
  <div class="card"><h3><span class="hi">${ic('truck')}</span>Fatture fornitori</h3>${tbl('<th>Data</th><th>N.</th><th>Fornitore</th><th>Categoria</th><th>Pagamento</th><th class="num">Imponibile</th><th class="num">Totale</th><th></th>',
    D.pas.map(r => `<tr class="click" data-edit="passive:${r.id}"><td>${fd(r.data)}</td><td>${esc(r.numero)}</td><td>${esc(nameOf('fornitori', r.fornitoreId))}</td><td>${esc(r.categoria)}</td><td>${esc(r.pagamento)}</td><td class="num">${eur(num(r.imponibile))}</td><td class="num">${eur(tot(r))}</td><td>${clip(r)} ${r.rendicontoId ? badge('inviata', 'b-ok') : ''}</td></tr>`),
    `<td colspan="5">Totale</td><td class="num">${eur(sum(D.pas, x => num(x.imponibile)))}</td><td class="num">${eur(sum(D.pas, tot))}</td><td></td>`)}</div>
  <div class="card"><h3><span class="hi">${ic('receipt')}</span>Spese varie (scontrini, carburante, rimborsi)</h3>${tbl('<th>Data</th><th>Categoria</th><th>Descrizione</th><th>Socio</th><th>Doc.</th><th>Pagamento</th><th class="num">Importo</th><th></th>',
    D.spe.map(r => `<tr class="click" data-edit="spese:${r.id}"><td>${fd(r.data)}</td><td>${esc(r.categoria)}</td><td>${esc(r.descrizione)}</td><td>${esc(r.socio)}</td><td>${esc(r.tipoDoc)}</td><td>${esc(r.pagamento)}</td><td class="num">${eur(num(r.totale))}</td><td>${clip(r)} ${r.rendicontoId ? badge('inviata', 'b-ok') : ''}</td></tr>`),
    `<td colspan="6">Totale</td><td class="num">${eur(sum(D.spe, x => num(x.totale)))}</td><td></td>`)}</div>
  ${D.div.length ? `<div class="card"><h3><span class="hi">${ic('pie')}</span>Dividendi da partecipazioni (regime PEX, separati dai ricavi) · criterio: ${DIV_MODES[divMode()][0].toLowerCase()}</h3>${tbl('<th>Data</th><th>Società</th><th>Utile</th><th class="num">Lordo</th><th class="num">Esente 95%</th><th class="num">IRES 1,2%</th><th>Destinazione</th><th>Stato</th>',
    D.div.map(r => `<tr class="click" data-edit="dividendi:${r.id}"><td>${fd(r.data)}</td><td>${esc(nameOf('partecipazioni', r.partecipazioneId))}</td><td>${esc(r.esercizio || '')}</td><td class="num">${eur(num(r.importo))}</td><td class="num">${eur(r2(num(r.importo) - divImp(r)))}</td><td class="num">${eur(divTax(r))}</td><td>${esc(r.destinazione || '')}</td><td>${badge(...divStato(r))}</td></tr>`),
    `<td colspan="3">Totale</td><td class="num">${eur(sum(D.div, x => num(x.importo)))}</td><td class="num">${eur(sum(D.div, x => r2(num(x.importo) - divImp(x))))}</td><td class="num">${eur(sum(D.div, divTax))}</td><td colspan="2"></td>`)}</div>` : ''}
  ${D.mb.length ? `<div class="card"><h3><span class="hi">${ic('bank')}</span>Movimenti bancari registrati a mano (versamenti soci, spese conto, bolli, interessi)</h3>${tbl('<th>Data</th><th>Tipo</th><th>Descrizione</th><th>Socio</th><th class="num">Entrate</th><th class="num">Uscite</th><th></th>',
    D.mb.map(r => `<tr class="click" data-edit="movbanca:${r.id}"><td>${fd(r.data)}</td><td>${esc(r.tipo)}</td><td>${esc(r.descrizione)}</td><td>${esc(r.socio)}</td><td class="num">${mbSign(r) > 0 ? eur(num(r.importo)) : ''}</td><td class="num">${mbSign(r) < 0 ? eur(num(r.importo)) : ''}</td><td>${clip(r)}</td></tr>`),
    `<td colspan="4">Totale</td><td class="num">${eur(sum(D.mb.filter(x => mbSign(x) > 0), x => num(x.importo)))}</td><td class="num">${eur(sum(D.mb.filter(x => mbSign(x) < 0), x => num(x.importo)))}</td><td></td>`)}</div>` : ''}
  ${db.rendiconti.length ? `<div class="card"><h3><span class="hi">${ic('clock')}</span>Storico rendiconti inviati</h3><ul class="list">${[...db.rendiconti].reverse().map(x => `<li><span>${fd(x.data)} · periodo ${fd(x.from)} – ${fd(x.to)} · ${x.n} documenti</span><span class="row"><span class="num">${eur(x.totale)}</span><button class="btn sm danger" data-undo="${x.id}">Annulla invio</button></span></li>`).join('')}</ul></div>` : ''}`;
}
function rendCSV() {
  const D = rendData(), n = v => r2(v).toFixed(2).replace('.', ',');
  const q = v => { const s = String(v ?? '').replace(/\r?\n/g, ' '); return /[;"]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const rows = [['Tipo', 'Data', 'Numero', 'Controparte', 'Descrizione', 'Categoria', 'Pagamento', 'Socio', 'Imponibile', 'IVA', 'Totale', 'Stato', 'Allegato']];
  for (const r of D.fatt) rows.push(['Fattura emessa', fd(r.data), r.numero, nameOf('clienti', r.clienteId), r.descrizione, '', '', '', n(num(r.imponibile)), n(tot(r) - num(r.imponibile)), n(tot(r)), fattStato(r)[0], r.allegato?.name || '']);
  for (const r of D.pas) rows.push(['Fattura fornitore', fd(r.data), r.numero, nameOf('fornitori', r.fornitoreId), r.descrizione, r.categoria, r.pagamento, '', n(num(r.imponibile)), n(tot(r) - num(r.imponibile)), n(tot(r)), pasStato(r)[0], r.allegato?.name || '']);
  for (const r of D.mb) rows.push(['Movimento banca', fd(r.data), '', r.socio || '', r.descrizione || r.tipo, r.tipo, 'Conto corrente', r.socio || '', n(mbSign(r) * num(r.importo)), '0,00', n(mbSign(r) * num(r.importo)), mbSign(r) > 0 ? 'Entrata' : 'Uscita', r.allegato?.name || '']);
  for (const r of D.div) rows.push(['Dividendo (PEX)', fd(r.data), r.esercizio ? 'utile ' + r.esercizio : '', nameOf('partecipazioni', r.partecipazioneId), `Dividendo – esente 95%, IRES su 5% = ${n(divTax(r))}`, 'Dividendi', r.destinazione || '', '', n(num(r.importo)), '0,00', n(num(r.importo)), divStato(r)[0], r.allegato?.name || '']);
  for (const r of D.spe) rows.push(['Spesa ' + (r.tipoDoc || ''), fd(r.data), r.numeroDoc, r.esercente, r.descrizione + (r.km ? ` (${r.km} km${r.veicolo ? ', ' + r.veicolo : ''})` : ''), r.categoria, r.pagamento, r.socio, n(speseImp(r)), n(num(r.totale) - speseImp(r)), n(num(r.totale)), r.pagamento === PAG_SOCIO ? (r.rimborsato ? 'Rimborsata' : 'Da rimborsare') : '', r.allegato?.name || '']);
  return '﻿' + rows.map(r => r.map(q).join(';')).join('\r\n');
}
const rendName = () => `Rendiconto-FNPrime_${state.rend.from}_${state.rend.to}`;
function rendPrint() {
  if (DEMO) return demoOff();
  const w = window.open('', '_blank'); if (!w) return toast('Consenti i popup per stampare', 'err');
  const logo = new URL('assets/logo-fnprime.png', location.href).href;
  const body = $('#view').cloneNode(true);
  body.querySelector('.card').remove(); qsa('button,input', body).forEach(x => x.remove());
  w.document.write(`<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${rendName()}</title><link rel="stylesheet" href="${new URL('style.css', location.href).href}">
  <style>body{display:block;background:#fff;padding:24px}.card,.kpi,.tbl{break-inside:avoid}.kpis{grid-template-columns:repeat(3,1fr)}</style></head><body>
  <div class="row" style="justify-content:space-between;border-bottom:3px solid #1d4ed8;padding-bottom:12px;margin-bottom:16px"><img src="${logo}" style="width:260px">
  <div style="text-align:right"><b>Rendiconto per il commercialista</b><br>${esc(db.settings.ragione)}<br>Periodo ${fd(state.rend.from)} – ${fd(state.rend.to)}</div></div>
  ${body.innerHTML}<script>window.onload=()=>setTimeout(()=>window.print(),400)<\/script></body></html>`);
  w.document.close();
}
/* -- rendiconto Excel (.xlsx) -- */
const XL = { navy: 'FF0B1A4A', blue: 'FF1D4ED8', light: 'FFEEF3FF', zebra: 'FFF7F9FD', line: 'FFD9E0EE', muted: 'FF64708A', warn: 'FFFFF3DF', white: 'FFFFFFFF' };
const XL_EUR = '#,##0.00 "€";[Red]-#,##0.00 "€"', XL_DATE = 'dd/mm/yyyy';
const xDate = s => { if (!s) return null; const [y, m, d] = String(s).split('-').map(Number); return y ? new Date(Date.UTC(y, m - 1, d || 1)) : null; };
const attName = (t, r) => r.allegato ? `${r.data}_${t}_${r.allegato.name.replace(/[^\w.\-]+/g, '_')}` : '';
const xlFill = argb => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });
const xlPay = p => p === PAG_CARTA ? 'Carta di credito' : p === PAG_SOCIO ? 'Anticipata da socio' : (p || '');
function xlSheet(wb, name, cols, rows, sub) {
  const R = state.rend, S = db.settings, n = cols.length;
  const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 4 }], properties: { tabColor: { argb: XL.blue } },
    pageSetup: { paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, printTitlesRow: '4:4', margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } },
    headerFooter: { oddFooter: `&L${S.ragione} · ${name}&RPagina &P di &N` } });
  ws.columns = cols.map(c => ({ width: c.w || 14 }));
  ws.mergeCells(1, 1, 1, n); Object.assign(ws.getCell(1, 1), { value: `${S.ragione} · ${name}`, font: { bold: true, size: 15, color: { argb: XL.navy } } });
  ws.mergeCells(2, 1, 2, n); Object.assign(ws.getCell(2, 1), { value: `Periodo dal ${fd(R.from)} al ${fd(R.to)} · ${rows.length} ${rows.length === 1 ? 'riga' : 'righe'}${sub ? ' · ' + sub : ''}`, font: { size: 10, color: { argb: XL.muted } } });
  ws.getRow(1).height = 24;
  const hr = ws.getRow(4); hr.height = 32;
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1); cell.value = c.h; cell.font = { bold: true, color: { argb: XL.white }, size: 10 }; cell.fill = xlFill(XL.navy);
    cell.alignment = { vertical: 'middle', horizontal: ['eur', 'num', 'pct'].includes(c.t) ? 'right' : 'left', wrapText: true };
  });
  rows.forEach((r, ri) => {
    const row = ws.getRow(5 + ri);
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1); let v = c.k(r);
      if (c.t === 'date') v = xDate(v); else if (['eur', 'num', 'pct'].includes(c.t)) v = (v === '' || v == null) ? null : Number(v); else if (v == null) v = '';
      cell.value = v;
      if (c.t === 'eur') cell.numFmt = XL_EUR; else if (c.t === 'date') cell.numFmt = XL_DATE; else if (c.t === 'pct') cell.numFmt = '0%';
      cell.border = { bottom: { style: 'thin', color: { argb: XL.line } } };
      cell.alignment = { vertical: 'top', wrapText: !!c.wrap, horizontal: ['eur', 'num', 'pct'].includes(c.t) ? 'right' : 'left' };
      if (ri % 2) cell.fill = xlFill(XL.zebra);
      if (c.flag && c.flag(r)) { cell.fill = xlFill(XL.warn); }
    });
  });
  if (rows.length) {
    const last = 4 + rows.length, tr = ws.getRow(last + 1); tr.height = 22;
    cols.forEach((c, i) => {
      const cell = tr.getCell(i + 1);
      if (i === 0) cell.value = 'TOTALE';
      if (c.sum) { const L = ws.getColumn(i + 1).letter; cell.value = { formula: `SUBTOTAL(9,${L}5:${L}${last})`, result: r2(sum(rows, x => num(c.k(x)))) }; cell.numFmt = XL_EUR; cell.alignment = { horizontal: 'right' }; }
      cell.font = { bold: true, color: { argb: XL.navy } }; cell.fill = xlFill(XL.light); cell.border = { top: { style: 'medium', color: { argb: XL.navy } } };
    });
    ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: last, column: n } };
  } else { ws.mergeCells(5, 1, 5, n); Object.assign(ws.getCell(5, 1), { value: 'Nessun documento nel periodo.', font: { italic: true, color: { argb: XL.muted } } }); }
  return ws;
}
async function rendXLSX() {
  if (!window.ExcelJS) throw new Error('la libreria Excel non è stata caricata (manca assets/lib/exceljs.min.js)');
  const D = rendData(), R = state.rend, S = db.settings;
  const wb = new ExcelJS.Workbook(); wb.creator = 'FN Contabilità'; wb.created = new Date(); wb.title = `Rendiconto ${S.ragione} ${fd(R.from)} – ${fd(R.to)}`;

  /* ---- foglio Riepilogo ---- */
  const ws = wb.addWorksheet('Riepilogo', { properties: { tabColor: { argb: XL.navy } }, views: [{ showGridLines: false }],
    pageSetup: { paperSize: 9, orientation: 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 } } });
  ws.columns = [{ width: 44 }, { width: 13 }, { width: 17 }, { width: 16 }, { width: 17 }];
  let row = 1;
  if (window.FN_LOGO_B64) { const img = wb.addImage({ base64: window.FN_LOGO_B64, extension: 'png' }); ws.addImage(img, { tl: { col: 0, row: 0 }, ext: { width: 300, height: 74 } }); row = 6; }
  const put = (r, c, v, o = {}) => { const cell = ws.getCell(r, c); cell.value = v; Object.assign(cell, o); return cell; };
  ws.mergeCells(row, 1, row, 5); put(row, 1, 'Rendiconto contabile per il commercialista', { font: { bold: true, size: 16, color: { argb: XL.navy } } }); ws.getRow(row).height = 26; row++;
  const info = [['Società', S.ragione + (S.piva ? ' · P.IVA ' + S.piva : '')], ['Periodo', `dal ${fd(R.from)} al ${fd(R.to)}`], ['Documenti inclusi', R.solo ? 'solo quelli non ancora inviati' : 'tutti quelli del periodo'], ['Preparato il', fd(today())]];
  if (S.commercialista) info.push(['Destinatario', S.commercialista]);
  for (const [k, v] of info) { put(row, 1, k, { font: { color: { argb: XL.muted } } }); ws.mergeCells(row, 2, row, 5); put(row, 2, v, { font: { bold: true } }); row++; }
  row++;
  const section = (title, heads) => {
    ws.mergeCells(row, 1, row, 5); put(row, 1, title.toUpperCase(), { font: { bold: true, size: 11, color: { argb: XL.blue } }, border: { bottom: { style: 'medium', color: { argb: XL.blue } } } }); ws.getRow(row).height = 22; row++;
    if (heads) { heads.forEach((h, i) => put(row, i + 1, h, { font: { bold: true, size: 10, color: { argb: XL.white } }, fill: xlFill(XL.navy), alignment: { horizontal: i ? 'right' : 'left', vertical: 'middle' } })); ws.getRow(row).height = 20; row++; }
  };
  const line = (vals, opt = {}) => {
    vals.forEach((v, i) => {
      const cell = put(row, i + 1, v); cell.border = { bottom: { style: 'thin', color: { argb: XL.line } } };
      if (i && typeof v === 'number') { cell.numFmt = opt.int && i === 1 ? '0' : XL_EUR; cell.alignment = { horizontal: 'right' }; }
      if (opt.bold) { cell.font = { bold: true, color: { argb: XL.navy } }; cell.fill = xlFill(XL.light); }
      if (opt.warn) cell.fill = xlFill(XL.warn);
    }); row++;
  };
  const ivaSpe = x => r2(num(x.totale) - speseImp(x)), detrSpe = x => r2(ivaSpesa(x) * detrOf(x) / 100), detrPas = x => r2(ivaOf(x) * detrOf(x) / 100);
  section('Sintesi del periodo', ['', 'Documenti', 'Imponibile', 'IVA', 'Totale']);
  line(['Fatture emesse (ricavi)', D.fatt.length, sum(D.fatt, x => num(x.imponibile)), sum(D.fatt, ivaOf), sum(D.fatt, tot)], { int: 1 });
  line(['Fatture fornitori (costi)', D.pas.length, sum(D.pas, x => num(x.imponibile)), sum(D.pas, ivaOf), sum(D.pas, tot)], { int: 1 });
  line(['Spese varie: scontrini, carburante, trasferte', D.spe.length, sum(D.spe, speseImp), sum(D.spe, ivaSpe), sum(D.spe, x => num(x.totale))], { int: 1 });
  const mbCosti = D.mb.filter(x => MB_COSTI.includes(x.tipo));
  if (mbCosti.length) line(['Spese bancarie: tenuta conto, bolli, commissioni', mbCosti.length, sum(mbCosti, x => num(x.importo)), 0, sum(mbCosti, x => num(x.importo))], { int: 1 });
  if (D.div.length) line(['Dividendi da partecipazioni (PEX, non ricavi)', D.div.length, sum(D.div, x => num(x.importo)), 0, sum(D.div, x => num(x.importo))], { int: 1 });
  row++;
  const deb = sum(D.fatt, ivaOf), cr = r2(sum(D.pas, detrPas) + sum(D.spe, detrSpe)), nd = r2(sum(D.pas, ivaOf) + sum(D.spe, ivaSpesa) - cr);
  section('IVA del periodo (per data documento)', ['', '', '', '', 'Importo']);
  line(['IVA a debito sulle fatture emesse', '', '', '', deb]);
  line(['IVA a credito detraibile su acquisti', '', '', '', cr]);
  if (nd) line(['IVA non detraibile (es. auto al 40%): è un costo', '', '', '', nd]);
  line([deb - cr >= 0 ? 'Saldo IVA a debito' : 'Saldo IVA a credito', '', '', '', Math.abs(r2(deb - cr))], { bold: 1 });
  row++;
  const cats = {};
  for (const x of D.pas) { const k = x.categoria || 'Senza categoria'; cats[k] ||= [0, 0, 0, 0]; cats[k][0]++; cats[k][1] += num(x.imponibile); cats[k][2] += ivaOf(x); cats[k][3] += tot(x); }
  for (const x of D.spe) { const k = x.categoria || 'Senza categoria'; cats[k] ||= [0, 0, 0, 0]; cats[k][0]++; cats[k][1] += speseImp(x); cats[k][2] += ivaSpe(x); cats[k][3] += num(x.totale); }
  for (const x of mbCosti) { const k = 'Spese bancarie'; cats[k] ||= [0, 0, 0, 0]; cats[k][0]++; cats[k][1] += num(x.importo); cats[k][3] += num(x.importo); }
  if (Object.keys(cats).length) {
    section('Costi per categoria', ['Categoria', 'Documenti', 'Imponibile', 'IVA', 'Totale']);
    Object.entries(cats).sort((a, b) => b[1][3] - a[1][3]).forEach(([k, v]) => line([k, v[0], r2(v[1]), r2(v[2]), r2(v[3])], { int: 1 }));
    const all = Object.values(cats); line(['Totale costi', all.reduce((s, v) => s + v[0], 0), r2(all.reduce((s, v) => s + v[1], 0)), r2(all.reduce((s, v) => s + v[2], 0)), r2(all.reduce((s, v) => s + v[3], 0))], { bold: 1, int: 1 });
    row++;
  }
  const pays = {};
  for (const x of D.pas) { const k = xlPay(x.pagamento) || 'Non indicato'; pays[k] = r2((pays[k] || 0) + tot(x)); }
  for (const x of D.spe) { const k = xlPay(x.pagamento) || 'Non indicato'; pays[k] = r2((pays[k] || 0) + num(x.totale)); }
  if (Object.keys(pays).length) { section('Uscite per modalità di pagamento', ['Modalità', '', '', '', 'Totale']); Object.entries(pays).forEach(([k, v]) => line([k, '', '', '', v])); row++; }
  if (D.div.length) {
    section('Dividendi (regime PEX, art. 89 TUIR)', ['', '', 'Lordo', 'IRES stimata', 'Netto']);
    line(['Dividendi del periodo (95% esclusi, IRES 24% sul 5%)', '', sum(D.div, x => num(x.importo)), sum(D.div, divTax), sum(D.div, divNet)]); row++;
  }
  const noDoc = [...D.pas, ...D.spe].filter(x => !x.allegato), rimb = D.spe.filter(x => x.pagamento === PAG_SOCIO && !x.rimborsato), nonPag = D.pas.filter(x => !x.pagata), nonInc = D.fatt.filter(x => !x.incassata);
  section('Da verificare', ['', 'N.', '', '', 'Importo']);
  line(['Documenti passivi senza allegato', noDoc.length, '', '', sum(noDoc, x => x.totale != null ? num(x.totale) : tot(x))], { int: 1, warn: noDoc.length > 0 });
  line(['Spese anticipate dai soci ancora da rimborsare', rimb.length, '', '', sum(rimb, x => num(x.totale))], { int: 1, warn: rimb.length > 0 });
  line(['Fatture fornitori non ancora pagate', nonPag.length, '', '', sum(nonPag, tot)], { int: 1 });
  if (D.pro.length) line(['Pro forma in attesa della fattura (esclusi dal rendiconto)', D.pro.length, '', '', sum(D.pro, tot)], { int: 1, warn: 1 });
  line(['Fatture emesse non ancora incassate', nonInc.length, '', '', sum(nonInc, tot)], { int: 1 });
  row++;
  ws.mergeCells(row, 1, row, 5); put(row, 1, 'Il dettaglio di ogni documento è nei fogli successivi. Nella colonna "Allegato" c\'è il nome del file nella cartella preparata per il commercialista. Importi IVA e imposte sono stime da verificare.', { font: { italic: true, size: 9, color: { argb: XL.muted } }, alignment: { wrapText: true, vertical: 'top' } });
  ws.getRow(row).height = 30;

  /* ---- fogli di dettaglio ---- */
  xlSheet(wb, 'Fatture emesse', [
    { h: 'Data', t: 'date', w: 11, k: r => r.data }, { h: 'Numero', w: 10, k: r => r.numero }, { h: 'Cliente', w: 28, wrap: 1, k: r => nameOf('clienti', r.clienteId) },
    { h: 'P.IVA cliente', w: 15, k: r => (db.clienti.find(x => x.id === r.clienteId) || {}).piva || '' },
    { h: 'Rif. ordine cliente', w: 14, k: r => { const o = db.ordini.find(x => x.id === r.ordineId); return o ? (o.numeroOdA || o.numero) : ''; } },
    { h: 'Descrizione', w: 36, wrap: 1, k: r => (r.descrizione || '').replace(/\s*\n\s*/g, ' · ') },
    { h: 'Imponibile', t: 'eur', w: 14, sum: 1, k: r => num(r.imponibile) }, { h: 'Aliquota IVA', t: 'pct', w: 9, k: r => num(r.ivaPct) / 100 },
    { h: 'IVA', t: 'eur', w: 13, sum: 1, k: ivaOf }, { h: 'Totale', t: 'eur', w: 14, sum: 1, k: tot }, { h: 'Scadenza', t: 'date', w: 11, k: r => r.scadenza },
    { h: 'Motivo IVA 0%', w: 18, wrap: 1, k: r => num(r.ivaPct) ? '' : (r.natura || '') }, { h: 'Inviata SDI', w: 9, k: r => r.inviataSdi ? 'Sì' : 'No' }, { h: 'Incassata il', t: 'date', w: 12, k: r => r.incassata ? (r.dataIncasso || '') : '' },
    { h: 'Allegato', w: 34, k: r => attName('Emessa', r) || 'mancante', flag: r => !r.allegato },
  ], D.fatt);
  xlSheet(wb, 'Fatture fornitori', [
    { h: 'Data', t: 'date', w: 11, k: r => r.data }, { h: 'Numero', w: 11, k: r => r.numero }, { h: 'Fornitore', w: 26, wrap: 1, k: r => nameOf('fornitori', r.fornitoreId) },
    { h: 'P.IVA fornitore', w: 15, k: r => (db.fornitori.find(x => x.id === r.fornitoreId) || {}).piva || '' },
    { h: 'Descrizione', w: 30, wrap: 1, k: r => r.descrizione }, { h: 'Categoria', w: 20, k: r => r.categoria },
    { h: 'Imponibile', t: 'eur', w: 14, sum: 1, k: r => num(r.imponibile) }, { h: 'Aliquota IVA', t: 'pct', w: 9, k: r => num(r.ivaPct) / 100 },
    { h: 'Motivo IVA 0%', w: 18, wrap: 1, k: r => num(r.ivaPct) ? '' : (r.natura || '') },
    { h: 'IVA', t: 'eur', w: 12, sum: 1, k: ivaOf }, { h: '% detraibile', t: 'pct', w: 10, k: r => ivaOf(r) ? detrOf(r) / 100 : null },
    { h: 'IVA detraibile', t: 'eur', w: 13, sum: 1, k: detrPas }, { h: 'Totale', t: 'eur', w: 14, sum: 1, k: tot },
    { h: 'Pagamento', w: 17, k: r => xlPay(r.pagamento) }, { h: 'Pagata il', t: 'date', w: 11, k: r => r.pagata ? (r.dataPagamento || r.data) : '' },
    { h: 'Allegato', w: 34, k: r => attName('Fornitore', r) || 'mancante', flag: r => !r.allegato },
  ], D.pas);
  xlSheet(wb, 'Spese', [
    { h: 'Data', t: 'date', w: 11, k: r => r.data }, { h: 'Categoria', w: 20, k: r => r.categoria }, { h: 'Descrizione', w: 34, wrap: 1, k: r => r.descrizione },
    { h: 'Esercente', w: 20, wrap: 1, k: r => r.esercente }, { h: 'Socio', w: 14, k: r => r.socio }, { h: 'Documento', w: 11, k: r => r.tipoDoc }, { h: 'N. doc.', w: 9, k: r => r.numeroDoc },
    { h: 'Pagata con', w: 18, k: r => xlPay(r.pagamento) }, { h: 'Totale pagato', t: 'eur', w: 13, sum: 1, k: r => num(r.totale) },
    { h: 'Imponibile', t: 'eur', w: 13, sum: 1, k: speseImp }, { h: 'IVA', t: 'eur', w: 11, sum: 1, k: ivaSpe }, { h: 'IVA detraibile', t: 'eur', w: 12, sum: 1, k: detrSpe },
    { h: 'Km', t: 'num', w: 7, k: r => r.km || null }, { h: 'Veicolo', w: 11, k: r => r.veicolo },
    { h: 'Rimborso socio', w: 15, k: r => r.pagamento === PAG_SOCIO ? (r.rimborsato ? 'Rimborsato ' + fd(r.dataRimborso) : 'Da rimborsare') : '', flag: r => r.pagamento === PAG_SOCIO && !r.rimborsato },
    { h: 'Allegato', w: 34, k: r => attName('Spesa', r) || 'mancante', flag: r => !r.allegato },
  ], D.spe);
  if (D.div.length) xlSheet(wb, 'Dividendi', [
    { h: 'Società partecipata', w: 26, k: r => (db.partecipazioni.find(x => x.id === r.partecipazioneId) || {}).societa || '' }, { h: 'Quota', t: 'pct', w: 8, k: r => partQuota(r.partecipazioneId) / 100 },
    { h: 'Utile esercizio', t: 'num', w: 10, k: r => num(r.esercizio) || null }, { h: 'Data delibera', t: 'date', w: 12, k: r => r.dataDelibera }, { h: 'Data incasso', t: 'date', w: 12, k: r => r.data },
    { h: 'Incassato', w: 9, k: r => r.incassato ? 'Sì' : 'No' }, { h: 'Lordo', t: 'eur', w: 14, sum: 1, k: r => num(r.importo) },
    { h: 'Esente 95%', t: 'eur', w: 14, sum: 1, k: r => r2(num(r.importo) - divImp(r)) }, { h: 'Imponibile 5%', t: 'eur', w: 13, sum: 1, k: divImp },
    { h: 'IRES 24% (1,2%)', t: 'eur', w: 13, sum: 1, k: divTax }, { h: 'Netto', t: 'eur', w: 14, sum: 1, k: divNet }, { h: 'Destinazione', w: 22, k: r => r.destinazione },
    { h: 'Allegato', w: 30, k: r => attName('Dividendo', r) },
  ], D.div, `criterio: ${DIV_MODES[divMode()][0].toLowerCase()}`);
  if (D.mb.length) xlSheet(wb, 'Banca', [
    { h: 'Data valuta', t: 'date', w: 12, k: r => r.data }, { h: 'Tipo movimento', w: 30, k: r => r.tipo }, { h: 'Descrizione', w: 36, wrap: 1, k: r => r.descrizione },
    { h: 'Socio', w: 14, k: r => r.socio }, { h: 'Entrate', t: 'eur', w: 14, sum: 1, k: r => mbSign(r) > 0 ? num(r.importo) : null },
    { h: 'Uscite', t: 'eur', w: 14, sum: 1, k: r => mbSign(r) < 0 ? num(r.importo) : null }, { h: 'Allegato', w: 30, k: r => attName('Banca', r) },
  ], D.mb, 'movimenti registrati a mano');

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
async function rendExcel() {
  if (DEMO) return demoOff();
  try { const b = await rendXLSX(); download(rendName() + '.xlsx', b); toast('Excel del rendiconto scaricato'); }
  catch (e) { console.error(e); toast('Impossibile creare l\'Excel: ' + e.message, 'err'); }
}

async function rendCopy() {
  if (DEMO) return demoOff();
  if (!Store.connected) return uiAlert('Cartella dati non collegata', 'Per preparare la cartella per il commercialista serve la cartella dati collegata (Chrome o Edge).\nIn alternativa usa "Esporta Excel" e allega i documenti a mano.');
  const D = rendData(), base = `rendiconti/${rendName()}`; let n = 0, miss = 0;
  try { await writeFileAt(Store.dir, `${base}/${rendName()}.xlsx`, await rendXLSX()); } catch (e) { await writeFileAt(Store.dir, `${base}/${rendName()}.csv`, rendCSV()); }
  const items = [...D.fatt.map(r => ['Emessa', r]), ...D.pas.map(r => ['Fornitore', r]), ...D.spe.map(r => ['Spesa', r]), ...D.div.map(r => ['Dividendo', r]), ...D.mb.map(r => ['Banca', r])];
  for (const [t, r] of items) {
    if (!r.allegato) continue;
    try { const b = await Att.get(r.allegato); await writeFileAt(Store.dir, `${base}/allegati/${attName(t, r)}`, b); n++; } catch (e) { miss++; }
  }
  toast(`Cartella pronta: FN App/dati/${base} (${n} allegati${miss ? ', ' + miss + ' non trovati' : ''})`);
}
async function rendSend() {
  const D = rendData(), docs = [...D.pas, ...D.spe];
  if (!docs.length && !D.fatt.length) return toast('Nessun documento nel periodo', 'err');
  if (!(await uiConfirm('Segna come inviato', `${docs.length} documenti passivi e ${D.fatt.length} fatture emesse del periodo ${fd(state.rend.from)} – ${fd(state.rend.to)} verranno segnati come inviati al commercialista.`, { ok: 'Segna come inviato' }))) return;
  const id = uid();
  db.rendiconti.push({ id, data: today(), from: state.rend.from, to: state.rend.to, n: docs.length + D.fatt.length, totale: r2(sum(D.pas, tot) + sum(D.spe, x => num(x.totale))) });
  for (const r of docs) r.rendicontoId = id;
  for (const r of D.fatt) if (!r.rendicontoId) r.rendicontoId = id;
  await Store.save(); toast('Rendiconto registrato'); render();
}

/* -- IVA: liquidazione periodica -- */
const MIN_VERS = 25.82;
const ivaOf = r => r2(tot(r) - num(r.imponibile));
const ivaSpesa = s => s.tipoDoc === 'Fattura' ? r2(num(s.totale) - speseImp(s)) : 0;
const detrOf = r => num((r.detr === '' || r.detr == null) ? detrDefault(r.categoria) : r.detr);
function ivaPeriods(y) {
  const pad = n => String(n).padStart(2, '0'), last = (Y, M) => new Date(Y, M, 0).getDate();
  if (db.settings.ivaRegime === 'Mensile') return Array.from({ length: 12 }, (_, i) => ({
    key: `${y}-M${pad(i + 1)}`, label: `${MESI[i]} ${y}`, short: MESI[i], from: `${y}-${pad(i + 1)}-01`, to: `${y}-${pad(i + 1)}-${last(y, i + 1)}`,
    scad: i === 11 ? `${y + 1}-01-16` : `${y}-${pad(i + 2)}-16`, trim: false }));
  const sc = [`${y}-05-16`, `${y}-08-20`, `${y}-11-16`, `${y + 1}-03-16`];
  return [0, 1, 2, 3].map(q => ({ key: `${y}-T${q + 1}`, label: `${q + 1}° trimestre ${y}`, short: `${q + 1}° trimestre`, from: `${y}-${pad(q * 3 + 1)}-01`,
    to: `${y}-${pad(q * 3 + 3)}-${last(y, q * 3 + 3)}`, scad: sc[q], trim: true, q4: q === 3 }));
}
function ivaDocs(from, to) {
  const inP = r => r.data >= from && r.data <= to;
  const vend = db.fatture.filter(inP).map(r => ({ coll: 'fatture', r, data: r.data, num: r.numero, chi: nameOf('clienti', r.clienteId), imp: num(r.imponibile), iva: ivaOf(r), det: 100 }));
  const acq = [...db.passive.filter(r => inP(r) && !isPro(r)).map(r => ({ coll: 'passive', r, data: r.data, num: r.numero, chi: nameOf('fornitori', r.fornitoreId), imp: num(r.imponibile), iva: ivaOf(r), det: detrOf(r) })),
    ...db.spese.filter(inP).map(r => ({ coll: 'spese', r, data: r.data, num: r.numeroDoc, chi: r.esercente || r.descrizione, imp: speseImp(r), iva: ivaSpesa(r), det: detrOf(r) }))];
  const byDate = (a, b) => a.data.localeCompare(b.data);
  return { vend: vend.filter(x => x.iva).sort(byDate), acq: acq.filter(x => x.iva).sort(byDate) };
}
function ivaYear(y, depth = 0) {
  const s = db.settings, yrs = COLLS.flatMap(c => db[c].map(r => yearOf(r.data))).filter(Boolean);
  const start = num(s.ivaCreditoAnno) || Math.min(y, ...yrs);
  let credit = 0, debt = 0;
  if (y > start && depth < 30) { const p = ivaYear(y - 1, depth + 1); credit = p.endCredit; debt = p.endDebt; }
  else if (y === start) credit = num(s.ivaCreditoIniziale);
  const rows = ivaPeriods(y).map(p => {
    const d = ivaDocs(p.from, p.to);
    const debito = sum(d.vend, x => x.iva), credito = sum(d.acq, x => x.iva * x.det / 100), nonDetr = r2(sum(d.acq, x => x.iva) - credito);
    const prevCredit = credit, prevDebt = debt, saldo = r2(debito - credito - prevCredit + prevDebt);
    const interessi = p.trim && saldo > 0 ? r2(saldo * 0.01) : 0;
    let daVersare = 0, rinviato = 0;
    if (saldo <= 0) { credit = -saldo; debt = 0; }
    else if (saldo + interessi < MIN_VERS && !p.q4) { credit = 0; debt = saldo; rinviato = saldo; }
    else { daVersare = r2(saldo + interessi); credit = 0; debt = 0; }
    return { ...p, d, debito, credito, nonDetr, prevCredit, prevDebt, saldo, interessi: daVersare ? interessi : 0, daVersare, aCredito: saldo < 0 ? -saldo : 0, rinviato, vers: (db.ivaVers || {})[p.key] };
  });
  return { rows, endCredit: credit, endDebt: debt };
}
function ivaStato(p) {
  const t = today();
  if (p.from > t) return ['Da iniziare', 'b-mute'];
  if (p.to >= t) return ['In corso', 'b-info'];
  if (p.daVersare) return p.vers ? [`Versata il ${fd(p.vers.data)}`, 'b-ok'] : p.scad < t ? ['Scaduta', 'b-err'] : ['Da versare', 'b-warn'];
  if (p.aCredito) return ['A credito', 'b-ok'];
  if (p.rinviato) return ['Rinviata (< 25,82 €)', 'b-mute'];
  return ['Nessun importo', 'b-mute'];
}
function ivaDue() {
  const y = new Date().getFullYear();
  return [...ivaYear(y - 1).rows, ...ivaYear(y).rows].filter(p => p.daVersare > 0 && !p.vers && p.to < today()).sort((a, b) => a.scad.localeCompare(b.scad));
}
const kpiBox = (l, v, s, col, i, hero) => `<div class="kpi ${hero ? 'hero' : ''}" style="--c:${col || '#1d4ed8'}"><div class="kh"><span class="l">${l}</span><span class="ki">${ic(i || 'chart')}</span></div><div class="v">${v}</div><div class="s">${s || '&nbsp;'}</div></div>`;
function ivaView() {
  const y = state.year === 'all' ? new Date().getFullYear() : +state.year, t = today();
  const Y = ivaYear(y), rows = Y.rows.filter(p => p.from <= t || p.d.vend.length || p.d.acq.length);
  const deb = sum(Y.rows, p => p.debito), cred = sum(Y.rows, p => p.credito), nd = sum(Y.rows, p => p.nonDetr);
  const due = ivaDue(), next = due[0] || Y.rows.find(p => p.to >= t && p.from <= t);
  if (!state.ivaSel || !Y.rows.some(p => p.key === state.ivaSel)) { const ended = rows.filter(p => p.to < t); state.ivaSel = (ended[ended.length - 1] || rows[rows.length - 1] || Y.rows[0]).key; }
  const sel = Y.rows.find(p => p.key === state.ivaSel);
  const prev = p => p.prevCredit ? `<span style="color:var(--ok)">− ${eur(p.prevCredit)}</span>` : p.prevDebt ? `+ ${eur(p.prevDebt)}` : '<span class="muted">—</span>';
  const res = p => p.daVersare ? `<b>${eur(p.daVersare)}</b>` : p.aCredito ? `<span style="color:var(--ok);font-weight:600">${eur(p.aCredito)} a credito</span>` : '<span class="muted">—</span>';
  const docT = (list, acq) => list.length ? `<div class="tbl"><table><thead><tr><th>Data</th><th>N.</th><th>${acq ? 'Fornitore / esercente' : 'Cliente'}</th><th class="num">Imponibile</th><th class="num">IVA</th>${acq ? '<th class="num">Detraibile</th>' : ''}</tr></thead><tbody>
    ${list.map(x => `<tr class="click" data-edit="${x.coll}:${x.r.id}"><td>${fd(x.data)}</td><td>${esc(x.num || '—')}</td><td>${esc(x.chi)}</td><td class="num">${eur(x.imp)}</td><td class="num">${eur(x.iva)}</td>${acq ? `<td class="num">${eur(r2(x.iva * x.det / 100))}${x.det < 100 ? ` <span class="muted">(${x.det}%)</span>` : ''}</td>` : ''}</tr>`).join('')}
    </tbody><tfoot><tr><td colspan="3">Totale</td><td class="num">${eur(sum(list, x => x.imp))}</td><td class="num">${eur(sum(list, x => x.iva))}</td>${acq ? `<td class="num">${eur(sum(list, x => r2(x.iva * x.det / 100)))}</td>` : ''}</tr></tfoot></table></div>` : '<div class="muted">Nessun documento con IVA nel periodo.</div>';
  return `<div class="kpis">
    ${kpiBox(due.length ? 'Prossimo versamento' : 'Periodo in corso', next ? eur(next.daVersare || Math.max(0, next.saldo)) : eur(0), next ? `${esc(next.label)} · ${next.daVersare ? 'entro il ' + fd(next.scad) : 'stima a oggi'}` : 'nessun versamento in sospeso', '', 'percent', 1)}
    ${kpiBox('IVA a debito ' + y, eur(deb), 'sulle fatture emesse', '#c0262d', 'inv')}
    ${kpiBox('IVA a credito ' + y, eur(cred), nd ? `detraibile · ${eur(nd)} non detraibile` : 'detraibile sugli acquisti', '#0f8a4b', 'truck')}
    ${kpiBox('Saldo ' + y, eur(Math.abs(deb - cred)), deb - cred > 0 ? 'a debito (prima dei crediti riportati)' : 'a credito', '#0b1a4a', 'chart')}
  </div>
  <div class="card"><div class="mh"><h3><span class="hi">${ic('percent')}</span>Liquidazioni ${db.settings.ivaRegime === 'Mensile' ? 'mensili' : 'trimestrali'} ${y}</h3>
    <span class="muted">Regime: ${db.settings.ivaRegime || 'Trimestrale'} · <a data-go="impostazioni" style="cursor:pointer">cambia in Impostazioni</a></span></div>
  <div class="tbl"><table class="ivat"><thead><tr><th>Periodo</th><th class="num">IVA a debito</th><th class="num">IVA a credito</th><th class="num">Riporto</th><th class="num">Saldo</th>${db.settings.ivaRegime === 'Mensile' ? '' : '<th class="num">Interessi 1%</th>'}<th class="num">Risultato</th><th>Scadenza</th><th>Stato</th><th></th></tr></thead><tbody>
  ${rows.map(p => `<tr class="click ${p.key === state.ivaSel ? 'sel' : ''}" data-ivasel="${p.key}"><td><b>${esc(p.short)}</b><br><small class="muted">${fd(p.from).slice(0, 5)} – ${fd(p.to).slice(0, 5)}</small></td>
    <td class="num">${eur(p.debito)}</td><td class="num">${eur(p.credito)}</td><td class="num">${prev(p)}</td><td class="num">${eur(p.saldo)}</td>${db.settings.ivaRegime === 'Mensile' ? '' : `<td class="num">${p.interessi ? eur(p.interessi) : '<span class="muted">—</span>'}</td>`}
    <td class="num">${res(p)}</td><td>${p.daVersare ? fd(p.scad) : '<span class="muted">—</span>'}</td><td>${badge(...ivaStato(p))}</td>
    <td>${p.daVersare && p.to < t ? `<button class="btn sm ${p.vers ? 'ghost' : ''}" data-ivapay="${p.key}">${p.vers ? 'Annulla' : ic('check') + 'Versata'}</button>`
      : p.from <= t && p.to >= t && p.saldo > 0 ? `<small class="muted" title="Il versamento si registra a periodo chiuso">si segna dal ${fd((() => { const d = new Date(p.to); d.setDate(d.getDate() + 1); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); })())}</small>` : ''}</td></tr>`).join('')}
  </tbody></table></div></div>
  ${sel ? `<div class="grid2"><div class="card"><h3><span class="hi">${ic('inv')}</span>IVA a debito · ${esc(sel.label)}</h3>${docT(sel.d.vend, false)}</div>
  <div class="card"><h3><span class="hi">${ic('truck')}</span>IVA a credito · ${esc(sel.label)}</h3>${docT(sel.d.acq, true)}</div></div>` : ''}
  <p class="muted" style="font-size:12.5px;max-width:900px">Calcolo indicativo per data del documento: fatture emesse (IVA a debito), fatture fornitori e spese documentate da fattura (IVA a credito, secondo la percentuale detraibile indicata su ciascun documento). Per i trimestrali aggiunge l'1% di interessi; importi sotto 25,82 € passano al periodo successivo. Non gestisce reverse charge, split payment, acconto IVA di dicembre né la dichiarazione annuale: verifica sempre col commercialista prima del versamento con F24.</p>`;
}

/* -- conto corrente -- */
function cardDebitDate(ym) { const [y, m] = ym.split('-').map(Number); const d = new Date(y, m, 15); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-15`; }
function bankMoves() {
  const out = [], t = today();
  const add = (data, imp, desc, cat, src, extra = {}) => { if (data && r2(imp)) out.push({ data, imp: r2(imp), desc, cat, src, ...extra }); };
  for (const r of db.movbanca) add(r.data, mbSign(r) * num(r.importo), r.descrizione || r.tipo, r.tipo, 'movbanca:' + r.id, { manual: 1 });
  for (const f of db.fatture) if (f.incassata) add(f.dataIncasso || f.scadenza || f.data, tot(f), `Incasso fatt. ${f.numero} · ${nameOf('clienti', f.clienteId)}`, 'Incasso fattura', 'fatture:' + f.id);
  for (const p of db.passive) if (p.pagata && p.pagamento !== PAG_CARTA && p.pagamento !== 'Contanti') add(p.dataPagamento || p.data, -tot(p), `Pagamento ${isPro(p) ? 'pro forma' : 'fatt.'} ${p.numero} · ${nameOf('fornitori', p.fornitoreId)}`, 'Fornitore', 'passive:' + p.id);
  for (const x of db.spese) {
    if (x.pagamento === 'Bonifico' || x.pagamento === 'Addebito in conto (RID/SDD)') add(x.data, -num(x.totale), x.descrizione || x.categoria, 'Spesa', 'spese:' + x.id);
    if (x.pagamento === PAG_SOCIO && x.rimborsato) add(x.dataRimborso || x.data, -num(x.totale), `Rimborso a ${x.socio || 'socio'} · ${x.descrizione || x.categoria}`, 'Rimborso socio', 'spese:' + x.id);
  }
  for (const d of db.dividendi) if (d.incassato) add(d.data, num(d.importo), `Dividendo ${nameOf('partecipazioni', d.partecipazioneId)}${d.esercizio ? ' · utile ' + d.esercizio : ''}`, 'Dividendo', 'dividendi:' + d.id);
  const byM = {}; for (const m of cardMoves()) { const ym = (m.data || '').slice(0, 7); if (ym) byM[ym] = r2((byM[ym] || 0) + m.imp); }
  for (const ym of new Set([...Object.keys(byM), ...Object.keys(db.estratti || {})])) {
    const ec = db.estratti[ym], stima = ec === undefined || ec === '', dd = cardDebitDate(ym), v = stima ? byM[ym] : num(ec);
    if (dd <= t) add(dd, -v, `Addebito carta · ${ymLabel(ym)}${stima ? ' (stima dai movimenti)' : ''}`, 'Carta di credito', 'carta', { stima });
  }
  for (const k of Object.keys(db.ivaVers || {})) {
    const y = parseInt(k, 10), p = ivaYear(y).rows.find(x => x.key === k);
    if (p && p.daVersare) add(p.vers.data, -p.daVersare, `F24 IVA · ${p.label}`, 'IVA', 'iva');
  }
  return out.sort((a, b) => a.data.localeCompare(b.data) || b.imp - a.imp);
}
function bankForecast() {
  const out = [], t = today(), add = (data, imp, desc, src) => { if (r2(imp)) out.push({ data: data || t, imp: r2(imp), desc, src }); };
  for (const f of db.fatture) if (!f.incassata) add(f.scadenza, tot(f), `Incasso fatt. ${f.numero} · ${nameOf('clienti', f.clienteId)}`, 'fatture:' + f.id);
  for (const p of db.passive) if (!p.pagata && p.pagamento !== 'Contanti') add(p.scadenza, -tot(p), `${isPro(p) ? 'Pro forma' : 'Fatt.'} ${p.numero} · ${nameOf('fornitori', p.fornitoreId)}`, 'passive:' + p.id);
  for (const x of db.spese) if (x.pagamento === PAG_SOCIO && !x.rimborsato) add('', -num(x.totale), `Rimborso a ${x.socio || 'socio'} · ${x.descrizione || x.categoria}`, 'spese:' + x.id);
  for (const d of db.dividendi) if (!d.incassato && d.dataDelibera) add(d.data, num(d.importo), `Dividendo ${nameOf('partecipazioni', d.partecipazioneId)}`, 'dividendi:' + d.id);
  { const lim = new Date(); lim.setDate(lim.getDate() + 60); const limIso = new Date(lim - lim.getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
    for (const r of db.ricorrenti) if (r.attivo && r.pagamento !== PAG_CARTA) for (const d of ricOccurrences(r, limIso)) if (d > t) add(d, -ricImporto(r), `Abbonamento ${r.descrizione}`, 'ricorrenti:' + r.id); }
  for (const p of ivaDue()) add(p.scad, -p.daVersare, `F24 IVA · ${p.label}`, 'iva');
  const byM = {}; for (const m of cardMoves()) { const ym = (m.data || '').slice(0, 7); if (ym) byM[ym] = r2((byM[ym] || 0) + m.imp); }
  for (const ym of new Set([...Object.keys(byM), ...Object.keys(db.estratti || {})])) { const dd = cardDebitDate(ym); if (dd > t) { const ec = db.estratti[ym]; add(dd, -(ec === undefined || ec === '' ? byM[ym] : num(ec)), `Addebito carta · ${ymLabel(ym)}`, 'carta'); } }
  return out.sort((a, b) => a.data.localeCompare(b.data));
}
const saldoAl = (moves, d) => sum(moves.filter(m => m.data <= d), m => m.imp);
function bancaView() {
  const t = today(), all = bankMoves(), y = state.year === 'all' ? null : +state.year;
  const saldo = saldoAl(all, t), prev = bankForecast(), saldoPrev = r2(saldo + sum(prev, m => m.imp));
  const rows = all.filter(m => !y || yearOf(m.data) === y), apertura = y ? saldoAl(all, `${y - 1}-12-31`) : 0;
  const ent = sum(rows.filter(m => m.imp > 0), m => m.imp), usc = sum(rows.filter(m => m.imp < 0), m => -m.imp);
  const sb = db.saldoBanca || {}, sbData = sb.data || t, diff = sb.importo !== undefined && sb.importo !== '' ? r2(num(sb.importo) - saldoAl(all, sbData)) : null;
  if (!all.length && !prev.length) return `<div class="card empty"><div class="ei">${ic('bank')}</div><b>Il conto corrente è vuoto</b>Inizia registrando i versamenti di apertura: capitale sociale, versamenti dei soci, assegni.<br>Incassi, pagamenti, carta, rimborsi, dividendi e F24 IVA arriveranno da soli dai documenti.<br><br><button class="btn primary" data-new="movbanca">${ic('plus')}Registra il primo versamento</button></div>`;
  let run = apertura;
  const src = m => m.src && m.src.includes(':') ? `data-edit="${m.src}"` : m.src === 'iva' ? 'data-go="iva"' : m.src === 'carta' ? 'data-go="carta"' : '';
  return `<div class="kpis">
    ${kpiBox('Saldo conto a oggi', eur(saldo), db.settings.iban ? 'IBAN ' + esc(db.settings.iban) : 'calcolato dai movimenti', '', 'bank', 1)}
    ${kpiBox('Entrate ' + (y || 'totali'), eur(ent), rows.filter(m => m.imp > 0).length + ' movimenti', '#0f8a4b', 'download')}
    ${kpiBox('Uscite ' + (y || 'totali'), eur(usc), rows.filter(m => m.imp < 0).length + ' movimenti', '#c0262d', 'up')}
    ${kpiBox('Saldo previsto', eur(saldoPrev), prev.length ? `dopo ${prev.length} incassi/pagamenti in sospeso` : 'nessun movimento in sospeso', '#0b1a4a', 'clock')}
  </div>
  <div class="card"><div class="mh"><h3><span class="hi">${ic('check')}</span>Quadratura con l'estratto conto</h3>
    <div class="row"><label class="per">Saldo in banca al <input type="date" data-sb="data" value="${esc(sbData)}" style="width:auto"></label>
    <div class="money" style="width:200px"><input type="number" step="0.01" data-sb="importo" placeholder="saldo reale" style="padding-right:34px" value="${sb.importo ?? ''}"><span>€</span></div>
    ${diff == null ? '<span class="muted">Inserisci il saldo dell\'home banking per verificare</span>' : Math.abs(diff) < 0.01 ? '<span class="diff-ok">✓ quadra</span>' : `<span class="diff-ko">Differenza ${eur(diff)}</span><span class="muted">: registra i movimenti mancanti (bolli, commissioni…)</span>`}</div></div></div>
  <div class="card"><div class="mh"><h3><span class="hi">${ic('list')}</span>Movimenti ${y || ''}</h3><span class="muted">${badge('manuale', 'b-info')} registrato a mano · ${badge('auto', 'b-mute')} dai documenti</span></div>
  <div class="tbl"><table><thead><tr><th>Data</th><th>Descrizione</th><th>Tipo</th><th class="num">Entrate</th><th class="num">Uscite</th><th class="num">Saldo</th><th></th></tr></thead><tbody>
  ${y ? `<tr><td>${fd(`${y}-01-01`)}</td><td colspan="4"><b>Saldo iniziale</b></td><td class="num"><b>${eur(apertura)}</b></td><td></td></tr>` : ''}
  ${rows.map(m => { run = r2(run + m.imp); return `<tr class="click" ${src(m)}><td>${fd(m.data)}</td><td>${esc(m.desc)}</td><td>${esc(m.cat)}</td>
    <td class="num" style="color:var(--ok)">${m.imp > 0 ? eur(m.imp) : ''}</td><td class="num" style="color:var(--err)">${m.imp < 0 ? eur(-m.imp) : ''}</td><td class="num"><b>${eur(run)}</b></td>
    <td>${m.manual ? badge('manuale', 'b-info') : m.stima ? badge('stima', 'b-warn') : badge('auto', 'b-mute')}</td></tr>`; }).join('')}
  </tbody><tfoot><tr><td colspan="3">${rows.length} movimenti</td><td class="num">${eur(ent)}</td><td class="num">${eur(usc)}</td><td class="num">${eur(run)}</td><td></td></tr></tfoot></table></div></div>
  ${prev.length ? `<div class="card"><h3><span class="hi">${ic('clock')}</span>Movimenti previsti</h3><div class="tbl"><table><thead><tr><th>Data prevista</th><th>Descrizione</th><th class="num">Entrate</th><th class="num">Uscite</th></tr></thead><tbody>
    ${prev.map(m => `<tr class="click" ${src(m)}><td>${fd(m.data)}${m.data < t ? ' ' + badge('in ritardo', 'b-err') : ''}</td><td>${esc(m.desc)}</td><td class="num" style="color:var(--ok)">${m.imp > 0 ? eur(m.imp) : ''}</td><td class="num" style="color:var(--err)">${m.imp < 0 ? eur(-m.imp) : ''}</td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="2">Saldo previsto dopo questi movimenti</td><td colspan="2" class="num">${eur(saldoPrev)}</td></tr></tfoot></table></div></div>` : ''}
  <p class="muted" style="font-size:12.5px;max-width:900px">Movimenti automatici: incassi delle fatture emesse (data incasso), pagamenti dei fornitori con bonifico o RID, spese pagate con bonifico, rimborsi ai soci, dividendi incassati, F24 IVA segnati come versati. La carta di credito entra come <b>un addebito al mese</b> (il 15 del mese successivo): usa l'importo inserito in "Carta di credito → Addebito da estratto conto", altrimenti la somma dei movimenti come stima. Le spese pagate in contanti non passano dal conto.</p>`;
}

/* -- centro di controllo: tutto ciò che c'è da fare, per data e per sezione -- */
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); };
const CC_KIND = {
  in: ['var(--ok)', 'var(--okbg)'], out: ['var(--err)', 'var(--errbg)'], tax: ['#7c3aed', '#f1ebff'],
  sub: ['#0891b2', '#e0f7fb'], info: ['var(--blue)', 'var(--infobg)'], warn: ['var(--warn)', 'var(--warnbg)'],
};
const GIORNI = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
const MESI3 = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
function ccItems() {
  const t = today(), lim = addDays(t, 90), it = [];
  const push = o => { if (o.date && o.date <= lim) it.push(o); };
  for (const f of db.fatture) if (!f.incassata) push({ date: f.scadenza || f.data, kind: 'in', icon: 'inv', title: `Incasso fattura ${f.numero}`, sub: nameOf('clienti', f.clienteId), amt: tot(f), edit: 'fatture:' + f.id, sec: 'Ciclo attivo' });
  for (const p of db.passive) if (!p.pagata) push({ date: p.scadenza || p.data, kind: 'out', icon: 'truck', title: `${isPro(p) ? 'Pagare pro forma' : 'Pagare fattura'} ${p.numero || ''}`.trim(), sub: nameOf('fornitori', p.fornitoreId) + (p.pagamento === 'Bonifico' ? ' · bonifico' : ''), amt: -tot(p), edit: 'passive:' + p.id, sec: 'Fornitori' });
  const ivaSeen = new Set();
  for (const p of ivaDue()) { ivaSeen.add(p.key); push({ date: p.scad, kind: 'tax', icon: 'percent', title: `F24 IVA · ${p.label}`, sub: 'versamento con F24', amt: -p.daVersare, go: 'iva', sec: 'IVA' }); }
  for (const p of ivaYear(new Date().getFullYear()).rows) if (!ivaSeen.has(p.key) && p.from <= t && p.daVersare && !p.vers) push({ date: p.scad, kind: 'tax', icon: 'percent', title: `F24 IVA · ${p.label}`, sub: p.to >= t ? 'stima: periodo ancora in corso' : 'versamento con F24', amt: -p.daVersare, go: 'iva', sec: 'IVA', est: p.to >= t });
  for (const r of db.ricorrenti) if (r.attivo) for (const d of ricOccurrences(r, addDays(t, 60))) if (d > t) push({ date: d, kind: 'sub', icon: 'refresh', title: `Addebito ${r.descrizione}`, sub: `${r.frequenza.toLowerCase()} · ${pagShort(r.pagamento)}`, amt: -ricImporto(r), edit: 'ricorrenti:' + r.id, sec: 'Abbonamenti' });
  for (const d of db.dividendi) if (!d.incassato && d.data) push({ date: d.data, kind: 'in', icon: 'pie', title: `Dividendo ${(db.partecipazioni.find(x => x.id === d.partecipazioneId) || {}).societa || ''}`, sub: d.dataDelibera ? 'deliberato, da incassare' : 'previsto, delibera da fare', amt: num(d.importo), edit: 'dividendi:' + d.id, sec: 'Dividendi', est: !d.dataDelibera });
  for (const o of db.offerte) if (o.stato === 'Inviata' && o.validita) push({ date: o.validita, kind: 'info', icon: 'file', title: `Scade offerta ${o.numero}`, sub: `${nameOf('clienti', o.clienteId)} · sollecita una risposta`, amt: null, edit: 'offerte:' + o.id, sec: 'Ciclo attivo' });
  for (const o of db.ordini) if (!o.annullato && o.consegna && ordRes(o) > 0.005) push({ date: o.consegna, kind: 'info', icon: 'cart', title: `Consegna ordine ${o.numeroOdA || o.numero}`, sub: `${nameOf('clienti', o.clienteId)} · da fatturare ${eur(ordRes(o))}`, amt: null, edit: 'ordini:' + o.id, sec: 'Ciclo attivo' });
  const m0 = t.slice(0, 8) + '01', unsent = [...db.passive.filter(x => !isPro(x)), ...db.spese].filter(x => !x.rendicontoId && x.data < m0);
  if (unsent.length) { const due = t.slice(0, 8) + '15'; push({ date: due < t ? t : due, kind: 'warn', icon: 'send', title: 'Invia il rendiconto al commercialista', sub: `${unsent.length} ${unsent.length === 1 ? 'documento' : 'documenti'} dei mesi passati non ancora inviati`, amt: null, go: 'rendiconto', sec: 'Commercialista' }); }
  return it.sort((a, b) => a.date.localeCompare(b.date));
}
function ccTodos() {
  const t = today(), out = [], m0 = t.slice(0, 7);
  if (!Store.connected && !DEMO) out.push({ lvl: 'err', icon: 'folder', text: 'Archivio non collegato: i dati non vengono salvati su OneDrive', act: 'connect', btn: 'Apri archivio' });
  const noDoc = [...db.passive.filter(x => !isPro(x)), ...db.spese].filter(x => !x.allegato);
  if (noDoc.length) out.push({ lvl: 'warn', icon: 'file', text: `${noDoc.length} ${noDoc.length === 1 ? 'documento' : 'documenti'} senza allegato (scontrino o fattura)`, go: 'spese', chip: 4 });
  const rimb = db.spese.filter(x => x.pagamento === PAG_SOCIO && !x.rimborsato);
  if (rimb.length) out.push({ lvl: 'warn', icon: 'user', text: `Rimborsare i soci: ${rimb.length} spese, ${eur(sum(rimb, x => num(x.totale)))}`, go: 'spese', chip: 2 });
  const pfAtt = db.passive.filter(x => isPro(x) && x.pagata);
  if (pfAtt.length) out.push({ lvl: 'info', icon: 'inv', text: `${pfAtt.length} pro forma pagati: aspetta la fattura e registrala`, go: 'passive', chip: 4 });
  const ym = {}; for (const m of cardMoves()) { const k = (m.data || '').slice(0, 7); if (k && k < m0) (ym[k] ||= []).push(m); }
  const nq = Object.keys(ym).filter(k => ym[k].some(m => !m.r.verificato) || db.estratti[k] === undefined || db.estratti[k] === '');
  if (nq.length) out.push({ lvl: 'info', icon: 'card', text: `Quadrare la carta con l'estratto conto: ${nq.map(ymLabel).join(', ')}`, go: 'carta' });
  const ricNo = db.spese.filter(x => x.ricorrenteId && !x.allegato).length;
  if (ricNo) out.push({ lvl: 'info', icon: 'refresh', text: `${ricNo} ${ricNo === 1 ? 'addebito' : 'addebiti'} di abbonamenti senza ricevuta`, go: 'spese', chip: 4 });
  const lb = db.settings.lastBackup, days = lb ? (Date.now() - new Date(lb)) / 864e5 : 999;
  if (hasData(db) && days > 30) out.push({ lvl: 'info', icon: 'save', text: `Backup completo da scaricare (ultimo: ${lb ? fd(lb) : 'mai'})`, act: 'backup', btn: 'Scarica' });
  return out;
}
function ccSections(items) {
  const t = today(), w = addDays(t, 7);
  const lvl = (late, soon) => late ? ['err', 'Da fare subito'] : soon ? ['warn', 'In scadenza'] : ['ok', 'In ordine'];
  const by = sec => items.filter(i => i.sec === sec), late = a => a.some(i => i.date < t), soon = a => a.some(i => i.date <= w);
  const att = by('Ciclo attivo'), pas = by('Fornitori'), iv = by('IVA'), sub = by('Abbonamenti'), dv = by('Dividendi');
  const daInc = db.fatture.filter(f => !f.incassata), ordA = db.ordini.filter(o => !o.annullato && ordRes(o) > 0.005), offA = db.offerte.filter(o => o.stato === 'Inviata');
  const daPag = db.passive.filter(p => !p.pagata), unsent = [...db.passive.filter(x => !isPro(x)), ...db.spese].filter(x => !x.rendicontoId);
  const saldo = saldoAl(bankMoves(), t), act = db.ricorrenti.filter(r => r.attivo);
  const next = iv[0];
  return [
    { go: 'fatture', icon: 'inv', name: 'Ciclo attivo', st: lvl(late(att), soon(att)), big: eur(sum(daInc, tot)), lbl: 'da incassare', lines: [`${daInc.length} ${daInc.length === 1 ? 'fattura aperta' : 'fatture aperte'}`, `${ordA.length} ${ordA.length === 1 ? 'ordine' : 'ordini'} da fatturare (${eur(sum(ordA, ordRes))})`, `${offA.length} ${offA.length === 1 ? 'offerta' : 'offerte'} in attesa`] },
    { go: 'passive', icon: 'truck', name: 'Fornitori', st: lvl(late(pas), soon(pas)), big: eur(sum(daPag, tot)), lbl: 'da pagare', lines: [`${daPag.length} ${daPag.length === 1 ? 'documento' : 'documenti'} da pagare`, `${db.passive.filter(isPro).length} pro forma`] },
    { go: 'banca', icon: 'bank', name: 'Conto corrente', st: saldo < 0 ? ['err', 'Saldo negativo'] : ['ok', 'In ordine'], big: eur(saldo), lbl: 'saldo a oggi', lines: [db.saldoBanca && db.saldoBanca.importo !== '' && db.saldoBanca.importo != null ? 'Quadratura con estratto impostata' : 'Quadratura con l\'estratto non ancora fatta'] },
    { go: 'iva', icon: 'percent', name: 'IVA', st: lvl(late(iv), iv.some(i => i.date <= addDays(t, 20) && !i.est)), big: next ? eur(-next.amt) : eur(0), lbl: next ? `F24 entro il ${fd(next.date)}` : 'nessun versamento', lines: [`Regime ${(db.settings.ivaRegime || 'Trimestrale').toLowerCase()}`] },
    { go: 'rendiconto', icon: 'send', name: 'Commercialista', st: unsent.length ? ['warn', 'Da inviare'] : ['ok', 'Tutto inviato'], big: String(unsent.length), lbl: unsent.length === 1 ? 'documento da inviare' : 'documenti da inviare', lines: [db.rendiconti.length ? `Ultimo invio: ${fd(db.rendiconti[db.rendiconti.length - 1].data)}` : 'Nessun rendiconto inviato'] },
    { go: 'ricorrenti', icon: 'refresh', name: 'Abbonamenti', st: ['ok', `${act.length} attivi`], big: eur(r2(sum(act, ricAnnuo) / 12)), lbl: 'al mese', lines: [sub[0] ? `Prossimo: ${sub[0].title.replace('Addebito ', '')} il ${fd(sub[0].date)}` : 'Nessun addebito vicino'] },
    { go: 'dividendi', icon: 'pie', name: 'Dividendi', st: dv.some(i => !i.est) ? ['warn', 'Da incassare'] : ['ok', 'In ordine'], big: eur(sum(db.dividendi.filter(d => !d.incassato), d => num(d.importo))), lbl: 'attesi', lines: [db.partecipazioni.map(p => `${p.societa} ${pctIt(num(p.quota))}`).join(' · ') || 'Nessuna partecipazione'] },
    { go: 'carta', icon: 'card', name: 'Carta di credito', st: ['ok', 'In ordine'], big: eur(sum(cardMoves().filter(m => (m.data || '').startsWith(t.slice(0, 7))), m => m.imp)), lbl: 'spesa questo mese', lines: [`${db.spese.filter(s => s.pagamento === PAG_CARTA && !s.allegato).length} spese con carta senza ricevuta`] },
  ];
}
function ccView() {
  const t = today(), w = addDays(t, 7), m = addDays(t, 30), items = ccItems(), todos = ccTodos();
  const g = { late: items.filter(i => i.date < t), week: items.filter(i => i.date >= t && i.date <= w), month: items.filter(i => i.date > w && i.date <= m), later: items.filter(i => i.date > m) };
  const urgent = g.late.length + todos.filter(x => x.lvl === 'err').length;
  const d = new Date(), hh = d.getHours();
  const hello = hh < 13 ? 'Buongiorno' : hh < 18 ? 'Buon pomeriggio' : 'Buonasera';
  const head = urgent ? `<b>${urgent} ${urgent === 1 ? 'cosa richiede' : 'cose richiedono'} attenzione subito</b>${g.week.length ? `, poi ${g.week.length} in scadenza questa settimana` : ''}.`
    : g.week.length ? `Niente di scaduto. <b>${g.week.length} ${g.week.length === 1 ? 'scadenza' : 'scadenze'} questa settimana</b>.` : 'Niente di scaduto e nessuna scadenza questa settimana. 👌';
  const pill = (n, l, cls, id) => `<a class="ccp ${cls} ${n ? '' : 'zero'}" href="#cc-${id}"><b>${n}</b><span>${l}</span></a>`;
  // striscia 30 giorni
  const days = Array.from({ length: 31 }, (_, i) => addDays(t, i));
  const strip = days.map(dd => {
    const ev = items.filter(i => i.date === dd), dt = new Date(dd + 'T12:00:00');
    const tip = ev.map(i => `${i.title}${i.amt != null ? ' ' + eur(Math.abs(i.amt)) : ''}`).join('\n');
    return `<div class="ccd ${dd === t ? 'today' : ''} ${[0, 6].includes(dt.getDay()) ? 'we' : ''}" title="${esc(fd(dd) + (tip ? '\n' + tip : ''))}"><span>${GIORNI[dt.getDay()]}</span><b>${dt.getDate()}</b><i>${ev.slice(0, 4).map(i => `<em style="background:${CC_KIND[i.kind][0]}"></em>`).join('')}</i></div>`;
  }).join('');
  const lateBefore = g.late.length ? `<div class="ccd late" title="${g.late.length} scaduti"><span>scad.</span><b>${g.late.length}</b><i><em style="background:var(--err)"></em></i></div>` : '';
  const row = i => {
    const dt = new Date(i.date + 'T12:00:00'), late = i.date < t, k = CC_KIND[i.kind];
    const rel = i.date === t ? 'oggi' : i.date === addDays(t, 1) ? 'domani' : late ? `${Math.round((new Date(t) - new Date(i.date)) / 864e5)} gg fa` : `tra ${Math.round((new Date(i.date) - new Date(t)) / 864e5)} gg`;
    const tgt = i.edit ? `data-edit="${i.edit}"` : `data-go="${i.go}"`;
    return `<div class="cci ${late ? 'late' : ''}" ${tgt}><div class="ccdate"><b>${dt.getDate()}</b><span>${MESI3[dt.getMonth()]}</span></div>
      <i class="ccic" style="background:${k[1]};color:${k[0]}">${ic(i.icon)}</i>
      <div class="cct"><b>${esc(i.title)}${i.est ? ' <span class="badge b-mute">stima</span>' : ''}</b><small>${esc(i.sub || '')} · <span class="${late ? 'lt' : ''}">${rel}</span></small></div>
      <div class="cca" style="color:${i.amt == null ? 'var(--muted)' : i.amt < 0 ? 'var(--err)' : 'var(--ok)'}">${i.amt == null ? '' : (i.amt < 0 ? '− ' : '+ ') + eur(Math.abs(i.amt))}</div>
      <span class="ccgo">${ic('arrow')}</span></div>`;
  };
  const group = (id, title, list, cls, empty) => `<div class="ccg ${cls}" id="cc-${id}"><div class="ccgh"><b>${title}</b><span>${list.length}</span></div>${list.length ? list.map(row).join('') : `<div class="ccempty">${empty}</div>`}</div>`;
  // cassa 30 gg
  const all = bankMoves(), saldo = saldoAl(all, t), prev = bankForecast().filter(x => x.data <= m);
  const ent = sum(prev.filter(x => x.imp > 0), x => x.imp), usc = sum(prev.filter(x => x.imp < 0), x => -x.imp), fin = r2(saldo + ent - usc);
  const mx = Math.max(saldo, fin, ent, usc, 1), bar = (v, c) => `<i style="width:${Math.max(2, Math.round(Math.abs(v) / mx * 100))}%;background:${c}"></i>`;
  const secs = ccSections(items);
  return `<div class="cch">
    <div class="cchl"><small>${hello} · ${GIORNI[d.getDay()]} ${d.getDate()} ${MESI[d.getMonth()].toLowerCase()} ${d.getFullYear()}</small><h2>${head}</h2></div>
    <div class="ccps">${pill(g.late.length, 'scaduti', 'r', 'late')}${pill(g.week.length, 'questa settimana', 'y', 'week')}${pill(g.month.length, 'prossimi 30 giorni', 'b', 'month')}${pill(todos.length, 'da sistemare', 'g', 'todo')}</div>
  </div>
  <div class="card ccstrip"><div class="mh"><h3><span class="hi">${ic('cal')}</span>Prossimi 30 giorni</h3><span class="cclegend"><em style="background:var(--ok)"></em>incassi <em style="background:var(--err)"></em>pagamenti <em style="background:#7c3aed"></em>tasse <em style="background:#0891b2"></em>abbonamenti <em style="background:var(--blue)"></em>scadenze</span></div>
    <div class="ccdays">${lateBefore}${strip}</div></div>
  <div class="ccgrid">
    <div class="card ccagenda"><h3><span class="hi">${ic('list')}</span>Agenda</h3>
      ${group('late', 'Scaduto', g.late, 'r', 'Niente di scaduto 👍')}
      ${group('week', 'Questa settimana', g.week, 'y', 'Nessuna scadenza nei prossimi 7 giorni')}
      ${group('month', 'Prossimi 30 giorni', g.month, 'b', 'Nessuna scadenza')}
      ${g.later.length ? group('later', 'Più avanti (fino a 90 giorni)', g.later, 'm', '') : ''}
    </div>
    <div class="ccside">
      <div class="card cccash"><h3><span class="hi">${ic('bank')}</span>Cassa nei prossimi 30 giorni</h3>
        <div class="ccrow"><span>Saldo conto oggi</span><b>${eur(saldo)}</b></div><div class="ccbar">${bar(saldo, 'var(--blue)')}</div>
        <div class="ccrow"><span>Entrate previste</span><b style="color:var(--ok)">+ ${eur(ent)}</b></div><div class="ccbar">${bar(ent, 'var(--ok)')}</div>
        <div class="ccrow"><span>Uscite previste</span><b style="color:var(--err)">− ${eur(usc)}</b></div><div class="ccbar">${bar(usc, 'var(--err)')}</div>
        <div class="ccrow tot"><span>Saldo previsto al ${fd(m)}</span><b style="color:${fin < 0 ? 'var(--err)' : 'var(--navy)'}">${eur(fin)}</b></div>
        ${fin < 0 ? `<div class="ccwarn">${ic('alert')}Con i pagamenti previsti il conto andrebbe in rosso: valuta un versamento dei soci.</div>` : ''}
        <a class="cclink" data-go="banca">Apri conto corrente ${ic('arrow')}</a></div>
      <div class="card" id="cc-todo"><h3><span class="hi">${ic('check')}</span>Da sistemare</h3>
        ${todos.length ? `<ul class="cctodo">${todos.map(x => `<li class="${x.lvl}"><i>${ic(x.icon)}</i><span>${esc(x.text)}</span>${x.act ? `<button class="btn sm ${x.lvl === 'err' ? 'primary' : ''}" data-act="${x.act}">${esc(x.btn)}</button>` : `<a class="btn sm" data-go="${x.go}" ${x.chip != null ? `data-chipset="${x.chip}"` : ''}>Vai</a>`}</li>`).join('')}</ul>` : '<div class="ccempty">Tutto in ordine 👍</div>'}
      </div>
    </div>
  </div>
  <h3 class="ccsech">Le sezioni</h3>
  <div class="ccsecs">${secs.map(s => `<a class="ccsec ${s.st[0]}" data-go="${s.go}"><div class="ccsh"><i>${ic(s.icon)}</i><b>${s.name}</b><span class="ccst"><em></em>${esc(s.st[1])}</span></div>
    <div class="ccbig">${s.big}<small>${esc(s.lbl)}</small></div><ul>${s.lines.map(l => `<li>${esc(l)}</li>`).join('')}</ul></a>`).join('')}</div>
  ${ccYear()}`;
}
function ccYear() {
  const y = new Date().getFullYear(), inY = r => yearOf(r.data) === y;
  const F = db.fatture.filter(inY), P = db.passive.filter(r => inY(r) && !isPro(r)), S2 = db.spese.filter(inY);
  const fatt = sum(F, x => num(x.imponibile)), inc = sum(F.filter(x => x.incassata), tot);
  const costi = r2(sum(P, x => num(x.imponibile)) + sum(S2, speseImp) + sum(db.movbanca.filter(inY), mbCost));
  const dv = db.dividendi.filter(d => divYear(d, 'cassa') === y);
  return `<h3 class="ccsech">Andamento ${y}</h3><div class="kpis">
    ${kpiBox('Fatturato', eur(fatt), F.length + ' fatture · imponibile', '', 'chart', 1)}
    ${kpiBox('Incassato', eur(inc), 'IVA inclusa', '#0f8a4b', 'check')}
    ${kpiBox('Costi', eur(costi), 'fornitori, spese e banca, al netto IVA', '#c0262d', 'truck')}
    ${kpiBox('Risultato indicativo', eur(r2(fatt - costi)), 'ricavi − costi, esclusi i dividendi', '#0b1a4a', 'star')}
    ${dv.length || db.partecipazioni.length ? kpiBox('Dividendi', eur(sum(dv, d => num(d.importo))), 'incassati o previsti nell\'anno · IRES 1,2%', '#7c3aed', 'pie') : ''}
  </div>`;
}

/* impostazioni */
function settingsView() {
  const s = db.settings, inp = (k, l, t = 'text') => `<div class="fld"><label>${l}</label><input type="${t}" data-set="${k}" value="${esc(s[k])}"></div>`;
  const stats = COLLS.map(c => `${ENT[c].title}: <b>${db[c].length}</b>`).join(' · ');
  return `<div class="card"><h3><span class="hi">${ic('save')}</span>Archivio dati e backup</h3>
    <p>${Store.connected ? `<span class="dot" style="display:inline-block"></span> I dati sono salvati nel file <b>${DATA_FILE}</b> nella cartella <b>${esc(Store.dir.name)}</b>. Ogni giorno di utilizzo viene creata una copia in <b>backup/</b> (ultime 90 conservate); gli allegati sono in <b>allegati/</b>.`
      : `<span class="dot w" style="display:inline-block"></span> I dati sono salvati solo nella memoria di questo browser. Scegli la cartella <b>Documenti › FN Prime › FN App › dati</b> per salvarli su file separato.`}</p>
    <div class="row"><button class="btn primary" data-act="connect">${ic('folder')}${Store.connected ? 'Cambia cartella dati' : Store.dir ? 'Ricollega cartella dati' : 'Scegli cartella dati'}</button>
    <button class="btn" data-act="backup">${ic('download')}Scarica backup completo (dati + allegati)</button>
    <button class="btn" data-act="importDocs" title="Aggiunge i documenti di un pacchetto senza toccare quelli esistenti">${ic('up')}Importa documenti…</button>
    <button class="btn" data-act="restore">${ic('refresh')}Ripristina da backup…</button>
    <button class="btn" data-act="backupLite">Backup solo dati (.json)</button></div>
    <p class="muted">Ultimo backup completo esportato: ${s.lastBackup ? fd(s.lastBackup) : 'mai'} · ${stats}</p>
    <input type="file" id="restoreFile" accept=".json,application/json" hidden><input type="file" id="importFile" accept=".json,application/json" hidden></div>
  <div class="card"><h3><span class="hi">${ic('building')}</span>Dati società</h3><div class="sform">
    ${inp('ragione', 'Ragione sociale')}${inp('piva', 'Partita IVA')}${inp('cf', 'Codice fiscale')}${inp('sede', 'Sede legale')}${inp('pec', 'PEC')}${inp('sdi', 'Codice SDI')}
    ${inp('email', 'Email')}${inp('telefono', 'Telefono')}${inp('iban', 'IBAN')}</div></div>
  <div class="card"><h3><span class="hi">${ic('cog')}</span>Gestione</h3><div class="sform">
    <div class="fld"><label>Soci / persone (una per riga)</label><textarea rows="5" data-setl="soci">${esc(s.soci.join('\n'))}</textarea></div>
    <div class="fld"><label>Categorie di spesa (una per riga)</label><textarea rows="5" data-setl="categorie">${esc(s.categorie.join('\n'))}</textarea></div>
    <div class="fld"><label>Condizioni standard offerta</label><textarea rows="5" data-set="condOfferta">${esc(s.condOfferta)}</textarea></div>
    ${inp('carta', 'Nome carta di credito (es. "Visa Business ****1234")')}
    <div class="fld"><label>IVA predefinita</label><select data-set="ivaDefault">${IVA_OPTS.map(v => `<option value="${v}" ${num(s.ivaDefault) === v ? 'selected' : ''}>${v}%</option>`).join('')}</select></div>
    <div class="fld"><label>Liquidazione IVA</label><select data-set="ivaRegime">${['Trimestrale', 'Mensile'].map(v => `<option ${s.ivaRegime === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    ${inp('ivaCreditoIniziale', 'Credito IVA di partenza (€)', 'number')}${inp('ivaCreditoAnno', 'Anno del credito di partenza (es. ' + new Date().getFullYear() + ')', 'number')}
    ${inp('commercialista', 'Commercialista (studio)')}${inp('emailComm', 'Email commercialista', 'email')}</div></div>
  <div class="card"><h3><span class="hi">${ic('alert')}</span>Zona pericolosa</h3><p class="muted">Cancella tutti i dati di questo archivio (scarica prima un backup).</p><button class="btn danger" data-act="wipe">${ic('trash')}Cancella tutti i dati…</button></div>`;
}
async function exportBackup(full) {
  const atts = {};
  if (full) for (const a of allAtts()) { try { const b = await Att.get(a); if (b) atts[a.key] = await blobToDataURL(b); } catch (e) { } }
  db.settings.lastBackup = today(); await Store.save();
  download(`FNPrime-backup-${full ? 'completo-' : ''}${today()}.json`, JSON.stringify({ app: 'FN Contabilità', kind: 'backup', exportedAt: new Date().toISOString(), db, attachments: atts }), 'application/json');
  renderBanner();
}
async function importDocs(file) {
  let data; try { data = JSON.parse(await file.text()); } catch (e) { return toast('File non valido', 'err'); }
  if (!data || data.kind !== 'import' || !data.records) return toast('Questo file non è un pacchetto di documenti da importare. Per un backup completo usa "Ripristina da backup".', 'err');
  const R = data.records, map = {}, cnt = {};
  const desc = Object.entries(R).filter(([, v]) => v.length).map(([k, v]) => `${v.length} ${ENT[k] ? (v.length === 1 ? ENT[k].one : ENT[k].title.toLowerCase()) : k}`).join(', ');
  if (!(await uiConfirm('Importa documenti', `Il file contiene: ${desc}.\nI dati che hai già non vengono modificati; i documenti già presenti vengono saltati.`, { ok: 'Importa' }))) return;
  for (const k of ['fornitori', 'clienti']) for (const a of R[k] || []) {
    const ex = db[k].find(x => (a.piva && x.piva === a.piva) || (x.nome || '').trim().toLowerCase() === (a.nome || '').trim().toLowerCase());
    if (ex) { map[a.id] = ex.id; for (const f2 of ['iban', 'piva', 'cf', 'indirizzo', 'email', 'categoria', 'sdi']) if (!ex[f2] && a[f2]) ex[f2] = a[f2]; }
    else { db[k].push(a); map[a.id] = a.id; cnt[k] = (cnt[k] || 0) + 1; }
  }
  for (const [k, list] of Object.entries(R)) {
    if (k === 'fornitori' || k === 'clienti' || !Array.isArray(db[k])) continue;
    for (const r of list) {
      if (db[k].some(x => x.id === r.id)) continue;
      if (r.fornitoreId) r.fornitoreId = map[r.fornitoreId] || r.fornitoreId;
      if (r.clienteId) r.clienteId = map[r.clienteId] || r.clienteId;
      const du = r.allegato && data.attachments && data.attachments[r.allegato.key];
      if (du) { const b = dataURLToBlob(du); if (Store.connected) { await writeFileAt(Store.dir, r.allegato.key, b); r.allegato.store = 'dir'; } else { await idb.set('att:' + r.allegato.key, b); r.allegato.store = 'idb'; } }
      db[k].push(r); cnt[k] = (cnt[k] || 0) + 1;
    }
  }
  for (const c2 of data.categorie || []) if (!db.settings.categorie.includes(c2)) { const i = db.settings.categorie.indexOf('Altro'); db.settings.categorie.splice(i < 0 ? db.settings.categorie.length : i, 0, c2); }
  const filled = [];
  for (const [k, v] of Object.entries(data.settings || {})) if (v && !db.settings[k]) { db.settings[k] = v; filled.push(k); }
  await Store.save(); render();
  const msg = Object.entries(cnt).map(([k, n]) => `${n} ${n === 1 ? ENT[k].one : ENT[k].title.toLowerCase()}`).join(', ');
  toast(msg ? `Importati: ${msg}${filled.length ? ' · completati i dati società' : ''}` : 'Nessun documento nuovo: erano già tutti presenti');
}
async function importBackup(file) {
  let data; try { data = JSON.parse(await file.text()); } catch (e) { return toast('File non valido', 'err'); }
  const nd = data.db || data;
  if (!nd || !nd.settings || !Array.isArray(nd.spese)) return toast('Il file non è un backup di FN Contabilità', 'err');
  if (!(await uiConfirm('Ripristina backup', `Backup del ${data.exportedAt ? new Date(data.exportedAt).toLocaleString('it-IT') : '?'}.\nI dati attuali verranno sostituiti; prima viene scaricata una copia di sicurezza.`, { ok: 'Ripristina', danger: 1 }))) return;
  download(`FNPrime-prima-del-ripristino-${today()}.json`, JSON.stringify({ app: 'FN Contabilità', kind: 'backup', exportedAt: new Date().toISOString(), db }), 'application/json');
  db = normalize(nd);
  for (const a of allAtts()) {
    const du = data.attachments && data.attachments[a.key]; if (!du) continue;
    const b = dataURLToBlob(du);
    if (Store.connected) { await writeFileAt(Store.dir, a.key, b); a.store = 'dir'; } else { await idb.set('att:' + a.key, b); a.store = 'idb'; }
  }
  await Store.save(); toast('Backup ripristinato'); render();
}

/* -- form modale -- */
let FORM = null;
const fmtSize = b => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round((b || 0) / 1024)) + ' KB';
function dropHtml(a, pending) {
  const it = pending || a;
  if (!it) return `<div class="dp">${ic('up')}</div><div class="dt"><b>Trascina qui il file</b>oppure clicca per sceglierlo · PDF, foto, XML</div>`;
  const isImg = /^image\//.test(it.type || '');
  return `<div class="dp ${isImg ? '' : 'doc'}" data-thumb>${ic(isImg ? 'file' : 'file')}</div>
    <div class="dt"><b>${esc(it.name)}</b>${fmtSize(it.size)}${pending ? ' · nuovo, verrà salvato' : ''} · ${pending ? '' : '<a data-fopen>Apri</a> · '}<a data-fchange>Sostituisci</a> · <a data-frm style="color:var(--err)">Rimuovi</a></div>`;
}
async function loadThumb(box, a, pending) {
  const it = pending || a; if (!it || !/^image\//.test(it.type || '')) return;
  try { const b = pending || await Att.get(a); if (!b) return; const u = URL.createObjectURL(b); const t = box.querySelector('[data-thumb]'); if (t) t.innerHTML = `<img src="${u}" alt="">`; } catch (e) { }
}
function fieldHtml(fl, r) {
  const v = r[fl.k]; let inp;
  const withIc = (h, n) => n ? `<div class="ini">${ic(n)}${h}</div>` : h;
  switch (fl.t) {
    case 'textarea': inp = `<textarea name="${fl.k}" rows="${fl.rows || 3}">${esc(v)}</textarea>`; break;
    case 'date': inp = withIc(`<input type="date" name="${fl.k}" value="${esc(v)}">`, 'cal'); break;
    case 'money': inp = `<div class="money ${fl.big ? 'big' : ''}"><input type="number" step="0.01" inputmode="decimal" placeholder="0,00" name="${fl.k}" value="${v ?? ''}"><span>€${fl.suffix ? ' · ' + fl.suffix : ''}</span></div>`; break;
    case 'number': inp = `<div class="money"><input type="number" step="any" name="${fl.k}" value="${v ?? ''}">${fl.suffix ? `<span>${fl.suffix}</span>` : ''}</div>`; break;
    case 'iva': inp = `<select name="${fl.k}">${IVA_OPTS.map(o => `<option value="${o}" ${num(v) === o ? 'selected' : ''}>${o ? o + '%' : '0% / esente / n.i.'}</option>`).join('')}</select>`; break;
    case 'select': { const os = typeof fl.opts === 'function' ? fl.opts() : fl.opts; const all = v && !os.includes(v) ? [v, ...os] : os;
      inp = withIc(`<select name="${fl.k}">${fl.req || fl.noBlank ? '' : '<option value="">—</option>'}${all.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`, fl.ic); break; }
    case 'ref': { const E = ENT[fl.ref]; const list = [...db[fl.ref]].sort(E.sort || ((a, b) => (b.data || '').localeCompare(a.data || '')));
      inp = withIc(`<select name="${fl.k}"><option value="">— seleziona —</option>${list.map(o => `<option value="${o.id}" ${o.id === v ? 'selected' : ''}>${esc(E.label(o))}</option>`).join('')}${['clienti', 'fornitori'].includes(fl.ref) ? `<option value="__new">＋ ${E.nuovo}…</option>` : ''}</select>`, fl.ic); break; }
    case 'tiles': { const os = typeof fl.opts === 'function' ? fl.opts() : fl.opts; const all = v && !os.includes(v) ? [...os, v] : os;
      inp = `<input type="hidden" name="${fl.k}" value="${esc(v)}"><div class="tiles">${all.map(o => `<button type="button" class="tile ${o === v ? 'on' : ''}" data-pick="${fl.k}" data-val="${esc(o)}" title="${esc(o)}">${ic(catIcon(o))}${esc(catShort(o))}</button>`).join('')}</div>`; break; }
    case 'seg': { const os = typeof fl.opts === 'function' ? fl.opts() : fl.opts;
      inp = `<input type="hidden" name="${fl.k}" value="${esc(v)}"><div class="segs ${fl.compact ? 'compact' : ''}" style="--n:${fl.compact ? os.length : Math.min(os.length, 4)}">${os.map(o => { const m = SEG[o] || ['dots', o]; const sub = !fl.compact && m[2] ? m[2]() : '';
        return `<button type="button" class="seg ${o === v ? 'on' : ''}" data-pick="${fl.k}" data-val="${esc(o)}">${fl.compact ? ic(m[0]) : `<span class="si">${ic(m[0])}</span>`}<span><b>${esc(m[1])}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</span></button>`; }).join('')}</div>`; break; }
    case 'check': return `<div class="fld" data-fk="${fl.k}"><label class="chk"><input type="checkbox" name="${fl.k}" ${v ? 'checked' : ''}> ${esc(fl.l)}</label></div>`;
    case 'calc': inp = `<div class="calc" data-calc="${fl.k}">${fl.calc(r)}</div>`; break;
    case 'file': inp = `<div class="drop" data-drop="${fl.k}">${dropHtml(v)}</div><input type="file" name="${fl.k}" hidden accept="image/*,.pdf,.xml,.p7m,.doc,.docx,.xls,.xlsx">`; break;
    default: inp = withIc(`<input type="text" name="${fl.k}" value="${esc(v)}">`, fl.ic);
  }
  return `<div class="fld ${fl.w === 2 ? 'w2' : ''}" data-fk="${fl.k}"><label>${esc(fl.l)}${fl.req ? ' <em>*</em>' : ''}</label>${inp}${fl.hint ? `<small>${fl.hint}</small>` : ''}</div>`;
}
function readForm(form, E, r) {
  for (const fl of E.fields) {
    if (!fl.k) continue;
    const el = form.elements[fl.k]; if (!el || fl.t === 'file' || fl.t === 'calc') continue;
    if (fl.t === 'check') r[fl.k] = el.checked;
    else if (['money', 'number', 'iva'].includes(fl.t)) r[fl.k] = el.value === '' ? '' : num(el.value);
    else r[fl.k] = el.value;
  }
  return r;
}
function formSections(E) {
  const secs = []; let cur = null;
  for (const fl of E.fields) { if (fl.sec) { cur = { t: fl.sec, f: [] }; secs.push(cur); } else { if (!cur) { cur = { t: 'Dati', f: [] }; secs.push(cur); } cur.f.push(fl); } }
  return secs;
}
function openForm(key, rec, preset) {
  const E = ENT[key], isNew = !rec;
  const r = rec ? structuredClone(rec) : { id: uid(), data: today(), ...(E.defaults ? E.defaults() : {}), ...(preset || {}) };
  if (E.noYear && isNew) delete r.data;
  if (isNew && E.autoNum && !r.numero) r.numero = nextNum(key, r.data);
  if (E.fields.some(x => x.k === 'detr') && (r.detr == null || r.detr === '')) r.detr = detrDefault(r.categoria);
  FORM = { key, r, isNew, file: null, removeFile: false, autoN: isNew && E.autoNum ? r.numero : null };
  const acts = (E.actions || []).filter(a => !a.show || a.show(r));
  const secs = formSections(E);
  const title = isNew ? E.nuovo : E.one[0].toUpperCase() + E.one.slice(1);
  $('#modal').innerHTML = `
  <div class="rail">
    <div class="rt"><i data-ricon>${ic(E.iconOf ? E.iconOf(r) : E.icon)}</i>${esc(title)}</div>
    <p>${isNew ? E.desc : `<b style="color:var(--navy)">${esc(E.label(r))}</b>`}</p>
    <div>${secs.map((s, i) => `<a class="step" data-step="${i}"><span class="n">${i + 1}</span>${esc(s.t)}</a>`).join('')}</div>
    <div class="sum" id="fsum"></div>
  </div>
  <div class="fbody">
    <form class="fscroll" id="frm" autocomplete="off">${secs.map((s, i) => `<div class="sec" id="sec${i}">${esc(s.t)}</div><div class="g">${s.f.map(fl => fieldHtml(fl, r)).join('')}</div>`).join('')}</form>
    <div class="ffoot">${isNew ? '' : `<button class="btn danger" data-fdel>${ic('trash')}Elimina</button>`}
      <button class="btn ghost" data-fclose>Annulla</button><span class="sp"></span>
      ${acts.map((a, i) => `<button class="btn" data-fact="${i}">${ic(a.i || 'arrow')}${a.l}</button>`).join('')}
      <button class="btn primary" data-fsave>${ic('check')}Salva</button></div>
  </div>`;
  $('#modalBg').hidden = false;
  const form = $('#frm'), box = $('#modal');
  const filled = v => !(v === '' || v == null || v === false);
  const refresh = () => {
    readForm(form, E, FORM.r);
    for (const fl of E.fields) {
      if (!fl.k) continue;
      const w = form.querySelector(`[data-fk="${fl.k}"]`);
      if (fl.show && w) w.hidden = !fl.show(FORM.r);
      if (fl.t === 'calc') form.querySelector(`[data-calc="${fl.k}"]`).innerHTML = fl.calc(FORM.r);
    }
    secs.forEach((s, i) => {
      const vis = s.f.filter(fl => fl.k && !fl.k.startsWith('_') && (!fl.show || fl.show(FORM.r)));
      const reqOk = vis.filter(fl => fl.req).every(fl => filled(FORM.r[fl.k]));
      const any = vis.some(fl => fl.t === 'file' ? (FORM.r[fl.k] && !FORM.removeFile) || FORM.file : filled(FORM.r[fl.k]));
      box.querySelector(`[data-step="${i}"]`).classList.toggle('ok', reqOk && any);
    });
    const sm = E.summary ? E.summary(FORM.r) : null;
    $('#fsum').innerHTML = sm ? `<div class="l">${esc(sm.l)}</div><div class="v">${sm.v}</div>${sm.rows.map(x => `<div class="r"><span>${esc(x[0])}</span><b>${esc(x[1])}</b></div>`).join('')}` : '';
    $('#fsum').hidden = !sm;
    if (E.iconOf) box.querySelector('[data-ricon]').innerHTML = ic(E.iconOf(FORM.r));
  };
  const setActive = () => {
    const top = form.scrollTop + 60; let a = 0;
    secs.forEach((s, i) => { if ($('#sec' + i).offsetTop - form.offsetTop <= top) a = i; });
    if (form.scrollTop + form.clientHeight >= form.scrollHeight - 4) a = secs.length - 1;
    qsa('.step', box).forEach((el, i) => el.classList.toggle('on', i === a));
  };
  form.addEventListener('scroll', setActive);
  qsa('.step', box).forEach(el => el.onclick = () => { const t = $('#sec' + el.dataset.step); form.scrollTo({ top: t.offsetTop - form.offsetTop - 18 }); });

  const setDrop = () => { const d = form.querySelector('[data-drop]'); if (!d) return; d.innerHTML = dropHtml(FORM.removeFile ? null : FORM.r.allegato, FORM.file); loadThumb(d, FORM.r.allegato, FORM.file); refresh(); };
  const fireChange = (el) => { el.dispatchEvent(new Event('change', { bubbles: true })); };
  form.addEventListener('input', refresh);
  form.addEventListener('change', async e => {
    const t = e.target;
    if (t.type === 'file') { if (t.files[0]) { FORM.file = t.files[0]; FORM.removeFile = false; } t.value = ''; setDrop(); return; }
    if (t.tagName === 'SELECT' && t.value === '__new') {
      const fl = E.fields.find(x => x.k === t.name), nome = await uiPrompt(ENT[fl.ref].nuovo, 'Inserisci la ragione sociale. Gli altri dati li completi poi in anagrafica.', { placeholder: 'Es. Rossi S.r.l.', ok: 'Aggiungi' });
      if (nome && nome.trim()) {
        const nr = { id: uid(), nome: nome.trim() }; db[fl.ref].push(nr); await Store.save();
        t.insertAdjacentHTML('afterbegin', `<option value="${nr.id}">${esc(nr.nome)}</option>`); t.value = nr.id;
      } else t.value = '';
    }
    if (t.name === 'data' && FORM.autoN && form.elements.numero.value === FORM.autoN && t.value) { FORM.autoN = form.elements.numero.value = nextNum(key, t.value); }
    refresh();
    if (E.onChange) {
      const upd = E.onChange(FORM.r, t.name);
      if (upd) {
        for (const [k, v] of Object.entries(upd)) {
          const el = form.elements[k]; if (!el) continue;
          if (el.type === 'checkbox') el.checked = !!v; else el.value = v;
          qsa(`[data-pick="${k}"]`, form).forEach(b => b.classList.toggle('on', b.dataset.val === v));
        }
        refresh();
      }
    }
  });
  form.addEventListener('click', e => {
    const pick = e.target.closest('[data-pick]');
    if (pick) { const k = pick.dataset.pick; qsa(`[data-pick="${k}"]`, form).forEach(b => b.classList.toggle('on', b === pick)); const h = form.elements[k]; h.value = pick.dataset.val; fireChange(h); return; }
    if (e.target.closest('[data-fopen]')) { e.preventDefault(); Att.open(FORM.r.allegato); return; }
    if (e.target.closest('[data-frm]')) { e.preventDefault(); if (FORM.file) FORM.file = null; else FORM.removeFile = true; setDrop(); return; }
    const d = e.target.closest('[data-drop]'); if (d) form.elements[d.dataset.drop].click();
  });
  const dz = form.querySelector('[data-drop]');
  if (dz) {
    ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.add('over'); }));
    ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => { e.preventDefault(); dz.classList.remove('over'); }));
    dz.addEventListener('drop', e => { const fl = e.dataTransfer.files[0]; if (fl) { FORM.file = fl; FORM.removeFile = false; setDrop(); } });
    loadThumb(dz, r.allegato, null);
  }
  form.addEventListener('submit', e => e.preventDefault());
  refresh(); setActive();
  box.querySelector('[data-fsave]').onclick = () => saveForm();
  box.querySelector('[data-fclose]').onclick = closeForm;
  const del = box.querySelector('[data-fdel]'); if (del) del.onclick = () => deleteRec(key, r.id);
  qsa('[data-fact]', box).forEach(b => b.onclick = async () => { const rec = await saveForm(true); if (rec) acts[+b.dataset.fact].fn(rec); });
  setTimeout(() => { const first = form.querySelector('input:not([type=checkbox]):not([type=file]):not([type=hidden]),select,textarea'); if (first && isNew) first.focus(); }, 60);
}
function closeForm() { $('#modalBg').hidden = true; FORM = null; }
async function saveForm(keepFlow) {
  const { key, r, isNew } = FORM, E = ENT[key];
  readForm($('#frm'), E, r);
  const miss = E.fields.filter(fl => fl.req && (!fl.show || fl.show(r)) && (r[fl.k] === '' || r[fl.k] == null));
  if (miss.length) {
    toast('Compila: ' + miss.map(x => x.l).join(', '), 'err');
    const el = $(`#frm [data-fk="${miss[0].k}"]`); if (el) { el.scrollIntoView({ block: 'center' }); const i = el.querySelector('input:not([type=hidden]),select,textarea'); if (i) i.focus(); }
    return null;
  }
  if (E.autoNum && db[key].some(x => x.id !== r.id && x.numero === r.numero && yearOf(x.data) === yearOf(r.data))) { toast(`Il numero ${r.numero} è già usato`, 'err'); return null; }
  try {
    if (FORM.file) { const a = await Att.put(FORM.file, key); if (r.allegato) await Att.del(r.allegato); r.allegato = a; }
    else if (FORM.removeFile && r.allegato) { await Att.del(r.allegato); r.allegato = null; }
  } catch (e) { toast('Errore nel salvataggio dell\'allegato: ' + e.message, 'err'); return null; }
  for (const k of Object.keys(r)) if (k.startsWith('_')) delete r[k];
  const i = db[key].findIndex(x => x.id === r.id);
  if (key === 'ricorrenti' && i >= 0 && !db[key][i].attivo && r.attivo) r.saltati = [...(r.saltati || []), ...ricPending(r)];
  if (i >= 0) db[key][i] = r; else db[key].push(r);
  await Store.save(); closeForm();
  if (key === 'ricorrenti') await runRecurring();
  render();
  if (!keepFlow) toast(isNew ? 'Salvato' : 'Modifiche salvate');
  return r;
}
async function deleteRec(key, id) {
  const E = ENT[key], r = db[key].find(x => x.id === id); if (!r) return closeForm();
  if (E.refs && E.refs(r)) return toast(`Impossibile eliminare: ${E.one} collegato ad altri documenti`, 'err');
  if (!(await uiConfirm('Eliminare?', `${E.one[0].toUpperCase() + E.one.slice(1)} "${E.label(r)}" verrà eliminato definitivamente, insieme al suo allegato.`, { ok: 'Elimina', danger: 1 }))) return;
  if (r.allegato) await Att.del(r.allegato);
  db[key] = db[key].filter(x => x.id !== id);
  if (key === 'offerte') db.ordini.forEach(o => { if (o.offertaId === id) o.offertaId = ''; });
  await Store.save(); closeForm(); render(); toast('Eliminato');
}

/* -- eventi -- */
function bindView() {
  const v = $('#view');
  qsa('[data-chip]', v).forEach(b => b.onclick = () => { state.chip[state.view] = +b.dataset.chip; render(); });
  qsa('[data-ec]', v).forEach(i => i.onchange = async () => { if (i.value === '') delete db.estratti[i.dataset.ec]; else db.estratti[i.dataset.ec] = num(i.value); await Store.save(); render(); });
  qsa('[data-ver]', v).forEach(i => i.onchange = async () => { const [c, id] = i.dataset.ver.split(':'); const r = db[c].find(x => x.id === id); r.verificato = i.checked; await Store.save(); render(); });
  qsa('[data-rend]', v).forEach(i => i.onchange = () => { const k = i.dataset.rend; state.rend[k] = i.type === 'checkbox' ? i.checked : i.value; render(); });
  qsa('[data-per]', v).forEach(b => b.onclick = () => { const [from, to] = rendPeriod(b.dataset.per); Object.assign(state.rend, { from, to }); render(); });
  qsa('[data-sb]', v).forEach(i => i.onchange = async () => { db.saldoBanca = { ...(db.saldoBanca || {}), [i.dataset.sb]: i.dataset.sb === 'importo' ? (i.value === '' ? '' : num(i.value)) : i.value }; await Store.save(); render(); });
  qsa('[data-divmode]', v).forEach(b => b.onclick = async () => { db.settings.divMode = b.dataset.divmode; await Store.save(); render(); });
  qsa('[data-ivasel]', v).forEach(tr => tr.onclick = e => { if (e.target.closest('[data-ivapay]')) return; state.ivaSel = tr.dataset.ivasel; render(); });
  qsa('[data-ivapay]', v).forEach(b => b.onclick = async () => {
    const k = b.dataset.ivapay; db.ivaVers ||= {};
    if (db.ivaVers[k]) { if (!(await uiConfirm('Annulla versamento', 'Il versamento IVA di questo periodo tornerà "da versare".', { ok: 'Annulla versamento', cancel: 'Indietro', danger: 1 }))) return; delete db.ivaVers[k]; }
    else { const d = await uiPrompt('Versamento IVA', 'Data del versamento con F24 (gg/mm/aaaa).', { value: fd(today()), ok: 'Segna versata' }); if (d == null) return; const m = d.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); db.ivaVers[k] = { data: m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : today() }; }
    await Store.save(); render(); toast('Liquidazione IVA aggiornata');
  });
  qsa('[data-undo]', v).forEach(b => b.onclick = async () => {
    if (!(await uiConfirm('Annulla invio', 'I documenti di questo rendiconto torneranno "da rendicontare".', { ok: 'Annulla invio', cancel: 'Indietro', danger: 1 }))) return;
    const id = b.dataset.undo; for (const c of ['fatture', 'passive', 'spese']) db[c].forEach(r => { if (r.rendicontoId === id) delete r.rendicontoId; });
    db.rendiconti = db.rendiconti.filter(x => x.id !== id); await Store.save(); render();
  });
  qsa('[data-set]', v).forEach(i => i.onchange = async () => { db.settings[i.dataset.set] = i.dataset.set === 'ivaDefault' ? num(i.value) : i.value; await Store.save(); toast('Impostazione salvata'); });
  qsa('[data-setl]', v).forEach(i => i.onchange = async () => { db.settings[i.dataset.setl] = i.value.split('\n').map(s => s.trim()).filter(Boolean); await Store.save(); toast('Impostazione salvata'); });
  const rf = $('#restoreFile'); if (rf) rf.onchange = () => { if (rf.files[0]) importBackup(rf.files[0]); rf.value = ''; };
  const imf = $('#importFile'); if (imf) imf.onchange = () => { if (imf.files[0]) importDocs(imf.files[0]); imf.value = ''; };
}
document.addEventListener('click', async e => {
  const sw = e.target.closest('[data-rictoggle]');
  if (sw) {
    const r = db.ricorrenti.find(x => x.id === sw.dataset.rictoggle); if (!r) return;
    if (r.attivo) { if (!(await uiConfirm('Sospendi abbonamento', `"${r.descrizione}" non registrerà più addebiti finché non lo riattivi. Quelli già registrati restano.`, { ok: 'Sospendi' }))) return; r.attivo = false; await Store.save(); toast('Abbonamento sospeso'); }
    else {
      const pend = ricPending(r);
      if (!(await uiConfirm('Riattiva abbonamento', `${pend.length === 1 ? 'L\'addebito del periodo di sospensione non verrà registrato. ' : pend.length ? `I ${pend.length} addebiti del periodo di sospensione non verranno registrati. ` : ''}${ricNext(r) ? 'Il prossimo addebito sarà il ' + fd(ricNext(r)) + '.' : 'Non ci sono addebiti futuri: controlla la data di fine.'}`, { ok: 'Riattiva' }))) return;
      r.saltati = [...(r.saltati || []), ...pend]; r.attivo = true; await Store.save(); toast('Abbonamento riattivato');
    }
    return render();
  }
  const t = e.target.closest('[data-edit],[data-new],[data-go],[data-act],nav a');
  if (!t) return;
  if (t.matches('nav a')) return go(t.dataset.v);
  if (t.dataset.edit) { const [k, id] = t.dataset.edit.split(':'); const r = db[k].find(x => x.id === id); if (r) openForm(k, r); return; }
  if (t.dataset.new) return openForm(t.dataset.new, null, t.dataset.carta ? { pagamento: PAG_CARTA } : {});
  if (t.dataset.go) { go(t.dataset.go); if (t.dataset.chipset) { state.chip[t.dataset.go] = +t.dataset.chipset; state.year = 'all'; render(); } return; }
  const a = t.dataset.act;
  if (a === 'connect') return Store.connected ? Store.connect() : Store.reconnect();
  if (a === 'backup') return exportBackup(true);
  if (a === 'backupLite') return exportBackup(false);
  if (a === 'restore') return $('#restoreFile').click();
  if (a === 'importDocs') return $('#importFile').click();
  if (a === 'csv') return download(rendName() + '.csv', rendCSV(), 'text/csv;charset=utf-8');
  if (a === 'xlsx') return rendExcel();
  if (a === 'rprint') return rendPrint();
  if (a === 'rcopy') return rendCopy();
  if (a === 'rsend') return rendSend();
  if (a === 'rmail') { const s = db.settings; location.href = `mailto:${encodeURIComponent(s.emailComm)}?subject=${encodeURIComponent(`${s.ragione} - documenti contabili ${fd(state.rend.from)} - ${fd(state.rend.to)}`)}&body=${encodeURIComponent(`Buongiorno,\n\nin allegato il rendiconto e i documenti del periodo ${fd(state.rend.from)} - ${fd(state.rend.to)}.\n\nCordiali saluti\n${s.ragione}`)}`; return; }
  if (a === 'demoReset') {
    if (!(await uiConfirm(SEED ? 'Ricarica dati dal file' : 'Ripristina esempi', SEED ? 'Le modifiche fatte in questa pagina verranno sostituite con i dati del file caricato.' : 'I dati inseriti in questa prova verranno sostituiti con quelli d\'esempio.', { ok: SEED ? 'Ricarica' : 'Ripristina' }))) return;
    db = demoData(); await Store.save(); render(); toast(SEED ? 'Dati ricaricati dal file' : 'Dati d\'esempio ripristinati'); return;
  }
  if (a === 'wipe') {
    if ((await uiPrompt('Cancella tutti i dati', 'Operazione irreversibile. Per confermare scrivi CANCELLA.', { placeholder: 'CANCELLA', ok: 'Cancella tutto' })) !== 'CANCELLA') return;
    for (const at of allAtts()) await Att.del(at);
    const keep = db.settings; db = emptyDb(); db.settings = keep; await Store.save(); render(); toast('Dati cancellati');
  }
});
$('#q').addEventListener('input', e => { state.q = e.target.value; $('#view').innerHTML = listView(state.view); bindView(); });
$('#year').addEventListener('change', e => { state.year = e.target.value; render(); });
$('#burger').onclick = () => $('#side').classList.toggle('open');
$('#modalBg').addEventListener('mousedown', e => { if (e.target.id === 'modalBg') closeForm(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && FORM) closeForm(); });
window.addEventListener('hashchange', () => { const h = location.hash.slice(1); if (h && h !== state.view && (ENT[h] || TITLES[h])) { state.view = h; render(); } });

function demoData() {
  if (SEED) return normalize(structuredClone(SEED));
  const d = emptyDb(), y = new Date().getFullYear(), m = new Date().getMonth();
  const dt = (mm, dd) => { const x = new Date(y, mm, dd); return x > new Date() ? `${y}-${String(m + 1).padStart(2, '0')}-01` : `${y}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`; };
  const mp = Math.max(0, m - 1), m2 = Math.max(0, m - 2);
  const fut = (mm, dd) => `${y}-${String(mm + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  d.settings.soci = ['Socio A (esempio)', 'Socio B (esempio)']; d.settings.carta = 'Visa Business •••• 0000 (esempio)';
  const c1 = { id: 'c1', nome: 'Alfa Industrie S.p.A. (esempio)', piva: '01234567890', referente: 'Ufficio acquisti', email: 'acquisti@example.com' };
  const c2 = { id: 'c2', nome: 'Beta Holding S.r.l. (esempio)', piva: '09876543210' };
  const f1 = { id: 'f1', nome: 'Studio legale Gamma (esempio)', categoria: 'Consulenze professionali' };
  const f2 = { id: 'f2', nome: 'TelcoNet S.p.A. (esempio)', categoria: 'Telefonia e internet' };
  d.clienti.push(c1, c2); d.fornitori.push(f1, f2);
  d.offerte.push({ id: 'o1', numero: `OFF-${y}-001`, data: dt(m2, 5), clienteId: 'c1', oggetto: 'Advisory per riorganizzazione societaria', imponibile: 18000, ivaPct: 22, stato: 'Accettata', descrizione: d.settings.condOfferta },
    { id: 'o2', numero: `OFF-${y}-002`, data: dt(mp, 18), clienteId: 'c2', oggetto: 'Due diligence partecipazione', imponibile: 9500, ivaPct: 22, stato: 'Inviata', validita: fut(m, 28) });
  d.ordini.push({ id: 'r1', numero: `ORD-${y}-001`, numeroOdA: 'PO-2291', data: dt(m2, 12), clienteId: 'c1', offertaId: 'o1', oggetto: 'Advisory per riorganizzazione societaria', imponibile: 18000, ivaPct: 22 });
  d.fatture.push({ id: 'i1', numero: `1/${y}`, data: dt(m2, 28), clienteId: 'c1', ordineId: 'r1', descrizione: 'Acconto 50% – Rif. Vs. ordine PO-2291', imponibile: 9000, ivaPct: 22, scadenza: dt(mp, 27), inviataSdi: true, incassata: true, dataIncasso: dt(mp, 26) },
    { id: 'i2', numero: `2/${y}`, data: dt(mp, 30), clienteId: 'c1', ordineId: 'r1', descrizione: 'SAL 25% – Rif. Vs. ordine PO-2291', imponibile: 4500, ivaPct: 22, scadenza: fut(Math.min(11, m + 1), 15), inviataSdi: true });
  d.passive.push({ id: 'p1', fornitoreId: 'f1', numero: '45/A', data: dt(mp, 10), descrizione: 'Parere su patti parasociali', categoria: 'Consulenze professionali', imponibile: 1200, ivaPct: 22, pagamento: 'Bonifico', pagata: true, dataPagamento: dt(mp, 20) },
    { id: 'p2', fornitoreId: 'f2', numero: 'TN-8812', data: dt(m, 2), descrizione: 'Fibra e telefonia ufficio', categoria: 'Telefonia e internet', imponibile: 49.9, ivaPct: 22, pagamento: PAG_CARTA, pagata: true, dataPagamento: dt(m, 2) });
  d.spese.push({ id: 's1', data: dt(m, 3), categoria: 'Carburante', descrizione: 'Rifornimento – trasferta Milano, incontro cliente Alfa', esercente: 'Distributore A1 (esempio)', socio: 'Socio A (esempio)', tipoDoc: 'Fattura', numeroDoc: '4471', totale: 78.4, ivaPct: 22, pagamento: PAG_CARTA, veicolo: 'AA 000 AA', km: 420 },
    { id: 's2', data: dt(m, 3), categoria: 'Pedaggi e parcheggi', descrizione: 'Pedaggio autostradale Milano', socio: 'Socio A (esempio)', tipoDoc: 'Ricevuta', totale: 23.6, ivaPct: 0, pagamento: PAG_CARTA },
    { id: 's3', data: dt(m, 6), categoria: 'Vitto e alloggio', descrizione: 'Pranzo di lavoro con cliente Beta', socio: 'Socio B (esempio)', tipoDoc: 'Scontrino', totale: 64, ivaPct: 0, pagamento: PAG_SOCIO },
    { id: 's4', data: dt(mp, 14), categoria: 'Materiale di consumo', descrizione: 'Toner e carta stampante', socio: 'Socio B (esempio)', tipoDoc: 'Scontrino', totale: 45, ivaPct: 0, pagamento: PAG_CARTA, verificato: true },
    { id: 's5', data: dt(mp, 22), categoria: 'Software e abbonamenti', descrizione: 'Abbonamento software firma digitale', socio: 'Socio A (esempio)', tipoDoc: 'Fattura', totale: 36.6, ivaPct: 22, pagamento: PAG_CARTA, verificato: true });
  return d;
}

(async () => {
  await Store.init();
  if (SEED && db.meta.seedId !== SEED.meta.seedId) { db = demoData(); await Store.save(); }
  if (DEMO && !SEED && !hasData(db)) { db = demoData(); await Store.save(); }
  if (!db.settings.metaiInit) {
    if (!db.partecipazioni.some(p => /metai/i.test(p.societa || ''))) db.partecipazioni.push({ id: uid(), societa: 'MetAI Innovation', quota: 24.7, stato: 'In acquisizione', dataIngresso: '', note: 'Partecipazione in fase di acquisizione da parte di FN Prime.' });
    db.settings.metaiInit = true; await Store.save();
  }
  await runRecurring();
  const h = location.hash.slice(1); if (ENT[h] || TITLES[h]) state.view = h;
  render();
})();
