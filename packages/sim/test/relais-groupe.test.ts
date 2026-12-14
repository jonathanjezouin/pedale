import { describe, expect, it } from 'vitest';
import type { Croyances, CroyanceAutre, EstimationAutre, ProfilConnu, Verdict } from '../src/contrats/index.ts';
import { EFFORT, RELAIS } from '../src/esprit/parametres.ts';
import { evaluerIntention } from '../src/esprit/vouloir/intention.ts';
import { planifier } from '../src/esprit/vouloir/planification.ts';
import { deciderRelais, faiblesseCrue } from '../src/esprit/vouloir/relais.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';
import { creerMesureGroupe } from './aide/groupe.ts';

// UF 6.4 — Prendre un relais : celui qui collabore mène son tour, au-dessus de son seuil s'il le faut, puis fait signe à celui qui est dans sa roue ;
// celui qui se croit plus faible que son groupe (sa lecture, UF 6.2) fait des tours plus courts, et cesse plus tôt de collaborer quand sa force baisse ;
// le plus fort, plus longs. Celui qui ne relaie pas et se retrouve devant fait signe à qui a déjà mené. Aucune règle de rotation.

const PAS = EFFORT.pasTroncon_m;
const plat = (km: number): ProfilConnu => ({ pas_m: PAS, longueur_m: km * 1000, pente_ratio: Array.from({ length: Math.round((km * 1000) / PAS) }, () => 0) });
const autre = (id: string, ecartDevant_m: number, ecartLateral_m = 0): CroyanceAutre =>
  ({ id, ecartDevant_m, ecartLateral_m, vitesse_m_s: 11, acceleration_m_s2: 0, signeDePasser: false, fatigueEstimee_ratio: 0 });
const avis = (id: string, verdict: Verdict, tete_s = 0): EstimationAutre => ({
  id, verdict, bas_ratio: null, haut_ratio: null, vu_s: 600, tete_s, decroches_n: 0, decrocheEnCote_n: 0, recolles_n: 0, partage: { tete_s: 0, groupe_s: 0 }, nonVuDepuis_s: 0, confiance_ratio: 1,
});

interface Soi { charge?: number; enTete_s?: number; force?: number }
function croyances(autres: CroyanceAutre[], lecture: EstimationAutre[] = [], soi: Soi = {}, instant_s = 600): Croyances {
  const p = plat(60);
  return {
    etage: 'croyances', instant_s,
    soi: {
      vitesse_m_s: 11, fondEstime_ratio: 1, forceEstimee_ratio: soi.force ?? 1, seuilCru_w: 270, fondMaxCru_j: 7_000_000, forceMaxCru_j: 18_000, abriEstime_ratio: 0,
      abriVecu_ratio: 0.3, decalage_m: 0, chargeJambes_ratio: soi.charge ?? 0, enTeteDepuis_s: soi.enTete_s ?? 0, ventDeFace_m_s: 0, ventDeTravers_m_s: 0, deriveSillage_ratio: 0,
    },
    resteAParcourir: { distance_m: p.longueur_m, tempsEstime_s: 5000, profil: p, position_m: 0, finCrue_m: p.longueur_m },
    routeDevant: [], routeConnue: { pas_m: 5, debut_m: 0, courbure_rad_m: [], demiChaussee_m: [], ecartLecture_m: [] }, virages: [], autres, groupe: null,
    lecture,
  };
}
const libre = (d: number): number => d;
// celui qui est dans sa roue : 0,75 m entre les roues, dans son axe ; et deux autres plus loin derrière
const file = [autre('b', -2.5), autre('c', -5), autre('d', -7.5)];

describe('UF 6.4 — où il se croit dans son groupe (sa lecture, UF 6.2)', () => {
  it('la part de plus forts que lui moins la part de plus faibles, parmi ceux qu’il voit et qu’il a jugés ; 0 s’il ne sait rien', () => {
    expect(faiblesseCrue(croyances(file))).toBe(0);
    // b et c plus forts, d plus faible, e plus fort mais hors de vue, un inconnu qui ne compte pas
    const c = croyances([...file, autre('f', -10)], [avis('b', 'plus_fort'), avis('c', 'plus_fort'), avis('d', 'plus_faible'), avis('e', 'plus_fort'), avis('f', 'inconnu')]);
    expect(faiblesseCrue(c)).toBeCloseTo(1 / 3, 9);
    expect(faiblesseCrue(croyances(file, file.map((a) => avis(a.id, 'plus_fort'))))).toBe(1);
    expect(faiblesseCrue(croyances(file, file.map((a) => avis(a.id, 'plus_faible'))))).toBe(-1);
  });
});

describe('UF 6.4 — son tour : il le cède quand ses jambes ont chargé ; le plus faible plus tôt, le plus fort plus tard', () => {
  const cede = (lecture: EstimationAutre[], charge: number, enTete_s: number): boolean =>
    deciderRelais(croyances(file, lecture, { charge, enTete_s }), true, true, null, libre).relais !== null;
  const faible = file.map((a) => avis(a.id, 'plus_fort'));
  const fort = file.map((a) => avis(a.id, 'plus_faible'));

  it('sans avis sur les autres : à pleine charge, après `tourMini_s` ; il fait signe à celui qui est dans sa roue et s’écarte', () => {
    expect(cede([], RELAIS.chargeTour_ratio * 0.95, RELAIS.tourMini_s + 10)).toBe(false);
    expect(cede([], RELAIS.chargeTour_ratio, RELAIS.tourMini_s - 1)).toBe(false);
    const r = deciderRelais(croyances(file, [], { charge: 1, enTete_s: RELAIS.tourMini_s }), true, true, null, libre);
    expect(r.relais?.id).toBe('b');
    expect(Math.abs(r.relais?.decalage_m ?? 0)).toBeCloseTo(RELAIS.ecartCote_m, 9);
    expect(r.raison?.code).toBe('ceder_le_relais');
  });

  it('celui qui se croit le plus faible cède à 60 % de la charge et du temps ; le plus fort mène jusqu’à 140 %', () => {
    const k = RELAIS.tourSelonForce_ratio;
    expect(cede(faible, (1 - k) * RELAIS.chargeTour_ratio, (1 - k) * RELAIS.tourMini_s)).toBe(true);
    expect(cede([], (1 - k) * RELAIS.chargeTour_ratio, (1 - k) * RELAIS.tourMini_s)).toBe(false);
    expect(cede(fort, 1.3, 40)).toBe(false);
    expect(cede(fort, (1 + k) * RELAIS.chargeTour_ratio, (1 + k) * RELAIS.tourMini_s)).toBe(true);
  });

  it('personne dans sa roue, ou une montée (sous `vitesseMinRelais`) : il ne cède rien', () => {
    expect(deciderRelais(croyances([autre('b', -8)], [], { charge: 1.5, enTete_s: 100 }), true, true, null, libre).relais).toBeNull();
    const montee = croyances(file, [], { charge: 1.5, enTete_s: 100 });
    expect(deciderRelais({ ...montee, soi: { ...montee.soi, vitesse_m_s: RELAIS.vitesseMinRelais_m_s - 0.5 } }, true, true, null, libre).relais).toBeNull();
  });
});

describe('UF 6.4 — la fin du signe', () => {
  it('relayé par celui qu’il a invité, ou par un autre : il se remet à l’abri ; personne au bout de `attenteRelais_s` : il reprend sa route et s’en souvient', () => {
    const precedent = { id: 'b', decalage_m: 1.2, depuis_s: 590 };
    const passeParC = deciderRelais(croyances([autre('b', -2.5, -1.2), autre('c', 3, -1.2)], [], {}, 600), true, false, precedent, libre);
    expect(passeParC.relais).toBeNull();
    expect(passeParC.raison?.code).toBe('relais_passe');
    expect(passeParC.raison?.explication).toMatch(/^c a pris le relais/);
    const attend = deciderRelais(croyances(file, [], {}, 600), true, true, precedent, libre);
    expect(attend.relais?.id).toBe('b');
    const t = 590 + RELAIS.attenteRelais_s;
    const abandon = deciderRelais(croyances(file, [], {}, t), true, true, precedent, libre);
    expect(abandon.relais).toBeNull();
    expect(abandon.raison?.code).toBe('relais_abandonne');
    expect(abandon.refuse_s).toBe(t);
  });
});

describe('UF 6.4 — celui qui ne relaie pas', () => {
  it('devant, il fait signe tout de suite à un suiveur qu’il a déjà vu mener ; à celui qui n’a jamais mené, rien ; refusé, il attend `relanceRefus_s`', () => {
    const jamaisMene = [avis('b', 'egal', 0)];
    const aMene = [avis('b', 'egal', RELAIS.tourMini_s + 10)];
    expect(deciderRelais(croyances(file, jamaisMene), false, true, null, libre).relais).toBeNull();
    const r = deciderRelais(croyances(file, aMene), false, true, null, libre);
    expect(r.relais?.id).toBe('b');
    expect(r.raison?.explication).toMatch(/^Je ne relaie pas/);
    expect(deciderRelais(croyances(file, aMene, {}, 600), false, true, null, libre, 600 - RELAIS.relanceRefus_s + 1).relais).toBeNull();
    expect(deciderRelais(croyances(file, aMene, {}, 600), false, true, null, libre, 600 - RELAIS.relanceRefus_s).relais?.id).toBe('b');
  });

  it('l’Intention : à force égale, celui qui se croit le plus faible cesse de collaborer, celui qui ne sait rien collabore encore', () => {
    const avec = (lecture: EstimationAutre[]) => {
      const c = croyances([autre('a', 2.5), ...file], lecture, { force: 0.25 });
      return evaluerIntention(c, [], 'premiere_evaluation', null, planifier(c)).but;
    };
    expect(avec([])).toBe('collaborer');
    expect(avec(['a', 'b', 'c', 'd'].map((id) => avis(id, 'plus_fort')))).toBe('rester_dans_le_groupe');
  });
});

describe('UF 6.4 — en course (8 coureurs de formes tirées, 15 min de plat, sans vent)', () => {
  it('ils se relaient, coude levé ; personne ne fait tout ; les plus forts mènent plus que les plus faibles', () => {
    const formes = formesTirees(1, 8);
    let partie = creerPartie(1, { type: 'plaine', longueur_m: 60_000 }, {}, { paquet_n: formes.length, formes: [...formes] });
    const m = creerMesureGroupe(60);
    let signes = 0;
    while (partie.monde.instant_s < 900) {
      partie = pas(partie, DEPENDANCES).partie;
      for (const c of partie.monde.coureurs) if (c.signeDePasser) signes++;
      m.ajouter(partie.monde.instant_s, partie.monde.coureurs.map((c) => ({
        id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s,
      })));
    }
    const b = m.bilan();
    expect(b.changementsDeTete_n).toBeGreaterThanOrEqual(10);
    expect(b.meneursDistincts_n).toBeGreaterThanOrEqual(6);
    expect(b.tempsEnTeteMax_ratio).toBeLessThan(0.4);
    expect(signes).toBeGreaterThan(100); // (des pas × coureurs : chaque relais cédé dure quelques secondes)
    // les trois plus forts et les trois plus faibles (les formes tirées, dans l'ordre des coureurs : coureur, coureur-2, ...)
    const ids = partie.monde.coureurs.map((c) => c.id);
    const parForme = ids.map((id, k) => ({ forme: formes[k] ?? 0, tete: b.tempsEnTete_ratio[id] ?? 0 })).sort((x, y) => y.forme - x.forme);
    const moyenne = (xs: { tete: number }[]): number => xs.reduce((s, x) => s + x.tete, 0) / xs.length;
    expect(moyenne(parForme.slice(0, 3))).toBeGreaterThan(2 * moyenne(parForme.slice(-3)));
  }, 60_000);
});
