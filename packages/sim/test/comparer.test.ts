import { describe, expect, it } from 'vitest';
import type { Croyances, EstimationAutre, Pilote, Verdict } from '../src/contrats/index.ts';
import { comparaisonLisible, forceCrue, seComparer } from '../src/esprit/vouloir/comparer.ts';
import { noteRancoeur } from '../src/esprit/vouloir/intention.ts';
import { partagePlusTard } from '../src/esprit/interpreter/lecture.ts';
import { COMPARER, INTENTION, LECTURE } from '../src/esprit/parametres.ts';
import { vouloir } from '../src/esprit/vouloir/vouloir.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.5 — Se comparer : ce qu'il donne, rapporté à ce que donnent les autres, chacun selon la force qu'il lui prête.

const autre = (id: string, tete_s: number, groupe_s = 600, verdict: Verdict = 'egal', bas: number | null = null, haut: number | null = null): EstimationAutre => ({
  id, verdict, bas_ratio: bas, haut_ratio: haut, vu_s: groupe_s, tete_s, decroches_n: 0, decrocheEnCote_n: 0, recolles_n: 0,
  partage: { tete_s, groupe_s }, nonVuDepuis_s: 0, confiance_ratio: 1,
});
const croyances = (maTete_s: number, autres: EstimationAutre[], monGroupe_s = 600): Croyances =>
  ({ partage: { tete_s: maTete_s, groupe_s: monGroupe_s }, lecture: autres }) as unknown as Croyances;

describe('UF 6.5 — le travail de tête récent', () => {
  it('compte le temps en tête et dans le groupe, et l’oublie peu à peu', () => {
    let p = partagePlusTard(undefined, 4, true, true);
    expect(p).toEqual({ tete_s: 4, groupe_s: 4 });
    p = partagePlusTard(p, 4, false, true);
    expect(p.groupe_s).toBeCloseTo(4 * Math.exp(-4 / LECTURE.partage_s) + 4, 9);
    expect(p.tete_s).toBeCloseTo(4 * Math.exp(-4 / LECTURE.partage_s), 9);
    // hors du groupe, rien ne compte (pas même la tête d'un coureur seul)
    expect(partagePlusTard(undefined, 4, true, false)).toEqual({ tete_s: 0, groupe_s: 0 });
    // après `partage_s`, un temps ne compte plus que pour 37 %
    expect(partagePlusTard({ tete_s: 100, groupe_s: 100 }, LECTURE.partage_s, false, false).tete_s).toBeCloseTo(100 / Math.E, 9);
  });
});

describe('UF 6.5 — se comparer', () => {
  it('chacun sa part : rien à redire', () => {
    const k = seComparer(croyances(150, [autre('a', 150), autre('b', 150), autre('c', 150)]));
    expect(k.mecontentement_ratio).toBe(0);
    expect(k.leurPart_ratio).toBeCloseTo(1, 9);
    expect(k.profiteurs).toEqual([]);
  });

  it('il mène seul : pleinement mécontent, et il nomme ceux qui ne relaient pas', () => {
    const k = seComparer(croyances(400, [autre('a', 0), autre('b', 0), autre('c', 20)]));
    expect(k.mecontentement_ratio).toBe(1);
    expect(k.profiteurs).toEqual(['a', 'b', 'c']);
    expect(comparaisonLisible(k)).toMatch(/J'ai mené 67 % du temps ces dernières minutes ; les autres ont fait \d+ % de ce que leur force permet \(a, b, c\)/);
  });

  it('un plus faible qui relaie peu n’est pas un profiteur', () => {
    // il les croit à 70 % de son seuil : s'ils en faisaient autant que lui, ils mèneraient 70 % de son temps ; ils en mènent 65 %
    const faibles = [autre('a', 130, 600, 'plus_faible', 0.6, 0.8), autre('b', 130, 600, 'plus_faible', 0.6, 0.8)];
    expect(seComparer(croyances(200, faibles)).mecontentement_ratio).toBe(0);
    // les mêmes temps, de coureurs qu'il croit aussi forts que lui : il leur en veut
    expect(seComparer(croyances(200, [autre('a', 50), autre('b', 50)])).mecontentement_ratio).toBeGreaterThan(0.5);
  });

  it('celui qui travaille moins que les autres s’en accommode ; celui qui n’a rien fait ne se plaint pas', () => {
    expect(seComparer(croyances(50, [autre('a', 200), autre('b', 200)])).mecontentement_ratio).toBe(0);
    expect(seComparer(croyances(0, [autre('a', 0), autre('b', 0)])).mecontentement_ratio).toBe(0);
  });

  it('il ne juge que ceux qu’il a vus assez longtemps avec lui, et qu’il voit encore ; pas assez de groupe : rien', () => {
    const vieux = { ...autre('a', 0), nonVuDepuis_s: COMPARER.nonVuMax_s + 1 };
    const neuf = autre('b', 0, COMPARER.vuMin_s - 1);
    const k = seComparer(croyances(300, [vieux, neuf]));
    expect(k.juges_n).toBe(0);
    expect(k.mecontentement_ratio).toBe(0);
    expect(seComparer(croyances(60, [autre('a', 0)], COMPARER.vuMin_s - 1)).maPart_ratio).toBeNull();
  });

  it('la force qu’il prête : le milieu de ses bornes, ou la seule qu’il a, ou autant que lui', () => {
    expect(forceCrue(autre('a', 0, 600, 'plus_fort', 1.1, 1.3))).toBeCloseTo(1.2, 9);
    expect(forceCrue(autre('a', 0, 600, 'plus_faible', null, 0.8))).toBe(0.8);
    expect(forceCrue(autre('a', 0))).toBe(1);
  });

  it('dans l’Intention : sans mécontentement, l’envie ne change rien ; mécontent, il cesse de collaborer, puis de rouler pour eux', () => {
    for (const but of ['collaborer', 'rester_dans_le_groupe', 'ne_plus_rouler', 'suivre_mon_plan'] as const) expect(noteRancoeur(but, 0)).toBe(1);
    // collaborer contre suivre sans relayer : partager (0,5) + rancœur (1 − m) contre rancœur (1) : bascule à m = 0,5
    const collabore = (m: number) => INTENTION.poids.partager + INTENTION.poids.rancoeur * noteRancoeur('collaborer', m);
    const suit = (m: number) => INTENTION.poids.rancoeur * noteRancoeur('rester_dans_le_groupe', m);
    expect(collabore(0.4)).toBeGreaterThan(suit(0.4));
    expect(collabore(0.6)).toBeLessThan(suit(0.6));
    // suivre sans relayer contre ne plus rouler pour les autres : à égalité jusqu'à `nePlusRouler_ratio` (il garde le premier), puis ne plus rouler
    expect(noteRancoeur('rester_dans_le_groupe', INTENTION.nePlusRouler_ratio)).toBe(1);
    expect(noteRancoeur('rester_dans_le_groupe', 0.9)).toBeLessThan(noteRancoeur('ne_plus_rouler', 0.9));
  });

  it('rancunier : qui a cessé de relayer ne s’y remet que bien moins mécontent (sinon il reprendrait et cesserait à chaque tour)', () => {
    const collabore = (m: number, r: boolean) => INTENTION.poids.partager + INTENTION.poids.rancoeur * noteRancoeur('collaborer', m, r);
    const suit = (m: number, r: boolean) => INTENTION.poids.rancoeur * noteRancoeur('rester_dans_le_groupe', m, r);
    // à 40 % : il collabore s'il collaborait ; il ne s'y remet pas s'il avait cessé
    expect(collabore(0.4, false)).toBeGreaterThan(suit(0.4, false));
    expect(collabore(0.4, true)).toBeLessThan(suit(0.4, true));
    expect(collabore(0.25, true)).toBeGreaterThan(suit(0.25, true));
    // sans mécontentement, la rancune ne joue pas
    expect(noteRancoeur('collaborer', 0, true)).toBe(1);
  });
});

// — en course : 30 min de plaine, 8 coureurs partis en paquet ; un pilote change ce que croit un coureur et le laisse décider avec l'IA (sa propre mémoire) —

type Croire = (c: Croyances) => Croyances;
function courir(graine: number, formes: readonly number[], duree_s: number, croire: ReadonlyMap<number, Croire> = new Map()) {
  let p = creerPartie(graine, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: formes.length, formes: [...formes] });
  const ids = p.monde.coureurs.map((c) => c.id);
  const pilotes = new Map<string, Pilote>();
  for (const [k, f] of croire) {
    const id = ids[k] as string;
    let memoire = p.memoires[id]?.vouloir;
    pilotes.set(id, ({ croyances }) => { const v = vouloir(f(croyances), memoire as never); memoire = v.memoire; return v.sortie; });
  }
  const dep = { ...DEPENDANCES, pilotes };
  const nomme: Record<string, number> = {}, mecontentMax: Record<string, number> = {}, enTete: Record<string, number> = {};
  let vitesseMin_kmh = Infinity, s0 = 0, t0 = 0, somme = 0, n = 0;
  while (p.monde.instant_s < duree_s) {
    const r = pas(p, dep); p = r.partie;
    const t = p.monde.instant_s, tete = p.monde.coureurs.reduce((a, b) => (b.position.s_m > a.position.s_m ? b : a));
    enTete[tete.id] = (enTete[tete.id] ?? 0) + 0.25 / duree_s;
    if (t - t0 >= 60) { vitesseMin_kmh = Math.min(vitesseMin_kmh, ((tete.position.s_m - s0) / (t - t0)) * 3.6); s0 = tete.position.s_m; t0 = t; }
    for (const tr of r.traces) {
      const k = seComparer(tr.interpreter.produit as Croyances);
      somme += k.mecontentement_ratio; n++;
      mecontentMax[tr.coureurId] = Math.max(mecontentMax[tr.coureurId] ?? 0, k.mecontentement_ratio);
      if (k.mecontentement_ratio > 0 && k.profiteurs[0]) nomme[k.profiteurs[0]] = (nomme[k.profiteurs[0]] ?? 0) + 1;
    }
  }
  const tete = p.monde.coureurs.reduce((a, b) => (b.position.s_m > a.position.s_m ? b : a));
  return { ids, nomme, mecontentMax, enTete, vitesseMin_kmh, vitesse_kmh: (tete.position.s_m / duree_s) * 3.6, mecontentMoyen: somme / n };
}

describe('UF 6.5 — se comparer, en course', () => {
  it('un profiteur (il croit sa force vide et ne relaie jamais) : c’est lui que les autres nomment, et certains, mécontents, sautent des tours', () => {
    // graine 3 : coureur-5 est le plus fort (+8 %) ; il reste dans les roues
    const r = courir(3, formesTirees(3, 8), 1800, new Map([[4, (c) => ({ ...c, soi: { ...c.soi, forceEstimee_ratio: 0.05 } })]]));
    const profiteur = r.ids[4] as string;
    expect(r.enTete[profiteur] ?? 0).toBeLessThan(0.05);
    const autres = Object.entries(r.nomme).filter(([id]) => id !== profiteur).reduce((a, [, x]) => a + x, 0);
    expect(r.nomme[profiteur] ?? 0).toBeGreaterThan(10 * autres); // (7088 nominations contre 64)
    expect(Object.values(r.mecontentMax).filter((m) => m > 0.5).length).toBeGreaterThanOrEqual(2);
  }, 60_000);

  it('si tous se croient lésés, personne ne roule pour les autres : le groupe ne s’arrête pas, chacun roule son plan', () => {
    const lese: Croire = (c) => (c.partage ? { ...c, partage: { tete_s: c.partage.groupe_s, groupe_s: c.partage.groupe_s } } : c);
    const tous = courir(1, formesTirees(1, 8), 1800, new Map([0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k, lese])));
    const seul = courir(1, [0], 1800);
    expect(tous.vitesseMin_kmh).toBeGreaterThan(30); // (33,6 ; jamais d'arrêt)
    expect(tous.vitesse_kmh).toBeGreaterThan(0.97 * seul.vitesse_kmh); // (39,1 contre 38,6 seul)
  }, 60_000);

  it('entre égaux qui se relaient, le mécontentement reste rare', () => {
    const r = courir(1, Array(8).fill(0), 1800);
    expect(r.mecontentMoyen).toBeLessThan(0.06); // (0,027)
  }, 60_000);
});
