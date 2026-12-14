// Banc du jalon 1 du chantier 6 (UF 6.9), sans affichage : beaucoup de courses (plaine, vallonné, montagne ; avec ou sans vent ; 8 et 20 coureurs),
// et ce qu'on y cherche :
//   - aucune décision sans trace complète : perçu, croyances, les trois niveaux de Vouloir avec leurs raisons, l'arbitrage de l'Objectif et de l'Intention
//     (choix retenu, écartés et leurs raisons), l'action, et l'écart entre perçu et réel ;
//   - pas de comportement absurde : un coureur arrêté en course ; un coureur seul devant un groupe, sur le plat, à un écart qui ne bouge pas (ni il ne
//     part, ni on ne le reprend, ni il ne se relève) pendant 5 min ; un groupe de 4 et plus, sur le plat, où au moins un collabore, sans un seul changement de tête en 10 min ;
//   - le coût d'un pas.
// Hors de `npm test` (plusieurs minutes) : `npm test` en court une version réduite (`test/jalon.test.ts`).
//   node tools/banc-jalon.mjs [--graines 4] [--duree 2400] [--tailles 8,20]
const args = process.argv.slice(2);
const arg = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : undefined);
const nbGraines = Number(arg('--graines') ?? 4);
const duree_s = Number(arg('--duree') ?? 2400);
const tailles = (arg('--tailles') ?? '8,20').split(',').map(Number);
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas, formesTirees } = await import(`${racine}packages/sim/src/moteur/index.ts`);
const { creerBancJalon } = await import(`${racine}packages/sim/test/aide/jalon.ts`);

const PARCOURS = [
  { nom: 'plaine', type: 'plaine' }, { nom: 'plaine, vent de côté', type: 'plaine', vent: { vitesse_m_s: 20 / 3.6, provenance_rad: Math.PI / 2 } },
  { nom: 'vallonné', type: 'vallonne' }, { nom: 'montagne', type: 'montagne' },
];
const total = { courses: 0, pas: 0, traces: 0, incompletes: 0, arretes: 0, isoles: 0, figees: 0, ms: 0 };
const exemples = [];
for (const n of tailles) for (const parcours of PARCOURS) for (let g = 1; g <= nbGraines; g++) {
  let p = creerPartie(g, { type: parcours.type, longueur_m: 60_000, ...(parcours.vent && { vent: parcours.vent }) }, {}, { paquet_n: n, formes: formesTirees(g, n) });
  const banc = creerBancJalon();
  const t0 = performance.now();
  let k = 0;
  while (p.monde.instant_s < duree_s && p.monde.coureurs.some((c) => c.arrivee_s === null)) {
    const r = pas(p, DEPENDANCES); p = r.partie; k++;
    banc.ajouter(p, r.traces);
  }
  const ms = (performance.now() - t0) / k;
  const b = banc.bilan();
  total.courses++; total.pas += k; total.traces += b.traces_n; total.incompletes += b.incompletes_n; total.arretes += b.arretes_n; total.isoles += b.isoles.length;
  total.figees += b.figees.length; total.ms += ms;
  for (const x of [...b.isoles, ...b.figees]) exemples.push(`${n} coureurs, ${parcours.nom}, graine ${g} : ${x}`);
  console.error(`${n} coureurs, ${parcours.nom}, graine ${g} : ${ms.toFixed(2)} ms par pas ; incomplètes ${b.incompletes_n}, arrêtés ${b.arretes_n}, isolés ${b.isoles.length}, rotations figées ${b.figees.length}`);
}
console.log(`Banc du jalon : ${total.courses} courses de ${duree_s} s au plus (${tailles.join(' et ')} coureurs ; plaine, plaine sous vent de côté, vallonné, montagne ; graines 1 à ${nbGraines})`);
console.log(`- traces : ${total.traces}, dont incomplètes : ${total.incompletes}`);
console.log(`- coureurs arrêtés en course : ${total.arretes}`);
console.log(`- seuls devant un groupe, sur le plat, à écart figé pendant 5 min : ${total.isoles}`);
console.log(`- rotations figées (groupe de 4 et plus, sur le plat, quelqu'un collabore, aucun changement de tête en 10 min) : ${total.figees}`);
for (const e of exemples.slice(0, 20)) console.log(`    ${e}`);
console.log(`- coût moyen d'un pas : ${(total.ms / total.courses).toFixed(2)} ms`);
