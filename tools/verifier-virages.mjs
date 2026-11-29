// Contrôle de l'UF 3.6 sur 1 000 routes : vitesse de sécurité, aucune sortie de chaussée, trois façons de prendre le même virage.
// Hors de `npm test` (environ 4 minutes) : `npm test` en contrôle un échantillon de 150 routes avec le même code (`packages/sim/test/aide/virages.ts`).
//   node tools/verifier-virages.mjs [--routes 1000] [--rapide]       (Node ≥ 22.18 : import de fichiers .ts)
// Chaque route fait 20 km ; types d'étape en alternance ; graines 5000 et suivantes. Pour chaque route :
//   – les trois lignes sont courues à 450 W (coureur lancé, descentes comprises) : sorties de chaussée, dépassements de la vitesse de sécurité,
//     freinage maximal, accélération latérale mesurée sur le trajet réellement parcouru ;
//   – les trois lignes sont courues à 250 W : temps de chaque virage (de 150 m avant à 150 m après) et temps de la route.
// Code de sortie 1 si un critère n'est pas tenu.
import { LIGNES, VIRAGE } from '../packages/sim/src/monde/index.ts';
import { TYPES_ETAPE, creerEtape } from '../packages/sim/src/moteur/index.ts';
import { courirLesTroisLignes } from '../packages/sim/test/aide/virages.ts';

const args = process.argv.slice(2);
const nbRoutes = args.includes('--routes') ? Number(args[args.indexOf('--routes') + 1]) : args.includes('--rapide') ? 60 : 1000;

let horsChaussee = 0, depassement = 0, decelMax = 0, accMax = 0, vitesseMax = 0, pasTotal = 0;
let virages = 0, viragesOrdonnes = 0, pireARebours = 0, gain = 0, perte = 0;
let routesOrdonnees = 0, routesTotal = 0, pireRoute = 0;
const parType = Object.fromEntries(TYPES_ETAPE.map((t) => [t, { routes: 0, virages: 0, ordonnes: 0, ecartRoute_s: { exterieure: 0, course: 0 } }]));
const t0 = performance.now();

for (let i = 0; i < nbRoutes; i++) {
  const type = TYPES_ETAPE[i % TYPES_ETAPE.length];
  const etape = creerEtape(5000 + i, type, 20_000);
  // sécurité, à 450 W
  const dur = courirLesTroisLignes(etape, 450);
  for (const l of LIGNES) {
    const c = dur.courses[l];
    horsChaussee += c.pasHorsChaussee_n; depassement = Math.max(depassement, c.depassementSecurite_m_s); decelMax = Math.max(decelMax, c.decelerationMax_m_s2);
    accMax = Math.max(accMax, c.accelerationLateraleMax_m_s2); vitesseMax = Math.max(vitesseMax, c.vitesseMax_m_s); pasTotal += c.temps_s.length;
  }
  // temps, à 250 W
  const r = courirLesTroisLignes(etape, 250);
  const st = parType[type];
  st.routes++;
  for (const t of r.tempsVirages_s) {
    virages++; st.virages++;
    const ok = t.course < t.mediane && t.mediane < t.exterieure;
    if (ok) { viragesOrdonnes++; st.ordonnes++; }
    pireARebours = Math.max(pireARebours, (t.course - t.mediane) / t.mediane, (t.mediane - t.exterieure) / t.mediane);
    gain += (t.mediane - t.course) / t.mediane; perte += (t.exterieure - t.mediane) / t.mediane;
  }
  const tot = (l) => r.courses[l].temps_s[r.fin_m];
  routesTotal++;
  if (tot('course') < tot('mediane') && tot('mediane') < tot('exterieure')) routesOrdonnees++;
  pireRoute = Math.max(pireRoute, (tot('course') - tot('mediane')) / tot('mediane'), (tot('mediane') - tot('exterieure')) / tot('mediane'));
  st.ecartRoute_s.exterieure += tot('exterieure') - tot('mediane'); st.ecartRoute_s.course += tot('course') - tot('mediane');
  if ((i + 1) % 100 === 0) console.log(`  ${i + 1} routes, ${((performance.now() - t0) / 1000).toFixed(0)} s`);
}

const resultats = [];
const verdict = (critere, ok, detail) => { resultats.push(ok); console.log(`  ${ok ? 'OK    ' : 'ÉCHEC '} ${critere} — ${detail}`); };
console.log(`\n${nbRoutes} routes de 20 km (${TYPES_ETAPE.map((t) => `${parType[t].routes} ${t}`).join(', ')}), trois lignes, ${(performance.now() - t0 > 0 ? ((performance.now() - t0) / 1000).toFixed(0) : 0)} s\n`);
console.log('Sécurité (450 W)');
verdict('aucune sortie de chaussée', horsChaussee === 0, `${horsChaussee} pas hors de la chaussée sur ${3 * nbRoutes} courses`);
verdict('jamais au-dessus de la vitesse de sécurité', depassement <= 1e-9, `dépassement maximal ${depassement.toExponential(2)} m/s ; vitesse maximale ${(vitesseMax * 3.6).toFixed(1)} km/h`);
verdict('freinage jamais au-delà du maximum', decelMax <= VIRAGE.freinageMaximal_m_s2 + 1e-9, `décélération maximale ${decelMax.toFixed(2)} m/s² (maximum ${VIRAGE.freinageMaximal_m_s2})`);
verdict('accélération latérale mesurée sous l\'adhérence', accMax < VIRAGE.accelerationLateraleAdherence_m_s2, `${accMax.toFixed(2)} m/s² au plus sur le trajet réel (prudence ${VIRAGE.accelerationLateralePrudence_m_s2}, adhérence ${VIRAGE.accelerationLateraleAdherence_m_s2})`);
console.log('\nTrois façons de prendre le même virage (250 W)');
verdict('virages strictement ordonnés : course < médiane < extérieure', viragesOrdonnes / virages >= 0.985, `${viragesOrdonnes} sur ${virages} (${(100 * viragesOrdonnes / virages).toFixed(2)} %) ; ${TYPES_ETAPE.map((t) => `${t} ${parType[t].ordonnes}/${parType[t].virages}`).join(', ')}`);
verdict('aucun écart à rebours de plus de 0,5 % du temps du virage', pireARebours < 0.005, `pire écart à rebours ${(100 * pireARebours).toFixed(3)} %`);
verdict('gain moyen de la course > 0,3 %, perte moyenne de l\'extérieure > 0,7 %', gain / virages > 0.003 && perte / virages > 0.007, `course −${(100 * gain / virages).toFixed(2)} %, extérieure +${(100 * perte / virages).toFixed(2)} % du temps d'un virage`);
verdict('routes entières ordonnées : course < médiane < extérieure', routesOrdonnees / routesTotal >= 0.99, `${routesOrdonnees} sur ${routesTotal} ; pire écart à rebours ${(100 * pireRoute).toFixed(3)} % ; écart moyen sur 20 km : ${TYPES_ETAPE.map((t) => `${t} extérieure +${(parType[t].ecartRoute_s.exterieure / parType[t].routes).toFixed(1)} s, course ${(parType[t].ecartRoute_s.course / parType[t].routes).toFixed(1)} s`).join(' ; ')}`);
const echecs = resultats.filter((x) => !x).length;
console.log(`\n${resultats.length - echecs}/${resultats.length} critères tenus.`);
process.exit(echecs ? 1 : 0);
