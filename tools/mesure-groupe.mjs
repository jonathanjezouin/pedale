// Banc de groupe sans affichage (UF 5.1) : des groupes de 4, 8 et 20 coureurs partis en paquet, sur le plat, sans vent, avec 20 km/h de vent d’est et (UF 5.12) 20 km/h de vent du nord, de côté.
// Les mesures sont lues depuis les positions (`packages/sim/test/aide/groupe.ts`), comme le banc de l'archive.
// Hors de `npm test` (une à deux minutes) : `npm test` en court une version réduite (`test/groupe.test.ts`).
//   node tools/mesure-groupe.mjs [--graines 20] [--rapide] [--duree 1500] [--tailles 4,8,20] [--identiques] [--sans abri|groupe|plan] [--json fichier.json]
// Chaque course : 60 km de plaine, graines 1 et suivantes, formes tirées de la graine (±10 %) sauf `--identiques` ; mesures à partir de 60 s.
import { writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
const arg = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : undefined);
const nbGraines = arg('--graines') ? Number(arg('--graines')) : args.includes('--rapide') ? 5 : 20;
const duree_s = arg('--duree') ? Number(arg('--duree')) : 1500;
const tailles = (arg('--tailles') ?? '4,8,20').split(',').map(Number);
const identiques = args.includes('--identiques');
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas, formesTirees } = await import(`${racine}packages/sim/src/moteur/index.ts`);
const { creerMesureGroupe } = await import(`${racine}packages/sim/test/aide/groupe.ts`);
// retrait d'une cause (UF 5.3) : --sans abri|groupe|plan met le poids de cette envie à 0
const sans = arg('--sans');
if (sans) {
  const { ENVIES } = await import(`${racine}packages/sim/src/esprit/parametres.ts`);
  if (!(sans in ENVIES.poids)) throw new Error(`--sans ${sans} : envie inconnue (${Object.keys(ENVIES.poids).join(', ')})`);
  ENVIES.poids[sans] = 0;
}

const VENTS = [
  { nom: 'sans vent', vent: undefined },
  { nom: 'vent d’est 20 km/h', vent: { vitesse_m_s: 20 / 3.6, provenance_rad: 0 } },
  { nom: 'vent du nord 20 km/h (de côté)', vent: { vitesse_m_s: 20 / 3.6, provenance_rad: Math.PI / 2 } },
];

function courir(graine, n, vent) {
  const formes = identiques ? [] : formesTirees(graine, n);
  let partie = creerPartie(graine, { type: 'plaine', longueur_m: 60_000, ...(vent && { vent }) }, {}, { paquet_n: n, formes });
  const mesure = creerMesureGroupe(60);
  const t0 = performance.now();
  let k = 0;
  while (partie.monde.instant_s < duree_s) {
    partie = pas(partie, DEPENDANCES).partie; k++;
    mesure.ajouter(partie.monde.instant_s, partie.monde.coureurs.map((c) => ({
      id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s, contacts_n: c.contacts_n, puissance_w: c.puissanceDelivree_w, seuil_w: c.seuil_w,
    })));
  }
  const b = mesure.bilan();
  // le temps en tête croît-il avec la forme ? (UF 5.4) corrélation de rang, formes tirées seulement
  const ids = partie.monde.coureurs.map((c) => c.id);
  const correlationForme = formes.length === n ? spearman(formes, ids.map((id) => b.tempsEnTete_ratio[id] ?? 0)) : NaN;
  return { ...b, correlationForme, msParPas: (performance.now() - t0) / k };
}

function rangs(xs) { const o = xs.map((x, i) => [x, i]).sort((a, b) => a[0] - b[0]), r = new Array(xs.length); let i = 0; while (i < o.length) { let j = i; while (j + 1 < o.length && o[j + 1][0] === o[i][0]) j++; for (let k = i; k <= j; k++) r[o[k][1]] = (i + j) / 2; i = j + 1; } return r; }
function spearman(a, b) {
  const ra = rangs(a), rb = rangs(b), n = a.length, ma = (n - 1) / 2;
  let num = 0, da = 0, db = 0;
  for (let i = 0; i < n; i++) { num += (ra[i] - ma) * (rb[i] - ma); da += (ra[i] - ma) ** 2; db += (rb[i] - ma) ** 2; }
  return da > 0 && db > 0 ? num / Math.sqrt(da * db) : NaN;
}
const moy = (xs) => xs.reduce((a, b) => a + b, 0) / xs.length;
const med = (xs) => { const t = xs.filter(Number.isFinite).sort((a, b) => a - b); return t.length ? t[Math.floor((t.length - 1) / 2)] : NaN; };
const f = (x, d = 0) => (Number.isFinite(x) ? x.toFixed(d) : '–');
const pc = (x) => (Number.isFinite(x) ? `${(100 * x).toFixed(0)} %` : '–');

const resultats = [];
const lignes = [
  ['Vitesse moyenne (km/h)', (r) => f(moy(r.map((x) => x.vitesseMoyenne_kmh)), 1)],
  ['Changements de tête par course', (r) => f(moy(r.map((x) => x.changementsDeTete_n)), 1)],
  ['Durée médiane d’un tour (10e-90e centile)', (r) => `${f(med(r.map((x) => x.toursMedian_s)))} s (${f(med(r.map((x) => x.toursP10_s)))}-${f(med(r.map((x) => x.toursP90_s)))})`],
  ['Tours de moins de 10 s', (r) => pc(moy(r.map((x) => x.toursCourts_ratio).filter(Number.isFinite)))],
  ['Meneurs distincts par course', (r) => f(moy(r.map((x) => x.meneursDistincts_n)), 1)],
  ['Temps en tête : le plus / le moins présent', (r) => `${pc(moy(r.map((x) => x.tempsEnTeteMax_ratio)))} / ${pc(moy(r.map((x) => x.tempsEnTeteMin_ratio)))}`],
  ['Temps en tête selon la forme (corrélation de rang, −1 à 1)', (r) => f(moy(r.map((x) => x.correlationForme).filter(Number.isFinite)), 2)],
  ['Creux de vitesse à la relève, tête / queue (km/h ; queue au 90e centile)', (r) => `${f(med(r.map((x) => x.creuxTete_kmh)), 1)} / ${f(med(r.map((x) => x.creuxQueue_kmh)), 1)} (${f(med(r.map((x) => x.creuxQueueP90_kmh)), 1)})`],
  ['Travail : le plus / le moins chargé', (r) => f(moy(r.map((x) => x.travailMaxSurMin_ratio)), 2)],
  ['Pertes de roue par course', (r) => f(moy(r.map((x) => x.pertesDeRoue_n)), 1)],
  ['Décrochages du groupe par course (dès 20 s)', (r) => f(moy(r.map((x) => x.decrochages_n)), 1)],
  ['Part du temps en position décalée (roues qui se chevauchent, 0,25 à 1 m de côté)', (r) => pc(moy(r.map((x) => x.decale_ratio)))],
  ['Chevauchements par course (pas × paires)', (r) => `${f(moy(r.map((x) => x.chevauchements_n)), 1)} (${f(moy(r.map((x) => x.pasChevauches_n)))})`],
  ['Frôlements par course', (r) => f(moy(r.map((x) => x.frolements_n)), 1)],
  ['Efforts au-dessus du seuil : par coureur et par heure, durée médiane (90e centile)', (r) => `${f(moy(r.map((x) => x.effortsParHeure_n)), 1)}, ${f(med(r.map((x) => x.effortMedian_s)))} s (${f(med(r.map((x) => x.effortP90_s)))} s)`],
  ['Retenues de la physique par course', (r) => f(moy(r.map((x) => x.contacts_n)), 1)],
  ['Abri moyen hors tête', (r) => pc(moy(r.map((x) => x.abriHorsTete_ratio)))],
  ['Temps à moins de 10 % d’abri (hors tête)', (r) => pc(moy(r.map((x) => x.abriFaible_ratio)))],
  ['Longueur du groupe principal (m)', (r) => f(moy(r.map((x) => x.longueurGroupe_m)), 1)],
  ['Largeur du groupe principal (m, d’axe à axe)', (r) => f(moy(r.map((x) => x.largeurGroupe_m)), 1)],
  ['Coureurs par rang dans le groupe principal (une file : 1)', (r) => f(moy(r.map((x) => x.coureursParRang_n)), 2)],
  ['Longueur du groupe principal par coureur (m ; une file serrée : ≈ 2,2)', (r) => f(moy(r.map((x) => x.longueurParCoureur_m)), 2)],
  ['Décalage au coureur juste devant (m ; + : à sa gauche ; une file : 0)', (r) => f(moy(r.map((x) => x.decalageDerriere_m)), 2)],
  ['Coureurs côte à côte (hors tête)', (r) => pc(moy(r.map((x) => x.coteACote_ratio)))],
  ['Groupes à la fin / coureurs dans le principal', (r) => `${f(moy(r.map((x) => x.groupesFin_n)), 1)} / ${f(moy(r.map((x) => x.principalFin_n)), 1)}`],
  ['Écart du premier au dernier à la fin (m)', (r) => f(med(r.map((x) => x.ecartFin_m)))],
  ['Coût d’un pas (ms)', (r) => f(moy(r.map((x) => x.msParPas)), 2)],
];

const colonnes = [];
for (const n of tailles) for (const v of VENTS) {
  const r = [];
  for (let g = 1; g <= nbGraines; g++) r.push(courir(g, n, v.vent));
  colonnes.push({ titre: `${n}, ${v.nom}`, r });
  resultats.push({ n, vent: v.nom, courses: r });
  process.stderr.write(`${n} coureurs, ${v.nom} : fait\n`);
}

console.log(`Banc de groupe${sans ? ` (sans l’envie « ${sans} »)` : ''} : ${nbGraines} courses de ${duree_s} s par colonne, plaine, ${identiques ? 'formes identiques' : 'formes tirées (±10 %)'}\n`);
console.log(`| Mesure | ${colonnes.map((c) => c.titre).join(' | ')} |`);
console.log(`|---|${colonnes.map(() => '---').join('|')}|`);
for (const [nom, fn] of lignes) console.log(`| ${nom} | ${colonnes.map((c) => fn(c.r)).join(' | ')} |`);
if (arg('--json')) writeFileSync(arg('--json'), JSON.stringify(resultats, null, 1));
