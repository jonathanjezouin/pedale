// Empreinte de courses rejouées (UF 6.1) : un hash des positions, vitesses et puissances de chaque coureur à chaque pas, et des buts de l'Objectif et de la
// Manœuvre, sur 15 courses (seul, 4, 8, 20 coureurs ; sans vent, vent d'est, vent du nord ; vallonné, montagne). Pour vérifier qu'un changement « à
// comportement égal » ne change rien au bit près : on compare la sortie avant et après (`node tools/empreinte-courses.mjs > avant.txt`, puis `diff`).
import { createHash } from 'node:crypto';
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas, formesTirees } = await import(`${racine}packages/sim/src/moteur/index.ts`);
const cas = [];
for (const n of [1, 4, 8, 20]) for (const [nom, vent] of [['calme', undefined], ['est', { vitesse_m_s: 20 / 3.6, provenance_rad: 0 }], ['nord', { vitesse_m_s: 20 / 3.6, provenance_rad: Math.PI / 2 }]])
  cas.push({ n, nom, vent, type: 'plaine', duree: n === 20 ? 500 : 900 });
cas.push({ n: 6, nom: 'vallonne', type: 'vallonne', duree: 1500 }, { n: 1, nom: 'montagne-seul', type: 'montagne', duree: 2500 }, { n: 4, nom: 'montagne', type: 'montagne', longueur: 12000, duree: 2000 });
for (const c of cas) {
  const h = createHash('sha1'); const buts = createHash('sha1');
  let partie = creerPartie(3, { type: c.type, longueur_m: c.longueur ?? 30_000, ...(c.vent && { vent: c.vent }) }, {}, c.n === 1 ? 1 : { paquet_n: c.n, formes: formesTirees(3, c.n) });
  while (partie.monde.instant_s < c.duree) {
    partie = pas(partie, DEPENDANCES).partie;
    for (const k of partie.monde.coureurs) h.update(`${k.position.s_m.toFixed(9)},${k.position.d_m.toFixed(9)},${k.vitesse_m_s.toFixed(9)},${k.puissanceDelivree_w.toFixed(6)};`);
    for (const m of Object.values(partie.memoires)) { const v = m.vouloir?.courantes; if (v) buts.update(`${v.objectif.but}|${v.manoeuvre.but};`); }
  }
  console.log(`${c.type}/${c.nom}/${c.n} ${h.digest('hex').slice(0, 12)} buts ${buts.digest('hex').slice(0, 12)}`);
}
