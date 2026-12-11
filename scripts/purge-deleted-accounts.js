// Nettoyage complet de comptes « Compte effacé » laissés par l'ancienne suppression de compte
// (avant la 1.4.12). Même logique que la fonction serveur deleteMyAccount :
// événements (supprimés s'il en est le seul membre, sinon il en est retiré et l'organisation
// est transférée), demandes de participation, amitiés des deux côtés, groupes, dyspos,
// chatrooms, code de parrainage, fiche users, photo de profil, puis compte de connexion.
// Les messages envoyés dans les discussions partagées sont conservés (« Ancien membre »).
//
// Utilise le compte connecté à la CLI Firebase (firebase login), aucune clé de service.
//
// usage : node scripts/purge-deleted-accounts.js <projectId> <bucket> [--go] uid1 uid2 ...
//   prod : node scripts/purge-deleted-accounts.js dyspo-2bb43 dyspo-2bb43.appspot.com uid…
//   stg  : node scripts/purge-deleted-accounts.js dyspo-test dyspo-test.firebasestorage.app uid…
// Sans --go : simulation (aucune écriture), à toujours lancer d'abord.
// Refuse tout uid sans fiche users ou dont la fiche n'est pas au statut DELETED.
const path = require('path');
const G = path.join(require('child_process').execSync('npm root -g').toString().trim(), 'firebase-tools', 'lib') + path.sep;
const { requireAuth } = require(G + 'requireAuth');
const { getAccessToken } = require(G + 'apiv2');

const args = process.argv.slice(2);
const PROJECT = args.shift();
const BUCKET = args.shift();
const GO = args.includes('--go');
const UIDS = args.filter((a) => a !== '--go');
const DB = `projects/${PROJECT}/databases/(default)`;
const ROOT = `https://firestore.googleapis.com/v1/${DB}/documents`;
let TOKEN;

async function call(method, url, body, okStatuses = []) {
  const r = await fetch(url, {
    method,
    headers: { Authorization: 'Bearer ' + TOKEN, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (okStatuses.includes(r.status)) return null;
  const txt = await r.text();
  if (!r.ok) throw new Error(`${method} ${url} → ${r.status} ${txt.slice(0, 300)}`);
  return txt ? JSON.parse(txt) : {};
}
const S = (s) => ({ stringValue: s });
const short = (name) => name.split('/documents/')[1];

async function query(parentUrl, sq) {
  const res = await call('POST', `${parentUrl}:runQuery`, { structuredQuery: sq });
  return res.filter((x) => x.document).map((x) => x.document);
}
const listColl = (parentUrl, coll) =>
  query(parentUrl, { from: [{ collectionId: coll }], select: { fields: [{ fieldPath: '__name__' }] } });

// Écritures groupées (≤ 450 par commit)
let pending = [];
const plan = [];
function write(desc, w) { plan.push(desc); pending.push(w); }
async function flush() {
  while (pending.length) {
    const batch = pending.splice(0, 450);
    if (GO) await call('POST', `https://firestore.googleapis.com/v1/${DB}/documents:commit`, { writes: batch });
  }
}
const del = (name, desc) => write(desc || `supprimer ${short(name)}`, { delete: name });

async function deleteDocDeep(name) {
  // Sous-collections connues d'un événement
  for (const sub of ['messages_list', 'join_requests']) {
    for (const d of await listColl(`https://firestore.googleapis.com/v1/${name}`, sub)) del(d.name);
  }
  del(name);
}

async function purge(uid) {
  console.log(`\n=== ${uid}`);
  const userName = `${DB}/documents/users/${uid}`;
  const userDoc = await call('GET', `https://firestore.googleapis.com/v1/${userName}`, null, [404]);
  if (!userDoc) { console.log('  REFUS : fiche users introuvable (uid erroné ?)'); return; }
  else if (userDoc.fields?.status?.stringValue !== 'DELETED') {
    console.log('  REFUS : fiche non marquée DELETED'); return;
  }
  const me = userDoc?.fields || {};

  // 1. Événements
  const arr = (f) => ({ fieldFilter: { field: { fieldPath: f }, op: 'ARRAY_CONTAINS', value: S(uid) } });
  const evs = new Map();
  for (const f of ['members_uid', 'members_invited_uid'])
    (await query(ROOT, { from: [{ collectionId: 'agenda_events' }], where: arr(f) })).forEach((d) => evs.set(d.name, d));
  for (const d of evs.values()) {
    const members = (d.fields.members_uid?.arrayValue?.values || []).map((v) => v.stringValue);
    const others = members.filter((u) => u !== uid);
    const title = d.fields.title?.stringValue || '(sans titre)';
    if (others.length === 0) {
      plan.push(`événement « ${title} » : seul membre → supprimé`);
      await deleteDocDeep(d.name);
      continue;
    }
    const mask = [`user_${uid}`];
    const fields = {};
    let note = 'retiré';
    if (d.fields.admin_uid?.stringValue === uid) { mask.push('admin_uid'); fields.admin_uid = S(others[0]); note += ', organisation transférée'; }
    write(`événement « ${title} » : ${note}`, {
      update: { name: d.name, fields },
      updateMask: { fieldPaths: mask },
      updateTransforms: [
        { fieldPath: 'members_uid', removeAllFromArray: { values: [S(uid)] } },
        { fieldPath: 'members_invited_uid', removeAllFromArray: { values: [S(uid)] } },
      ],
      currentDocument: { exists: true },
    });
  }

  // 2. Demandes de participation
  const eq = (f) => ({ fieldFilter: { field: { fieldPath: f }, op: 'EQUAL', value: S(uid) } });
  for (const d of await query(ROOT, { from: [{ collectionId: 'join_requests', allDescendants: true }], where: eq('uid') })) del(d.name);

  // 3. Amitiés (les deux côtés)
  for (const d of await listColl(`${ROOT}/friends/${uid}`, 'friend_list')) {
    const fid = d.name.split('/').pop();
    del(`${DB}/documents/friends/${fid}/friend_list/${uid}`, `amitié : retiré de la liste de ${fid}`);
    del(d.name);
  }

  // 4. Groupes des autres qui le contiennent
  for (const d of await query(ROOT, { from: [{ collectionId: 'friend_group_list', allDescendants: true }], where: arr('members_uid') })) {
    if (d.name.includes(`/friend_groups/${uid}/`)) continue;
    write(`groupe ${short(d.name)} : retiré`, {
      transform: { document: d.name, fieldTransforms: [{ fieldPath: 'members_uid', removeAllFromArray: { values: [S(uid)] } }] },
    });
  }

  // 5. Ses propres données
  for (const [parent, coll] of [[`friend_groups/${uid}`, 'friend_group_list'], [`agenda_dyspos/${uid}`, 'dyspo_list'], [`chatrooms/${uid}`, 'chatroom_list']]) {
    const docs = await listColl(`${ROOT}/${parent}`, coll);
    docs.forEach((d) => pending.push({ delete: d.name }));
    if (docs.length) plan.push(`${coll} : ${docs.length} document(s) supprimé(s)`);
  }

  // 6. Parrainage
  if (me.referral_code?.stringValue) del(`${DB}/documents/referral_codes/${me.referral_code.stringValue}`);

  // 7. Fiche
  if (userDoc) del(userName, 'fiche users supprimée');
  await flush();

  // 8. Photo de profil
  plan.push('photo de profil supprimée (si présente)');
  if (GO) await call('DELETE', `https://storage.googleapis.com/storage/v1/b/${BUCKET}/o/${encodeURIComponent(`avatarsStorage/avatar_${uid}.jpg`)}`, null, [404]);

  // 9. Compte de connexion
  plan.push('compte de connexion supprimé');
  if (GO) await call('POST', `https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:delete`, { localId: uid }, [400]);

  plan.forEach((p) => console.log('  - ' + p));
  plan.length = 0;
}

(async () => {
  const acct = require(G + 'auth').getGlobalDefaultAccount();
  await requireAuth({ project: PROJECT, user: acct.user, tokens: acct.tokens });
  TOKEN = await getAccessToken();
  console.log(GO ? `EXÉCUTION sur ${PROJECT}` : `SIMULATION sur ${PROJECT} (aucune écriture)`);
  for (const uid of UIDS) await purge(uid);
  process.exit(0);
})().catch((e) => { console.error('ERR', e.message); process.exit(1); });
