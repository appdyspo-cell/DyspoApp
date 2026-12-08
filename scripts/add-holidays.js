/**
 * add-holidays.js — ajoute les vacances scolaires officielles (zones A, B, C) dans Firestore.
 * Source : data.education.gouv.fr (calendrier scolaire du ministère).
 *
 * USAGE :
 *   node scripts/add-holidays.js 2026-2027                 → affiche les dates, n'écrit rien
 *   node scripts/add-holidays.js 2026-2027 --write stg     → écrit dans dyspo-test
 *   node scripts/add-holidays.js 2026-2027 --write prod    → écrit dans dyspo-2bb43
 *
 * L'écriture demande service-account-stg.json ou service-account-prod.json à la racine
 * (Console Firebase > Paramètres > Comptes de service ; ne jamais commiter ces fichiers).
 * Relancer le script ne crée pas de doublon : les identifiants sont fixes.
 */
const path = require('path');
const { formatInTimeZone, zonedTimeToUtc } = require('date-fns-tz');
const fr = require('date-fns/locale/fr');

const TZ = 'Europe/Paris';
const year = process.argv[2];
const writeIdx = process.argv.indexOf('--write');
const target = writeIdx > -1 ? process.argv[writeIdx + 1] : null;

if (!/^\d{4}-\d{4}$/.test(year || '') || (writeIdx > -1 && !['stg', 'prod'].includes(target))) {
  console.error('Usage : node scripts/add-holidays.js 2026-2027 [--write stg|prod]');
  process.exit(1);
}

const day = (date) => formatInTimeZone(date, TZ, 'yyyy-MM-dd');
const label = (date) => formatInTimeZone(date, TZ, 'iii dd MMM yyyy', { locale: fr.fr || fr.default || fr });

async function fetchHolidays() {
  const params = new URLSearchParams({
    select: 'description,start_date,end_date,zones,population',
    where: `annee_scolaire="${year}" and zones in ("Zone A","Zone B","Zone C") and population != "Enseignants"`,
    group_by: 'description,start_date,end_date,zones,population',
    limit: '100',
  });
  const res = await fetch(
    `https://data.education.gouv.fr/api/explore/v2.1/catalog/datasets/fr-en-calendrier-scolaire/records?${params}`
  );
  if (!res.ok) throw new Error(`API du ministère : HTTP ${res.status}`);

  return (await res.json()).results
    .map((r) => {
      const start = new Date(r.start_date);
      // end_date = jour de la reprise des cours → dernier jour de vacances = la veille
      const lastDay = new Date(Math.max(start.getTime(), new Date(r.end_date).getTime() - 12 * 3600 * 1000));
      const startTs = zonedTimeToUtc(`${day(start)}T00:00:00`, TZ);
      const endTs = zonedTimeToUtc(`${day(lastDay)}T23:59:59.999`, TZ);
      const zone = r.zones.replace('Zone ', 'zone_');
      return {
        name: r.description,
        data: {
          uid: `hoev_${day(start)}_${zone}`,
          geo_zone: zone,
          start_date_ISO: `${day(start)}T00:00:00`,
          start_date_formatted: label(startTs),
          start_date_ts: startTs.getTime(),
          end_date_ISO: `${day(lastDay)}T23:59:59`,
          end_date_formatted: label(endTs),
          end_date_ts: endTs.getTime(),
        },
      };
    })
    .sort((a, b) => a.data.start_date_ts - b.data.start_date_ts || a.data.geo_zone.localeCompare(b.data.geo_zone));
}

(async () => {
  const holidays = await fetchHolidays();
  if (!holidays.length) throw new Error(`Aucune date publiée pour ${year}`);
  holidays.forEach(({ name, data }) =>
    console.log(`${data.geo_zone}  ${data.start_date_formatted} → ${data.end_date_formatted}  ${name}`)
  );
  if (!target) return console.log(`\n${holidays.length} périodes. Rien n'a été écrit (ajouter --write stg ou --write prod).`);

  const admin = require('firebase-admin');
  const key = require(path.join(__dirname, '..', `service-account-${target}.json`));
  const expected = { stg: 'dyspo-test', prod: 'dyspo-2bb43' }[target];
  if (key.project_id !== expected) throw new Error(`La clé est celle de ${key.project_id}, pas de ${expected}`);
  admin.initializeApp({ credential: admin.credential.cert(key) });
  const db = admin.firestore();
  const batch = db.batch();
  holidays.forEach(({ data }) => batch.set(db.collection('holidays').doc(data.uid), data));
  await batch.commit();
  console.log(`\n${holidays.length} périodes écrites dans ${expected}.`);
})().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
