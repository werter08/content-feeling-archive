// Firebase wiring: auth, Firestore data access and the AI Logic model.
// Data layout: users/{uid}/catalogs/{catalogId}/entries/{entryId}
//   { values: {key: string}, createdAt: Timestamp, updatedAt: Timestamp }
// Firestore rules only let a signed-in user touch their own users/{uid} tree.
import { isWebKit } from './webkit.js';
import { KEY_RE, newKey } from './share.js';

const V = '13.4.0';
const CDN = `https://www.gstatic.com/firebasejs/${V}`;

const [{ initializeApp }, authM, fsM, cfg] = await Promise.all([
  import(`${CDN}/firebase-app.js`),
  import(`${CDN}/firebase-auth.js`),
  import(`${CDN}/firebase-firestore.js`),
  import('../firebase-config.js'),
]);
const { firebaseConfig, appCheckSiteKey, aiModel } = cfg;

// Made-up people (moc.js), loaded only when needed. Likes for them stay on this device.
const MOC = './moc.js';
const moc = () => import(MOC);
const isMoc = (uid) => String(uid || '').startsWith('moc-');
const mocLikes = () => { try { return JSON.parse(localStorage.getItem('mocLikes')) || []; } catch { return []; } };
const mocLiked = (card) => { const liked = mocLikes().includes(card.uid); return { ...card, liked, likes: liked ? 1 : 0 }; };
// Optional free OMDb key for IMDb ratings (omdbapi.com). Public by nature, like the web config.
export const donate = cfg.donate || {};
export const feedback = cfg.feedback || '';
export const omdbKey = typeof cfg.omdbKey === 'string' ? cfg.omdbKey : '';

const app = initializeApp(firebaseConfig);

const auth = authM.getAuth(app);
let db;
try {
  // Offline cache: the archive opens and edits without network, syncs later.
  db = fsM.initializeFirestore(app, {
    // WebKit sometimes never hands over the first streamed answer: cards stay empty until a reload.
    ...(isWebKit() && { experimentalForceLongPolling: true }),
    localCache: fsM.persistentLocalCache({ tabManager: fsM.persistentMultipleTabManager() }),
  });
} catch {
  db = fsM.getFirestore(app);
}

// The AI kit and its bot check load on the first AI request: opening the archive needs neither.
let modelReady;
const getModel = () => (modelReady ||= (async () => {
  const [aiM, checkM] = await Promise.all([
    import(`${CDN}/firebase-ai.js`),
    appCheckSiteKey ? import(`${CDN}/firebase-app-check.js`) : null,
  ]);
  // App Check stops other sites from spending your free Gemini quota with your (public) config.
  // Fraud Defense (reCAPTCHA Enterprise) key; classic v3 is deprecated in App Check.
  if (checkM) checkM.initializeAppCheck(app, { provider: new checkM.ReCaptchaEnterpriseProvider(appCheckSiteKey), isTokenAutoRefreshEnabled: true });
  return aiM.getGenerativeModel(aiM.getAI(app, { backend: new aiM.GoogleAIBackend() }), {
    model: aiModel || 'gemini-3.5-flash-lite',
    generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
  });
})().catch((e) => { modelReady = null; throw e; })); // offline: try again next time

const MAX_BATCH = 450; // Firestore allows 500 writes per batch

const entriesCol = (cat, ownerUid) => {
  const uid = ownerUid || auth.currentUser?.uid;
  if (!uid) throw new Error('Нужно войти');
  return fsM.collection(db, 'users', uid, 'catalogs', cat, 'entries');
};

const toEntry = (snap) => {
  const d = snap.data();
  return {
    id: snap.id,
    values: d.values || {},
    createdAt: d.createdAt?.toMillis?.() ?? Date.now(), // pending server time
    updatedAt: d.updatedAt?.toMillis?.() ?? Date.now(),
  };
};

export const onUser = (cb) => authM.onAuthStateChanged(auth, cb);
export const signIn = () => authM.signInWithPopup(auth, new authM.GoogleAuthProvider());
export const signOut = () => authM.signOut(auth);

/** Live subscription; returns the unsubscribe function. */
export function watchEntries(cat, onData, onError, ownerUid) {
  if (isMoc(ownerUid)) { moc().then((m) => onData(m.mocPerson(ownerUid)?.entries[cat] || []), onError); return () => {}; }
  return fsM.onSnapshot(entriesCol(cat, ownerUid), (qs) => onData(qs.docs.map(toEntry)), onError);
}

// ---------- profile: users/{uid} { name, handle, public, hidden, settings, updatedAt } ----------
const profileRef = (uid) => fsM.doc(db, 'users', uid || auth.currentUser?.uid);

export function watchProfile(onData, onError) {
  return fsM.onSnapshot(profileRef(), (snap) => onData(snap.exists() ? snap.data() : null), onError);
}

/** Merges fields into the signed-in user's profile. */
export function saveProfile(patch) {
  return fsM.setDoc(profileRef(), { ...patch, updatedAt: fsM.serverTimestamp() }, { merge: true });
}

export const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

/** Claims handles/{handle} for this user and releases the old one, atomically. */
export async function claimHandle(handle, oldHandle) {
  if (!HANDLE_RE.test(handle)) throw new Error('bad-handle');
  const uid = auth.currentUser.uid;
  await fsM.runTransaction(db, async (tx) => {
    const ref = fsM.doc(db, 'handles', handle);
    const cur = await tx.get(ref);
    if (cur.exists() && cur.data().uid !== uid) throw new Error('handle-taken');
    const card = await tx.get(cardRef(uid));
    if (!cur.exists()) tx.set(ref, { uid });
    if (oldHandle && oldHandle !== handle) tx.delete(fsM.doc(db, 'handles', oldHandle));
    tx.set(profileRef(uid), { handle, updatedAt: fsM.serverTimestamp() }, { merge: true });
    if (card.exists() && card.data().listed) tx.update(cardRef(uid), { handle, updatedAt: fsM.serverTimestamp() });
  });
}

/** Public lookup: @handle -> { uid, profile } when that archive is open, else null. */
export async function resolvePublic(handle) {
  if (handle.endsWith('-moc')) return (await moc()).mocByHandle(handle);
  if (!HANDLE_RE.test(handle)) return null;
  const h = await fsM.getDoc(fsM.doc(db, 'handles', handle));
  if (!h.exists()) return null;
  const uid = h.data().uid;
  try {
    const p = await fsM.getDoc(profileRef(uid));
    return p.exists() && p.data().public === true ? { uid, profile: p.data() } : null;
  } catch {
    return null; // closed archives are not readable
  }
}

// ---------- sharing: closed | by secret link | on the people page ----------
const cardRef = (uid) => fsM.doc(db, 'directory', uid || auth.currentUser?.uid);
const shareRef = () => fsM.doc(profileRef(), 'private', 'share');
const guestsCol = () => fsM.collection(profileRef(), 'guests');
const BLANK = { listed: false, name: '', handle: '', prime: '', counts: {}, top: [] };

/** Switches who can see the archive. The people-page card changes in the same write. */
export async function setAccess(access, card) {
  const now = fsM.serverTimestamp();
  const old = await fsM.getDocFromServer(cardRef());
  const b = fsM.writeBatch(db);
  if (access === 'link' && !(await fsM.getDocFromServer(shareRef())).exists()) b.set(shareRef(), { key: newKey(), updatedAt: now });
  b.set(profileRef(), { access, public: access === 'list', updatedAt: now }, { merge: true });
  if (access === 'list') {
    if (!old.exists()) b.set(cardRef(), { ...card, listed: true, likes: 0, listedAt: now, updatedAt: now });
    else b.update(cardRef(), { ...card, listed: true, updatedAt: now, ...(old.data().listed ? {} : { listedAt: now }) });
  } else if (old.exists() && old.data().listed) b.update(cardRef(), { ...BLANK, updatedAt: now });
  await b.commit();
}

/** Refreshes the card; also puts it back on the page after a moderator has unhidden the archive. */
export async function saveCard(card) {
  const old = await fsM.getDocFromServer(cardRef());
  if (!old.exists()) return;
  const now = fsM.serverTimestamp();
  await fsM.updateDoc(cardRef(), { ...card, updatedAt: now, ...(old.data().listed ? {} : { listed: true, listedAt: now }) });
}

/** Owner's view: current key, how many accounts opened the link, likes. */
export async function shareInfo(access) {
  if (access === 'link') {
    const [s, g] = await Promise.all([fsM.getDoc(shareRef()), fsM.getCountFromServer(guestsCol()).catch(() => null)]);
    return { key: s.data()?.key || '', guests: g?.data().count ?? null };
  }
  const c = await fsM.getDoc(cardRef());
  return { likes: c.data()?.likes || 0 };
}

/** New secret: from this write on the old link opens nothing, also for people who already used it. */
export async function rotateKey() {
  await fsM.setDoc(shareRef(), { key: newKey(), updatedAt: fsM.serverTimestamp() });
  const old = await fsM.getDocs(guestsCol()).catch(() => null); // tidy up; their keys are dead already
  const docs = old?.docs || [];
  for (let i = 0; i < docs.length; i += MAX_BATCH) {
    const b = fsM.writeBatch(db);
    docs.slice(i, i + MAX_BATCH).forEach((d) => b.delete(d.ref));
    await b.commit().catch(() => {});
  }
}

/** Presents the secret of a link and opens that archive: { uid, profile } or null. Needs a signed-in user. */
export async function openLink({ uid, key }) {
  const me = auth.currentUser?.uid;
  if (!me || !KEY_RE.test(key)) return null;
  try {
    if (uid !== me) await fsM.setDoc(fsM.doc(profileRef(uid), 'guests', me), { key, at: fsM.serverTimestamp() });
    const p = await fsM.getDocFromServer(profileRef(uid));
    return p.exists() ? { uid, profile: p.data() } : null;
  } catch (e) {
    if (e.code === 'permission-denied') return null;
    throw e;
  }
}

const PEOPLE = 24;
const likeRef = (uid) => fsM.doc(cardRef(uid), 'likes', auth.currentUser.uid);
const withLike = async (snap) => {
  const own = snap.id === auth.currentUser.uid;
  const liked = !own && (await fsM.getDoc(likeRef(snap.id)).catch(() => null))?.exists();
  return { ...snap.data(), uid: snap.id, liked: !!liked };
};

/** One page of open archives: sort 'likes' or 'new', optionally only one main catalog. */
export async function listPeople(sort, after, prime = '') {
  const page = (only) => fsM.getDocsFromServer(fsM.query(fsM.collection(db, 'directory'), fsM.where('listed', '==', true),
    ...(only ? [fsM.where('prime', '==', only)] : []), fsM.orderBy(sort === 'new' ? 'listedAt' : 'likes', 'desc'), ...(after ? [fsM.startAfter(after)] : []), fsM.limit(PEOPLE)));
  // While Google is still building the category index, filter the plain list here.
  const snap = await page(prime).catch((e) => { if (!prime || e.code !== 'failed-precondition') throw e; return page(''); });
  const docs = prime ? snap.docs.filter((d) => d.data().prime === prime) : snap.docs;
  const next = snap.docs.length === PEOPLE ? snap.docs.at(-1) : null;
  const extra = next ? [] : (await moc()).mocCards(prime).map(mocLiked); // after the real people
  return { items: [...await Promise.all(docs.map(withLike)), ...extra], next };
}

/** The card of one listed archive, or null. */
export async function getCard(uid) {
  if (isMoc(uid)) { const p = (await moc()).mocPerson(uid); return p && mocLiked(p.card); }
  const snap = await fsM.getDoc(cardRef(uid)).catch(() => null);
  return snap?.exists() && snap.data().listed ? withLike(snap) : null;
}

export function setLike(uid, on) {
  if (isMoc(uid)) { localStorage.setItem('mocLikes', JSON.stringify([...mocLikes().filter((x) => x !== uid), ...(on ? [uid] : [])])); return Promise.resolve(); }
  const b = fsM.writeBatch(db);
  if (on) b.set(likeRef(uid), { at: fsM.serverTimestamp() }); else b.delete(likeRef(uid));
  b.update(cardRef(uid), { likes: fsM.increment(on ? 1 : -1) });
  return b.commit();
}

// ---------- own lists: users/{uid}/lists/{id} { name, items, ranked } ----------
const listsCol = () => fsM.collection(profileRef(), 'lists');
export const watchLists = (onData, onError) => fsM.onSnapshot(listsCol(), (qs) => onData(qs.docs
  .map((d) => { const x = d.data({ serverTimestamps: 'estimate' }); return { id: d.id, name: x.name, items: x.items, ranked: x.ranked, at: x.createdAt?.toMillis?.() || 0 }; })
  .sort((a, b) => b.at - a.at)), onError);
export const newListId = () => fsM.doc(listsCol()).id;
export function saveList(id, { name, items, ranked }, create = false) {
  const now = fsM.serverTimestamp();
  const ref = fsM.doc(listsCol(), id);
  return create ? fsM.setDoc(ref, { name, items, ranked, createdAt: now, updatedAt: now }) : fsM.updateDoc(ref, { name, items, ranked, updatedAt: now });
}
/** Adds or removes entries without overwriting what another device changed. */
export const changeList = (id, refs, on) => fsM.updateDoc(fsM.doc(listsCol(), id), { items: (on ? fsM.arrayUnion : fsM.arrayRemove)(...refs), updatedAt: fsM.serverTimestamp() });
export const deleteList = (id) => fsM.deleteDoc(fsM.doc(listsCol(), id));
/** For a backup and for a restore: straight from the server. */
export async function readExtras() {
  const [l, p] = await Promise.all([fsM.getDocsFromServer(listsCol()), fsM.getDocFromServer(profileRef())]);
  const s = p.data()?.settings || {};
  return { lists: l.docs.map((d) => ({ id: d.id, ...d.data() })), pins: s.pins || [], goals: s.goals || {} };
}

// ---------- report, block, moderation ----------
const me = () => auth.currentUser?.uid;
const blocksCol = () => fsM.collection(profileRef(), 'blocks');
export const listBlocks = async () => (await fsM.getDocs(blocksCol())).docs.map((d) => ({ uid: d.id, name: d.data().name || '' }));
export const setBlock = (uid, name, on) => (on
  ? fsM.setDoc(fsM.doc(blocksCol(), uid), { name: String(name || '').slice(0, 60), at: fsM.serverTimestamp() })
  : fsM.deleteDoc(fsM.doc(blocksCol(), uid)));

const who = (p) => ({ name: String(p.name || '').slice(0, 60), handle: String(p.handle || '').slice(0, 24) });
export const report = (p, reason) => fsM.setDoc(fsM.doc(db, 'reports', `${p.uid}_${me()}`), { target: p.uid, by: me(), reason, ...who(p), at: fsM.serverTimestamp() });

export const isAdmin = async () => !!(await fsM.getDoc(fsM.doc(db, 'admins', me())).catch(() => null))?.exists();
export const amHidden = async () => !!(await fsM.getDoc(fsM.doc(db, 'moderation', me())).catch(() => null))?.exists();

/** Moderator's desk: complaints grouped by archive, and archives hidden so far. */
export async function moderationDesk() {
  const [r, h] = await Promise.all([
    fsM.getDocsFromServer(fsM.query(fsM.collection(db, 'reports'), fsM.limit(200))),
    fsM.getDocsFromServer(fsM.query(fsM.collection(db, 'moderation'), fsM.limit(200))),
  ]);
  const by = new Map();
  for (const d of r.docs.map((x) => x.data())) {
    if (!by.has(d.target)) by.set(d.target, { uid: d.target, ...who(d), reasons: [] });
    by.get(d.target).reasons.push(d.reason);
  }
  return { reports: [...by.values()].sort((a, b) => b.reasons.length - a.reasons.length), hidden: h.docs.map((d) => ({ uid: d.id, ...who(d.data()) })) };
}

export async function dismissReports(uid) {
  const snap = await fsM.getDocsFromServer(fsM.query(fsM.collection(db, 'reports'), fsM.where('target', '==', uid), fsM.limit(400)));
  const b = fsM.writeBatch(db);
  snap.docs.forEach((d) => b.delete(d.ref));
  await b.commit();
}

/** Hides an archive from everyone but its owner, or brings it back. Nothing is deleted. */
export async function moderate(p, hide) {
  const b = fsM.writeBatch(db);
  const ref = fsM.doc(db, 'moderation', p.uid);
  if (hide) {
    const now = fsM.serverTimestamp();
    b.set(ref, { ...who(p), at: now });
    if ((await fsM.getDocFromServer(cardRef(p.uid)).catch(() => null))?.data()?.listed) b.update(cardRef(p.uid), { ...BLANK, updatedAt: now });
  } else b.delete(ref);
  await b.commit();
  if (hide) await dismissReports(p.uid);
}

export async function createEntry(cat, values) {
  const now = fsM.serverTimestamp();
  const ref = await fsM.addDoc(entriesCol(cat), { values, createdAt: now, updatedAt: now });
  return ref.id;
}

export function updateEntry(cat, id, values) {
  // Whole map replaced on purpose: cleared fields must disappear.
  return fsM.updateDoc(fsM.doc(entriesCol(cat), id), { values, updatedAt: fsM.serverTimestamp() });
}

/** Deletes the entry together with its saved quotes. */
export async function deleteEntry(cat, id) {
  const quotes = await fsM.getDocs(quotesCol(cat, id)).catch(() => null);
  const docs = quotes?.docs || [];
  for (let i = 0; i < docs.length; i += MAX_BATCH) {
    const b = fsM.writeBatch(db);
    docs.slice(i, i + MAX_BATCH).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  await fsM.deleteDoc(fsM.doc(entriesCol(cat), id));
}

// ---------- quotes: users/{uid}/catalogs/{cat}/entries/{id}/quotes/{quoteId} ----------
// The id is derived from the text, so the same quote is never stored twice.
const quotesCol = (cat, id, ownerUid) => fsM.collection(entriesCol(cat, ownerUid), id, 'quotes');

const quoteDoc = (q, src) => {
  const d = { text: q.text, src, at: Math.round(Number(q.at) || Date.now()), createdAt: fsM.serverTimestamp() };
  if (Number.isInteger(q.page) && q.page > 0) d.page = q.page;
  if (Number.isFinite(q.pos)) d.pos = q.pos;
  return d;
};

export function watchQuotes(cat, id, onData, onError, ownerUid) {
  if (isMoc(ownerUid)) { setTimeout(() => onData([])); return () => {}; }
  return fsM.onSnapshot(quotesCol(cat, id, ownerUid), (snap) => {
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    // Book order for imported quotes, then the ones added by hand, oldest first.
    list.sort((a, b) => (a.pos ?? 2) - (b.pos ?? 2) || (a.at || 0) - (b.at || 0));
    onData(list);
  }, onError);
}

export async function listQuoteIds(cat, id) {
  const snap = await fsM.getDocs(quotesCol(cat, id));
  return new Set(snap.docs.map((d) => d.id));
}

export const addQuote = (cat, id, qid, q) => fsM.setDoc(fsM.doc(quotesCol(cat, id), qid), quoteDoc(q, q.src || 'manual'));
export const deleteQuote = (cat, id, qid) => fsM.deleteDoc(fsM.doc(quotesCol(cat, id), qid));

/**
 * ReadEra import. items: [{ id?: existing entry id, values?: new (or, with id, updated) entry values, quotes: [{qid, text, page, pos, at}] }].
 * New entries and their quotes go in the same batches; quotes of existing entries are added by id (no duplicates).
 */
export async function importBooks(cat, items) {
  const col = entriesCol(cat);
  const ops = [];
  for (const it of items) {
    let ref;
    if (it.id) {
      ref = fsM.doc(col, it.id);
      if (it.values) ops.push([ref, { values: it.values, updatedAt: fsM.serverTimestamp() }, true]);
    } else {
      ref = fsM.doc(col);
      const now = fsM.serverTimestamp();
      ops.push([ref, { values: it.values, createdAt: now, updatedAt: now }]);
    }
    for (const q of it.quotes || []) ops.push([fsM.doc(ref, 'quotes', q.qid), quoteDoc(q, 'readera')]);
  }
  for (let i = 0; i < ops.length; i += MAX_BATCH) {
    const b = fsM.writeBatch(db);
    for (const [ref, data, update] of ops.slice(i, i + MAX_BATCH)) { if (update) b.update(ref, data); else b.set(ref, data); }
    await b.commit();
  }
}

/** One catalog straight from the server, without quotes. */
export const listEntries = async (cat) => (await fsM.getDocsFromServer(entriesCol(cat))).docs.map(toEntry);

/** Everything for a backup, straight from the server: a partial offline copy must not look like a full one. */
export async function readAll(catIds) {
  const out = {};
  for (const cat of catIds) {
    out[cat] = (await fsM.getDocsFromServer(entriesCol(cat))).docs.map(toEntry);
    if (cat !== 'books') continue; // only books have quotes
    for (let i = 0; i < out[cat].length; i += 20) {
      await Promise.all(out[cat].slice(i, i + 20).map(async (e) => {
        e.quotes = (await fsM.getDocsFromServer(quotesCol(cat, e.id))).docs.map((d) => ({ id: d.id, ...d.data() }));
      }));
    }
  }
  return out;
}

/** Saved quotes of many books: [{ entryId, id, text, page, src, at }] */
export async function listQuotes(cat, ids) {
  const out = [];
  for (let i = 0; i < ids.length; i += 20) {
    const part = await Promise.all(ids.slice(i, i + 20).map(async (id) => (await fsM.getDocs(quotesCol(cat, id))).docs.map((d) => ({ entryId: id, id: d.id, ...d.data() }))));
    out.push(...part.flat());
  }
  return out;
}

/** Writes a restore plan (backup.js). Only creates and updates, never deletes. */
export async function restore(plan) {
  const ops = [];
  for (const [cat, items] of Object.entries(plan.catalogs)) {
    for (const it of items) {
      const ref = fsM.doc(entriesCol(cat), it.id);
      const now = fsM.serverTimestamp();
      if (it.create) ops.push((b) => b.set(ref, { values: it.values, createdAt: now, updatedAt: now }));
      else if (it.values) ops.push((b) => b.update(ref, { values: it.values, updatedAt: now }));
      for (const q of it.quotes) ops.push((b) => b.set(fsM.doc(ref, 'quotes', q.qid), quoteDoc(q, q.src)));
    }
  }
  for (const { id, name, items, ranked } of plan.lists || []) {
    const now = fsM.serverTimestamp();
    ops.push((b) => b.set(fsM.doc(listsCol(), id), { name, items, ranked, createdAt: now, updatedAt: now }));
  }
  const settings = { ...(plan.pins ? { pins: plan.pins } : {}), ...(plan.goals ? { goals: plan.goals } : {}) };
  if (Object.keys(settings).length) ops.push((b) => b.set(profileRef(), { settings, updatedAt: fsM.serverTimestamp() }, { merge: true }));
  for (let i = 0; i < ops.length; i += MAX_BATCH) {
    const b = fsM.writeBatch(db);
    ops.slice(i, i + MAX_BATCH).forEach((op) => op(b));
    await b.commit();
  }
}

/** Adds rows in batches; with replace, existing entries are deleted first. */
export async function importEntries(cat, rows, replace) {
  const col = entriesCol(cat);
  if (replace) {
    const existing = await fsM.getDocs(col);
    for (let i = 0; i < existing.docs.length; i += MAX_BATCH) {
      const b = fsM.writeBatch(db);
      existing.docs.slice(i, i + MAX_BATCH).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
  }
  for (let i = 0; i < rows.length; i += MAX_BATCH) {
    const b = fsM.writeBatch(db);
    for (const values of rows.slice(i, i + MAX_BATCH)) {
      const now = fsM.serverTimestamp();
      b.set(fsM.doc(col), { values, createdAt: now, updatedAt: now });
    }
    await b.commit();
  }
  return rows.length;
}

/** Text generation for ai.js. */
export const currentUser = () => auth.currentUser;

export async function generate(system, prompt, { temperature = 0.1 } = {}) {
  const res = await (await getModel()).generateContent({
    systemInstruction: { role: 'system', parts: [{ text: system }] },
    contents: [{ role: 'user', parts: [{ text: prompt }] }],
    generationConfig: { responseMimeType: 'application/json', temperature },
  });
  return res.response.text();
}
