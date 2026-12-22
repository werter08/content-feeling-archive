import assert from 'node:assert/strict';
// Firestore rules tests. Need the emulator (Java): npm run test:rules
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { readFileSync } from 'node:fs';
import { collection, doc, getDoc, getDocs, serverTimestamp, setDoc, updateDoc, deleteDoc, Timestamp, writeBatch, increment, query, where, orderBy, limit } from 'firebase/firestore';

let env;
const path = (uid, cat = 'films', id = 'e1') => `users/${uid}/catalogs/${cat}/entries/${id}`;
const entry = (values = { title: 'Дюна' }) => ({ values, createdAt: serverTimestamp(), updatedAt: serverTimestamp() });

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-archive',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8'), host: '127.0.0.1', port: 8085 },
  });
});
beforeEach(() => env.clearFirestore());
after(() => env.cleanup());

const as = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

test('owner can create, read, update and delete', async () => {
  const db = as('alice');
  await assertSucceeds(setDoc(doc(db, path('alice')), entry()));
  await assertSucceeds(getDoc(doc(db, path('alice'))));
  await assertSucceeds(updateDoc(doc(db, path('alice')), { values: { title: 'Дюна 2' }, updatedAt: serverTimestamp() }));
  await assertSucceeds(deleteDoc(doc(db, path('alice'))));
});

test('other users and anonymous visitors are denied', async () => {
  await setDoc(doc(as('alice'), path('alice')), entry());
  await assertFails(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(setDoc(doc(as('bob'), path('alice', 'films', 'e2')), entry()));
  await assertFails(deleteDoc(doc(as('bob'), path('alice'))));
  await assertFails(getDoc(doc(as(null), path('alice'))));
});

test('shape is enforced', async () => {
  const db = as('alice');
  await assertFails(setDoc(doc(db, path('alice', 'movies')), entry()));                    // unknown catalog
  await assertFails(setDoc(doc(db, path('alice')), entry({ year: '2020' })));              // no title
  await assertFails(setDoc(doc(db, path('alice')), { ...entry(), extra: 1 }));             // unknown key
  await assertFails(setDoc(doc(db, path('alice')), { ...entry(), createdAt: Timestamp.fromMillis(0) })); // forged time
  await assertFails(setDoc(doc(db, path('alice')), entry({ title: 'x'.repeat(201) })));
  await assertFails(setDoc(doc(db, 'other/doc'), { a: 1 }));                                // closed by default
});

test('createdAt cannot change on update', async () => {
  const db = as('alice');
  await setDoc(doc(db, path('alice')), entry());
  await assertFails(updateDoc(doc(db, path('alice')), { createdAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

// ---------- profile, public archive, usernames ----------
const prof = (data) => ({ ...data, updatedAt: serverTimestamp() });

test('profile: owner writes a valid shape only', async () => {
  const db = as('alice');
  await assertSucceeds(setDoc(doc(db, 'users/alice'), prof({ name: 'Алиса', public: false, hidden: ['books'], settings: { scale: 5 } })));
  await assertFails(setDoc(doc(db, 'users/alice'), prof({ name: 'x', admin: true })));         // unknown key
  await assertFails(setDoc(doc(db, 'users/alice'), prof({ public: 'yes' })));                  // wrong type
  await assertFails(setDoc(doc(db, 'users/alice'), prof({ handle: 'Bad Handle!' })));          // bad handle
  await assertFails(setDoc(doc(as('bob'), 'users/alice'), prof({ name: 'hack' })));            // not owner
});

test('closed archive: nobody else can read profile or entries', async () => {
  await setDoc(doc(as('alice'), 'users/alice'), prof({ public: false }));
  await setDoc(doc(as('alice'), path('alice')), entry());
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));
  await assertFails(getDoc(doc(as(null), path('alice'))));
  await assertFails(getDocs(collection(as(null), 'users/alice/catalogs/films/entries')));
});

test('open archive: anyone can read visible catalogs, never hidden ones, never write', async () => {
  await setDoc(doc(as('alice'), 'users/alice'), prof({ public: true, hidden: ['books'] }));
  await setDoc(doc(as('alice'), path('alice')), entry());
  await setDoc(doc(as('alice'), path('alice', 'books', 'b1')), entry({ title: 'Тайный дневник' }));
  await assertSucceeds(getDoc(doc(as(null), 'users/alice')));
  await assertSucceeds(getDocs(collection(as(null), 'users/alice/catalogs/films/entries')));
  await assertSucceeds(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(getDocs(collection(as(null), 'users/alice/catalogs/books/entries')));
  await assertFails(getDoc(doc(as('bob'), path('alice', 'books', 'b1'))));
  await assertFails(setDoc(doc(as('bob'), path('alice', 'films', 'x')), entry()));
  await assertFails(updateDoc(doc(as('bob'), path('alice')), { values: { title: 'hacked' }, updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(as(null), path('alice'))));
});

test('handles: unique, only for yourself, only you can release', async () => {
  await assertSucceeds(setDoc(doc(as('alice'), 'handles/alice_k'), { uid: 'alice' }));
  await assertSucceeds(getDoc(doc(as(null), 'handles/alice_k')));
  await assertFails(setDoc(doc(as('bob'), 'handles/alice_k'), { uid: 'bob' }));        // taken (update denied)
  await assertFails(setDoc(doc(as('bob'), 'handles/bobby'), { uid: 'alice' }));        // for someone else
  await assertFails(setDoc(doc(as('bob'), 'handles/Bob!'), { uid: 'bob' }));           // bad format
  await assertFails(deleteDoc(doc(as('bob'), 'handles/alice_k')));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'handles/alice_k')));
});

// ---------- quotes ----------
const quote = (data = {}) => ({ text: 'Цитата', src: 'manual', at: 1700000000000, createdAt: serverTimestamp(), ...data });
const qpath = (uid, cat = 'books', id = 'b1', q = 'q1') => `${path(uid, cat, id)}/quotes/${q}`;

test('quotes: owner adds valid quotes, shape enforced, others denied', async () => {
  const db = as('alice');
  await setDoc(doc(db, path('alice', 'books', 'b1')), entry({ title: 'Мартин Иден' }));
  await assertSucceeds(setDoc(doc(db, qpath('alice')), quote({ src: 'readera', page: 12, pos: 0.4 })));
  await assertSucceeds(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q2')), quote()));
  await assertSucceeds(getDocs(collection(db, `${path('alice', 'books', 'b1')}/quotes`)));
  await assertFails(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q3')), quote({ text: '' })));
  await assertFails(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q3')), quote({ text: 'x'.repeat(5001) })));
  await assertFails(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q3')), quote({ src: 'web' })));
  await assertFails(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q3')), quote({ pos: 3 })));
  await assertFails(setDoc(doc(db, qpath('alice', 'books', 'b1', 'q3')), quote({ extra: 1 })));
  await assertFails(setDoc(doc(as('bob'), qpath('alice', 'books', 'b1', 'q4')), quote()));
  await assertFails(getDoc(doc(as('bob'), qpath('alice'))));
  await assertFails(deleteDoc(doc(as('bob'), qpath('alice'))));
  await assertSucceeds(deleteDoc(doc(db, qpath('alice'))));
});

test('quotes follow the archive: readable when open, never in hidden catalogs', async () => {
  await setDoc(doc(as('alice'), 'users/alice'), prof({ public: true, hidden: ['films'] }));
  await setDoc(doc(as('alice'), path('alice', 'books', 'b1')), entry({ title: 'Мартин Иден' }));
  await setDoc(doc(as('alice'), qpath('alice')), quote());
  await setDoc(doc(as('alice'), path('alice', 'films', 'f1')), entry());
  await setDoc(doc(as('alice'), qpath('alice', 'films', 'f1')), quote());
  await assertSucceeds(getDocs(collection(as(null), `${path('alice', 'books', 'b1')}/quotes`)));
  await assertFails(getDocs(collection(as(null), `${path('alice', 'films', 'f1')}/quotes`)));
  await assertFails(setDoc(doc(as(null), qpath('alice', 'books', 'b1', 'q9')), quote()));
});

test('restore from a backup: entries under their old ids with quotes, owner only', async () => {
  const write = (uid) => {
    const db = as(uid);
    const b = writeBatch(db);
    b.set(doc(db, path('alice', 'books', 'old1')), entry({ title: 'Эго', kind: 'нон-фикшн', page: '10', pages: '200' }));
    b.set(doc(db, `${path('alice', 'books', 'old1')}/quotes/q1`), { text: 'Раз', src: 'manual', at: 5, createdAt: serverTimestamp() });
    return b.commit();
  };
  await assertFails(write('bob'));
  await assertSucceeds(write('alice'));
  await assertSucceeds(updateDoc(doc(as('alice'), path('alice', 'books', 'old1')), { values: { title: 'Эго' }, updatedAt: serverTimestamp() }));
  await assertSucceeds(setDoc(doc(as('alice'), 'users/alice'), prof({ settings: { lang: 'ru', titles: 'ru', theme: 'auto', scale: 10, groupSeries: true, backupAt: 1 } })));
});

// ---------- secret link ----------
const K1 = 'a'.repeat(32), K2 = 'b'.repeat(32);
const setKey = (key) => setDoc(doc(as('alice'), 'users/alice/private/share'), { key, updatedAt: serverTimestamp() });
const knock = (uid, key) => setDoc(doc(as(uid), `users/alice/guests/${uid}`), { key, at: serverTimestamp() });

test('link mode: only accounts holding the current key get in; a new key cuts off the old one', async () => {
  await setKey(K1);
  await setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'link', public: false, hidden: ['books'] }));
  await setDoc(doc(as('alice'), path('alice')), entry());
  await setDoc(doc(as('alice'), path('alice', 'books', 'b1')), entry({ title: 'Дневник' }));
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));                    // no key shown yet
  await assertFails(getDoc(doc(as('bob'), 'users/alice/private/share')));      // the key itself is private
  await assertFails(knock('bob', K2));                                         // wrong key
  await assertFails(knock('bob', ''));
  await assertSucceeds(knock('bob', K1));
  await assertSucceeds(getDoc(doc(as('bob'), 'users/alice')));
  await assertSucceeds(getDocs(collection(as('bob'), 'users/alice/catalogs/films/entries')));
  await assertFails(getDocs(collection(as('bob'), 'users/alice/catalogs/books/entries'))); // hidden stays hidden
  await assertFails(setDoc(doc(as('bob'), path('alice', 'films', 'x')), entry()));
  await assertFails(getDoc(doc(as('carol'), path('alice'))));                  // others still out
  await assertFails(getDoc(doc(as(null), path('alice'))));
  await assertFails(setDoc(doc(as('carol'), 'users/alice/guests/bob'), { key: K1, at: serverTimestamp() }));
  await assertFails(getDocs(collection(as('bob'), 'users/alice/guests')));     // visitors can't see each other
  await assertSucceeds(getDocs(collection(as('alice'), 'users/alice/guests')));
  await assertSucceeds(setKey(K2));                                            // leaked: replace
  await assertFails(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));
  await assertFails(knock('bob', K1));
  await assertSucceeds(knock('bob', K2));
  await assertSucceeds(setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'closed', public: false })));
  await assertFails(getDoc(doc(as('bob'), path('alice'))));                    // closing beats a valid key
  await assertFails(knock('dave', K2));
});

test('link key: owner only, long enough; access and public must agree', async () => {
  await assertFails(setKey('short'));
  await assertFails(setDoc(doc(as('bob'), 'users/alice/private/share'), { key: K1, updatedAt: serverTimestamp() }));
  await assertFails(setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'link', public: true })));
  await assertFails(setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'closed', public: true })));
  await assertFails(setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'everyone' })));
});

// ---------- people page ----------
const card = (d = {}) => ({ listed: true, likes: 0, name: 'Алиса', handle: 'alice_k', counts: { films: 3 }, top: [{ title: 'Дюна', poster: '' }], listedAt: serverTimestamp(), updatedAt: serverTimestamp(), ...d });
const blank = { listed: false, name: '', handle: '', prime: '', counts: {}, top: [] };
async function list(d) {
  const db = as('alice');
  await setDoc(doc(db, 'handles/alice_k'), { uid: 'alice' }).catch(() => {});
  const b = writeBatch(db);
  b.set(doc(db, 'users/alice'), prof({ access: 'list', public: true, handle: 'alice_k' }));
  b.set(doc(db, 'directory/alice'), card(d));
  return b.commit();
}
const like = (uid, by = 1, { counter = true, mark = true } = {}) => {
  const db = as(uid);
  const b = writeBatch(db);
  const ref = doc(db, `directory/alice/likes/${uid}`);
  if (mark) { if (by > 0) b.set(ref, { at: serverTimestamp() }); else b.delete(ref); }
  if (counter) b.update(doc(db, 'directory/alice'), { likes: increment(by) });
  return b.commit();
};

test('people page: signed-in users list visible cards only', async () => {
  await assertSucceeds(list());
  const q = (db, ...c) => getDocs(query(collection(db, 'directory'), ...c));
  await assertSucceeds(q(as('bob'), where('listed', '==', true), orderBy('likes', 'desc'), limit(24)));
  await assertFails(q(as('bob'), limit(24)));                                  // would include unlisted ones
  await assertFails(q(as('bob'), where('listed', '==', true), limit(500)));
  await assertFails(q(as(null), where('listed', '==', true), limit(24)));
});

test('card: real owner, own username, valid shape, starts at zero likes', async () => {
  await assertFails(list({ likes: 50 }));
  await assertFails(list({ handle: 'someone' }));
  await assertFails(list({ extra: 1 }));
  await assertFails(list({ top: [{ title: 'x', poster: '', notes: 'secret' }] }));
  await assertFails(setDoc(doc(as('bob'), 'directory/alice'), card()));
  await setDoc(doc(as('alice'), 'users/alice'), prof({ access: 'closed', public: false }));
  await assertFails(setDoc(doc(as('alice'), 'directory/alice'), card()));       // closed archive can't be listed
});

test('closing requires the card to be blanked in the same write; likes survive relisting', async () => {
  await list();
  await assertSucceeds(like('bob'));
  const db = as('alice');
  const closed = prof({ access: 'closed', public: false, handle: 'alice_k' });
  await assertFails(setDoc(doc(db, 'users/alice'), closed));
  await assertFails(deleteDoc(doc(db, 'directory/alice')));
  const b = writeBatch(db);
  b.set(doc(db, 'users/alice'), closed);
  b.update(doc(db, 'directory/alice'), { ...blank, updatedAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  await assertFails(getDoc(doc(as('bob'), 'directory/alice')));
  const c = writeBatch(db);
  c.set(doc(db, 'users/alice'), prof({ access: 'list', public: true, handle: 'alice_k' }));
  c.update(doc(db, 'directory/alice'), { listed: true, name: 'Алиса', handle: 'alice_k', listedAt: serverTimestamp(), updatedAt: serverTimestamp() });
  await assertSucceeds(c.commit());
  const snap = await assertSucceeds(getDoc(doc(as('bob'), 'directory/alice')));
  if (snap.data().likes !== 1) throw new Error('likes lost');
});

test('likes: one per account, never for yourself, counter cannot be faked', async () => {
  await list();
  await assertFails(like('alice'));                                  // own archive
  await assertFails(like('bob', 1, { mark: false }));                // counter alone
  await assertFails(like('bob', 1, { counter: false }));             // like alone
  await assertFails(like('bob', 5));
  await assertSucceeds(like('bob'));
  await assertFails(like('bob'));                                    // twice
  await assertSucceeds(like('carol'));
  await assertFails(updateDoc(doc(as('alice'), 'directory/alice'), { likes: 99, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('bob'), 'directory/alice'), { name: 'hacked' }));
  await assertFails(getDoc(doc(as('carol'), 'directory/alice/likes/bob')));
  await assertFails(like('dave', -1));                               // nothing to take back
  await assertSucceeds(like('bob', -1));
  await assertSucceeds(like('bob'));                                 // can change their mind
});

// ---------- report, block, moderation ----------
const report = (uid, d = {}) => setDoc(doc(as(uid), `reports/alice_${uid}`), { target: 'alice', by: uid, reason: 'spam', name: 'Алиса', handle: 'alice_k', at: serverTimestamp(), ...d });
const makeAdmin = (uid) => env.withSecurityRulesDisabled((c) => setDoc(doc(c.firestore(), `admins/${uid}`), { on: true }));

test('block: that account loses the archive, the link and likes; others do not', async () => {
  await list();
  await setDoc(doc(as('alice'), path('alice')), entry());
  await assertSucceeds(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(setDoc(doc(as('bob'), 'users/alice/blocks/carol'), { name: '', at: serverTimestamp() })); // only for yourself
  await assertSucceeds(setDoc(doc(as('alice'), 'users/alice/blocks/bob'), { name: 'Боб', at: serverTimestamp() }));
  await assertFails(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(getDoc(doc(as('bob'), 'users/alice')));
  await assertFails(like('bob'));
  await assertFails(getDoc(doc(as('bob'), 'users/alice/blocks/bob')));                                       // not told about it
  await assertSucceeds(getDoc(doc(as('carol'), path('alice'))));
  await setKey(K1);
  await env.withSecurityRulesDisabled((c) => updateDoc(doc(c.firestore(), 'users/alice'), { access: 'link', public: false }));
  await assertFails(knock('bob', K1));
  await assertSucceeds(knock('carol', K1));
  await assertSucceeds(deleteDoc(doc(as('alice'), 'users/alice/blocks/bob')));
  await assertSucceeds(knock('bob', K1));
});

test('reports: signed-in users file one each in their own name; only moderators read them', async () => {
  await list();
  await assertSucceeds(report('bob'));
  await assertFails(report('bob', { by: 'carol' }));
  await assertFails(report('bob', { reason: 'because' }));
  await assertFails(report('bob', { text: 'x' }));
  await assertFails(report('bob', { target: 'nobody' }));
  await assertFails(setDoc(doc(as('alice'), 'reports/alice_alice'), { target: 'alice', by: 'alice', reason: 'spam', name: '', handle: '', at: serverTimestamp() }));
  await assertFails(getDocs(collection(as('bob'), 'reports')));
  await assertFails(getDoc(doc(as('alice'), 'reports/alice_bob')));
  await makeAdmin('mod');
  await assertSucceeds(getDocs(collection(as('mod'), 'reports')));
});

test('moderation: only a moderator hides an archive, and its owner cannot undo that', async () => {
  await list();
  await setDoc(doc(as('alice'), path('alice')), entry());
  await assertFails(setDoc(doc(as('bob'), 'admins/bob'), { on: true }));
  await assertFails(setDoc(doc(as('bob'), 'moderation/alice'), { name: '', handle: '', at: serverTimestamp() }));
  await makeAdmin('mod');
  const db = as('mod');
  const b = writeBatch(db);
  b.set(doc(db, 'moderation/alice'), { name: 'Алиса', handle: 'alice_k', at: serverTimestamp() });
  b.update(doc(db, 'directory/alice'), { ...blank, updatedAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  await assertFails(getDoc(doc(as('bob'), path('alice'))));
  await assertFails(getDoc(doc(as(null), 'users/alice')));
  await assertSucceeds(getDoc(doc(as('alice'), path('alice'))));                                             // the owner keeps everything
  await assertFails(updateDoc(doc(as('alice'), 'directory/alice'), { listed: true, handle: 'alice_k', listedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
  await assertFails(deleteDoc(doc(as('alice'), 'moderation/alice')));
  await assertFails(updateDoc(doc(db, 'directory/alice'), { likes: 50, updatedAt: serverTimestamp() }));     // moderators can't edit cards
  await assertSucceeds(deleteDoc(doc(db, 'moderation/alice')));
  await assertSucceeds(updateDoc(doc(as('alice'), 'directory/alice'), { listed: true, handle: 'alice_k', listedAt: serverTimestamp(), updatedAt: serverTimestamp() }));
});

test('own lists: owner only, even in an open archive, with limits', async () => {
  await list();
  const l = (d = {}) => ({ name: 'Топ-10', items: ['films:a'], ranked: true, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), ...d });
  const ref = (uid) => doc(as(uid), 'users/alice/lists/L1');
  await assertSucceeds(setDoc(ref('alice'), l()));
  await assertSucceeds(updateDoc(ref('alice'), { ranked: false, updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref('alice'), { name: '', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref('alice'), { items: Array(301).fill('films:a'), updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(ref('alice'), { extra: 1, updatedAt: serverTimestamp() }));
  await assertFails(getDoc(ref('bob')));
  await assertFails(getDoc(ref(null)));
  await assertFails(setDoc(ref('bob'), l()));
  await assertSucceeds(deleteDoc(ref('alice')));
});

test('card: up to five favourites', async () => {
  await list();
  const top = (n) => updateDoc(doc(as('alice'), 'directory/alice'), { top: Array(n).fill({ title: 'A', poster: '' }), updatedAt: serverTimestamp() });
  await assertSucceeds(top(5));
  await assertFails(top(6));
});

test('prime category: known catalogs only, people can filter by it, cleared with the card', async () => {
  await assertSucceeds(list({ prime: 'books' }));
  const ref = doc(as('alice'), 'directory/alice');
  await assertFails(updateDoc(ref, { prime: 'evil', updatedAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(as('bob'), 'directory/alice'), { prime: 'films' }));
  const q = (p) => getDocs(query(collection(as('bob'), 'directory'), where('listed', '==', true), where('prime', '==', p), orderBy('likes', 'desc'), limit(24)));
  assert.equal((await assertSucceeds(q('books'))).size, 1);
  assert.equal((await assertSucceeds(q('films'))).size, 0);
  const db = as('alice');
  const b = writeBatch(db);
  b.set(doc(db, 'users/alice'), { access: 'closed', public: false, updatedAt: serverTimestamp() }, { merge: true });
  b.update(doc(db, 'directory/alice'), { listed: false, name: '', handle: '', counts: {}, top: [], updatedAt: serverTimestamp() }); // prime left behind
  await assertFails(b.commit());
});
