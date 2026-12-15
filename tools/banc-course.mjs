// Banc du jalon 2 du chantier 6 (UF 6.16), sans affichage : le scénario du propriétaire, des courses de bout en bout (60 km, 16 coureurs, profils
// mêlés, formes ±8 %), en plaine, en vallonné, en plaine sous un vent de côté ; et ce qu'on y cherche :
//   - ce que cherchait le jalon 1 (`banc-jalon.mjs`) : aucune décision sans trace complète, personne d'arrêté, pas d'isolé à écart figé, pas de rotation figée ;
//   - pas de comportement absurde : des attaques en rafale ; une échappée qui ne part jamais, ou ne rentre jamais (au bout : on dit lesquelles) ; un groupe
//     qui s'arrête de rouler ;
//   - des profils crédibles : ce que fait chacun (collaborer, mener), et où il arrive ;
//   - « pourquoi ? » a du sens sur chaque attaque, chaque contre, chaque coureur qui ne relaie plus, chaque sprint : on en compte les réponses vides, et
//     on en montre.
// Hors de `npm test` (une heure) : `npm test` en court une version réduite (`test/course.test.ts`).
//   node tools/banc-course.mjs [--graines 4] [--n 16] [--km 60]
const args = process.argv.slice(2);
const arg = (nom) => (args.includes(nom) ? args[args.indexOf(nom) + 1] : undefined);
const nbGraines = Number(arg('--graines') ?? 4);
const n = Number(arg('--n') ?? 16);
const km = Number(arg('--km') ?? 60);
const racine = new URL('..', import.meta.url).pathname;
const { creerPartie, DEPENDANCES, pas, formesTirees, profilsMeles } = await import(`${racine}packages/sim/src/moteur/index.ts`);
const { creerBancJalon } = await import(`${racine}packages/sim/test/aide/jalon.ts`);
const { creerBancCourse } = await import(`${racine}packages/sim/test/aide/course.ts`);

const PARCOURS = [
  { nom: 'plaine', type: 'plaine' }, { nom: 'vallonné', type: 'vallonne' },
  { nom: 'plaine, vent de côté', type: 'plaine', vent: { vitesse_m_s: 20 / 3.6, provenance_rad: Math.PI / 2 } },
];
const profils = profilsMeles(n);
const total = { courses: 0, incompletes: 0, arretes: 0, isoles: 0, figees: 0, rafales: 0, lents: 0, decisions: 0, vides: 0, echappees: 0, auBout: 0 };
const parProfil = {}, parBut = {}, exemples = {}, vainqueurs = {}, absurdes = [];
const moy = (l) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : NaN);
for (const parcours of PARCOURS) for (let g = 1; g <= nbGraines; g++) {
  let p = creerPartie(g, { type: parcours.type, longueur_m: km * 1000, ...(parcours.vent && { vent: parcours.vent }) }, {}, { paquet_n: n, formes: formesTirees(g, n, 0.08), profils });
  const jalon = creerBancJalon(), course = creerBancCourse(profils);
  const t0 = performance.now();
  while (p.monde.coureurs.some((c) => c.arrivee_s === null) && p.monde.instant_s < 4 * 3600) {
    const r = pas(p, DEPENDANCES); p = r.partie;
    jalon.ajouter(p, r.traces); course.ajouter(p, r.traces);
  }
  const j = jalon.bilan(), b = course.bilan(p);
  const ou = `${parcours.nom}, graine ${g}`;
  total.courses++; total.incompletes += j.incompletes_n; total.arretes += j.arretes_n; total.isoles += j.isoles.length; total.figees += j.figees.length;
  total.rafales += b.rafales.length; total.lents += b.lents.length; total.decisions += b.decisions.length;
  total.vides += b.decisions.filter((d) => !d.pourquoi).length;
  const longues = b.echappees.filter((e) => e.fin_s - e.debut_s >= 60);
  total.echappees += longues.length; total.auBout += longues.filter((e) => e.auBout).length;
  for (const x of [...j.isoles, ...j.figees, ...b.rafales, ...b.lents]) absurdes.push(`${ou} : ${x}`);
  for (const d of b.decisions) {
    (parBut[d.but] ??= {})[d.profil] = (parBut[d.but][d.profil] ?? 0) + 1;
    (exemples[d.but] ??= []).push(`${ou}, ${Math.round(d.t_s / 60)} min, ${d.id} (${d.profil}) : ${d.pourquoi || '(rien)'}`);
  }
  for (const [k, s] of Object.entries(b.profils)) {
    const x = (parProfil[k] ??= { collabore: [], tete: [], places: [] });
    x.collabore.push(s.collabore_ratio); x.tete.push(s.tete_ratio); x.places.push(...s.places);
  }
  const premier = p.monde.coureurs.filter((c) => c.arrivee_s !== null).sort((a, c) => a.arrivee_s - c.arrivee_s)[0];
  const vp = premier ? profils[p.monde.coureurs.indexOf(premier)] : '—';
  vainqueurs[vp] = (vainqueurs[vp] ?? 0) + 1;
  console.error(`${ou} : ${((performance.now() - t0) / 1000).toFixed(0)} s ; vainqueur ${vp} ; échappées d'au moins 1 min ${longues.length} (au bout ${longues.filter((e) => e.auBout).length}) ; `
    + `attaques ${b.decisions.filter((d) => d.but === 'attaquer').length}, contres ${b.decisions.filter((d) => d.but === 'contrer').length} ; absurdes ${j.isoles.length + j.figees.length + b.rafales.length + b.lents.length + j.arretes_n}`);
}
console.log(`Banc du jalon 2 : ${total.courses} courses de ${km} km, ${n} coureurs, profils mêlés`);
console.log(`- traces incomplètes ${total.incompletes} ; arrêtés ${total.arretes} ; isolés à écart figé ${total.isoles} ; rotations figées ${total.figees} ; attaques en rafale ${total.rafales} ; groupes arrêtés ${total.lents}`);
console.log(`- échappées d'au moins 1 min : ${total.echappees}, dont ${total.auBout} au bout`);
console.log(`- « pourquoi ? » : ${total.decisions} décisions, ${total.vides} sans raison qui l'explique`);
console.log(`- vainqueurs : ${Object.entries(vainqueurs).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('- par profil (en groupe : part du temps à collaborer, en tête ; place moyenne à l\'arrivée) :');
for (const [k, x] of Object.entries(parProfil)) console.log(`    ${k} : collabore ${Math.round(100 * moy(x.collabore))} %, en tête ${Math.round(100 * moy(x.tete))} %, place ${moy(x.places).toFixed(1)}`);
console.log('- décisions, par but et par profil :');
for (const [but, x] of Object.entries(parBut)) console.log(`    ${but} : ${Object.entries(x).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('- exemples de « pourquoi ? » (les trois premiers de chaque but) :');
for (const [but, l] of Object.entries(exemples)) for (const e of l.slice(0, 3)) console.log(`    [${but}] ${e}`);
if (absurdes.length) { console.log('- comportements absurdes :'); for (const a of absurdes) console.log(`    ${a}`); }
