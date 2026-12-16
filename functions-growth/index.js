/**
 * Dyspo — fonctions serveur « croissance » (codebase Firebase « growth »).
 *
 * Déployées séparément des fonctions historiques (test, sendNotifcation…) :
 *   firebase deploy --only functions:growth --project prod
 * Un déploiement de ce codebase ne touche jamais aux fonctions des autres codebases.
 *
 * weekendSuggestions          — jeudi 18 h (Paris) : « Samedi, 3 amis sont dyspo comme toi »
 *                               (marche / arrêt depuis le back-office, page Réglages)
 * previewWeekendSuggestion    — appel depuis l'app (Paramètres) : calcule la suggestion de
 *                               l'utilisateur connecté et la lui envoie, pour tester.
 *
 * Partage d'un événement (lien https://hello.dyspo.app/e/<code>) :
 * sharePage                   — page web de l'aperçu (carte WhatsApp, boutons des stores)
 * getSharedEvent              — aperçu dans l'app pour une personne connectée
 * requestJoinEvent            — « Demander à participer » (notifie l'organisateur)
 * answerJoinRequest           — l'organisateur (ou un éditeur) accepte ou refuse
 *
 * deleteMyAccount             — suppression complète du compte de l'utilisateur connecté
 */
const { onSchedule } = require('firebase-functions/v2/scheduler');
const { onCall, HttpsError } = require('firebase-functions/v2/https');
const logger = require('firebase-functions/logger');
const { initializeApp } = require('firebase-admin/app');
const { getFirestore, FieldValue } = require('firebase-admin/firestore');
const { onRequest } = require('firebase-functions/v2/https');
const { getMessaging } = require('firebase-admin/messaging');
const { getAuth } = require('firebase-admin/auth');
const { getStorage } = require('firebase-admin/storage');

initializeApp();
const db = getFirestore();

const TZ = 'Europe/Paris';
const DYSPO = 'DYSPO';
const DYSPOWITHKIDS = 'DYSPOWITHKIDS';
const DAY_MS = 86400000;

// ── Dates (heure de Paris) ──────────────────────────────────────────────────

/** Année, mois (0-11), jour et jour de semaine (0 = dimanche) d'un instant, à Paris */
function parisParts(date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
  }).formatToParts(date);
  const get = (t) => parts.find((p) => p.type === t).value;
  const weekdays = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    y: Number(get('year')),
    m: Number(get('month')) - 1,
    d: Number(get('day')),
    wd: weekdays[get('weekday')],
  };
}

/** Décalage (ms) entre l'heure de Paris et l'UTC à un instant donné (1 h l'hiver, 2 h l'été) */
function parisOffsetMs(instantMs) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
  }).formatToParts(new Date(instantMs));
  const get = (t) => Number(parts.find((p) => p.type === t).value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return asUtc - Math.floor(instantMs / 60000) * 60000;
}

/** Timestamp de minuit (heure de Paris) pour une date donnée */
function parisMidnightMs(y, m, d) {
  const utcMidnight = Date.UTC(y, m, d);
  return utcMidnight - parisOffsetMs(utcMidnight);
}

/** Samedi et dimanche à venir (aujourd'hui compris si on est samedi) */
function upcomingWeekend(now = new Date()) {
  const today = parisParts(now);
  const toSaturday = (6 - today.wd + 7) % 7;
  return [
    { offset: toSaturday, label: 'Samedi' },
    { offset: toSaturday + 1, label: 'Dimanche' },
  ].map(({ offset, label }) => {
    const utc = new Date(Date.UTC(today.y, today.m, today.d + offset));
    const y = utc.getUTCFullYear();
    const m = utc.getUTCMonth();
    const d = utc.getUTCDate();
    const start = parisMidnightMs(y, m, d);
    return {
      label,
      key: `${y}_${m}_${d}`, // même clé que l'app : agenda_dyspos/{uid}/dyspo_list/{y_m_d}, mois 0-11
      iso: `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`,
      start,
      end: start + DAY_MS - 1,
    };
  });
}

// ── Lecture Firestore (avec cache, pour lire chaque document une seule fois) ─

function createLoader() {
  const users = new Map();
  const dyspos = new Map();
  const friends = new Map();

  async function getUsers(uids) {
    const missing = uids.filter((uid) => !users.has(uid));
    for (let i = 0; i < missing.length; i += 300) {
      const refs = missing.slice(i, i + 300).map((uid) => db.doc(`users/${uid}`));
      const snaps = await db.getAll(...refs);
      snaps.forEach((s, j) => users.set(missing[i + j], s.exists ? s.data() : null));
    }
    return uids.map((uid) => users.get(uid));
  }

  async function getDyspos(uids, day) {
    const missing = uids.filter((uid) => !dyspos.has(`${uid}|${day.key}`));
    for (let i = 0; i < missing.length; i += 300) {
      const refs = missing
        .slice(i, i + 300)
        .map((uid) => db.doc(`agenda_dyspos/${uid}/dyspo_list/${day.key}`));
      const snaps = await db.getAll(...refs);
      snaps.forEach((s, j) =>
        dyspos.set(`${missing[i + j]}|${day.key}`, s.exists ? s.data().userDyspo : undefined)
      );
    }
    return uids.map((uid) => dyspos.get(`${uid}|${day.key}`));
  }

  async function getFriendUids(uid) {
    if (!friends.has(uid)) {
      const snap = await db
        .collection(`friends/${uid}/friend_list`)
        .where('friend_status', '==', 'FRIEND')
        .get();
      friends.set(uid, snap.docs.map((d) => d.data().friend_uid || d.id));
    }
    return friends.get(uid);
  }

  function preload(userDocs) {
    userDocs.forEach((doc) => users.set(doc.id, doc.data()));
  }

  return { getUsers, getDyspos, getFriendUids, preload };
}

/** L'utilisateur a-t-il déjà un événement ce jour-là ? */
async function hasEventOn(uid, day) {
  try {
    const snap = await db
      .collection('agenda_events')
      .where('members_uid', 'array-contains', uid)
      .where('start_date_ts', '>=', day.start)
      .where('start_date_ts', '<=', day.end)
      .limit(1)
      .get();
    return snap.docs.some((d) => d.data().status !== 'DELETED');
  } catch (err) {
    logger.warn('hasEventOn: requête impossible', { uid, err: String(err) });
    return false;
  }
}

function isActive(user) {
  return !!user && (user.status === undefined || user.status === 'ACTIVE');
}

// ── Calcul de la suggestion d'un utilisateur ────────────────────────────────

/**
 * Retourne { day, kids, friends: [{uid, firstname}] } pour le jour du week-end où le plus
 * d'amis ont le même statut que l'utilisateur, ou { reason } s'il n'y a rien à proposer.
 */
async function suggestionFor(uid, user, weekend, loader) {
  if (!isActive(user)) return { reason: 'Compte inactif' };

  const friendUids = await loader.getFriendUids(uid);
  if (friendUids.length === 0) return { reason: "Pas encore d'amis sur Dyspo" };

  const friendUsers = await loader.getUsers(friendUids);
  // On ne révèle que les dispos des amis actifs qui partagent leur agenda
  const visibleFriends = friendUids
    .map((fuid, i) => ({ uid: fuid, user: friendUsers[i] }))
    .filter((f) => isActive(f.user) && f.user.appSettings?.shareAgenda !== false);

  let best = null;
  for (const day of weekend) {
    const [mine] = await loader.getDyspos([uid], day);
    if (mine !== DYSPO && mine !== DYSPOWITHKIDS) continue;
    if (await hasEventOn(uid, day)) continue;

    const theirs = await loader.getDyspos(visibleFriends.map((f) => f.uid), day);
    const matches = visibleFriends
      .filter((_, i) => theirs[i] === mine)
      .map((f) => ({ uid: f.uid, firstname: (f.user.firstname || '').trim() || 'Un ami' }));

    if (matches.length > 0 && (!best || matches.length > best.friends.length)) {
      best = { day, kids: mine === DYSPOWITHKIDS, friends: matches };
    }
  }
  if (!best) {
    return { reason: "Aucun ami n'a le même statut que toi ce week-end (ou tu n'as pas rempli ton week-end)" };
  }
  return best;
}

function joinNames(names) {
  if (names.length === 1) return names[0];
  if (names.length <= 3) return `${names.slice(0, -1).join(', ')} et ${names[names.length - 1]}`;
  const others = names.length - 3;
  return `${names.slice(0, 3).join(', ')} et ${others} autre${others > 1 ? 's' : ''}`;
}

function buildMessage(s) {
  const n = s.friends.length;
  const names = joinNames(s.friends.map((f) => f.firstname));
  const avec = s.kids ? 'avec les enfants' : 'sans enfants';
  const dayLower = s.day.label.toLowerCase();
  const title =
    n === 1
      ? `${s.day.label}, ${s.friends[0].firstname} est dyspo comme toi`
      : `${s.day.label}, ${n} amis sont dyspo comme toi`;
  const body =
    n === 1
      ? `${names} est libre ${avec} ${dayLower}. On organise quelque chose ?`
      : `${names} sont libres ${avec} ${dayLower}. On organise quelque chose ?`;
  return { title, body };
}

async function sendSuggestion(token, s) {
  const { title, body } = buildMessage(s);
  await getMessaging().send({
    token,
    notification: { title, body },
    data: {
      subject: 'WEEKEND',
      info: s.day.iso,
      kids: s.kids ? '1' : '0',
      friends: s.friends.map((f) => f.uid).join(','),
    },
    apns: { payload: { aps: { sound: 'default', badge: 1 } } },
    android: { notification: { sound: 'default' } },
  });
  return { title, body };
}

function wantsSuggestions(user) {
  return (
    isActive(user) &&
    !!user.notificationToken &&
    user.appSettings?.weekendSuggestion !== false
  );
}

// ── Jeudi 18 h : envoi à tous ───────────────────────────────────────────────

/**
 * Interrupteur de l'envoi automatique du jeudi : backoffice_settings/weekend_notification,
 * champ enabled, changé depuis le back-office (page Réglages). Absent ou autre chose
 * que true = pas d'envoi. Le compte rendu de chaque jeudi est écrit dans last_run.
 * Le test depuis l'app (previewWeekendSuggestion) n'est pas concerné.
 */
const WEEKEND_SETTING = 'backoffice_settings/weekend_notification';

exports.weekendSuggestions = onSchedule(
  { schedule: '0 18 * * 4', timeZone: TZ, timeoutSeconds: 540, memory: '512MiB' },
  async () => {
    const setting = db.doc(WEEKEND_SETTING);
    const enabled = (await setting.get()).data()?.enabled === true;
    if (!enabled) {
      logger.info('weekendSuggestions en pause (arrêtée dans le back-office) : aucun envoi');
      await setting.set({ last_run: { ms: Date.now(), enabled: false } }, { merge: true });
      return;
    }
    const weekend = upcomingWeekend();
    const loader = createLoader();
    const usersSnap = await db.collection('users').get();
    loader.preload(usersSnap.docs);

    const candidates = usersSnap.docs.filter((d) => wantsSuggestions(d.data()));
    let sent = 0;
    let failed = 0;

    // Par paquets de 10 utilisateurs en parallèle
    for (let i = 0; i < candidates.length; i += 10) {
      await Promise.all(
        candidates.slice(i, i + 10).map(async (doc) => {
          try {
            const s = await suggestionFor(doc.id, doc.data(), weekend, loader);
            if (s.reason) return;
            await sendSuggestion(doc.data().notificationToken, s);
            sent++;
          } catch (err) {
            failed++;
            logger.warn('weekendSuggestions: échec pour un utilisateur', {
              uid: doc.id,
              err: String(err),
            });
          }
        })
      );
    }
    logger.info('weekendSuggestions terminé', {
      week: weekend[0].iso,
      users: usersSnap.size,
      candidates: candidates.length,
      sent,
      failed,
    });
    await setting.set({
      last_run: { ms: Date.now(), enabled: true, candidates: candidates.length, sent, failed },
    }, { merge: true });
  }
);

// ── Test depuis l'app : suggestion de l'utilisateur connecté ────────────────

exports.previewWeekendSuggestion = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');

  const loader = createLoader();
  const [user] = await loader.getUsers([uid]);
  if (!user) throw new HttpsError('not-found', 'Utilisateur introuvable');

  const s = await suggestionFor(uid, user, upcomingWeekend(), loader);
  if (s.reason) return { sent: false, reason: s.reason };
  if (!user.notificationToken) {
    return { sent: false, reason: 'Notifications non activées sur ce téléphone', ...buildMessage(s) };
  }
  const msg = await sendSuggestion(user.notificationToken, s);
  return { sent: true, ...msg };
});

// ── Partage d'un événement ──────────────────────────────────────────────────

const APP_STORE_URL = 'https://apps.apple.com/fr/app/dyspo/id6478592537';
const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.liaisongraphique.dyspo';
const DEFAULT_EVENT_IMAGE = 'https://dyspo-2bb43.web.app/img/evenement.jpg';
const TYPE_LABELS = { KIDS: 'Kid(s)', NOKIDS: 'NoKid(s)', FREE: 'Kid(s) ou NoKid(s)', SOLO: 'Perso' };

/** Code de partage : lettres et chiffres uniquement (6 à 32 caractères) */
function cleanToken(token) {
  const t = String(token || '');
  return /^[A-Za-z0-9]{6,32}$/.test(t) ? t : null;
}

async function findEventByToken(token) {
  const t = cleanToken(token);
  if (!t) return null;
  const snap = await db.collection('agenda_events').where('share_token', '==', t).limit(1).get();
  if (snap.empty) return null;
  const ev = snap.docs[0].data();
  if (ev.status === 'DELETED') return null;
  return { id: snap.docs[0].id, ev };
}

/** Dernier élément « ville » d'une adresse Google (ex. « Parc Borély, Marseille, France » → Marseille) */
function cityOf(placeDescription) {
  const parts = String(placeDescription || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length === 0) return '';
  const last = parts[parts.length - 1];
  const city = parts.length >= 2 && /^(france|belgique|suisse|canada|luxembourg)$/i.test(last)
    ? parts[parts.length - 2]
    : last;
  return city.replace(/^\d{4,5}\s+/, '');
}

function dateLabel(startISO, endISO) {
  const start = new Date(startISO);
  const end = new Date(endISO);
  const day = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(start);
  const hm = (d) => new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(d);
  return `${day.charAt(0).toUpperCase()}${day.slice(1)} · ${hm(start)}-${hm(end)}`;
}

/** Ce qu'une personne non invitée a le droit de voir : pas d'adresse, pas de liste, pas de discussion */
async function publicPreview(ev) {
  const [admin] = await createLoader().getUsers([ev.admin_uid]);
  return {
    title: ev.title || 'Événement Dyspo',
    type: ev.type || '',
    typeLabel: TYPE_LABELS[ev.type] || '',
    dateLabel: dateLabel(ev.startISO, ev.endISO),
    startISO: ev.startISO,
    city: cityOf(ev.place_description),
    // Seulement une vraie image (l'image par défaut des événements est un fichier interne à l'app)
    avatar: /^https:\/\//.test(ev.avatar || '') ? ev.avatar : '',
    adminUid: ev.admin_uid,
    adminFirstname: (admin?.firstname || '').trim() || "Quelqu'un",
    adminAvatar: /^https:\/\//.test(admin?.avatarPath || '') ? admin.avatarPath : '',
    // Participants confirmés + invités (comme « N participants » dans la fiche)
    participants: new Set([...(ev.members_uid || []), ...(ev.members_invited_uid || [])]).size,
  };
}

/** Membre, ou personne qu'on a le droit de faire entrer : l'admin et, si all_can_edit, tous les membres */
function canManage(ev, uid) {
  return ev.admin_uid === uid || (ev.all_can_edit === true && (ev.members_uid || []).includes(uid));
}

async function pushTo(uid, notification, data) {
  const [user] = await createLoader().getUsers([uid]);
  if (!user?.notificationToken || user.appSettings?.receiveNotification === false) return;
  try {
    await getMessaging().send({
      token: user.notificationToken,
      notification,
      data,
      apns: { payload: { aps: { sound: 'default', badge: 1 } } },
      android: { notification: { sound: 'default' } },
    });
  } catch (err) {
    logger.warn('pushTo: envoi impossible', { uid, err: String(err) });
  }
}

exports.getSharedEvent = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const found = await findEventByToken(request.data?.token);
  if (!found) throw new HttpsError('not-found', "Ce lien n'est plus valable");
  const { id, ev } = found;
  let state = 'none';
  if ((ev.members_uid || []).includes(uid)) state = 'member';
  else if ((ev.members_invited_uid || []).includes(uid)) state = 'invited';
  else if ((await db.doc(`agenda_events/${id}/join_requests/${uid}`).get()).exists) state = 'requested';
  const preview = await publicPreview(ev);
  return { ...preview, eventUid: state === 'none' || state === 'requested' ? null : id, state };
});

exports.requestJoinEvent = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const found = await findEventByToken(request.data?.token);
  if (!found) throw new HttpsError('not-found', "Ce lien n'est plus valable");
  const { id, ev } = found;
  if ((ev.members_uid || []).includes(uid) || (ev.members_invited_uid || []).includes(uid)) {
    return { state: 'member', eventUid: id };
  }
  const reqRef = db.doc(`agenda_events/${id}/join_requests/${uid}`);
  if ((await reqRef.get()).exists) return { state: 'requested' };

  const [me] = await createLoader().getUsers([uid]);
  // Sous-collection : l'enregistrement de l'événement (écriture complète) ne peut pas l'effacer
  await reqRef.set({
    uid,
    firstname: (me?.firstname || '').trim(),
    avatarPath: me?.avatarPath || '',
    created_ms: Date.now(),
  });
  const name = (me?.firstname || '').trim() || "Quelqu'un";
  await pushTo(
    ev.admin_uid,
    { title: `${name} demande à participer`, body: `« ${ev.title || 'Ton événement'} » · touche pour répondre` },
    { subject: 'JOIN_REQUEST', info: id }
  );
  return { state: 'requested' };
});

exports.answerJoinRequest = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const eventUid = String(request.data?.eventUid || '');
  const requester = String(request.data?.uid || '');
  const accept = request.data?.accept === true;
  if (!eventUid || !requester) throw new HttpsError('invalid-argument', 'Paramètres manquants');

  const ref = db.doc(`agenda_events/${eventUid}`);
  const snap = await ref.get();
  if (!snap.exists) throw new HttpsError('not-found', "L'événement n'existe plus");
  const ev = snap.data();
  if (!canManage(ev, uid)) throw new HttpsError('permission-denied', 'Réservé aux organisateurs');
  const reqRef = ref.collection('join_requests').doc(requester);
  if (!(await reqRef.get()).exists) return { done: true };

  await reqRef.delete();
  if (accept) {
    await ref.update({
      members_uid: FieldValue.arrayUnion(requester),
      members_invited_uid: FieldValue.arrayRemove(requester),
    });
  }

  if (accept) {
    await pushTo(
      requester,
      { title: 'Demande acceptée', body: `Tu participes à « ${ev.title || "l'événement"} »` },
      { subject: 'AGENDA_EVENT', info: eventUid }
    );
  }
  return { done: true };
});

function escapeHtml(s) {
  return String(s || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/** Page https://hello.dyspo.app/e/<code> (réécriture Firebase Hosting) */
exports.sharePage = onRequest({ cors: false, memory: '256MiB' }, async (req, res) => {
  const token = cleanToken(String(req.path || '').split('/').filter(Boolean).pop());
  const found = token ? await findEventByToken(token) : null;
  const p = found ? await publicPreview(found.ev) : null;
  const deepLink = token ? `dyspo://share/${token}` : 'dyspo://';
  const title = p ? p.title : 'Lien Dyspo';
  const desc = p
    ? [p.dateLabel, p.city, p.typeLabel].filter(Boolean).join(' · ') + ` — Organisé par ${p.adminFirstname}`
    : "Ce lien n'est plus valable.";
  // Sans photo d'événement : le fantôme Dyspo (public/img/evenement.jpg sur Firebase Hosting)
  const image = p?.avatar || DEFAULT_EVENT_IMAGE;
  const e = escapeHtml;
  res.set('Cache-Control', 'public, max-age=60');
  res.status(p ? 200 : 404).send(`<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${e(title)} · Dyspo</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dyspo">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(desc)}">
${image ? `<meta property="og:image" content="${e(image)}">` : ''}
<meta name="theme-color" content="#2d8aaa">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:#f0f7fa;min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px;color:#1a2e38}
.card{background:#fff;border-radius:24px;padding:24px;max-width:380px;width:100%;box-shadow:0 8px 32px rgba(45,138,170,.12)}
.cover{height:120px;border-radius:16px;background:#e6f1fb center/cover no-repeat;margin-bottom:16px}
.pill{display:inline-block;font-size:12px;font-weight:600;padding:3px 10px;border-radius:10px;background:#e6f1fb;color:#0c447c;margin-bottom:8px}
.pill.NOKIDS{background:#e1f5ee;color:#085041}.pill.FREE{background:#faeeda;color:#633806}
h1{font-size:1.3rem;margin-bottom:12px}
.row{font-size:.95rem;color:#5a7a87;margin:6px 0;display:flex;gap:8px;align-items:center}
.org{display:flex;align-items:center;gap:10px;margin:14px 0 4px;font-size:.95rem}
.org img{width:34px;height:34px;border-radius:50%;object-fit:cover;background:#e6f1fb}
.note{font-size:.85rem;color:#5a7a87;text-align:center;margin:18px 0 12px;line-height:1.5}
.btn{display:block;text-align:center;text-decoration:none;border-radius:22px;padding:13px;font-weight:600;margin-top:10px}
.primary{background:#2d8aaa;color:#fff}.secondary{border:1.5px solid #c9d3da;color:#1a2e38}
.open{display:flex;align-items:center;justify-content:center;gap:8px}
.dl{font-size:.95rem;font-weight:600;text-align:center;margin:18px 0 10px}
.stores{display:flex;gap:10px;justify-content:center}
.stores a{flex:1;max-width:160px}.stores img{width:100%;height:auto;display:block}
.small{font-size:.8rem;color:#8aa0aa;text-align:center;margin-top:10px}
</style></head><body><div class="card">
${p ? `
<div class="cover" style="background-image:url('${e(p.avatar || DEFAULT_EVENT_IMAGE)}')"></div>
${p.typeLabel ? `<span class="pill ${e(p.type)}">${e(p.typeLabel)}</span>` : ''}
<h1>${e(p.title)}</h1>
<div class="row">📅 ${e(p.dateLabel)}</div>
${p.city ? `<div class="row">📍 ${e(p.city)} <span style="color:#a3b3bc">· adresse après acceptation</span></div>` : ''}
<div class="org">${p.adminAvatar ? `<img src="${e(p.adminAvatar)}" alt="">` : ''}<span>Organisé par <b>${e(p.adminFirstname)}</b> · ${p.participants} participant${p.participants > 1 ? 's' : ''}</span></div>
<p class="note">Pour participer, rejoins ${e(p.adminFirstname)} sur Dyspo, l'app qui montre quand tes amis sont libres.</p>
<p class="dl">Télécharger dyspo! sur :</p>
<div class="stores">
<a href="${APP_STORE_URL}"><img src="/img/btn_ios.png" alt="Télécharger dyspo! sur l'App Store"></a>
<a href="${PLAY_STORE_URL}"><img src="/img/btn_android.png" alt="Télécharger dyspo! sur Google Play"></a>
</div>
<a class="btn secondary open" href="${e(deepLink)}"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V10a7 7 0 0 1 14 0v11l-2.33-2-2.34 2L12 19l-2.33 2-2.34-2L5 21z"/><circle cx="9.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"/><circle cx="14.5" cy="10.5" r="1.1" fill="currentColor" stroke="none"/></svg>Ouvrir dyspo!</a>
<p class="small">Après l'installation, retouche ce lien.</p>
` : `<h1>Ce lien n'est plus valable</h1><p class="note">L'organisateur a peut-être désactivé le partage de cet événement.</p>
<p class="dl">Télécharger dyspo! sur :</p>
<div class="stores">
<a href="${APP_STORE_URL}"><img src="/img/btn_ios.png" alt="Télécharger dyspo! sur l'App Store"></a>
<a href="${PLAY_STORE_URL}"><img src="/img/btn_android.png" alt="Télécharger dyspo! sur Google Play"></a>
</div>`}
</div>
</body></html>`);
});

// ── Parrainage ────────────────────────────────────────────────────────────────
//
// users/{uid}                 referral_code, referred_by, referral_validated,
//                             referral_signups (inscrits), referral_count (validés)
//                             — écrits par ces fonctions uniquement (règles Firestore)
// referral_codes/{CODE}       { uid }                         — serveur uniquement
// referral_pending/{sha256}   { code, referrer_uid, firstname, email, created_ms }
//                             — saisi sur la page d'invitation, relu à l'inscription
//
// Un filleul compte (referral_count) quand il est « actif » : il participe à un
// événement, ou il a au moins un ami accepté en plus de son parrain. Le calendrier
// étant pré-rempli à l'inscription, les dispos ne prouvent rien.

const crypto = require('crypto');

const INVITE_BASE_URL = 'https://hello.dyspo.app/i/';
const REFERRAL_TIERS = [
  { min: 1, key: 'BRONZE', label: 'Bronze' },
  { min: 3, key: 'SILVER', label: 'Argent' },
  { min: 10, key: 'GOLD', label: 'Or' },
];
const CLAIM_MAX_AGE_MS = 7 * DAY_MS;
const PENDING_MAX_AGE_MS = 30 * DAY_MS;

function cleanCode(code) {
  const c = String(code || '').trim().toUpperCase();
  return /^[A-Z0-9]{4,12}$/.test(c) ? c : '';
}

function emailKey(email) {
  return crypto.createHash('sha256').update(String(email || '').trim().toLowerCase()).digest('hex');
}

function validEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || '').trim());
}

/** Code lisible : prénom sans accents (6 lettres max) + 2 chiffres, ex. MARTIN47 */
function codeBase(firstname) {
  const letters = String(firstname || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase()
    .replace(/[^A-Z]/g, '')
    .slice(0, 6);
  return letters.length >= 2 ? letters : 'DYSPO';
}

async function ensureReferralCode(uid, user) {
  if (user?.referral_code) return user.referral_code;
  const base = codeBase(user?.firstname);
  for (let attempt = 0; attempt < 20; attempt++) {
    const digits = attempt < 10 ? 2 : 4;
    const n = crypto.randomInt(10 ** (digits - 1), 10 ** digits);
    const code = `${base}${n}`;
    const ref = db.doc(`referral_codes/${code}`);
    try {
      await db.runTransaction(async (tx) => {
        if ((await tx.get(ref)).exists) throw new Error('taken');
        tx.set(ref, { uid, created_ms: Date.now() });
        tx.set(db.doc(`users/${uid}`), { referral_code: code }, { merge: true });
      });
      return code;
    } catch (err) {
      if (String(err?.message) !== 'taken') throw err;
    }
  }
  throw new HttpsError('internal', 'Impossible de créer le code');
}

async function referrerOf(code) {
  const c = cleanCode(code);
  if (!c) return null;
  const snap = await db.doc(`referral_codes/${c}`).get();
  if (!snap.exists) return null;
  const uid = snap.data().uid;
  const [user] = await createLoader().getUsers([uid]);
  if (!user || user.status === 'DELETED' || user.status === 'BANNED') return null;
  return {
    uid,
    code: c,
    firstname: (user.firstname || '').trim() || 'Un ami',
    avatar: /^https:\/\//.test(user.avatarPath || '') ? user.avatarPath : '',
  };
}

function tierFor(count) {
  return [...REFERRAL_TIERS].reverse().find((t) => count >= t.min) || null;
}

/** Mon code, mon lien et mes filleuls (écran « Mes récompenses ») */
exports.getMyReferral = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const userSnap = await db.doc(`users/${uid}`).get();
  const user = userSnap.data() || {};
  const code = await ensureReferralCode(uid, user);

  const snap = await db.collection('users').where('referred_by', '==', uid).limit(100).get();
  const referrals = snap.docs
    .map((d) => d.data())
    .filter((u) => u.status !== 'DELETED')
    .map((u) => ({
      firstname: (u.firstname || '').trim() || 'Ami',
      avatar: /^https:\/\//.test(u.avatarPath || '') ? u.avatarPath : '',
      validated: u.referral_validated === true,
      since_ms: u.referral_claimed_ms || 0,
    }))
    .sort((a, b) => b.since_ms - a.since_ms);
  const count = referrals.filter((r) => r.validated).length;
  return {
    code,
    url: INVITE_BASE_URL + code,
    count,
    pending: referrals.length - count,
    referrals,
    tiers: REFERRAL_TIERS,
  };
});

/**
 * Infos d'un parrainage avant inscription (pas de connexion requise) :
 * par code (lien dyspo://invite/<code>) ou par email (saisi sur la page d'invitation).
 */
exports.lookupReferral = onCall(async (request) => {
  const email = String(request.data?.email || '').trim();
  let code = cleanCode(request.data?.code);
  let firstname = '';
  if (!code && validEmail(email)) {
    const pending = await db.doc(`referral_pending/${emailKey(email)}`).get();
    if (pending.exists && Date.now() - (pending.data().created_ms || 0) < PENDING_MAX_AGE_MS) {
      code = pending.data().code;
      firstname = pending.data().firstname || '';
    }
  }
  if (!code) return null;
  const referrer = await referrerOf(code);
  if (!referrer) return null;
  return { code, firstname, referrerFirstname: referrer.firstname, referrerAvatar: referrer.avatar };
});

/** Rattache un nouveau compte à son parrain (une seule fois, dans les 7 jours suivant l'inscription) */
exports.claimReferral = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const referrer = await referrerOf(request.data?.code);
  if (!referrer || referrer.uid === uid) return { claimed: false, reason: 'invalid' };

  const authUser = await getAuth().getUser(uid);
  const createdMs = Date.parse(authUser.metadata.creationTime || '') || 0;
  if (Date.now() - createdMs > CLAIM_MAX_AGE_MS) return { claimed: false, reason: 'too-late' };

  const meRef = db.doc(`users/${uid}`);
  const claimed = await db.runTransaction(async (tx) => {
    const me = await tx.get(meRef);
    if (!me.exists || me.data().referred_by) return false;
    tx.set(meRef, { referred_by: referrer.uid, referral_validated: false, referral_claimed_ms: Date.now() }, { merge: true });
    return true;
  });
  if (!claimed) return { claimed: false, reason: 'already' };

  const me = (await meRef.get()).data() || {};
  if (me.email) await db.doc(`referral_pending/${emailKey(me.email)}`).delete().catch(() => {});

  // Amis tout de suite : le filleul a déjà quelqu'un dans l'app
  if (request.data?.makeFriends !== false) {
    const [parrain] = await createLoader().getUsers([referrer.uid]);
    const now = Date.now();
    const batch = db.batch();
    batch.set(db.doc(`friends/${uid}/friend_list/${referrer.uid}`), {
      friend_uid: referrer.uid,
      friendFirstname: parrain?.firstname || '',
      friendLastname: parrain?.lastname || '',
      friend_status: 'FRIEND',
      requestDate: now,
      since: now,
    }, { merge: true });
    batch.set(db.doc(`friends/${referrer.uid}/friend_list/${uid}`), {
      friend_uid: uid,
      friendFirstname: me.firstname || '',
      friendLastname: me.lastname || '',
      friend_status: 'FRIEND',
      requestDate: now,
      since: now,
    }, { merge: true });
    await batch.commit();
  }

  const name = (me.firstname || '').trim() || 'Un ami';
  await pushTo(
    referrer.uid,
    { title: `${name} a rejoint Dyspo grâce à toi 🎉`, body: 'Son parrainage comptera dès sa première sortie organisée ou rejointe.' },
    { subject: 'REFERRAL', info: uid }
  );
  return { claimed: true, referrerFirstname: referrer.firstname };
});

/** Le filleul est-il actif ? Si oui, le parrainage compte (appelé par l'app au démarrage) */
exports.validateReferral = onCall(async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise');
  const meRef = db.doc(`users/${uid}`);
  const me = (await meRef.get()).data() || {};
  if (!me.referred_by || me.referral_validated === true) return { validated: me.referral_validated === true };

  const inEvent = !(await db.collection('agenda_events').where('members_uid', 'array-contains', uid).limit(1).get()).empty;
  let active = inEvent;
  if (!active) {
    const friends = await db.collection(`friends/${uid}/friend_list`).where('friend_status', '==', 'FRIEND').limit(5).get();
    active = friends.docs.some((d) => d.id !== me.referred_by);
  }
  if (!active) return { validated: false };

  const referrerRef = db.doc(`users/${me.referred_by}`);
  const newCount = await db.runTransaction(async (tx) => {
    const fresh = await tx.get(meRef);
    if (fresh.data()?.referral_validated === true) return null;
    const referrer = await tx.get(referrerRef);
    const count = (referrer.data()?.referral_count || 0) + 1;
    tx.set(meRef, { referral_validated: true, referral_validated_ms: Date.now() }, { merge: true });
    tx.set(referrerRef, { referral_count: count }, { merge: true });
    return count;
  });
  if (newCount === null) return { validated: true };

  const name = (me.firstname || '').trim() || 'Ton filleul';
  const reached = REFERRAL_TIERS.find((t) => t.min === newCount);
  const next = REFERRAL_TIERS.find((t) => t.min > newCount);
  const body = reached
    ? `Palier ${reached.label} débloqué ! Va voir tes récompenses.`
    : next
      ? `${newCount} amis parrainés · encore ${next.min - newCount} pour le palier ${next.label}`
      : `${newCount} amis parrainés, bravo !`;
  await pushTo(
    me.referred_by,
    { title: `Parrainage de ${name} validé ✅`, body },
    { subject: 'REFERRAL', info: uid }
  );
  return { validated: true };
});

function invitePageHtml({ referrer, code, error }) {
  const e = escapeHtml;
  const title = referrer ? `${referrer.firstname} t'invite sur Dyspo` : 'Invitation Dyspo';
  const desc = 'Vois quand tes amis sont libres et organisez vos sorties en 2 minutes.';
  const initial = referrer ? e(referrer.firstname.charAt(0).toUpperCase()) : '';
  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${e(title)}</title>
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dyspo">
<meta property="og:title" content="${e(title)}">
<meta property="og:description" content="${e(desc)}">
<meta property="og:image" content="${DEFAULT_EVENT_IMAGE}">
<meta name="theme-color" content="#2d8aaa">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link href="https://fonts.googleapis.com/css2?family=Lato:wght@400;700;900&display=swap" rel="stylesheet">
<style>
*{box-sizing:border-box;margin:0;padding:0}
:root{--brand:#46a2c2;--brand-dark:#2d8aaa;--brand-light:#e8f4f8;--text:#1a1d23;--text2:#5a6476;--text3:#9aa3b2;--surface:#f5f7fa;--line:#e4e8ef;--green:#4ecf7a;--green-light:#edfaf3}
body{font-family:Lato,-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:var(--surface);min-height:100dvh;display:flex;align-items:center;justify-content:center;padding:24px 16px;color:var(--text)}
.card{background:#fff;border-radius:24px;padding:28px 22px 24px;max-width:400px;width:100%;box-shadow:0 8px 32px rgba(26,29,35,.10)}
.logo{display:block;height:44px;margin:0 auto 22px}
.avatar{width:76px;height:76px;border-radius:50%;margin:0 auto 14px;background:var(--brand-light) center/cover no-repeat;color:var(--brand-dark);display:flex;align-items:center;justify-content:center;font-size:30px;font-weight:900;border:3px solid #fff;box-shadow:0 0 0 3px var(--brand)}
h1{font-size:1.35rem;font-weight:900;text-align:center;letter-spacing:-.2px}
.sub{font-size:.95rem;color:var(--text2);text-align:center;line-height:1.5;margin:8px 0 22px}
.friend{display:flex;align-items:center;gap:10px;padding:12px 14px;border-radius:14px;background:var(--green-light);color:#1f7a45;font-size:.92rem;font-weight:700;margin-bottom:16px;cursor:pointer;user-select:none}
.friend input{width:20px;height:20px;accent-color:var(--green);flex-shrink:0}
label.f{display:block;font-size:.8rem;font-weight:700;color:var(--text2);margin:0 0 6px 4px}
.inp{width:100%;height:50px;border:1.5px solid var(--line);border-radius:14px;padding:0 16px;font:inherit;font-size:1rem;color:var(--text);background:#fff;outline:none;margin-bottom:14px;transition:border-color .15s}
.inp:focus{border-color:var(--brand)}
.inp.bad{border-color:#f95812}
.err{color:#f95812;font-size:.85rem;font-weight:700;margin:-6px 0 12px 4px;min-height:1em}
.btn{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;height:52px;border:none;border-radius:26px;background:var(--brand-dark);color:#fff;font:inherit;font-size:1.05rem;font-weight:900;cursor:pointer;text-decoration:none;transition:transform .1s,opacity .15s}
.btn:active{transform:scale(.98)}
.btn[disabled]{opacity:.6}
.btn.ghost{background:#fff;color:var(--text);border:1.5px solid var(--line);font-weight:700;height:48px;margin-top:12px}
.legal{font-size:.75rem;color:var(--text3);text-align:center;margin-top:14px;line-height:1.5}
.legal a{color:var(--text2)}
.done{display:none;text-align:center}
.done .ok{width:56px;height:56px;border-radius:50%;background:var(--green-light);color:var(--green);display:flex;align-items:center;justify-content:center;margin:0 auto 12px;font-size:28px}
.steps{text-align:left;background:var(--surface);border-radius:14px;padding:14px 16px;margin:16px 0 4px;font-size:.9rem;color:var(--text2);line-height:1.6}
.steps b{color:var(--text)}
.stores{display:flex;gap:10px;justify-content:center;margin-top:16px}
.stores a{flex:1;max-width:160px}.stores img{width:100%;height:auto;display:block}
</style></head><body><div class="card">
<img class="logo" src="/img/logo_dyspo.png" alt="dyspo!">
${referrer ? `
<div id="form">
  <div class="avatar" ${referrer.avatar ? `style="background-image:url('${e(referrer.avatar)}')"` : ''}>${referrer.avatar ? '' : initial}</div>
  <h1>${e(referrer.firstname)} t'invite sur Dyspo</h1>
  <p class="sub">${e(desc)}</p>
  <label class="friend"><input type="checkbox" id="mk" checked> Devenir ami avec ${e(referrer.firstname)} automatiquement</label>
  <label class="f" for="fn">Prénom</label>
  <input class="inp" id="fn" autocomplete="given-name" autocapitalize="words" maxlength="20" placeholder="Ton prénom">
  <label class="f" for="em">Email</label>
  <input class="inp" id="em" type="email" autocomplete="email" inputmode="email" maxlength="80" placeholder="ton.email@exemple.fr">
  <p class="err" id="err"></p>
  <button class="btn" id="go">Créer mon compte</button>
  <p class="legal">Tu finiras l'inscription dans l'app Dyspo.<br>Ton email sert uniquement à créer ton compte.</p>
</div>
<div class="done" id="done">
  <div class="ok">✓</div>
  <h1>Plus qu'une étape !</h1>
  <p class="sub" style="margin-bottom:0">Installe Dyspo pour finir ton inscription.</p>
  <div class="steps">1. <b>Installe dyspo!</b> avec le bouton ci-dessous<br>2. Ouvre l'app et touche <b>Inscription</b><br>3. Saisis ton email : ton prénom et ton parrain <b>${e(referrer.firstname)}</b> se remplissent tout seuls</div>
  <div class="stores">
    <a id="ios" href="${APP_STORE_URL}"><img src="/img/btn_ios.png" alt="Télécharger dyspo! sur l'App Store"></a>
    <a id="android" href="${PLAY_STORE_URL}"><img src="/img/btn_android.png" alt="Télécharger dyspo! sur Google Play"></a>
  </div>
  <a class="btn ghost" id="open" href="#">J'ai déjà l'app : ouvrir dyspo!</a>
</div>
<script>
(function(){
  var code=${JSON.stringify(code)};
  var fn=document.getElementById('fn'),em=document.getElementById('em'),err=document.getElementById('err'),go=document.getElementById('go'),mk=document.getElementById('mk');
  try{var saved=JSON.parse(localStorage.getItem('dyspo_invite_'+code)||'null');if(saved){fn.value=saved.fn||'';em.value=saved.em||'';}}catch(x){}
  function deepLink(){return 'dyspo://invite/'+encodeURIComponent(code)+'?fn='+encodeURIComponent(fn.value.trim())+'&em='+encodeURIComponent(em.value.trim())+'&mk='+(mk.checked?1:0);}
  function clear(){err.textContent='';fn.classList.remove('bad');em.classList.remove('bad');}
  fn.oninput=clear;em.oninput=clear;
  var ua=navigator.userAgent||'';
  if(/iPhone|iPad|iPod/i.test(ua))document.getElementById('android').style.display='none';
  else if(/Android/i.test(ua))document.getElementById('ios').style.display='none';
  go.onclick=function(){
    clear();
    var f=fn.value.trim(),m=em.value.trim();
    if(f.length<2){err.textContent='Indique ton prénom';fn.classList.add('bad');fn.focus();return;}
    if(!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(m)){err.textContent='Cet email ne semble pas valide';em.classList.add('bad');em.focus();return;}
    go.disabled=true;go.textContent='Un instant…';
    fetch(location.pathname,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({firstname:f,email:m})})
      .then(function(r){if(!r.ok)throw 0;return r.json();})
      .then(function(){
        try{localStorage.setItem('dyspo_invite_'+code,JSON.stringify({fn:f,em:m}));}catch(x){}
        document.getElementById('form').style.display='none';
        document.getElementById('done').style.display='block';
        document.getElementById('open').href=deepLink();
        // App déjà installée : elle s'ouvre directement sur l'inscription pré-remplie
        location.href=deepLink();
      })
      .catch(function(){go.disabled=false;go.textContent='Créer mon compte';err.textContent='Oups, réessaie dans un instant';});
  };
})();
</script>
` : `
<h1>${e(error || "Ce lien d'invitation n'est plus valable")}</h1>
<p class="sub">Tu peux quand même télécharger Dyspo et demander ton ami en ami depuis l'app.</p>
<div class="stores">
<a href="${APP_STORE_URL}"><img src="/img/btn_ios.png" alt="Télécharger dyspo! sur l'App Store"></a>
<a href="${PLAY_STORE_URL}"><img src="/img/btn_android.png" alt="Télécharger dyspo! sur Google Play"></a>
</div>`}
</div></body></html>`;
}

/** Page https://hello.dyspo.app/i/<CODE> : invitation d'un parrain (GET) et enregistrement prénom + email (POST) */
exports.invitePage = onRequest({ cors: false, memory: '256MiB' }, async (req, res) => {
  const code = cleanCode(String(req.path || '').split('/').filter(Boolean).pop());
  const referrer = code ? await referrerOf(code) : null;

  if (req.method === 'POST') {
    const firstname = String(req.body?.firstname || '').trim().slice(0, 20);
    const email = String(req.body?.email || '').trim().toLowerCase().slice(0, 80);
    if (!referrer || firstname.length < 2 || !validEmail(email)) {
      res.status(400).json({ ok: false });
      return;
    }
    await db.doc(`referral_pending/${emailKey(email)}`).set({
      code: referrer.code,
      referrer_uid: referrer.uid,
      firstname,
      email,
      created_ms: Date.now(),
    });
    res.json({ ok: true });
    return;
  }

  res.set('Cache-Control', 'public, max-age=60');
  res.status(referrer ? 200 : 404).send(invitePageHtml({ referrer, code }));
});

// ── Suppression de compte ──────────────────────────────────────────────────
//
// deleteMyAccount — appelée depuis Paramètres > Supprimer mon compte.
// Efface toutes les données de l'utilisateur connecté, puis son compte de connexion
// (en dernier : si une étape échoue, l'app affiche une erreur et l'utilisateur peut
// réessayer, son compte existant toujours).
// Les messages qu'il a envoyés dans les discussions partagées sont conservés ;
// l'app les signe « Ancien membre ».

/** Requête collection group tolérante : sans index, on journalise et on continue */
async function safeGroupQuery(label, query) {
  try {
    return (await query.get()).docs;
  } catch (e) {
    logger.warn(`deleteMyAccount: requête ${label} impossible`, { error: e.message });
    return [];
  }
}

exports.deleteMyAccount = onCall({ timeoutSeconds: 300, memory: '512MiB' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Connexion requise.');
  logger.info('deleteMyAccount: début', { uid });

  const userRef = db.doc(`users/${uid}`);
  const userSnap = await userRef.get();
  const me = userSnap.exists ? userSnap.data() : {};

  const writer = db.bulkWriter();
  writer.onWriteError((err) => {
    if (err.failedAttempts < 3) return true;
    logger.error('deleteMyAccount: écriture impossible', { path: err.documentRef.path, error: err.message });
    return false;
  });

  // 1. Événements : supprimés s'il en est le seul membre, sinon il en est retiré
  //    (et l'organisation passe au premier participant restant).
  const [asMember, asInvited] = await Promise.all([
    db.collection('agenda_events').where('members_uid', 'array-contains', uid).get(),
    db.collection('agenda_events').where('members_invited_uid', 'array-contains', uid).get(),
  ]);
  const events = new Map();
  [...asMember.docs, ...asInvited.docs].forEach((d) => events.set(d.id, d));
  let eventsDeleted = 0;
  let eventsLeft = 0;
  for (const snap of events.values()) {
    const ev = snap.data();
    const others = (ev.members_uid || []).filter((u) => u !== uid);
    if (others.length === 0) {
      await db.recursiveDelete(snap.ref, writer); // messages et demandes compris
      eventsDeleted++;
      continue;
    }
    const update = {
      members_uid: FieldValue.arrayRemove(uid),
      members_invited_uid: FieldValue.arrayRemove(uid),
      [`user_${uid}`]: FieldValue.delete(), // son compteur de messages non lus
    };
    if (ev.admin_uid === uid) update.admin_uid = others[0];
    writer.update(snap.ref, update);
    eventsLeft++;
  }

  // 2. Ses demandes de participation à des événements dont il n'est pas membre
  const joinRequests = await safeGroupQuery(
    'join_requests',
    db.collectionGroup('join_requests').where('uid', '==', uid)
  );
  joinRequests.forEach((d) => writer.delete(d.ref));

  // 3. Amitiés : on efface aussi sa fiche dans la liste de chacun de ses amis,
  //    pour qu'il disparaisse de leurs listes.
  const myFriends = await db.collection(`friends/${uid}/friend_list`).get();
  myFriends.docs.forEach((d) => writer.delete(db.doc(`friends/${d.id}/friend_list/${uid}`)));

  // 4. Groupes d'amis des autres qui le contiennent
  const groups = await safeGroupQuery(
    'friend_group_list',
    db.collectionGroup('friend_group_list').where('members_uid', 'array-contains', uid)
  );
  groups
    .filter((d) => !d.ref.path.startsWith(`friend_groups/${uid}/`))
    .forEach((d) => writer.update(d.ref, { members_uid: FieldValue.arrayRemove(uid) }));

  // 5. Ses propres données
  for (const path of [`friends/${uid}`, `friend_groups/${uid}`, `agenda_dyspos/${uid}`, `chatrooms/${uid}`]) {
    await db.recursiveDelete(db.doc(path), writer);
  }

  // Mesure d'utilisation
  const usage = await db.collection('usage_days').where('uid', '==', uid).get();
  usage.docs.forEach((d) => writer.delete(d.ref));

  // 6. Parrainage
  if (me.referral_code) writer.delete(db.doc(`referral_codes/${me.referral_code}`));
  if (me.email) writer.delete(db.doc(`referral_pending/${emailKey(me.email)}`));

  // 7. Fiche utilisateur
  await db.recursiveDelete(userRef, writer);
  await writer.close();

  // 8. Photo de profil
  try {
    await getStorage().bucket().file(`avatarsStorage/avatar_${uid}.jpg`).delete({ ignoreNotFound: true });
  } catch (e) {
    logger.warn('deleteMyAccount: photo non supprimée', { uid, error: e.message });
  }

  // 9. Compte de connexion, en dernier
  try {
    await getAuth().deleteUser(uid);
  } catch (e) {
    if (e.code !== 'auth/user-not-found') {
      logger.error('deleteMyAccount: compte de connexion non supprimé', { uid, error: e.message });
      throw new HttpsError('internal', 'La suppression du compte a échoué.');
    }
  }

  logger.info('deleteMyAccount: terminé', {
    uid,
    eventsDeleted,
    eventsLeft,
    friends: myFriends.size,
    joinRequests: joinRequests.length,
    groups: groups.length,
  });
  return { ok: true };
});

// Exportés pour les tests locaux (node -e)
exports._internal = { upcomingWeekend, parisMidnightMs, buildMessage, joinNames, cityOf, dateLabel, cleanToken };
