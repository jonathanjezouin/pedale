// Lire la course (UF 6.2), sans affichage : la justesse de ce que chaque coureur croit des autres, contre la vérité (leurs formes), au fil de la course.
// Hors de `npm test` (une à deux minutes) : `npm test` en court une version réduite (`test/lire-la-course.test.ts`).
//   node tools/mesure-lecture.mjs [--graines 4] [--n 20] [--duree 2400] [--types plaine,vallonne]
// Vérité : le seuil réel de l'autre rapporté au sien, (1 + forme de l'autre) / (1 + sa forme), jugé avec la même marge que lui (`LECTURE.marge_ratio`).
const args = process.argv.slice(2);
const arg = (nom, d) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : d);
const graines = Number(arg('--graines', 4)), n = Number(arg('--n', 20)), duree_s = Number(arg('--duree', 2400));
const types = arg('--types', 'plaine,vallonne').split(',');
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas, formesTirees } = await import(`${racine}packages/sim/src/moteur/index.ts`);
const { bilanLecture } = await import(`${racine}packages/sim/test/aide/lecture.ts`);
const instants = [300, 600, 1200, 2400].filter((t) => t <= duree_s);
for (const type of types) {
  const cumul = new Map(instants.map((t) => [t, []]));
  for (let g = 1; g <= graines; g++) {
    const formes = formesTirees(g, n);
    let p = creerPartie(g, { type, longueur_m: 60_000 }, {}, { paquet_n: n, formes });
    for (const t of instants) {
      while (p.monde.instant_s < t) p = pas(p, DEPENDANCES).partie;
      cumul.get(t).push(bilanLecture(p, formes));
    }
  }
  console.log(`\n${type}, ${n} coureurs, ${graines} graines (formes ±10 %)`);
  console.log('  instant | jugés (avis / paires) | justes | à l’envers (fort ↔ faible) | plus fort / égal / plus faible dits | vrais plus fort / égal / plus faible');
  for (const t of instants) {
    const b = cumul.get(t).reduce((a, x) => { for (const k of Object.keys(x)) a[k] = (a[k] ?? 0) + x[k]; return a; }, {});
    const pc = (x, y) => (y > 0 ? `${Math.round((100 * x) / y)} %` : '–');
    console.log(`  ${String(t / 60).padStart(3)} min | ${pc(b.avis, b.paires)} (${b.avis} / ${b.paires}) | ${pc(b.justes, b.avis)} | ${pc(b.envers, b.avis)} | ${b.ditFort} / ${b.ditEgal} / ${b.ditFaible} | ${b.vraiFort} / ${b.vraiEgal} / ${b.vraiFaible}`);
  }
}
