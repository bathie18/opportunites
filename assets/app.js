/* =====================================================================
   Opportunités · Expert Géomatique Conseils (EGC)
   Page privée : déchiffre les lots de data/lots/ (alimentés par la veille)
   et enregistre le suivi (statuts, notes, dossiers) soit dans Supabase,
   soit dans le navigateur (mode démonstration).
   ===================================================================== */
(() => {
'use strict';

const CFG = Object.assign({ supabaseUrl: '', supabaseAnonKey: '', dataUrl: 'data/opportunites.json', veilleFunction: 'lancer-veille', tacheUrl: 'https://claude.ai/code/routines', boampUrl: 'https://github.com/bathie18/opportunites/actions/workflows/veille-boamp.yml' }, window.OPP_CONFIG || {});
const USE_SUPABASE = !!(CFG.supabaseUrl && CFG.supabaseAnonKey && window.supabase);

/* ───────── Référentiels ───────── */
const STATUTS = [
  { id: 'nouvelle',       label: 'À étudier',               short: 'À étudier',   color: '#7f8ea8' },
  { id: 'interesse',      label: 'Je compte me positionner', short: 'Intéressé',   color: '#2f9bff' },
  { id: 'en_preparation', label: 'Dossier en préparation',  short: 'En prépa.',   color: '#8b6cf0' },
  { id: 'soumis',         label: 'Positionné / soumis',     short: 'Soumis',      color: '#f28c28' },
  { id: 'gagne',          label: 'Retenu',                  short: 'Retenu',      color: '#2fbf7a' },
  { id: 'perdu',          label: 'Non retenu',              short: 'Non retenu',  color: '#e5484d' },
  { id: 'ecarte',         label: 'Écarté (pas pour moi)',   short: 'Écarté',      color: '#a0a8b8' }
];
const ST = Object.fromEntries(STATUTS.map(s => [s.id, s]));
const ACTIVE = ['interesse', 'en_preparation'];
const DONE = ['soumis', 'gagne', 'perdu', 'ecarte'];
// Types d'opportunités et zones géographiques
const TYPES = { mission: 'Mission / consultance', marche: 'Marché public', formation: 'Formation / intervention', emploi: 'Emploi', appel_projets: 'Appel à projets / AMI', individuel: 'Mission / consultance', cabinet: 'Marché (cabinet)', non_precise: 'À préciser' };
const typeKey = t => t === 'individuel' ? 'mission' : (t || 'non_precise');
const zoneOf = o => { const r = (o.region || '').toLowerCase(); if ((o.code_pays || '').toUpperCase() === 'FR' || /france/i.test(o.pays || '')) return /bourgogne|franche|bfc/.test(r) ? 'bfc' : 'france'; return 'international'; };
const ZONES = { bfc: 'Bourgogne-Franche-Comté', france: 'France (hors BFC)', international: 'International' };
const CATEGORIES = ['Offre technique', 'Offre financière', 'CV', 'Lettre de motivation', "Manifestation d'intérêt",
  'Références / attestations', 'Avis / TDR', 'Correspondance', 'Contrat', 'Autre'];

// Centroïdes approximatifs (lat, lng) pour la carte
const CENTROIDS = {
  SN:[14.5,-14.45], ML:[17.6,-3.99], BF:[12.24,-1.56], BJ:[9.3,2.32], CI:[7.54,-5.55], GN:[9.95,-11.0], MR:[20.0,-10.9],
  NE:[17.6,8.08], TG:[8.62,0.82], TD:[15.45,18.73], CM:[5.7,12.35], CG:[-0.7,15.2], CD:[-2.9,23.6], GA:[-0.8,11.6],
  NG:[9.08,8.68], GH:[7.95,-1.02], MA:[31.8,-7.09], DZ:[28.0,1.66], TN:[34.0,9.5], DJ:[11.8,42.6], KE:[0.2,37.9],
  IT:[41.9,12.5], FR:[46.6,2.4], GM:[13.45,-15.4], GW:[11.8,-15.2], SL:[8.46,-11.8], LR:[6.43,-9.43], CF:[6.6,20.9],
  RW:[-1.94,29.9], BI:[-3.37,29.9], ET:[9.15,40.5], MG:[-18.8,46.9], ZA:[-30.6,22.9], EG:[26.8,30.8], SD:[12.9,30.2],
  SS:[7.0,30.0], SO:[5.15,46.2], UG:[1.37,32.3], TZ:[-6.37,34.9], BE:[50.5,4.47], CH:[46.8,8.23], CA:[56.1,-106.3],
  US:[37.1,-95.7], CV:[15.1,-23.6], ST:[0.2,6.6], GQ:[1.6,10.3], AO:[-11.2,17.9], MZ:[-18.7,35.5], ZM:[-13.1,27.8],
  ZW:[-19.0,29.2], LY:[26.3,17.2], ER:[15.2,39.8], KM:[-11.9,43.9], MU:[-20.3,57.6], HT:[19.0,-72.3], DE:[51.2,10.4]
};

/* ───────── Utilitaires ───────── */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDL = s => { if (!s) return null; const d = new Date(s.length <= 10 ? s + 'T23:59' : s); return isNaN(d) ? null : d; };
const fmtDate = (s, opt = { day: '2-digit', month: 'short', year: 'numeric' }) => { const d = typeof s === 'string' ? parseDL(s) : s; return d ? d.toLocaleDateString('fr-FR', opt) : '—'; };
const fmtDateTime = s => { const d = parseDL(s); if (!d) return 'Non précisée'; const t = s.length > 10 && !s.endsWith('23:59') ? ' à ' + d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''; return fmtDate(d, { weekday: 'short', day: '2-digit', month: 'long', year: 'numeric' }) + t; };
const daysLeft = o => { const d = parseDL(o.date_limite); if (!d) return null; const a = new Date(d); a.setHours(0, 0, 0, 0); return Math.round((a - today0()) / 864e5); };
const isClosed = o => { const d = parseDL(o.date_limite); return d ? d < new Date() : false; };
const flag = cc => cc && cc.length === 2 ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1F1A5 + c.charCodeAt(0))) : '🌍';
const fmtSize = b => b == null ? '' : b < 1024 ? b + ' o' : b < 1048576 ? (b / 1024).toFixed(0) + ' Ko' : (b / 1048576).toFixed(1) + ' Mo';
const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 2200); }

function dueInfo(o, st) {
  const n = daysLeft(o);
  if (n === null) return { cls: '', big: '—', small: 'non précisée', label: 'Date non précisée' };
  if (n < 0) return { cls: 'past', big: fmtDate(o.date_limite, { day: '2-digit' }), small: fmtDate(o.date_limite, { month: 'short' }), label: 'Close' };
  const done = DONE.includes(st);
  const cls = done ? '' : n <= 3 ? 'urgent' : n <= 7 ? 'soon' : '';
  return { cls, big: n === 0 ? "Auj." : 'J-' + n, small: fmtDate(o.date_limite, { day: '2-digit', month: 'short' }), label: n === 0 ? "Aujourd'hui" : n === 1 ? 'Demain' : `Dans ${n} jours` };
}

/* ───────── Stockage : navigateur (démo) ───────── */
const LocalStore = {
  name: 'local',
  async init() { return { needLogin: false }; },
  _get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  _set(k, v) { localStorage.setItem(k, JSON.stringify(v)); },
  _db() {
    return this.__db || (this.__db = new Promise((res, rej) => {
      const r = indexedDB.open('opp_files', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
  },
  async _idb(mode, fn) { const db = await this._db(); return new Promise((res, rej) => { const tx = db.transaction('files', mode); const q = fn(tx.objectStore('files')); tx.oncomplete = () => res(q && q.result); tx.onerror = () => rej(tx.error); }); },
  async loadAll() { return { suivi: this._get('opp_suivi', {}), perso: this._get('opp_perso', []), docs: this._get('opp_docs', []) }; },
  async saveSuivi(id, s) { const all = this._get('opp_suivi', {}); all[id] = s; this._set('opp_suivi', all); },
  async savePerso(o) { const all = this._get('opp_perso', []).filter(x => x.id !== o.id); all.push(o); this._set('opp_perso', all); },
  async deletePerso(id) { this._set('opp_perso', this._get('opp_perso', []).filter(x => x.id !== id)); },
  async addDoc(oppId, file, categorie) {
    const doc = { id: uid(), opp_id: oppId, nom: file.name, categorie, mime: file.type, taille: file.size, created_at: new Date().toISOString(), chemin: 'local/' + uid() };
    await this._idb('readwrite', s => s.put(file, doc.chemin));
    const all = this._get('opp_docs', []); all.push(doc); this._set('opp_docs', all); return doc;
  },
  async addLink(oppId, nom, url, categorie) {
    const doc = { id: uid(), opp_id: oppId, nom, url, categorie, created_at: new Date().toISOString(), chemin: '' };
    const all = this._get('opp_docs', []); all.push(doc); this._set('opp_docs', all); return doc;
  },
  async updateDoc(doc) { this._set('opp_docs', this._get('opp_docs', []).map(d => d.id === doc.id ? doc : d)); },
  async openDoc(doc) { if (doc.url) return doc.url; const blob = await this._idb('readonly', s => s.get(doc.chemin)); return blob ? URL.createObjectURL(blob) : null; },
  async deleteDoc(doc) { if (doc.chemin) await this._idb('readwrite', s => s.delete(doc.chemin)); this._set('opp_docs', this._get('opp_docs', []).filter(d => d.id !== doc.id)); }
};

/* ───────── Stockage : Supabase (mode sécurisé) ───────── */
const SupaStore = {
  name: 'supabase',
  async init() {
    this.sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey);
    const { data } = await this.sb.auth.getSession();
    this.user = data.session?.user || null;
    return { needLogin: !this.user };
  },
  async login(email, password) { const { data, error } = await this.sb.auth.signInWithPassword({ email, password }); if (error) throw error; this.user = data.user; },
  async magic(email) { const { error } = await this.sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.href.split('#')[0] } }); if (error) throw error; },
  async logout() { await this.sb.auth.signOut(); },
  async loadAll() {
    const [s, p, d] = await Promise.all([
      this.sb.from('suivi').select('*'),
      this.sb.from('opportunites_perso').select('*'),
      this.sb.from('documents').select('*').order('created_at')
    ]);
    for (const r of [s, p, d]) if (r.error) throw r.error;
    return { suivi: Object.fromEntries(s.data.map(r => [r.opp_id, r])), perso: p.data.map(r => r.data), docs: d.data };
  },
  async saveSuivi(id, s) {
    const row = { opp_id: id, statut: s.statut, priorite: s.priorite || 0, notes: s.notes || '', date_soumission: s.date_soumission || null,
      montant: s.montant === '' || s.montant == null ? null : Number(s.montant), devise: s.devise || 'EUR', resultat_le: s.resultat_le || null,
      motif: s.motif || '', checklist: s.checklist || {}, historique: s.historique || [], updated_at: new Date().toISOString() };
    const { error } = await this.sb.from('suivi').upsert(row); if (error) throw error;
  },
  async savePerso(o) { const { error } = await this.sb.from('opportunites_perso').upsert({ id: o.id, data: o }); if (error) throw error; },
  async deletePerso(id) { const { error } = await this.sb.from('opportunites_perso').delete().eq('id', id); if (error) throw error; },
  async addDoc(oppId, file, categorie) {
    const safe = file.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w.\-]+/g, '_');
    const chemin = `${this.user.id}/${oppId}/${Date.now()}_${safe}`;
    const up = await this.sb.storage.from('dossiers').upload(chemin, file, { contentType: file.type || undefined });
    if (up.error) throw up.error;
    const { data, error } = await this.sb.from('documents').insert({ opp_id: oppId, nom: file.name, chemin, categorie, mime: file.type, taille: file.size }).select().single();
    if (error) throw error; return data;
  },
  async addLink(oppId, nom, url, categorie) {
    const { data, error } = await this.sb.from('documents').insert({ opp_id: oppId, nom, chemin: '', url, categorie }).select().single();
    if (error) throw error; return data;
  },
  async updateDoc(doc) { const { error } = await this.sb.from('documents').update({ categorie: doc.categorie, nom: doc.nom }).eq('id', doc.id); if (error) throw error; },
  async openDoc(doc) {
    if (doc.url) return doc.url;
    const { data, error } = await this.sb.storage.from('dossiers').createSignedUrl(doc.chemin, 600, { download: doc.nom });
    if (error) throw error; return data.signedUrl;
  },
  async deleteDoc(doc) {
    if (doc.chemin) { const r = await this.sb.storage.from('dossiers').remove([doc.chemin]); if (r.error) throw r.error; }
    const { error } = await this.sb.from('documents').delete().eq('id', doc.id); if (error) throw error;
  }
};

const store = USE_SUPABASE ? SupaStore : LocalStore;

/* ───────── Coffre : chiffrement des offres ─────────
   Les offres sont publiées chiffrées (data/lots/*.json). La clé privée, elle-même chiffrée par la
   phrase secrète de Bathie (data/cle.json), ne s'ouvre que dans son navigateur. */
const Coffre = {
  ITER: 600000,
  b64: buf => btoa(String.fromCharCode(...new Uint8Array(buf))),
  unb64: s => Uint8Array.from(atob(s), c => c.charCodeAt(0)),
  async lireCle() {
    try { const r = await fetch('data/cle.json?t=' + Date.now(), { cache: 'no-store' }); return r.ok ? await r.json() : null; } catch { return null; }
  },
  async deriver(phrase, sel, iter) {
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(phrase), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: sel, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  },
  async creer(phrase) {
    const paire = await crypto.subtle.generateKey({ name: 'RSA-OAEP', modulusLength: 3072, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['encrypt', 'decrypt']);
    const spki = await crypto.subtle.exportKey('spki', paire.publicKey);
    const pkcs8 = await crypto.subtle.exportKey('pkcs8', paire.privateKey);
    const sel = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const k = await this.deriver(phrase, sel, this.ITER);
    const privee = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, pkcs8);
    const fichier = { version: 1, cree_le: isoDay(new Date()), alg: 'RSA-OAEP-3072-SHA256', kdf: 'PBKDF2-SHA256', iter: this.ITER,
      sel: this.b64(sel), iv: this.b64(iv), publique: this.b64(spki), privee_chiffree: this.b64(privee) };
    const cle = await crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
    return { fichier, cle };
  },
  async ouvrir(phrase, f) {
    const k = await this.deriver(phrase, this.unb64(f.sel), f.iter || this.ITER);
    const pkcs8 = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.unb64(f.iv) }, k, this.unb64(f.privee_chiffree)); // lève une erreur si la phrase est fausse
    return crypto.subtle.importKey('pkcs8', pkcs8, { name: 'RSA-OAEP', hash: 'SHA-256' }, false, ['decrypt']);
  },
  async dechiffrerLot(lot, cle) {
    const kBrut = await crypto.subtle.decrypt({ name: 'RSA-OAEP' }, cle, this.unb64(lot.cle));
    const k = await crypto.subtle.importKey('raw', kBrut, 'AES-GCM', false, ['decrypt']);
    const clair = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: this.unb64(lot.iv) }, k, this.unb64(lot.donnees));
    return JSON.parse(new TextDecoder().decode(clair));
  },
  // Mémorisation facultative sur l'appareil : la clé est rangée dans IndexedDB sous forme non exportable
  _db() { return new Promise((res, rej) => { const r = indexedDB.open('opp_coffre', 1); r.onupgradeneeded = () => r.result.createObjectStore('k'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
  async memoriser(cle) { const db = await this._db(); await new Promise((res, rej) => { const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').put(cle, 'privee'); tx.oncomplete = res; tx.onerror = () => rej(tx.error); }); },
  async souvenir() { try { const db = await this._db(); return await new Promise(res => { const q = db.transaction('k').objectStore('k').get('privee'); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); } catch { return null; } },
  async oublier() { try { const db = await this._db(); await new Promise(res => { const tx = db.transaction('k', 'readwrite'); tx.objectStore('k').delete('privee'); tx.oncomplete = res; tx.onerror = res; }); } catch {} }
};

/* ───────── État ───────── */
const S = {
  veille: [], perso: [], pistes: [], synthese: null, updated: '', suivi: {}, docs: [],
  view: 'dashboard', sort: { key: 'date_limite', dir: 1 }, cal: (() => { const d = today0(); d.setDate(1); return d; })(),
  f: { q: '', zone: '', pert: '', type: '', pays: '', statut: '', open: true },
  openId: null, map: null, mapLayer: null
};
// La page est celle d'EGC : les offres destinées au seul CEGIT (cabinet) sont écartées
const isEGC = o => !o.entite || o.entite.toUpperCase().includes('EGC');
const all = () => [...S.veille, ...S.perso].filter(isEGC);
const byId = id => all().find(o => o.id === id);
const suiviOf = id => S.suivi[id] || { statut: 'nouvelle', priorite: 0, notes: '', checklist: {}, historique: [] };
const docsOf = id => S.docs.filter(d => d.opp_id === id);

function visible(o) {
  const f = S.f, s = suiviOf(o.id);
  if (f.pert && o.pertinence !== f.pert) return false;
  if (f.zone && zoneOf(o) !== f.zone) return false;
  if (f.type && typeKey(o.type) !== f.type) return false;
  if (f.pays && o.pays !== f.pays) return false;
  if (f.statut && s.statut !== f.statut) return false;
  if (f.open && isClosed(o) && ['nouvelle', 'ecarte'].includes(s.statut) && !f.statut) return false;
  if (f.q) {
    const hay = [o.titre, o.organisation, o.bailleur, o.pays, o.region, o.departement, o.ville, o.reference, o.resume, (o.theme || []).join(' '), s.notes].join(' ').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    const q = f.q.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
    if (!q.split(/\s+/).every(w => hay.includes(w))) return false;
  }
  return true;
}
const list = () => all().filter(visible);
const byDeadline = (a, b) => (parseDL(a.date_limite)?.getTime() ?? 9e15) - (parseDL(b.date_limite)?.getTime() ?? 9e15);

async function setSuivi(id, patch, { quiet } = {}) {
  const cur = { ...suiviOf(id) };
  if (patch.statut && patch.statut !== cur.statut) {
    cur.historique = [...(cur.historique || []), { le: new Date().toISOString(), statut: patch.statut }];
    if (patch.statut === 'soumis' && !cur.date_soumission) patch.date_soumission = isoDay(new Date());
    if (['gagne', 'perdu'].includes(patch.statut) && !cur.resultat_le) patch.resultat_le = isoDay(new Date());
  }
  const next = { ...cur, ...patch };
  S.suivi[id] = next;
  try { await store.saveSuivi(id, next); if (!quiet) toast('Enregistré'); }
  catch (e) { console.error(e); toast('Erreur d’enregistrement : ' + (e.message || e)); }
  return next;
}

/* ───────── Petits composants ───────── */
const chipEnt = o => '';
const chipPert = o => o.pertinence ? `<span class="chip ${o.pertinence}">${o.pertinence === 'haute' ? '★ ' : ''}${esc(o.pertinence[0].toUpperCase() + o.pertinence.slice(1))}</span>` : '';
const chipType = o => `<span class="chip">${esc(TYPES[typeKey(o.type)] || 'À préciser')}</span>`;
const lieu = o => [o.ville, o.departement, o.region].filter(Boolean).join(' · ');
const chipSt = st => `<span class="status-pill" style="color:${ST[st].color}"><span class="dot"></span>${esc(ST[st].label)}</span>`;
const dueBox = o => { const d = dueInfo(o, suiviOf(o.id).statut); return `<div class="due ${d.cls}" title="${esc(fmtDateTime(o.date_limite))}"><b>${d.big}</b><span>${d.small}</span></div>`; };
const dueChip = o => { const d = dueInfo(o, suiviOf(o.id).statut); return `<span class="deadline-chip ${d.cls}" title="${esc(fmtDateTime(o.date_limite))}">${d.cls === 'past' ? 'Close ' + d.small + ' ' + d.big : d.big === '—' ? 'Sans date' : d.big + ' · ' + d.small}</span>`; };
const rowHTML = o => `<div class="row" data-open="${esc(o.id)}">${dueBox(o)}<div><div class="t">${esc(o.titre)}</div>
  <div class="m">${flag(o.code_pays)} ${esc(o.region || o.pays)} · ${esc(o.organisation)}</div></div>
  <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-end">${chipEnt(o)}${chipSt(suiviOf(o.id).statut)}</div></div>`;

/* ───────── Vue : tableau de bord ───────── */
function renderDashboard() {
  const L = list(), A = all();
  const open = L.filter(o => !isClosed(o) && suiviOf(o.id).statut !== 'ecarte');
  const urgent = open.filter(o => { const n = daysLeft(o); return n !== null && n <= 7 && !DONE.includes(suiviOf(o.id).statut); });
  const cnt = st => A.filter(o => suiviOf(o.id).statut === st).length;
  const won = cnt('gagne'), lost = cnt('perdu');
  const rate = won + lost ? Math.round(100 * won / (won + lost)) + ' %' : '—';
  const upcoming = open.filter(o => !['gagne', 'perdu', 'ecarte'].includes(suiviOf(o.id).statut)).sort(byDeadline).slice(0, 8);
  const toStudy = L.filter(o => suiviOf(o.id).statut === 'nouvelle' && o.pertinence === 'haute' && !isClosed(o)).sort(byDeadline);
  const maxF = Math.max(1, ...STATUTS.map(s => cnt(s.id)));

  const pays = {}; L.forEach(o => { const k = zoneOf(o) === 'international' ? o.pays : ZONES[zoneOf(o)]; pays[k] = (pays[k] || 0) + 1; });
  const paysArr = Object.entries(pays).sort((a, b) => b[1] - a[1]).slice(0, 7); const maxP = Math.max(1, ...paysArr.map(p => p[1]));
  const bail = {}; L.forEach(o => { const k = o.bailleur || o.organisation || '—'; bail[k] = (bail[k] || 0) + 1; });
  const bailArr = Object.entries(bail).sort((a, b) => b[1] - a[1]).slice(0, 7); const maxB = Math.max(1, ...bailArr.map(b => b[1]));

  const sy = S.synthese;
  const syHTML = sy && sy.resume ? `<div class="panel synth"><h3>📰 Synthèse de la veille du ${fmtDate(sy.date || S.updated, { day: 'numeric', month: 'long', year: 'numeric' })}</h3>
    <p style="margin:0 0 8px;text-align:justify">${esc(sy.resume)}</p>
    ${(sy.a_traiter || []).map(byId).filter(Boolean).length ? `<div class="rows">${(sy.a_traiter || []).map(byId).filter(Boolean).map(rowHTML).join('')}</div>` : ''}
    ${(sy.remarques || []).length ? `<div class="muted small" style="margin-top:8px">${sy.remarques.map(r => '⚠️ ' + esc(r)).join('<br>')}</div>` : ''}</div>` : '';
  $('#v-dashboard').innerHTML = `${syHTML}
  <div class="kpis">
    <div class="kpi" style="--k:var(--accent-2)" data-kpi="open"><div class="v">${open.length}</div><div class="l">Opportunités ouvertes</div><div class="s">${L.length} au total (filtres)</div></div>
    <div class="kpi" style="--k:var(--danger)" data-kpi="urgent"><div class="v">${urgent.length}</div><div class="l">Échéance ≤ 7 jours</div><div class="s">à traiter en priorité</div></div>
    <div class="kpi" style="--k:var(--violet)" data-kpi="en_preparation"><div class="v">${cnt('interesse') + cnt('en_preparation')}</div><div class="l">En cours</div><div class="s">${cnt('interesse')} intéressé · ${cnt('en_preparation')} en prépa.</div></div>
    <div class="kpi" style="--k:var(--accent)" data-kpi="soumis"><div class="v">${cnt('soumis')}</div><div class="l">Positionné / soumis</div><div class="s">en attente de réponse</div></div>
    <div class="kpi" style="--k:var(--ok)" data-kpi="gagne"><div class="v">${won}</div><div class="l">Retenues</div><div class="s">${lost} non retenue${lost > 1 ? 's' : ''}</div></div>
    <div class="kpi" style="--k:#c9a227" data-kpi="rate"><div class="v">${rate}</div><div class="l">Taux de succès</div><div class="s">retenues / réponses connues</div></div>
  </div>
  <div class="grid-2">
    <div class="panel"><h3>⏳ Prochaines échéances <span class="count">${upcoming.length}</span></h3>
      <div class="rows">${upcoming.map(rowHTML).join('') || '<div class="empty">Aucune échéance à venir avec ces filtres.</div>'}</div></div>
    <div style="display:flex;flex-direction:column;gap:14px">
      <div class="panel"><h3>🎯 Mon pipeline</h3><div class="funnel">
        ${STATUTS.map(s => `<div class="step" data-st="${s.id}"><div class="b" style="background:${s.color};width:${Math.max(8, 100 * cnt(s.id) / maxF) * .62}%">${cnt(s.id)}</div><span class="lbl">${esc(s.label)}</span></div>`).join('')}
      </div></div>
      <div class="panel"><h3>⭐ À étudier : pertinence haute <span class="count">${toStudy.length}</span></h3>
        <div class="rows">${toStudy.slice(0, 4).map(rowHTML).join('') || '<div class="empty">Rien de neuf : tout est trié 👌</div>'}</div></div>
    </div>
  </div>
  <div class="grid-3">
    <div class="panel"><h3>🌍 Par zone</h3><div class="bars">${paysArr.map(([p, n]) => `<div class="bar"><span>${ZONES.bfc === p || ZONES.france === p ? '🇫🇷' : flag(A.find(o => o.pays === p)?.code_pays)} ${esc(p)}</span><div class="track"><div class="fill" style="width:${100 * n / maxP}%"></div></div><span class="n">${n}</span></div>`).join('') || '<div class="empty">—</div>'}</div></div>
    <div class="panel"><h3>💶 Par bailleur / donneur d'ordre</h3><div class="bars">${bailArr.map(([b, n]) => `<div class="bar"><span title="${esc(b)}" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b)}</span><div class="track"><div class="fill" style="background:var(--accent-2);width:${100 * n / maxB}%"></div></div><span class="n">${n}</span></div>`).join('') || '<div class="empty">—</div>'}</div></div>
    <div class="panel"><h3>🔭 Pistes à surveiller</h3><div class="rows small">${S.pistes.map(p => `<div style="padding:5px 2px;border-bottom:1px solid var(--line)">${esc(p)}</div>`).join('') || '<div class="empty">—</div>'}</div></div>
  </div>`;
  $$('.kpi', $('#v-dashboard')).forEach(k => k.onclick = () => {
    const v = k.dataset.kpi; resetFilters(false);
    if (ST[v]) S.f.statut = v; if (v === 'urgent' || v === 'open') { S.sort = { key: 'date_limite', dir: 1 }; }
    syncFilterUI(); go(v === 'urgent' || v === 'open' ? 'list' : 'pipeline');
  });
  $$('.funnel .step').forEach(s => s.onclick = () => { S.f.statut = s.dataset.st; S.f.open = false; syncFilterUI(); go('list'); });
}

/* ───────── Vue : pipeline ───────── */
function renderPipeline() {
  const L = list();
  $('#v-pipeline').innerHTML = `<div class="board">${STATUTS.map(s => {
    const items = L.filter(o => suiviOf(o.id).statut === s.id).sort((a, b) => (suiviOf(b.id).priorite || 0) - (suiviOf(a.id).priorite || 0) || byDeadline(a, b));
    return `<div class="col"><div class="col-h"><span class="dot" style="color:${s.color}"></span>${esc(s.label)}<span class="n">${items.length}</span></div>
      <div class="col-b" data-st="${s.id}">${items.map(o => {
        const nd = docsOf(o.id).length;
        return `<div class="card" draggable="true" data-id="${esc(o.id)}">
          <div class="top">${chipEnt(o)}${chipPert(o)}${suiviOf(o.id).priorite ? '<span class="star">★</span>' : ''}</div>
          <div class="t">${esc(o.titre)}</div>
          <div class="o">${flag(o.code_pays)} ${esc(o.pays)} · ${esc(o.organisation)}</div>
          <div class="f">${dueChip(o)}${nd ? `<span class="chip">📎 ${nd}</span>` : ''}${suiviOf(o.id).notes ? '<span class="chip">📝</span>' : ''}</div></div>`;
      }).join('')}</div></div>`;
  }).join('')}</div>`;
  $$('.card', $('#v-pipeline')).forEach(c => {
    c.onclick = () => openDrawer(c.dataset.id);
    c.ondragstart = e => { e.dataTransfer.setData('text/plain', c.dataset.id); c.classList.add('dragging'); };
    c.ondragend = () => c.classList.remove('dragging');
  });
  $$('.col-b', $('#v-pipeline')).forEach(col => {
    col.ondragover = e => { e.preventDefault(); col.classList.add('over'); };
    col.ondragleave = () => col.classList.remove('over');
    col.ondrop = async e => {
      e.preventDefault(); col.classList.remove('over');
      const id = e.dataTransfer.getData('text/plain'); if (!id || suiviOf(id).statut === col.dataset.st) return;
      await setSuivi(id, { statut: col.dataset.st }, { quiet: true }); toast('→ ' + ST[col.dataset.st].label); render();
    };
  });
}

/* ───────── Vue : liste ───────── */
const COLS = [
  { key: 'date_limite', label: 'Échéance' }, { key: 'titre', label: 'Intitulé' }, { key: 'organisation', label: 'Organisation' },
  { key: 'pays', label: 'Pays' }, { key: 'type', label: 'Type' }, { key: 'pertinence', label: 'Pertinence' },
  { key: 'statut', label: 'Mon statut' }, { key: 'docs', label: '📎' }, { key: 'detecte_le', label: 'Détectée' }
];
function sortVal(o, k) {
  if (k === 'date_limite') return parseDL(o.date_limite)?.getTime() ?? 9e15;
  if (k === 'pertinence') return { haute: 0, moyenne: 1, basse: 2 }[o.pertinence] ?? 3;
  if (k === 'statut') return STATUTS.findIndex(s => s.id === suiviOf(o.id).statut);
  if (k === 'docs') return docsOf(o.id).length;
  return (o[k] || '').toString().toLowerCase();
}
function renderList() {
  const { key, dir } = S.sort;
  const L = list().sort((a, b) => { const x = sortVal(a, key), y = sortVal(b, key); return (x > y ? 1 : x < y ? -1 : 0) * dir; });
  $('#v-list').innerHTML = `<div class="muted small" style="margin:2px 0 8px">${L.length} opportunité${L.length > 1 ? 's' : ''} · clique sur un en-tête pour trier</div>
  <div class="table-wrap"><table><thead><tr>${COLS.map(c => `<th data-k="${c.key}" class="${c.key === key ? 'sorted' : ''}">${c.label}${c.key === key ? (dir > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('')}</tr></thead>
  <tbody>${L.map(o => `<tr data-open="${esc(o.id)}">
    <td>${dueChip(o)}</td>
    <td><div class="t">${suiviOf(o.id).priorite ? '<span style="color:var(--accent)">★</span> ' : ''}${esc(o.titre)}</div><div class="muted small">${esc(o.reference || '')}</div></td>
    <td>${esc(o.organisation)}<div class="muted small">${esc(o.bailleur || '')}</div></td>
    <td>${flag(o.code_pays)} ${esc(o.pays)}</td><td>${chipType(o)}</td>
    <td>${chipPert(o)}</td><td>${chipSt(suiviOf(o.id).statut)}</td><td>${docsOf(o.id).length || ''}</td>
    <td class="muted small">${fmtDate(o.detecte_le)}</td></tr>`).join('') || `<tr><td colspan="9" class="empty">Aucune opportunité avec ces filtres.</td></tr>`}</tbody></table></div>`;
  $$('th', $('#v-list')).forEach(th => th.onclick = () => { const k = th.dataset.k; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : 1 }; renderList(); });
}

/* ───────── Vue : échéancier ───────── */
function renderCalendar() {
  const m = new Date(S.cal), y = m.getFullYear(), mo = m.getMonth();
  const start = new Date(y, mo, 1); const off = (start.getDay() + 6) % 7; start.setDate(1 - off);
  const L = list().filter(o => o.date_limite);
  const byDay = {}; L.forEach(o => { const k = isoDay(parseDL(o.date_limite)); (byDay[k] = byDay[k] || []).push(o); });
  const days = []; for (let i = 0; i < 42; i++) { const d = new Date(start); d.setDate(start.getDate() + i); days.push(d); }
  const tk = isoDay(new Date());
  const monthItems = L.filter(o => { const d = parseDL(o.date_limite); return d.getMonth() === mo && d.getFullYear() === y; }).sort(byDeadline);
  const noDate = list().filter(o => !o.date_limite);
  $('#v-calendar').innerHTML = `<div class="grid-2" style="grid-template-columns:2.2fr 1fr">
  <div class="panel"><div class="cal-head"><button class="btn icon" id="cal-prev">‹</button><h3>${m.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' })}</h3><button class="btn icon" id="cal-next">›</button><button class="btn ghost" id="cal-today">Aujourd'hui</button></div>
  <div class="cal">${['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'].map(d => `<div class="dow">${d}</div>`).join('')}
  ${days.map(d => { const k = isoDay(d); const evs = byDay[k] || [];
    return `<div class="day ${d.getMonth() !== mo ? 'out' : ''} ${k === tk ? 'today' : ''}"><span class="d">${d.getDate()}</span>${evs.map(o => `<div class="ev" style="--c:${ST[suiviOf(o.id).statut].color}" data-open="${esc(o.id)}" title="${esc(o.titre)}">${esc(o.titre)}</div>`).join('')}</div>`; }).join('')}</div></div>
  <div class="panel"><h3>📅 Ce mois-ci <span class="count">${monthItems.length}</span></h3><div class="rows">${monthItems.map(rowHTML).join('') || '<div class="empty">Aucune échéance ce mois-ci.</div>'}</div>
  ${noDate.length ? `<h3 style="margin-top:16px">Sans date limite <span class="count">${noDate.length}</span></h3><div class="rows">${noDate.map(rowHTML).join('')}</div>` : ''}</div></div>`;
  $('#cal-prev').onclick = () => { S.cal.setMonth(S.cal.getMonth() - 1); renderCalendar(); };
  $('#cal-next').onclick = () => { S.cal.setMonth(S.cal.getMonth() + 1); renderCalendar(); };
  $('#cal-today').onclick = () => { S.cal = today0(); S.cal.setDate(1); renderCalendar(); };
}

/* ───────── Vue : carte ───────── */
function renderMap() {
  const host = $('#v-map');
  if (!host.dataset.ready) {
    host.innerHTML = `<div class="map-wrap"><div id="map"></div><div class="panel"><h3>🗺️ Opportunités par pays</h3>
      <div class="legend">${STATUTS.map(s => `<div><span class="dot" style="color:${s.color}"></span> ${esc(s.label)}</div>`).join('')}</div>
      <p class="muted small">La taille du cercle indique le nombre d'opportunités ; sa couleur, le statut le plus avancé. Clique sur un pays pour voir le détail.</p>
      <div id="map-side" class="rows"></div></div></div>`;
    host.dataset.ready = '1';
  }
  setTimeout(() => {
    if (!window.L) { $('#map').innerHTML = '<div class="empty">Carte indisponible (Leaflet non chargé).</div>'; return; }
    if (!S.map) {
      S.map = L.map('map', { worldCopyJump: true }).setView([46.8, 4.5], 5);
      // Fonds sans clé d'API : OpenStreetMap (par défaut) et Plan IGN (Géoplateforme)
      const osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        { attribution: '© <a href="https://www.openstreetmap.org/copyright">contributeurs OpenStreetMap</a>', maxZoom: 18 });
      const ign = L.tileLayer('https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}',
        { attribution: '© <a href="https://geoservices.ign.fr">IGN – Géoplateforme</a>', maxZoom: 18 });
      osm.addTo(S.map); S.tiles = osm;
      L.control.layers({ 'OpenStreetMap': osm, 'Plan IGN (France)': ign }, null, { position: 'topright' }).addTo(S.map);
    }
    S.map.invalidateSize();
    if (S.mapLayer) S.mapLayer.remove();
    S.mapLayer = L.layerGroup().addTo(S.map);
    const groups = {}; list().forEach(o => { if (CENTROIDS[o.code_pays]) (groups[o.code_pays] = groups[o.code_pays] || []).push(o); });
    const rank = ['ecarte', 'nouvelle', 'perdu', 'interesse', 'en_preparation', 'soumis', 'gagne'];
    const pts = [];
    Object.entries(groups).forEach(([cc, os]) => {
      const best = os.map(o => suiviOf(o.id).statut).sort((a, b) => rank.indexOf(b) - rank.indexOf(a))[0];
      const c = L.circleMarker(CENTROIDS[cc], { radius: 9 + Math.sqrt(os.length) * 6, color: '#fff', weight: 2, fillColor: ST[best].color, fillOpacity: .85 }).addTo(S.mapLayer);
      c.bindTooltip(`${flag(cc)} ${os[0].pays} · ${os.length}`, { direction: 'top' });
      c.bindPopup(`<b>${flag(cc)} ${esc(os[0].pays)}</b>${os.sort(byDeadline).map(o => `<div class="pop-item" data-open="${esc(o.id)}">${esc(o.titre)}<br><span style="opacity:.65">${esc(o.organisation)} · ${o.date_limite ? fmtDate(o.date_limite) : 'sans date'}</span></div>`).join('')}`, { maxWidth: 320 });
      c.on('click', () => { $('#map-side').innerHTML = os.sort(byDeadline).map(rowHTML).join(''); });
      pts.push(CENTROIDS[cc]);
    });
    const nogeo = list().filter(o => !CENTROIDS[o.code_pays]);
    if (!$('#map-side').innerHTML && nogeo.length) $('#map-side').innerHTML = `<div class="muted small" style="margin:6px 0">Non localisées (international, à distance) :</div>` + nogeo.map(rowHTML).join('');
    if (pts.length && !S.mapFitted) { S.map.fitBounds(pts, { padding: [40, 40], maxZoom: 5 }); S.mapFitted = true; }
  }, 30);
}

/* ───────── Fiche détaillée ───────── */
function openDrawer(id) { S.openId = id; renderDrawer(); $('#drawer').classList.add('open'); $('#scrim').classList.add('open'); $('#drawer').setAttribute('aria-hidden', 'false'); }
function closeDrawer() { S.openId = null; $('#drawer').classList.remove('open'); $('#scrim').classList.remove('open'); $('#drawer').setAttribute('aria-hidden', 'true'); render(); }

function renderDrawer() {
  const o = byId(S.openId); if (!o) return closeDrawer();
  const s = suiviOf(o.id), d = dueInfo(o, s.statut), docs = docsOf(o.id);
  const pieces = [...new Set([...(o.pieces || []), ...((s.checklist && s.checklist.items) || [])])];
  const done = (s.checklist && s.checklist.done) || {};
  const nDone = pieces.filter(p => done[p]).length;
  const isPerso = S.perso.some(p => p.id === o.id);
  $('#drawer').innerHTML = `
  <div class="dr-head" style="position:relative">
    <button class="btn icon ghost x" id="dr-close" title="Fermer (Échap)">✕</button>
    <div class="chips">${chipEnt(o)}${chipType(o)}${chipPert(o)}${isPerso ? '<span class="chip">Ajoutée à la main</span>' : ''}</div>
    <h2>${esc(o.titre)}</h2>
    <div class="org">${esc(o.organisation)}${o.bailleur ? ' · ' + esc(o.bailleur) : ''}</div>
    <div style="display:flex;gap:8px;margin-top:12px;flex-wrap:wrap">
      ${o.lien ? `<a class="btn primary" href="${esc(o.lien)}" target="_blank" rel="noopener">Voir l'avis officiel ↗</a>` : ''}
      <button class="btn" id="dr-star">${s.priorite ? '★ Favori' : '☆ Marquer favori'}</button>
      ${isPerso ? '<button class="btn" id="dr-edit">Modifier</button><button class="btn danger" id="dr-del">Supprimer</button>' : ''}
    </div>
  </div>
  <div class="dr-body">
    <div class="sec"><h4>L'essentiel</h4><div class="facts">
      <div class="fact"><div class="k">📍 Où</div><div class="v">${flag(o.code_pays)} ${esc(o.pays)}${lieu(o) ? '<div class="muted small">' + esc(lieu(o)) + '</div>' : ''}</div></div>
      <div class="fact"><div class="k">⏰ Date limite</div><div class="v" style="${d.cls === 'urgent' ? 'color:var(--danger)' : d.cls === 'soon' ? 'color:var(--warn)' : ''}">${esc(fmtDateTime(o.date_limite))}<div class="muted small">${esc(d.label)}</div></div></div>
      <div class="fact"><div class="k">🏛️ Qui</div><div class="v">${esc(o.organisation)}</div></div>
      <div class="fact"><div class="k">💶 Financement</div><div class="v">${esc(o.bailleur || '—')}</div></div>
      <div class="fact"><div class="k">🔖 Référence</div><div class="v">${esc(o.reference || '—')}</div></div>
      <div class="fact"><div class="k">⏱️ Durée</div><div class="v">${esc(o.duree || '—')}</div></div>
      <div class="fact wide"><div class="k">📋 Quoi</div><div class="v" style="font-weight:500">${esc(o.resume || '—')}</div>
        ${(o.theme || []).length ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:7px">${o.theme.map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}</div>
      ${o.points_bloquants ? `<div class="fact wide" style="border-color:color-mix(in srgb,var(--warn) 45%,transparent)"><div class="k">⚠️ Points de vigilance</div><div class="v" style="font-weight:500">${esc(o.points_bloquants)}</div></div>` : ''}
      <div class="fact"><div class="k">🔎 Détectée le</div><div class="v">${fmtDate(o.detecte_le)}</div></div>
      <div class="fact"><div class="k">🧑‍💼 Type</div><div class="v">${esc(TYPES[typeKey(o.type)] || 'À préciser')}</div></div>
    </div></div>

    <div class="sec"><h4>Mon positionnement</h4>
      <div class="statuses">${STATUTS.map(x => `<button class="st-btn ${s.statut === x.id ? 'on' : ''}" style="--c:${x.color}" data-st="${x.id}"><span class="dot" style="color:${s.statut === x.id ? '#fff' : x.color}"></span>${esc(x.label)}</button>`).join('')}</div>
      <div class="form-grid" style="margin-top:12px">
        <label>Date de soumission<input class="input" type="date" id="s-date" value="${esc(s.date_soumission || '')}"></label>
        <label>Montant proposé<div style="display:flex;gap:6px"><input class="input" style="flex:1" type="number" step="0.01" id="s-montant" value="${esc(s.montant ?? '')}" placeholder="0"><select class="select" id="s-devise">${['EUR', 'XOF', 'USD', 'XAF'].map(c => `<option ${s.devise === c ? 'selected' : ''}>${c}</option>`).join('')}</select></div></label>
        ${['gagne', 'perdu', 'ecarte'].includes(s.statut) ? `<label>Résultat le<input class="input" type="date" id="s-res" value="${esc(s.resultat_le || '')}"></label>
        <label>${s.statut === 'gagne' ? 'Commentaire' : 'Motif / retour'}<input class="input" id="s-motif" value="${esc(s.motif || '')}" placeholder="${s.statut === 'perdu' ? 'Ex. : prix, références, note technique…' : ''}"></label>` : ''}
        <label class="full">Notes <span class="saved" id="s-saved">✓ enregistré</span><textarea class="input" id="s-notes" placeholder="Contacts, stratégie, partenaires, questions à poser…">${esc(s.notes || '')}</textarea></label>
      </div>
    </div>

    <div class="sec"><h4>Pièces à fournir · ${nDone}/${pieces.length}</h4><div class="checklist">
      ${pieces.map(p => `<label><input type="checkbox" data-piece="${esc(p)}" ${done[p] ? 'checked' : ''}> ${esc(p)}</label>`).join('')}
      <div class="add"><input class="input" id="s-piece" placeholder="Ajouter une pièce (ex. : attestation CAE, RIB…)"><button class="btn" id="s-piece-add">Ajouter</button></div>
    </div></div>

    <div class="sec"><h4>Dossier de réponse · ${docs.length} document${docs.length > 1 ? 's' : ''}</h4>
      <div class="drop" id="drop">📎 Glisse ici tes fichiers (offre technique, financière, CV, lettre…) ou <u>clique pour parcourir</u><input type="file" id="file-in" multiple hidden></div>
      <div style="display:flex;gap:6px;margin-top:8px"><input class="input" id="lk-url" style="flex:1" placeholder="…ou colle un lien (Google Drive, OneDrive, SharePoint)"><button class="btn" id="lk-add">Lier</button></div>
      <div class="files">${docs.map(f => {
        const ext = f.url ? 'lien' : (f.nom.split('.').pop() || '').slice(0, 4);
        const col = { pdf: '#e5484d', doc: '#2f6fff', docx: '#2f6fff', xls: '#1f9d55', xlsx: '#1f9d55', ppt: '#f28c28', pptx: '#f28c28', zip: '#8b6cf0', lien: '#0aa5a5' }[ext.toLowerCase()] || '#7f8ea8';
        return `<div class="file" data-doc="${esc(f.id)}"><span class="ext" style="background:${col}">${esc(ext)}</span>
          <div style="min-width:0"><div class="nm" title="${esc(f.nom)}">${esc(f.nom)}</div><div class="meta">${fmtDate(f.created_at)}${f.taille ? ' · ' + fmtSize(f.taille) : ''}</div></div>
          <select class="select" data-cat>${CATEGORIES.map(c => `<option ${f.categorie === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
          <button class="btn icon" data-act="open" title="Ouvrir / télécharger">⬇</button><button class="btn icon danger" data-act="del" title="Supprimer">🗑</button></div>`;
      }).join('')}</div>
    </div>

    ${(s.historique || []).length ? `<div class="sec"><h4>Historique</h4><div class="timeline">${[...s.historique].reverse().map(h => `<div class="it" style="--c:${ST[h.statut]?.color}">${fmtDate(h.le, { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} · <b>${esc(ST[h.statut]?.label || h.statut)}</b></div>`).join('')}</div></div>` : ''}
  </div>`;

  const D = $('#drawer');
  $('#dr-close').onclick = closeDrawer;
  $('#dr-star').onclick = async () => { await setSuivi(o.id, { priorite: s.priorite ? 0 : 1 }, { quiet: true }); renderDrawer(); };
  if (isPerso) {
    $('#dr-edit').onclick = () => openForm(o);
    $('#dr-del').onclick = async () => { if (!confirm('Supprimer cette opportunité et son suivi ?')) return; await store.deletePerso(o.id); S.perso = S.perso.filter(p => p.id !== o.id); closeDrawer(); toast('Supprimée'); };
  }
  $$('.st-btn', D).forEach(b => b.onclick = async () => { await setSuivi(o.id, { statut: b.dataset.st }); renderDrawer(); render(); });
  const bind = (sel, key, ev = 'change') => { const el = $(sel, D); if (el) el.addEventListener(ev, () => setSuivi(o.id, { [key]: el.value }, { quiet: true }).then(flashSaved)); };
  bind('#s-date', 'date_soumission'); bind('#s-montant', 'montant'); bind('#s-devise', 'devise'); bind('#s-res', 'resultat_le'); bind('#s-motif', 'motif');
  const notes = $('#s-notes', D); notes.addEventListener('input', debounce(() => setSuivi(o.id, { notes: notes.value }, { quiet: true }).then(flashSaved), 700));
  $$('[data-piece]', D).forEach(cb => cb.onchange = async () => {
    const cl = { items: (s.checklist && s.checklist.items) || [], done: { ...done, [cb.dataset.piece]: cb.checked } };
    await setSuivi(o.id, { checklist: cl }, { quiet: true }); renderDrawer();
  });
  const addPiece = async () => { const v = $('#s-piece', D).value.trim(); if (!v) return; const cl = { items: [...((s.checklist && s.checklist.items) || []), v], done }; await setSuivi(o.id, { checklist: cl }, { quiet: true }); renderDrawer(); };
  $('#s-piece-add').onclick = addPiece; $('#s-piece').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); addPiece(); } };

  const drop = $('#drop'), fin = $('#file-in');
  drop.onclick = () => fin.click();
  fin.onchange = () => upload(o.id, [...fin.files]);
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); upload(o.id, [...e.dataTransfer.files]); };
  $('#lk-add').onclick = async () => {
    const url = $('#lk-url').value.trim(); if (!/^https?:\/\//i.test(url)) return toast('Colle un lien commençant par https://');
    const nom = prompt('Nom du document :', 'Dossier de réponse (lien)') || 'Lien'; 
    try { const doc = await store.addLink(o.id, nom, url, 'Autre'); S.docs.push(doc); renderDrawer(); toast('Lien ajouté'); } catch (e) { toast('Erreur : ' + e.message); }
  };
  $$('.file', D).forEach(row => {
    const doc = S.docs.find(x => x.id === row.dataset.doc);
    $('[data-cat]', row).onchange = async e => { doc.categorie = e.target.value; await store.updateDoc(doc); toast('Catégorie mise à jour'); };
    $('[data-act=open]', row).onclick = async () => {
      try { const url = await store.openDoc(doc); if (!url) return toast('Fichier introuvable');
        if (doc.url) return window.open(url, '_blank', 'noopener');
        const a = document.createElement('a'); a.href = url; a.download = doc.nom; a.target = '_blank'; document.body.appendChild(a); a.click(); a.remove();
      } catch (e) { toast('Erreur : ' + e.message); }
    };
    $('[data-act=del]', row).onclick = async () => { if (!confirm(`Supprimer « ${doc.nom} » ?`)) return; try { await store.deleteDoc(doc); S.docs = S.docs.filter(x => x.id !== doc.id); renderDrawer(); toast('Document supprimé'); } catch (e) { toast('Erreur : ' + e.message); } };
  });
}
function flashSaved() { const el = $('#s-saved'); if (!el) return; el.classList.add('on'); clearTimeout(flashSaved.t); flashSaved.t = setTimeout(() => el.classList.remove('on'), 1400); }
function guessCat(name) {
  const n = name.toLowerCase();
  if (/financ|prix|budget|devis/.test(n)) return 'Offre financière';
  if (/techni|methodo|méthodo|proposition/.test(n)) return 'Offre technique';
  if (/(^|[^a-z])cv([^a-z]|$)|curriculum/.test(n)) return 'CV';
  if (/lettre|motivation|cover/.test(n)) return 'Lettre de motivation';
  if (/ami|manifestation|eoi|interet|intérêt/.test(n)) return "Manifestation d'intérêt";
  if (/attest|reference|référence/.test(n)) return 'Références / attestations';
  if (/tdr|termes|avis|dao|rfp/.test(n)) return 'Avis / TDR';
  if (/contrat|convention/.test(n)) return 'Contrat';
  return 'Autre';
}
async function upload(oppId, files) {
  if (!files.length) return;
  toast(`Envoi de ${files.length} fichier${files.length > 1 ? 's' : ''}…`);
  for (const f of files) {
    try { const doc = await store.addDoc(oppId, f, guessCat(f.name)); S.docs.push(doc); }
    catch (e) { console.error(e); toast('Erreur sur ' + f.name + ' : ' + (e.message || e)); }
  }
  const st = suiviOf(oppId).statut; if (st === 'nouvelle' || st === 'interesse') await setSuivi(oppId, { statut: 'en_preparation' }, { quiet: true });
  renderDrawer(); render(); toast('Dossier mis à jour');
}

/* ───────── Ajout / modification manuelle ───────── */
function openForm(o) {
  const e = o || { id: 'perso-' + uid(), detecte_le: isoDay(new Date()), type: 'mission', entite: 'EGC', pays: 'France', code_pays: 'FR', region: 'Bourgogne-Franche-Comté', pertinence: 'moyenne', theme: [], pieces: [] };
  const v = k => esc(e[k] ?? '');
  $('#modal-root').innerHTML = `<div class="modal" id="modal"><form class="box" id="opp-form">
    <header><h3>${o ? 'Modifier l’opportunité' : 'Nouvelle opportunité'}</h3><span class="spacer"></span><button type="button" class="btn icon ghost" id="m-x">✕</button></header>
    <div class="content"><div class="form-grid">
      <label class="full">Intitulé *<input class="input" name="titre" required value="${v('titre')}"></label>
      <label>Organisation (qui) *<input class="input" name="organisation" required value="${v('organisation')}"></label>
      <label>Bailleur / financement<input class="input" name="bailleur" value="${v('bailleur')}"></label>
      <label>Pays (où)<input class="input" name="pays" value="${v('pays')}" list="dl-pays"></label>
      <label>Code pays ISO (SN, ML, FR…)<input class="input" name="code_pays" maxlength="2" value="${v('code_pays')}" style="text-transform:uppercase"></label>
      <label>Ville<input class="input" name="ville" value="${v('ville')}"></label>
      <label>Date limite (quand)<input class="input" type="datetime-local" name="date_limite" value="${v('date_limite')}"></label>
      <label>Type<select class="select" name="type">${['mission', 'marche', 'formation', 'emploi', 'appel_projets', 'non_precise'].map(t => `<option value="${t}" ${typeKey(e.type) === t ? 'selected' : ''}>${TYPES[t]}</option>`).join('')}</select></label>
      <label>Région (France)<input class="input" name="region" value="${v('region')}" placeholder="Bourgogne-Franche-Comté"></label>
      <label>Département<input class="input" name="departement" value="${v('departement')}" placeholder="Côte-d'Or (21)"></label>
      <label>Pertinence<select class="select" name="pertinence">${['haute', 'moyenne', 'basse'].map(x => `<option value="${x}" ${e.pertinence === x ? 'selected' : ''}>${x[0].toUpperCase() + x.slice(1)}</option>`).join('')}</select></label>
      <label>Référence<input class="input" name="reference" value="${v('reference')}"></label>
      <label>Durée<input class="input" name="duree" value="${v('duree')}"></label>
      <label class="full">Lien vers l'avis<input class="input" type="url" name="lien" value="${v('lien')}" placeholder="https://"></label>
      <label class="full">Résumé (quoi)<textarea class="input" name="resume">${v('resume')}</textarea></label>
      <label class="full">Thèmes (séparés par des virgules)<input class="input" name="theme" value="${esc((e.theme || []).join(', '))}"></label>
      <label class="full">Pièces à fournir (séparées par des virgules)<input class="input" name="pieces" value="${esc((e.pieces || []).join(', '))}"></label>
      <label class="full">Points de vigilance<input class="input" name="points_bloquants" value="${v('points_bloquants')}"></label>
    </div><datalist id="dl-pays">${[...new Set(all().map(x => x.pays))].map(p => `<option value="${esc(p)}">`).join('')}</datalist></div>
    <footer><button type="button" class="btn" id="m-cancel">Annuler</button><button class="btn primary" type="submit">Enregistrer</button></footer>
  </form></div>`;
  const close = () => $('#modal-root').innerHTML = '';
  $('#m-x').onclick = close; $('#m-cancel').onclick = close;
  $('#modal').onclick = ev => { if (ev.target.id === 'modal') close(); };
  $('#opp-form').onsubmit = async ev => {
    ev.preventDefault();
    const fd = Object.fromEntries(new FormData(ev.target));
    const split = s => s.split(',').map(x => x.trim()).filter(Boolean);
    const rec = { ...e, ...fd, entite: 'EGC', code_pays: (fd.code_pays || '').toUpperCase(), theme: split(fd.theme), pieces: split(fd.pieces), source: 'manuelle' };
    try { await store.savePerso(rec); S.perso = [...S.perso.filter(p => p.id !== rec.id), rec]; close(); toast('Opportunité enregistrée'); buildFilterOptions(); render(); openDrawer(rec.id); }
    catch (err) { toast('Erreur : ' + err.message); }
  };
}

/* ───────── Export CSV (Excel FR) ───────── */
function exportCSV() {
  const head = ['Échéance', 'Intitulé', 'Organisation', 'Bailleur', 'Pays', 'Région', 'Département', 'Ville', 'Type', 'Pertinence', 'Référence', 'Mon statut', 'Date soumission', 'Montant', 'Devise', 'Nb documents', 'Notes', 'Lien'];
  const rows = list().sort(byDeadline).map(o => { const s = suiviOf(o.id);
    return [o.date_limite, o.titre, o.organisation, o.bailleur, o.pays, o.region, o.departement, o.ville, TYPES[typeKey(o.type)], o.pertinence, o.reference, ST[s.statut].label, s.date_soumission, s.montant, s.devise, docsOf(o.id).length, s.notes, o.lien]; });
  const csv = [head, ...rows].map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `opportunites-egc-${isoDay(new Date())}.csv`; a.click();
}

/* ───────── Lancer la veille à la demande ───────── */
function modal(title, html, actions) {
  $('#modal-root').innerHTML = `<div class="modal" id="modal"><div class="box" style="width:min(560px,100%)">
    <header><h3>${title}</h3><span class="spacer"></span><button class="btn icon ghost" id="m-x">✕</button></header>
    <div class="content">${html}</div><footer>${actions}</footer></div></div>`;
  const close = () => $('#modal-root').innerHTML = '';
  $('#m-x').onclick = close; $('#modal').onclick = e => { if (e.target.id === 'modal') close(); };
  return close;
}
async function lancerVeille() {
  if (!USE_SUPABASE) {
    const close = modal('Lancer la veille', `<p style="text-align:justify;margin-top:0">Deux collectes sont possibles :</p>
      <p style="text-align:justify"><b>1. Collecte BOAMP</b> (2 à 3 minutes) : sur GitHub, clique sur <b>Run workflow</b> puis sur le bouton vert <b>Run workflow</b>.</p>
      <p style="text-align:justify"><b>2. Veille complète</b> (15 à 30 minutes : France Marchés, Ternum BFC, profils acheteurs, emploi, formation) : dans Claude, ouvre la tâche <b>« Veille hebdo opportunités EGC »</b> puis clique sur <b>Run now</b>.</p>
      <p class="muted small" style="text-align:justify">Garde cette page ouverte : elle se met à jour toute seule dès qu'un nouveau lot est publié.</p>`,
      `<button class="btn" id="m-c">Fermer</button><a class="btn" href="${esc(CFG.boampUrl)}" target="_blank" rel="noopener" id="m-boamp">Collecte BOAMP ↗</a><a class="btn primary" href="${esc(CFG.tacheUrl)}" target="_blank" rel="noopener" id="m-go">Veille complète ↗</a>`);
    $('#m-c').onclick = close;
    $('#m-go').onclick = () => { close(); attendreMiseAJour(); };
    $('#m-boamp').onclick = () => { close(); attendreMiseAJour(); };
    return;
  }
  const close = modal('Lancer la veille maintenant ?', `<p style="text-align:justify;margin-top:0">La veille va chercher les nouvelles opportunités, puis mettre la page à jour. Comptez 15 à 30 minutes ; vous pouvez fermer la page en attendant.</p>
    <label class="field">Précision pour ce passage (facultatif)<input class="input" id="m-note" placeholder="Ex. : insister sur les formations QGIS en Côte-d'Or"></label>
    <p class="muted small">Chaque passage compte dans le quota quotidien de tâches de ton abonnement Claude.</p>`,
    `<button class="btn" id="m-c">Annuler</button><button class="btn primary" id="m-go">Lancer</button>`);
  $('#m-c').onclick = close;
  $('#m-go').onclick = async () => {
    $('#m-go').disabled = true; $('#m-go').textContent = 'Lancement…';
    try {
      const { data, error } = await store.sb.functions.invoke(CFG.veilleFunction, { body: { note: $('#m-note').value.trim() } });
      if (error) { let m = error.message; try { m = (await error.context.json()).error || m; } catch {} throw new Error(m); }
      close(); toast('Veille lancée ✓'); attendreMiseAJour(data && data.session_url);
    } catch (e) { $('#m-go').disabled = false; $('#m-go').textContent = 'Lancer'; toast('Échec : ' + (e.message || e)); }
  };
}
// Surveille le fichier de données et recharge la page quand la veille a publié
async function attendreMiseAJour(sessionUrl) {
  let avant = ''; try { avant = JSON.stringify(((await (await fetch('data/manifest.json?t=' + Date.now(), { cache: 'no-store' })).json()) || {}).lots || []); } catch {}
  const btn = $('#btn-veille'); btn.disabled = true; btn.querySelector('.lbl').textContent = 'Veille en cours…';
  if (sessionUrl) btn.title = 'Suivre le passage : ' + sessionUrl;
  let n = 0;
  clearInterval(attendreMiseAJour.t);
  attendreMiseAJour.t = setInterval(async () => {
    n++;
    try {
      const j = await (await fetch('data/manifest.json?t=' + Date.now(), { cache: 'no-store' })).json();
      const apres = JSON.stringify(j.lots || []);
      if (apres !== avant) {
        clearInterval(attendreMiseAJour.t); await loadVeille(); buildFilterOptions(); render();
        btn.disabled = false; btn.querySelector('.lbl').textContent = 'Lancer la veille'; toast('Nouvelles opportunités chargées ✓');
      }
    } catch {}
    if (n >= 30) { clearInterval(attendreMiseAJour.t); btn.disabled = false; btn.querySelector('.lbl').textContent = 'Lancer la veille'; }
  }, 120000);
}

/* ───────── Filtres & navigation ───────── */
function buildFilterOptions() {
  const pays = [...new Set(all().map(o => o.pays).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'fr'));
  $('#f-pays').innerHTML = '<option value="">Tous les pays</option>' + pays.map(p => `<option>${esc(p)}</option>`).join('');
  $('#f-statut').innerHTML = '<option value="">Tous les statuts</option>' + STATUTS.map(s => `<option value="${s.id}">${esc(s.label)}</option>`).join('');
  syncFilterUI();
}
function syncFilterUI() {
  $('#f-q').value = S.f.q; $('#f-pert').value = S.f.pert; $('#f-type').value = S.f.type; $$('#f-zone button').forEach(b => b.classList.toggle('on', b.dataset.v === S.f.zone)); $('#f-pays').value = S.f.pays; $('#f-statut').value = S.f.statut; $('#f-open').checked = S.f.open;
}
function resetFilters(rerender = true) { S.f = { q: '', zone: '', pert: '', type: '', pays: '', statut: '', open: true }; syncFilterUI(); if (rerender) render(); }
function go(view) {
  S.view = view; try { localStorage.setItem('opp_view', view); } catch {}
  $$('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
  $$('.view').forEach(v => v.classList.toggle('hidden', v.id !== 'v-' + view));
  render();
}
function render() {
  ({ dashboard: renderDashboard, pipeline: renderPipeline, list: renderList, calendar: renderCalendar, map: renderMap })[S.view]();
}

function bindUI() {
  $$('.tab').forEach(t => t.onclick = () => go(t.dataset.view));
  $('#f-q').oninput = debounce(e => { S.f.q = e.target.value; render(); }, 200);
  $$('#f-zone button').forEach(b => b.onclick = () => { S.f.zone = b.dataset.v; syncFilterUI(); render(); });
  [['#f-pert', 'pert'], ['#f-type', 'type'], ['#f-pays', 'pays'], ['#f-statut', 'statut']].forEach(([sel, k]) => $(sel).onchange = e => { S.f[k] = e.target.value; render(); });
  $('#f-open').onchange = e => { S.f.open = e.target.checked; render(); };
  $('#btn-add').onclick = () => openForm();
  $('#btn-veille').onclick = lancerVeille;
  $('#btn-lock').onclick = async () => { await Coffre.oublier(); location.reload(); };
  $('#btn-export').onclick = exportCSV;
  $('#btn-theme').onclick = () => {
    const t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; try { localStorage.setItem('opp_theme', t); } catch {}
  };
  $('#scrim').onclick = closeDrawer;
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { if ($('#modal')) $('#modal-root').innerHTML = ''; else if (S.openId) closeDrawer(); }
    if (e.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) { e.preventDefault(); $('#f-q').focus(); }
  });
  // Ouverture d'une fiche depuis n'importe quelle ligne / événement
  document.addEventListener('click', e => { const el = e.target.closest('[data-open]'); if (el && !e.target.closest('.card')) openDrawer(el.dataset.open); });
  if (USE_SUPABASE) { $('#btn-logout').classList.remove('hidden'); $('#btn-logout').onclick = async () => { await store.logout(); location.reload(); }; }
}

/* ───────── Démarrage ───────── */
async function loadVeille() {
  try {
    const r = await fetch('data/manifest.json?t=' + Date.now(), { cache: 'no-store' });
    if (!r.ok) { S.veille = []; S.pistes = []; S.synthese = null; S.updated = ''; return; }
    const m = await r.json();
    const lots = await Promise.all((m.lots || []).map(async nom => {
      try { const l = await (await fetch('data/lots/' + encodeURIComponent(nom), { cache: 'no-store' })).json(); return await Coffre.dechiffrerLot(l, S.cle); }
      catch (e) { console.error('Lot illisible', nom, e); return null; }
    }));
    const parId = new Map(); let pistes = [], synthese = null;
    lots.filter(Boolean).forEach(l => {
      (l.opportunites || []).forEach(o => parId.set(o.id, { ...(parId.get(o.id) || {}), ...o, source: 'veille' }));
      if (Array.isArray(l.pistes)) pistes = l.pistes;
      if (l.synthese) synthese = l.synthese;
    });
    S.veille = [...parId.values()]; S.pistes = pistes; S.synthese = synthese; S.updated = m.mis_a_jour_le || '';
    if (lots.some(x => x === null)) toast('Certains lots n’ont pas pu être déchiffrés');
  } catch (e) { console.error(e); toast('Impossible de charger les données de la veille'); }
}
async function start() {
  bindUI();
  await Promise.all([loadVeille(), (async () => {
    const { suivi, perso, docs } = await store.loadAll(); S.suivi = suivi || {}; S.perso = perso || []; S.docs = docs || [];
  })()]);
  $('#updated').textContent = S.updated ? `Veille du ${fmtDate(S.updated, { day: 'numeric', month: 'long', year: 'numeric' })}` : 'Veille & suivi commercial';
  if (!USE_SUPABASE) $('#demo-banner').classList.remove('hidden');
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  buildFilterOptions();
  let v = 'dashboard'; try { v = localStorage.getItem('opp_view') || v; } catch {}
  const hash = location.hash.replace('#', ''); if (hash.startsWith('opp=')) setTimeout(() => openDrawer(decodeURIComponent(hash.slice(4))), 50);
  go(['dashboard', 'pipeline', 'list', 'calendar', 'map'].includes(v) ? v : 'dashboard');
}

/* ───────── Coffre : écrans de configuration et de déverrouillage ───────── */
function ecranCoffre(html) { const c = $('#coffre'); c.innerHTML = `<div class="box">${html}</div>`; c.classList.remove('hidden'); return c; }
async function deverrouiller() {
  const f = await Coffre.lireCle();
  if (!f) return assistantCoffre();
  const memo = await Coffre.souvenir();
  if (memo) { S.cle = memo; return demarrer(); }
  const c = ecranCoffre(`<img src="assets/logo-egc-icone.webp" alt="EGC"><h2>Opportunités EGC</h2>
    <p class="muted small" style="margin:0">Espace privé. Saisis ta phrase secrète pour déchiffrer les opportunités.</p>
    <form id="f-unlock" style="display:flex;flex-direction:column;gap:12px">
      <label class="field">Phrase secrète<input class="input" type="password" id="u-pass" autocomplete="current-password" required autofocus></label>
      <label class="toggle"><input type="checkbox" id="u-mem"> Se souvenir sur cet appareil</label>
      <div class="err" id="u-err"></div>
      <button class="btn primary" style="justify-content:center" id="u-go">Déverrouiller</button></form>`);
  $('#f-unlock', c).onsubmit = async e => {
    e.preventDefault(); $('#u-err').textContent = ''; $('#u-go').disabled = true; $('#u-go').textContent = 'Déchiffrement…';
    try { S.cle = await Coffre.ouvrir($('#u-pass').value, f); if ($('#u-mem').checked) await Coffre.memoriser(S.cle); demarrer(); }
    catch { $('#u-err').textContent = 'Phrase secrète incorrecte.'; $('#u-go').disabled = false; $('#u-go').textContent = 'Déverrouiller'; }
  };
}
function assistantCoffre() {
  const c = ecranCoffre(`<img src="assets/logo-egc-icone.webp" alt="EGC"><h2>Première configuration</h2>
    <p class="small" style="margin:0;text-align:justify">Choisis une <b>phrase secrète</b> : elle protège toutes tes opportunités. Elle ne quitte jamais ce navigateur, personne d'autre (Claude compris) ne la connaît.</p>
    <p class="muted small" style="margin:0;text-align:justify">Au moins 4 mots ou 16 caractères, par exemple « baobab-QGIS-Dijon-2027-orange ». Garde-la dans ton gestionnaire de mots de passe : si elle est perdue, les offres déjà publiées ne pourront plus être lues.</p>
    <form id="f-setup" style="display:flex;flex-direction:column;gap:12px">
      <label class="field">Phrase secrète<input class="input" type="password" id="s-p1" autocomplete="new-password" required minlength="16"></label>
      <label class="field">Confirmation<input class="input" type="password" id="s-p2" autocomplete="new-password" required></label>
      <div class="err" id="s-err"></div>
      <button class="btn primary" style="justify-content:center" id="s-go">Créer ma clé</button></form>`);
  $('#f-setup', c).onsubmit = async e => {
    e.preventDefault();
    const p1 = $('#s-p1').value, p2 = $('#s-p2').value;
    if (p1.length < 16) return $('#s-err').textContent = 'Au moins 16 caractères, s’il te plaît.';
    if (p1 !== p2) return $('#s-err').textContent = 'Les deux saisies sont différentes.';
    $('#s-go').disabled = true; $('#s-go').textContent = 'Création de la clé…';
    const { fichier, cle } = await Coffre.creer(p1);
    const texte = JSON.stringify(fichier);
    ecranCoffre(`<h2>✅ Clé créée</h2>
      <p class="small" style="margin:0;text-align:justify">Dernière étape : envoie ce bloc à Claude dans le projet « Projet EGC ». Il ne contient que la clé publique et ta clé privée <b>chiffrée par ta phrase secrète</b> : on peut le transmettre sans risque.</p>
      <textarea class="input" id="k-txt" readonly style="min-height:120px;font-family:monospace;font-size:11px">${esc(texte)}</textarea>
      <button class="btn primary" style="justify-content:center" id="k-copy">Copier le bloc</button>
      <a class="btn" style="justify-content:center" id="k-dl" download="cle.json">Télécharger cle.json</a>
      <p class="muted small" style="margin:0">Une fois le bloc déposé dans le dépôt, recharge cette page et saisis ta phrase secrète.</p>`);
    $('#k-dl').href = URL.createObjectURL(new Blob([texte], { type: 'application/json' }));
    $('#k-copy').onclick = async () => { try { await navigator.clipboard.writeText(texte); toast('Bloc copié ✓'); } catch { $('#k-txt').select(); toast('Sélectionne et copie le texte'); } };
    S.cleProvisoire = cle;
  };
}
function demarrer() { $('#coffre').classList.add('hidden'); start(); }

(async () => {
  try {
    const { needLogin } = await store.init();
    if (!needLogin) return deverrouiller();
    $('#login').classList.remove('hidden');
    $('#login-form').onsubmit = async e => {
      e.preventDefault(); $('#login-err').textContent = '';
      try { await store.login($('#login-email').value.trim(), $('#login-pass').value); $('#login').classList.add('hidden'); deverrouiller(); }
      catch (err) { $('#login-err').textContent = 'Connexion refusée : vérifie l’e-mail et le mot de passe.'; }
    };
    $('#login-magic').onclick = async () => {
      const em = $('#login-email').value.trim(); if (!em) { $('#login-err').textContent = 'Saisis d’abord ton e-mail.'; return; }
      try { await store.magic(em); $('#login-err').style.color = 'var(--ok)'; $('#login-err').textContent = 'Lien envoyé : ouvre ton e-mail.'; }
      catch (err) { $('#login-err').textContent = err.message; }
    };
    store.sb.auth.onAuthStateChange((ev, session) => { if (ev === 'SIGNED_IN' && session && $('#app').classList.contains('hidden') && !$('#login').classList.contains('hidden')) { store.user = session.user; $('#login').classList.add('hidden'); deverrouiller(); } });
  } catch (e) {
    console.error(e); document.body.innerHTML = `<div style="padding:40px;font-family:sans-serif">Erreur au démarrage : ${esc(e.message || e)}</div>`;
  }
})();
})();
