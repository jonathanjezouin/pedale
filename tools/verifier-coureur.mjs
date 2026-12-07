// Contrôle du coureur autonome sur 1 000 routes (UF 3b.3) : il choisit sa puissance et trace sa ligne lui-même, sur ce qu'il voit.
// Hors de `npm test` (plusieurs minutes) : `npm test` en contrôle 24 routes avec les mêmes mesures (`test/conduite.test.ts`).
//   node tools/verifier-coureur.mjs [--routes 1000] [--rapide] [--ecrire temps.json] [--reference temps.json] [--racine chemin]
// Chaque route fait 20 km ; types d'étape en alternance ; graines 5000 et suivantes (les routes de `verifier-virages.mjs`). On mesure :
//   – sorties de chaussée, rabotage de la vitesse par la physique (part des pas, plus fort rabotage), accélération latérale réelle,
//     accélération du décalage, marge au bord, intérieur au sommet des virages serrés ;
//   – le temps de chaque route ; `--ecrire` les enregistre, `--reference` compare le temps total à un enregistrement (au plus 0,5 % de plus) ;
//   – le coût du calcul de la ligne par pas (route en tête + ligne tracée + ses lectures), rejoué sur un pas sur dix.
// `--racine` court une autre copie du dépôt (pour enregistrer une référence avec une version précédente ; seules les mesures de course y valent).
// Code de sortie 1 si un critère n'est pas tenu.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const args = process.argv.slice(2);
const arg = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : undefined);
const nbRoutes = arg('--routes') ? Number(arg('--routes')) : args.includes('--rapide') ? 60 : 1000;
const racine = resolve(arg('--racine') ?? new URL('..', import.meta.url).pathname);
const sim = `${racine}/packages/sim`;
const { TYPES_ETAPE, creerPartie, DEPENDANCES, pas } = await import(`${sim}/src/moteur/index.ts`);
const { VIRAGE } = await import(`${sim}/src/monde/index.ts`);
const { virages } = await import(`${sim}/test/aide/virages.ts`);
let ligneDuCoureur = null;
try {
  const { retenirRoute } = await import(`${sim}/src/esprit/interpreter/route.ts`);
  const { tracerLigne } = await import(`${sim}/src/esprit/vouloir/ligne.ts`);
  const { LIGNE } = await import(`${sim}/src/esprit/parametres.ts`);
  ligneDuCoureur = { retenirRoute, tracerLigne, LIGNE };
} catch { /* version sans ligne tracée par le coureur */ }

const L = 20_000, dt = 0.25;
let pasTotal = 0, horsChaussee = 0, rabotes = 0, rabotMax = 0, accMax = 0, accDecalageMax = 0, margeMin = Infinity;
let viragesSerres = 0, interieurApex = 0, tempsTotal = 0, coutLigne_ms = 0, pasRejoues = 0;
const temps = [];
const t0 = performance.now();

for (let i = 0; i < nbRoutes; i++) {
  const type = TYPES_ETAPE[i % TYPES_ETAPE.length];
  let partie = creerPartie(5000 + i, { type, longueur_m: L });
  const e = partie.monde.etape;
  const traj = [];
  let p0 = null, p1 = null, dPrec = 0, vyPrec = 0, n = 0;
  while (partie.monde.coureurs[0].position.s_m < L - 5 && partie.monde.instant_s < 20_000) {
    const r = pas(partie, DEPENDANCES);
    partie = r.partie; n++;
    const c = partie.monde.coureurs[0];
    traj.push({ s: c.position.s_m, d: c.position.d_m });
    const demi = e.demiChaussee(Math.min(c.position.s_m, L));
    if (Math.abs(c.position.d_m) > demi + 1e-9) horsChaussee++;
    margeMin = Math.min(margeMin, demi - Math.abs(c.position.d_m));
    if (c.ralentiParSecurite_m_s > 1e-9) { rabotes++; rabotMax = Math.max(rabotMax, c.ralentiParSecurite_m_s); }
    const w = e.versMonde(c.position.s_m, c.position.d_m);
    const p = { x: w.x_m, y: w.y_m, v: c.vitesse_m_s };
    if (p0 && p1) {
      const ab = Math.hypot(p1.x - p0.x, p1.y - p0.y), bc = Math.hypot(p.x - p1.x, p.y - p1.y), ac = Math.hypot(p.x - p0.x, p.y - p0.y);
      if (ab > 0.2 && bc > 0.2) accMax = Math.max(accMax, p1.v * p1.v * Math.abs((2 * ((p1.x - p0.x) * (p.y - p0.y) - (p1.y - p0.y) * (p.x - p0.x))) / (ab * bc * ac)));
    }
    p0 = p1; p1 = p;
    const vy = (c.position.d_m - dPrec) / dt;
    accDecalageMax = Math.max(accDecalageMax, Math.abs(vy - vyPrec) / dt);
    vyPrec = vy; dPrec = c.position.d_m;
    // Coût de la ligne, rejoué sur un pas sur dix : ce que fait Interpréter (route en tête) et Vouloir (ligne tracée, lue où il en a besoin).
    if (ligneDuCoureur && n % 10 === 0) {
      const t = r.traces[0];
      const percu = t.percevoir.produit, croyances = t.interpreter.produit;
      const ligne = t.vouloir.produit.manoeuvre.raisons.some((x) => x.code === 'ligne_course') ? 'course' : 'mediane';
      const avant = { ...croyances.routeConnue };
      const debut = performance.now();
      for (let k = 0; k < 20; k++) {
        ligneDuCoureur.retenirRoute(avant, percu);
        const f = ligneDuCoureur.tracerLigne(croyances.routeConnue, ligne);
        const s = croyances.resteAParcourir.position_m;
        f(s + Math.max(ligneDuCoureur.LIGNE.anticipationLateraleMini_m, ligneDuCoureur.LIGNE.anticipationLaterale_s * c.vitesse_m_s));
        for (const q of croyances.routeDevant) f(s + q.devant_m);
      }
      coutLigne_ms += (performance.now() - debut) / 20; pasRejoues++;
    }
  }
  pasTotal += n;
  tempsTotal += partie.monde.instant_s;
  temps.push(partie.monde.instant_s);
  const dEn = (s) => { let lo = 0, hi = traj.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (traj[m].s < s) lo = m + 1; else hi = m; } return traj[lo].d; };
  for (const v of virages(e)) {
    if (v.rayon_m > 250) continue;
    viragesSerres++;
    const mid = (v.debut_m + v.fin_m) / 2;
    if (dEn(mid) * Math.sign(e.lire(mid).courbure_rad_m) > 0.05) interieurApex++;
  }
  if ((i + 1) % 100 === 0) console.log(`  ${i + 1} routes, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

if (arg('--ecrire')) writeFileSync(arg('--ecrire'), JSON.stringify({ routes: nbRoutes, temps_s: temps }));
const resultats = [];
const verdict = (critere, ok, detail) => { resultats.push(ok); console.log(`  ${ok ? 'OK    ' : 'ÉCHEC '} ${critere} — ${detail}`); };
console.log(`\n${nbRoutes} routes de 20 km, coureur autonome, ${((performance.now() - t0) / 1000).toFixed(0)} s\n`);
verdict('aucune sortie de chaussée', horsChaussee === 0, `${horsChaussee} pas hors de la chaussée sur ${pasTotal}`);
// Le plus fort rabotage sur 1 000 routes est de 1,0 m/s, avec la ligne tracée par le coureur comme avec les lignes de l'étape (version 0.3.14) :
// (0,04 % des pas rabotés sur 8,7 millions). Le seuil de 0,8 m/s du test sur 24 routes (`conduite.test.ts`) n'y est donc pas repris.
verdict('la physique ne rabote presque jamais : moins de 0,5 % des pas, jamais plus de 1 m/s', rabotes / pasTotal < 0.005 && rabotMax <= 1.0 + 1e-9,
  `${(100 * rabotes / pasTotal).toFixed(3)} % des pas, au plus ${rabotMax.toFixed(2)} m/s`);
verdict('accélération latérale réelle sous l\'adhérence', accMax < VIRAGE.accelerationLateraleAdherence_m_s2, `${accMax.toFixed(2)} m/s² au plus (adhérence ${VIRAGE.accelerationLateraleAdherence_m_s2})`);
verdict('décalage sans à-coup : accélération latérale du décalage ≤ 1,3 m/s²', accDecalageMax <= 1.3, `${accDecalageMax.toFixed(2)} m/s² au plus`);
verdict('marge au bord : jamais à moins de 0,5 m du bord de la chaussée', margeMin >= 0.5, `${margeMin.toFixed(2)} m au plus près`);
verdict('à l\'intérieur au sommet dans la majorité des virages serrés (rayon ≤ 250 m)', interieurApex / viragesSerres > 0.6, `${interieurApex} sur ${viragesSerres} (${(100 * interieurApex / viragesSerres).toFixed(1)} %)`);
if (arg('--reference')) {
  const ref = JSON.parse(readFileSync(arg('--reference'), 'utf8'));
  const n = Math.min(ref.temps_s.length, temps.length);
  const a = temps.slice(0, n).reduce((x, y) => x + y, 0), b = ref.temps_s.slice(0, n).reduce((x, y) => x + y, 0);
  let pire = 0;
  for (let k = 0; k < n; k++) pire = Math.max(pire, (temps[k] - ref.temps_s[k]) / ref.temps_s[k]);
  verdict('au moins aussi rapide que la référence (temps total à 0,5 % près)', a <= b * 1.005, `${a.toFixed(1)} s contre ${b.toFixed(1)} s (${(100 * (a - b) / b).toFixed(3)} %) ; pire route ${(100 * pire).toFixed(2)} %`);
} else {
  console.log(`  temps total : ${tempsTotal.toFixed(1)} s`);
}
if (ligneDuCoureur) verdict('calcul de la ligne : moins de 20 µs par pas en moyenne', 1000 * coutLigne_ms / pasRejoues < 20, `${(1000 * coutLigne_ms / pasRejoues).toFixed(1)} µs par pas (${pasRejoues} pas rejoués)`);
console.log(`\n${resultats.filter(Boolean).length}/${resultats.length} critères tenus.`);
process.exit(resultats.every(Boolean) ? 0 : 1);
