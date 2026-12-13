import { describe, expect, it } from 'vitest';
import type { MemoireAutre } from '../src/contrats/index.ts';
import { LECTURE } from '../src/esprit/parametres.ts';
import { estimerLesAutres } from '../src/esprit/interpreter/lecture.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';
import { observer, peineVue } from '../src/monde/observation.ts';
import { PEINE } from '../src/monde/parametres.ts';
import { bilanLecture } from './aide/lecture.ts';

// UF 6.2 — lire la course : chaque coureur se fait une idée de la force des autres, par rapport à lui, de ce qu'il voit (places, vitesses, le signe de
// peine) et de son modèle de l'effort. Version réduite de `tools/mesure-lecture.mjs` (4 graines × 20 coureurs × 40 min, plaine et vallonné).

function jusqua(p0: Partie, t_s: number): Partie {
  let p = p0;
  while (p.monde.instant_s < t_s) p = pas(p, DEPENDANCES).partie;
  return p;
}

const autre = (m: Partial<MemoireAutre>): MemoireAutre => ({
  id: 'x', vu_s: 600, dernierVu_s: 100, tete_s: 0, puissanceLissee_w: 250, bas_ratio: null, haut_ratio: null, vitesse_m_s: 11, dansMonGroupe: true,
  pourRester_w: 200, sortie: null, decroches_n: 0, decrocheEnCote_n: 0, lache_w: null, recolles_n: 0, ...m,
});

describe('UF 6.2 — lire la course', () => {
  it('le signe de peine : à l’aise, ça tire, à bloc, selon l’effort lissé rapporté au seuil du moment ; tout le monde le voit', () => {
    expect(peineVue(0)).toBe('aise');
    expect(peineVue(PEINE.tire_ratio - 0.01)).toBe('aise');
    expect(peineVue(PEINE.tire_ratio)).toBe('tire');
    expect(peineVue(PEINE.bloc_ratio)).toBe('bloc');
    const p = jusqua(creerPartie(1, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 6, formes: formesTirees(1, 6) }), 60);
    const c = p.monde.coureurs[0];
    if (!c) throw new Error('pas de coureur');
    const vus = observer(p.monde, c.id).coureursVisibles;
    expect(vus.length).toBeGreaterThan(0);
    for (const a of vus) expect(a.peine).toBe(peineVue(p.monde.coureurs.find((x) => x.id === a.id)?.effortLisse_ratio ?? NaN));
  });

  it('ses conclusions : plus fort, plus faible, égal (marge de 5 %), inconnu sans bornes ; deux bornes croisées, il les tient pour égales en leur milieu', () => {
    const v = (bas_ratio: number | null, haut_ratio: number | null) => estimerLesAutres([autre({ bas_ratio, haut_ratio })], 100)[0];
    expect(v(1.08, null)?.verdict).toBe('plus_fort');
    expect(v(null, 0.9)?.verdict).toBe('plus_faible');
    expect(v(0.97, 1.03)?.verdict).toBe('egal');
    expect(v(0.97, null)?.verdict).toBe('inconnu');
    expect(v(null, null)?.verdict).toBe('inconnu');
    const croisees = v(1.1, 1.0);
    expect(croisees?.bas_ratio).toBeCloseTo(1.05);
    expect(croisees?.haut_ratio).toBeCloseTo(1.05);
    // la confiance monte avec ce qu'il l'a vu, et s'use quand il ne le voit plus
    const vuPeu = estimerLesAutres([autre({ vu_s: 60 })], 100)[0]?.confiance_ratio ?? 0;
    const vuLongtemps = estimerLesAutres([autre({ vu_s: 1200 })], 100)[0]?.confiance_ratio ?? 0;
    const perdu = estimerLesAutres([autre({ vu_s: 1200 })], 100 + LECTURE.oubli_s)[0]?.confiance_ratio ?? 0;
    expect(vuLongtemps).toBeGreaterThan(vuPeu);
    expect(perdu).toBeCloseTo(vuLongtemps / 2);
  });

  it('il relit la course à sa cadence, et garde ce qu’il en a conclu entre deux lectures', () => {
    let p = creerPartie(2, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 6, formes: formesTirees(2, 6) });
    p = jusqua(p, 30);
    const id = p.monde.coureurs[0]?.id ?? '';
    let lectures = 0, avant = p.memoires[id]?.interpreter.lecture;
    const t0 = p.monde.instant_s;
    while (p.monde.instant_s < t0 + 20) {
      p = pas(p, DEPENDANCES).partie;
      const m = p.memoires[id]?.interpreter;
      if (m?.lecture !== avant) lectures++;
      avant = m?.lecture;
      expect(m?.prochaineLecture_s).toBeGreaterThanOrEqual(p.monde.instant_s - 1e-9);
      expect(m?.prochaineLecture_s).toBeLessThanOrEqual(p.monde.instant_s + LECTURE.cadence_s + 1e-9);
    }
    expect(lectures).toBeGreaterThanOrEqual(Math.floor(20 / LECTURE.cadence_s) - 1);
    expect(lectures).toBeLessThanOrEqual(Math.ceil(20 / LECTURE.cadence_s) + 1);
  });

  it('au fil de la course, il a un avis sur de plus en plus d’autres, presque toujours juste, et jamais à l’envers sur le plat', () => {
    const formes = formesTirees(1, 12);
    const p5 = jusqua(creerPartie(1, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: 12, formes }), 300);
    const a = bilanLecture(p5, formes);
    const b = bilanLecture(jusqua(p5, 600), formes);
    expect(a.paires).toBe(12 * 11);
    expect(b.avis).toBeGreaterThan(a.avis);
    expect(b.avis / b.paires).toBeGreaterThan(0.4);
    expect(b.justes / b.avis).toBeGreaterThan(0.8);
    expect(b.envers).toBe(0);
  }, 30_000);

  it('en vallonné aussi, il se trompe rarement à l’envers', () => {
    const formes = formesTirees(1, 12);
    const b = bilanLecture(jusqua(creerPartie(1, { type: 'vallonne', longueur_m: 60_000 }, {}, { paquet_n: 12, formes }), 600), formes);
    expect(b.avis / b.paires).toBeGreaterThan(0.5);
    expect(b.justes / b.avis).toBeGreaterThan(0.6);
    expect(b.envers / b.avis).toBeLessThan(0.05);
  }, 30_000);
});
