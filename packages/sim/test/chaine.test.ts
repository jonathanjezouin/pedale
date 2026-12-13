import { describe, expect, it } from 'vitest';
import type { Commandes, Croyances, Observation, Percu, Volontes } from '../src/contrats/index.ts';
import { agir, interpreter, percevoir, vouloir } from '../src/esprit/index.ts';
import { EFFORT } from '../src/esprit/parametres.ts';
import { creerMonde, observer, appliquerPhysique } from '../src/monde/index.ts';
import { creerAlea, creerEtape, creerPartie, DEPENDANCES, memoireInitiale, pas } from '../src/moteur/index.ts';
import type { Dependances, Partie } from '../src/moteur/index.ts';

// ---------- Entrées écrites à la main ----------
const observation = (vitesse_m_s: number, reserve = 1): Observation => ({
  etage: 'observation',
  instant_s: 12,
  corps: { vitesse_m_s, puissanceDelivree_w: 200, fond_ratio: reserve, force_ratio: 1 },
  position: { s_m: 500, d_m: 0, capRelatif_rad: 0 },
  distanceArrivee_m: 9_500,
  routeDevant: [{ devant_m: 10, pente_ratio: 0, courbure_rad_m: 0, demiLargeurGauche_m: 3, demiLargeurDroite_m: 3 }],
  vent: { vitesse_m_s: vitesse_m_s, provenance_rad: 0 },
  coureursVisibles: [{ id: 'autre', ecartDevant_m: -20, ecartLateral_m: -1, vitesse_m_s: 9 }], // derrière lui : ces tests portent sur la manœuvre sans roue (UF 4.4)
  parcoursReconnu: null,
});
const percuDe = (o: Observation): Percu => ({ ...o, etage: 'percu' });
const memoire = memoireInitiale(0, { biaisReste_ratio: 0, appreciationForme_ratio: 0, irregularite_ratio: 0 });
const puissanceVisee = (v: Volontes): number =>
  v.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur ?? NaN;

describe('chaque étage seul, avec des entrées écrites à la main', () => {
  it('percevoir : Perçu = Observation (étiquette changée), mémoire mise à jour', () => {
    const o = observation(8);
    const r = percevoir(o, memoire.percevoir, creerAlea(1));
    expect(r.sortie.etage).toBe('percu');
    expect(r.sortie.corps).toEqual(o.corps);
    expect(r.memoire.dernierInstant_s).toBe(12);
    expect(r.raisons.length).toBeGreaterThan(0);
  });

  it('interpréter : croyances sur soi, sur le reste à parcourir et sur les autres', () => {
    const r = interpreter(percuDe(observation(10, 0.5)), memoire.interpreter);
    expect(r.sortie.etage).toBe('croyances');
    expect(r.sortie.soi.vitesse_m_s).toBe(10);
    expect(r.sortie.soi.fondEstime_ratio).toBe(0.5);
    expect(r.sortie.resteAParcourir.distance_m).toBe(9_500);
    expect(r.sortie.resteAParcourir.tempsEstime_s).toBeCloseTo(950);
    expect(r.sortie.autres).toHaveLength(1);
    // ce qu'il croit de lui : son propre modèle (pas la vérité du monde) ; le parcours qu'il ne connaît pas, il le croit plat
    expect(r.sortie.soi.seuilCru_w).toBe(EFFORT.seuil_w);
    expect(r.sortie.resteAParcourir.profil?.pente_ratio.every((x) => x === 0)).toBe(true);
  });

  const croyancesA = (v: number, reserve = 1): Croyances =>
    interpreter(percuDe(observation(v, reserve)), memoire.interpreter).sortie;

  it('vouloir : trois niveaux ; il fait son plan et en donne la puissance, avec la raison nommée', () => {
    const r = vouloir(croyancesA(8), memoire.vouloir);
    expect(r.sortie.objectif.niveau).toBe('objectif');
    expect(r.sortie.intention.niveau).toBe('intention');
    expect(r.sortie.manoeuvre.niveau).toBe('manoeuvre');
    expect(r.sortie.plan).not.toBeNull();
    expect(r.sortie.objectif.but).toBe('finir_selon_mon_plan');
    // (l'autre, 20 m derrière lui, est à portée de roue : il roule avec lui ; depuis l'UF 6.1, l'intention le nomme « rester dans le groupe », avec le même
    // cadre qu'avant, où elle s'appelait « suivre mon plan » ; depuis l'UF 6.4, avec toute sa force, il collabore : derrière lui, rien ne change)
    expect(r.sortie.intention.but).toBe('collaborer');
    expect(r.sortie.manoeuvre.but).toBe('tenir_mon_plan');
    expect(r.sortie.manoeuvre.raisons.map((x) => x.code)).toContain('puissance_du_plan');
    expect(puissanceVisee(r.sortie)).toBeGreaterThan(100);
  });

  it('vouloir : presque arrêté, il pédale plus que son plan pour relancer (il ne reste pas planté)', () => {
    const arrete = vouloir(croyancesA(0), memoire.vouloir).sortie, lance = vouloir(croyancesA(8), memoire.vouloir).sortie;
    expect(puissanceVisee(arrete)).toBeGreaterThan(puissanceVisee(lance) + 20);
    expect(puissanceVisee(arrete)).toBeLessThanOrEqual(arrete.intention.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max ?? 0); // dans son cadre
  });

  it('vouloir : la puissance visée reste dans le cadre ; réserve vide : l’impossibilité de l’intention remonte et l’objectif ne force plus', () => {
    const c = croyancesA(0, 0); // à l'arrêt, réserve vide
    const r = vouloir(c, memoire.vouloir);
    expect(puissanceVisee(r.sortie)).toBeLessThanOrEqual(r.sortie.intention.cadre.find((b) => b.grandeur === 'puissanceVisee_w')?.max ?? 0);
    expect(r.sortie.intention.impossibilite?.code).toBe('reserve_vide');
    expect(r.sortie.objectif.but).toBe('finir_sans_forcer');
    expect(r.sortie.objectif.raisons.map((x) => x.code)).toContain('reevaluation:impossibilite_remontee');
  });

  it('agir : traduit la manœuvre en commandes', () => {
    const v = vouloir(croyancesA(8), memoire.vouloir).sortie;
    const r = agir(v, memoire.agir);
    expect(r.sortie.etage).toBe('commandes');
    expect(r.sortie.puissanceVisee_w).toBe(puissanceVisee(v));
    expect(Math.abs(r.sortie.positionLateraleVisee_m)).toBeLessThanOrEqual(0.9); // libre : il flâne autour du centre (UF 3.7)
    expect(r.sortie.freinage_ratio).toBe(0);
  });
});

describe('le monde cache ce que l’Observation n’expose pas', () => {
  const chaine = (o: Observation) => {
    const p = percevoir(o, memoire.percevoir, creerAlea(1)).sortie;
    const c = interpreter(p, memoire.interpreter).sortie;
    return { p, c };
  };
  const monde = creerMonde(creerEtape(1, 'plaine', 100_000));
  const [moi] = monde.coureurs;
  if (!moi) throw new Error('monde témoin sans coureur');

  it('changer un état caché ne change ni l’Observation, ni le Perçu, ni les Croyances', () => {
    const autre = { ...monde, coureurs: [{ ...moi, masse_kg: 120, puissanceMax_w: 900 }] };
    const a = observer(monde, 'coureur');
    const b = observer(autre, 'coureur');
    expect(b).toEqual(a);
    expect(chaine(b)).toEqual(chaine(a));
  });

  it('témoin positif : changer un état exposé (la vitesse) change bien l’Observation', () => {
    const autre = { ...monde, coureurs: [{ ...moi, vitesse_m_s: 5 }] };
    expect(observer(autre, 'coureur')).not.toEqual(observer(monde, 'coureur'));
  });
});

// ---------- Pureté : rien n’est modifié, sur 1 000 pas ----------
const instantane = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) => (v instanceof Map ? [...v.entries()] : v));

function geler<T>(x: T): T {
  if (typeof x === 'object' && x !== null && !Object.isFrozen(x)) {
    Object.freeze(x);
    for (const v of Object.values(x)) geler(v);
  }
  return x;
}

/** Enveloppe une fonction : fige ses arguments (toute écriture lève une erreur) et vérifie qu’ils sont identiques après l’appel. */
function surveiller<A extends unknown[], R>(nom: string, f: (...a: A) => R, journal: string[]): (...a: A) => R {
  return (...args: A): R => {
    const avant = instantane(args.filter((a) => typeof a !== 'function' && !(typeof a === 'object' && a !== null && 'suivant' in a)));
    args.forEach((a) => { if (!(typeof a === 'object' && a !== null && 'suivant' in a)) geler(a); });
    journal.push(nom);
    const r = f(...args);
    const apres = instantane(args.filter((a) => typeof a !== 'function' && !(typeof a === 'object' && a !== null && 'suivant' in a)));
    expect(apres, `${nom} a modifié ses entrées`).toBe(avant);
    return r;
  };
}

function depSurveillees(journal: string[]): Dependances {
  const d = DEPENDANCES;
  return {
    observer: surveiller('observer', d.observer, journal),
    percevoir: surveiller('percevoir', d.percevoir, journal),
    interpreter: surveiller('interpreter', d.interpreter, journal),
    vouloir: surveiller('vouloir', d.vouloir, journal),
    agir: surveiller('agir', d.agir, journal),
    physique: surveiller('physique', d.physique, journal),
  };
}

describe('pureté des étages et de la physique', () => {
  it('aucune fonction ne modifie ses entrées sur 1 000 pas', () => {
    const journal: string[] = [];
    const dep = depSurveillees(journal);
    let partie: Partie = creerPartie(1);
    for (let i = 0; i < 1000; i++) partie = pas(partie, dep).partie;
    expect(partie.monde.instant_s).toBeCloseTo(250);
    expect(journal.length).toBe(6 * 1000);
  });

  it('la physique ne modifie pas le monde qu’elle reçoit', () => {
    const monde = geler(creerMonde(creerEtape(1, 'plaine', 100_000)));
    const cmd: Commandes = { etage: 'commandes', instant_s: 0, puissanceVisee_w: 300, positionLateraleVisee_m: 1, freinage_ratio: 0 };
    const suivant = appliquerPhysique(monde, new Map([['coureur', cmd]]), 0.25);
    expect(suivant).not.toBe(monde);
    expect(suivant.coureurs[0]?.vitesse_m_s).toBeGreaterThan(0);
    expect(monde.coureurs[0]?.vitesse_m_s).toBe(0);
  });
});

describe('le moteur', () => {
  it('un pas appelle les quatre étages dans l’ordre, puis la physique', () => {
    const journal: string[] = [];
    const d = DEPENDANCES;
    const trace = <A extends unknown[], R>(nom: string, f: (...a: A) => R) => (...a: A): R => { journal.push(nom); return f(...a); };
    const dep: Dependances = {
      observer: trace('observer', d.observer),
      percevoir: trace('percevoir', d.percevoir),
      interpreter: trace('interpreter', d.interpreter),
      vouloir: trace('vouloir', d.vouloir),
      agir: trace('agir', d.agir),
      physique: trace('physique', d.physique),
    };
    pas(creerPartie(1), dep);
    expect(journal).toEqual(['observer', 'percevoir', 'interpreter', 'vouloir', 'agir', 'physique']);
  });

  it('chantier 3 bis : le moteur ne touche à aucune sortie d’étage ; la physique reçoit exactement les Commandes d’Agir (même objet), produites à partir des Volontés de Vouloir (même objet)', () => {
    let recues: ReadonlyMap<string, Commandes> | null = null;
    let produitesParAgir: Commandes | null = null;
    let volontesDeVouloir: Volontes | null = null;
    const dep: Dependances = {
      ...DEPENDANCES,
      vouloir: (c, m) => { const r = DEPENDANCES.vouloir(c, m); volontesDeVouloir = r.sortie; return r; },
      agir: (v, m) => { expect(v).toBe(volontesDeVouloir); const r = DEPENDANCES.agir(v, m); produitesParAgir = r.sortie; return r; },
      physique: (monde, cmd, dt) => { recues = cmd; return DEPENDANCES.physique(monde, cmd, dt); },
    };
    let partie = creerPartie(4, { type: 'montagne', longueur_m: 20_000 });
    for (let i = 0; i < 300; i++) {
      const r = pas(partie, dep);
      partie = r.partie;
      expect((recues as ReadonlyMap<string, Commandes> | null)?.get('coureur')).toBe(produitesParAgir);
      expect(r.traces[0]?.source).toBe('ia');
      expect(r.traces[0]?.vouloir.produit).toBe(volontesDeVouloir);
    }
    expect(Object.keys(DEPENDANCES).sort()).toEqual(['agir', 'interpreter', 'observer', 'percevoir', 'physique', 'vouloir']);
  });

  it('UF 3b.2 : le moteur n’écrit rien du monde dans la mémoire du coureur ; le profil reconnu vient de l’Observation, Percevoir le transmet tel quel (même objet), Interpréter le garde ; rien n’est recopié à chaque pas', () => {
    const partie0 = creerPartie(4, { type: 'montagne', longueur_m: 20_000 });
    const m0 = partie0.memoires['coureur'];
    expect(m0?.interpreter.parcours).toBeNull();
    expect(m0?.interpreter.parcoursCru).toBeNull();
    expect(m0?.vouloir.plan).toBeNull();
    const reconnu = partie0.monde.coureurs[0]?.parcoursReconnu;
    expect(reconnu?.longueur_m).toBe(20_000);
    let partie = partie0;
    for (let i = 0; i < 50; i++) {
      const r = pas(partie, DEPENDANCES);
      partie = r.partie;
      const t = r.traces[0];
      expect(t?.percevoir.recu).toMatchObject({ etage: 'observation' });
      expect((t?.percevoir.recu as Observation).parcoursReconnu).toBe(reconnu);
      expect((t?.percevoir.produit as Percu).parcoursReconnu).toBe(reconnu);
      expect(partie.memoires['coureur']?.interpreter.parcours).toBe(reconnu);
      expect((t?.interpreter.produit as Croyances).resteAParcourir.profil).toBe(reconnu);
    }
    // Sans reconnaissance, l'Observation ne donne rien et le coureur se figure l'étape plate.
    const inconnu = pas(creerPartie(4, { type: 'montagne', longueur_m: 20_000 }, { profil: 'inconnu' }), DEPENDANCES);
    expect((inconnu.traces[0]?.percevoir.recu as Observation).parcoursReconnu).toBeNull();
    expect(inconnu.partie.memoires['coureur']?.interpreter.parcoursCru?.pente_ratio.every((x) => x === 0)).toBe(true);
  });

  it('UF 3b.2 : un profil déformé dans l’Observation change le plan, preuve que le coureur n’a pas d’autre source', () => {
    const planApres = (deformer: (o: Observation) => Observation): number[] => {
      const dep: Dependances = { ...DEPENDANCES, observer: (monde, id) => deformer(DEPENDANCES.observer(monde, id)) };
      const r = pas(creerPartie(4, { type: 'montagne', longueur_m: 20_000 }), dep);
      return [...(r.partie.memoires['coureur']?.vouloir.plan?.puissance_w ?? [])];
    };
    const vrai = planApres((o) => o);
    const aplati = planApres((o) => (o.parcoursReconnu ? { ...o, parcoursReconnu: { ...o.parcoursReconnu, pente_ratio: o.parcoursReconnu.pente_ratio.map(() => 0) } } : o));
    expect(vrai.length).toBeGreaterThan(0);
    expect(aplati.length).toBe(vrai.length);
    const ecart = Math.max(...vrai.map((x, k) => Math.abs(x - (aplati[k] ?? 0))));
    expect(ecart).toBeGreaterThan(20);
  });

  it('chaque décision laisse une trace complète, avec perçu et réel côte à côte', () => {
    const { traces } = pas(creerPartie(1), DEPENDANCES);
    expect(traces).toHaveLength(1);
    const t = traces[0];
    if (!t) throw new Error('pas de trace');
    for (const e of [t.percevoir, t.interpreter, t.vouloir, t.agir]) {
      expect(e.resume.length).toBeGreaterThan(0);
      expect(e.raisons.length).toBeGreaterThan(0);
    }
    expect(t.percevoir.produit).toBe(t.interpreter.recu);
    expect(t.vouloir.produit).toBe(t.agir.recu);
    expect(t.ecartsPercuReel.map((e) => e.grandeur)).toEqual(['vitesse', 'fond']);
  });

  it('sur le plat, le coureur avance et se stabilise près de la vitesse que son plan prévoit', () => {
    const vraie = creerEtape(1, 'plaine', 100_000);
    const plate = { ...vraie, lire: (s: number) => ({ ...vraie.lire(s), pente_ratio: 0 }) };
    let partie: Partie = { ...creerPartie(1, undefined, { profil: 'inconnu' }), monde: creerMonde(plate) }; // une étape vraiment plate, qu'il croit plate
    let prevue = NaN;
    for (let i = 0; i < 1_200; i++) {
      const r = pas(partie, DEPENDANCES);
      partie = r.partie;
      const v = r.traces[0]?.vouloir.produit;
      if (v?.etage === 'volontes') prevue = v.intention.visees.find((x) => x.grandeur === 'vitesseVisee_m_s')?.valeur ?? NaN;
    }
    const c = partie.monde.coureurs[0];
    expect(c?.position.s_m).toBeGreaterThan(2_000);
    expect(Math.abs((c?.vitesse_m_s ?? 0) - prevue) / prevue).toBeLessThan(0.05);
  });

  it('même seed => exactement les mêmes traces', () => {
    const jouer = (graine: number) => {
      let partie = creerPartie(graine);
      const toutes: unknown[] = [];
      for (let i = 0; i < 200; i++) {
        const r = pas(partie, DEPENDANCES);
        partie = r.partie;
        toutes.push(r.traces);
      }
      return JSON.stringify(toutes);
    };
    expect(jouer(7)).toBe(jouer(7));
  });
});

describe('UF 3b.5 — un peloton de 20 coureurs : chacun refait son plan à son rythme', () => {
  it('20 coureurs sur 20 km vallonnés, 10 minutes : tous planifient au départ, puis jamais plus de 2 plans par pas, et chacun refait le sien toutes les 30 s', () => {
    let p = creerPartie(4, { type: 'vallonne', longueur_m: 20_000 }, {}, 20);
    expect(new Set(p.monde.coureurs.map((c) => c.id)).size).toBe(20);
    expect(new Set(p.monde.coureurs.map((c) => c.parcoursReconnu)).size).toBe(1); // le même profil reconnu : le calcul de l'un sert aux autres
    const parCoureur = new Map<string, number>();
    let premierPas = 0, auPlus = 0;
    for (let n = 0; n < 2_400; n++) {
      const r = pas(p, DEPENDANCES);
      p = r.partie;
      const plans = r.traces.filter((t) => {
        const v = t.vouloir.produit as Volontes;
        return v.plan !== null && v.plan.planifieA_s === v.instant_s;
      });
      for (const t of plans) parCoureur.set(t.coureurId, (parCoureur.get(t.coureurId) ?? 0) + 1);
      if (n === 0) premierPas = plans.length; else auPlus = Math.max(auPlus, plans.length);
    }
    expect(premierPas).toBe(20); // au départ, chacun fait son premier plan (le seul pas où ils planifient tous)
    expect(auPlus).toBeLessThanOrEqual(2);
    for (const nb of parCoureur.values()) expect(nb).toBeGreaterThanOrEqual(19); // 600 s : le premier plan, puis au moins 18 autres
  }, 60_000);
});
