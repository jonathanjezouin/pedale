// Le plan qui sait qu'il sera abrité (UF 6.3), sans affichage : un groupe de coureurs de même forme va-t-il plus vite qu'un coureur seul, et avec quoi
// arrivent-ils ? Pour chaque taille (1 : seul), quelques graines, sur une plaine sans vent, tous de forme 0, partis en paquet.
// Hors de `npm test` (quelques minutes) : `npm test` en court une version réduite (`test/plan-abrite.test.ts`).
//   node tools/mesure-plan-abrite.mjs [--graines 3] [--tailles 1,4,8,20] [--longueur 20000] [--type plaine]
// Par taille : le temps du premier arrivé et du dernier, la vitesse moyenne du premier, et à l'arrivée (moyenne de tous) le fond et la force qu'il leur reste,
// et l'abri moyen sur la course ; « en tête » : la part de la course passée devant par celui qui y a été le plus.
const args = process.argv.slice(2);
const arg = (nom, d) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : d);
const graines = Number(arg('--graines', 3)), longueur_m = Number(arg('--longueur', 20_000)), type = arg('--type', 'plaine');
const tailles = arg('--tailles', '1,4,8,20').split(',').map(Number);
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas } = await import(`${racine}packages/sim/src/moteur/index.ts`);

const moy = (xs) => xs.reduce((s, x) => s + x, 0) / Math.max(1, xs.length);
const fmt = (x, d = 0) => x.toFixed(d).replace('.', ',');
console.log(`${type}, ${longueur_m / 1000} km, sans vent, formes identiques, ${graines} graine(s)`);
console.log('  taille | premier arrivé | dernier | vitesse du premier | fond restant | force restante | abri moyen | en tête (le plus)');
let seul = null;
for (const n of tailles) {
  const r = [];
  for (let g = 1; g <= graines; g++) {
    let p = creerPartie(g, { type, longueur_m }, {}, { paquet_n: n, formes: new Array(n).fill(0) });
    const abri = new Map(), tete = new Map();
    let k = 0;
    while (p.monde.coureurs.some((c) => c.arrivee_s === null) && p.monde.instant_s < 4 * 3600) {
      p = pas(p, DEPENDANCES).partie;
      k++;
      const enCourse = p.monde.coureurs.filter((c) => c.arrivee_s === null);
      for (const c of enCourse) abri.set(c.id, (abri.get(c.id) ?? 0) + c.abri_ratio);
      if (enCourse.length > 0) { const t = enCourse.reduce((a, b) => (b.position.s_m > a.position.s_m ? b : a)); tete.set(t.id, (tete.get(t.id) ?? 0) + 1); }
    }
    const arr = p.monde.coureurs.map((c) => c.arrivee_s ?? Infinity);
    r.push({
      premier: Math.min(...arr), dernier: Math.max(...arr),
      fond: moy(p.monde.coureurs.map((c) => c.fond_j / c.fondMax_j)), force: moy(p.monde.coureurs.map((c) => c.force_j / c.forceMax_j)),
      abri: moy([...abri.values()].map((x) => x / k)), tete: Math.max(...tete.values()) / k,
    });
  }
  const premier = moy(r.map((x) => x.premier));
  if (n === 1) seul = premier;
  const ecart = seul !== null && n > 1 ? ` (${premier < seul ? '−' : '+'}${fmt(Math.abs(premier - seul))} s)` : '';
  console.log(`  ${String(n).padStart(6)} | ${fmt(premier)} s${ecart} | ${fmt(moy(r.map((x) => x.dernier)))} s | ${fmt(longueur_m / premier * 3.6, 2)} km/h | `
    + `${fmt(100 * moy(r.map((x) => x.fond)))} % | ${fmt(100 * moy(r.map((x) => x.force)))} % | ${fmt(100 * moy(r.map((x) => x.abri)))} % | ${fmt(100 * moy(r.map((x) => x.tete)))} %`);
}
