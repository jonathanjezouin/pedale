import { describe, expect, it } from 'vitest';
import { positionAffichee } from '../src/banc/affichage.ts';
import { arrondiHaut, pasRond } from '../src/banc/graphiques.ts';
import {
  DIRECTIONS_VENT, ECART_MAX_M, FORMES, NOMBRES_COUREURS, SILLAGE_MAX_POURCENT, FORME_SECOND_MAX_POURCENT, KM_MAX, KM_MIN, MULTIPLICATEURS, REGLAGES_DEFAUT, VENT_MAX_KMH, ZOOMS, departsDuBanc, ecrireReglages, lireReglages, normaliser, provenanceRad,
} from '../src/banc/reglages.ts';
import { arbitrageLisible, groupeLisible, intentionLisible, lectureLisible, lireGroupe } from '../src/banc/groupe.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, profilsMeles, type Volontes } from '@pedale/sim';
import { CAPACITE_SERIE, PAS_ECHANTILLON_S, Serie, type Echantillon } from '../src/banc/serie.ts';
import { provenanceLisible, ventRessentiLisible } from '../src/format.ts';
import {
  ZOOM_AUTO_MAX_PX_M, ZOOM_AUTO_MIN_PX_M, ecartLisible, groupesSurLaRoute, intentionCourte, nomDuGroupe, roleDuCoureur, zoomAuto, mecontentementCourt,
} from '../src/banc/course.ts';
import { ZOOM_MIN_SILHOUETTE_PX_M } from '../src/coureurs/dessin.ts';

// UF 3.4 — Banc d'essai : mémoire bornée des courbes, réglages de l'essai, mise en forme.

const point = (t_s: number, s_m = t_s * 10): Echantillon => ({
  t_s, s_m, vitesse_m_s: 10, puissance_w: 250, seuil_w: 280, limite_m_s: 25, force_ratio: 1, fond_ratio: 1, travail_j: 250 * t_s, altitude_m: 100, pente_ratio: 0,
});
const n = (s: string): string => s.replace(/[  ]/g, ' ');

describe('banc d’essai : mémoire des courbes (Serie)', () => {
  it('garde le premier point, puis un point par pas d’échantillonnage', () => {
    const s = new Serie(100);
    expect(s.ajouter(point(0))).toBe(true);
    expect(s.ajouter(point(0.25))).toBe(false);
    expect(s.ajouter(point(0.75))).toBe(false);
    expect(s.ajouter(point(PAS_ECHANTILLON_S))).toBe(true);
    expect(s.ajouter(point(1.5))).toBe(false);
    expect(s.ajouter(point(2))).toBe(true);
    expect(s.tous.map((p) => p.t_s)).toEqual([0, 1, 2]);
  });

  it('un point forcé est toujours gardé ; à la même date il remplace le précédent', () => {
    const s = new Serie(100);
    s.ajouter(point(0)); s.ajouter(point(1));
    expect(s.ajouter(point(1.2), true)).toBe(true);
    expect(s.ajouter(point(1.2, 99), true)).toBe(true);
    expect(s.tous.map((p) => p.t_s)).toEqual([0, 1, 1.2]);
    expect(s.dernier?.s_m).toBe(99);
  });

  it('ne dépasse jamais sa capacité, quelle que soit la durée de l’essai (6 h en pas de 0,25 s, 100 points)', () => {
    const s = new Serie(100);
    const fin = 6 * 3600;
    let maxVu = 0;
    for (let t = 0; t <= fin; t += 0.25) { s.ajouter(point(t)); maxVu = Math.max(maxVu, s.longueur_n); }
    expect(maxVu).toBeLessThanOrEqual(101); // 100 plus le point qui vient d'être ajouté, avant allègement
    expect(s.longueur_n).toBeLessThanOrEqual(100);
    expect(s.longueur_n).toBeGreaterThan(50); // et la série n'est pas vidée pour autant
    expect(s.pasCourant_s).toBeGreaterThan(PAS_ECHANTILLON_S); // le pas a doublé plusieurs fois
  });

  it('allégée, la série couvre toujours tout l’essai : départ conservé, dernier point proche de la fin, dates strictement croissantes, pas régulier', () => {
    const s = new Serie(64);
    const fin = 20_000;
    for (let t = 0; t <= fin; t += 1) s.ajouter(point(t));
    const t = s.tous.map((p) => p.t_s);
    expect(t[0]).toBe(0);
    expect(fin - (t[t.length - 1] as number)).toBeLessThanOrEqual(s.pasCourant_s);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1] as number);
    const ecarts = t.slice(1).map((x, i) => x - (t[i] as number));
    expect(Math.max(...ecarts)).toBeLessThanOrEqual(2 * s.pasCourant_s);
  });

  it('l’allègement garde toujours le dernier point, que le nombre de points soit pair ou impair', () => {
    for (const capacite of [5, 6, 7, 8]) {
      const s = new Serie(capacite);
      for (let t = 0; t < 200; t++) {
        s.ajouter(point(t), true); // forcé : chaque point est proposé comme dernier
        expect(s.dernier?.t_s).toBe(t);
        expect(s.longueur_n).toBeLessThanOrEqual(capacite);
      }
    }
  });

  it('plusProche : trouve le point le plus proche d’une distance (comparé à une recherche exhaustive, 2 000 requêtes, avec des paliers)', () => {
    const s = new Serie(500);
    let d = 0;
    for (let t = 0; t < 400; t++) { d += t % 50 < 10 ? 0 : (t % 7) + 1; s.ajouter(point(t, d)); } // la distance ne décroît jamais, avec des arrêts
    const dist = s.tous.map((p) => p.s_m);
    for (let q = 0; q < 2_000; q++) {
      const cible = (q / 2_000) * (d + 20) - 10;
      const i = s.plusProche(cible);
      const meilleur = Math.min(...dist.map((x) => Math.abs(x - cible)));
      expect(Math.abs(dist[i] as number - cible)).toBeCloseTo(meilleur, 9);
    }
    expect(new Serie(10).plusProche(5)).toBe(-1);
  });

  it('vider remet la série et le pas à zéro', () => {
    const s = new Serie(8);
    for (let t = 0; t < 100; t++) s.ajouter(point(t));
    expect(s.pasCourant_s).toBeGreaterThan(PAS_ECHANTILLON_S);
    s.vider();
    expect(s.longueur_n).toBe(0);
    expect(s.pasCourant_s).toBe(PAS_ECHANTILLON_S);
    expect(s.dernier).toBeUndefined();
    expect(() => new Serie(2)).toThrow();
    expect(CAPACITE_SERIE).toBeGreaterThan(1_000);
  });
});

describe('banc d’essai : réglages de l’essai', () => {
  it('valeurs hors bornes ou inconnues : ramenées à des réglages valides', () => {
    const r = normaliser({ type: 'inconnu' as never, km: 5_000, graine: -4, ventKmh: 900, direction: 'ZZ' as never, multiplicateur: 3, zoom: 3 });
    expect(r).toEqual({ ...REGLAGES_DEFAUT, km: KM_MAX, graine: 0, ventKmh: VENT_MAX_KMH });
    expect(normaliser({ km: 1, ventKmh: -3 })).toMatchObject({ km: KM_MIN, ventKmh: 0 });
    expect(normaliser({ km: Number.NaN })).toEqual(REGLAGES_DEFAUT);
    expect(normaliser({})).toEqual(REGLAGES_DEFAUT);
  });

  it('adresse : aller-retour exact, pour chaque multiplicateur et chaque direction', () => {
    for (const k of MULTIPLICATEURS) {
      for (const d of DIRECTIONS_VENT) {
        const r = normaliser({ type: 'montagne', km: 120, graine: 77, ventKmh: 25, direction: d.cle, multiplicateur: k });
        expect(lireReglages(ecrireReglages(r))).toEqual(r);
      }
    }
    for (const zoom of ZOOMS) {
      const r = normaliser({ type: 'montagne', zoom });
      expect(lireReglages(ecrireReglages(r))).toEqual(r);
    }
  });

  it('UF 4.2 : deux coureurs, écart et forme du second ; bornés ; aller-retour par l’adresse ; seul, l’adresse ne change pas', () => {
    const r = normaliser({ coureurs: 2, ecartSecond_m: -55, formeSecond_pourcent: 7 });
    expect(lireReglages(ecrireReglages(r))).toEqual(r);
    expect(normaliser({ coureurs: 5, ecartSecond_m: 9_999, formeSecond_pourcent: -99 })).toMatchObject({ coureurs: REGLAGES_DEFAUT.coureurs, ecartSecond_m: ECART_MAX_M, formeSecond_pourcent: -FORME_SECOND_MAX_POURCENT });
    expect(ecrireReglages(REGLAGES_DEFAUT)).not.toMatch(/[?&](n|ecart|forme)=/);
    expect(departsDuBanc(REGLAGES_DEFAUT)).toEqual([{}]);
    // celui de derrière part de la ligne ; le premier à droite, le second à gauche ; seul le second a une forme
    expect(departsDuBanc(normaliser({ coureurs: 2, ecartSecond_m: 40, formeSecond_pourcent: -5 }))).toEqual([{ s_m: 0, d_m: -1 }, { s_m: 40, d_m: 1, forme_ratio: -0.05 }]);
    expect(departsDuBanc(normaliser({ coureurs: 2, ecartSecond_m: -40, formeSecond_pourcent: 5 }))).toEqual([{ s_m: 40, d_m: -1 }, { s_m: 0, d_m: 1, forme_ratio: 0.05 }]);
  });

  it('UF 5.1 : 4, 8 ou 20 coureurs partent en paquet, formes identiques ou variées (tirées de la graine) ; aller-retour par l’adresse', () => {
    expect(NOMBRES_COUREURS).toEqual([1, 2, 4, 8, 20, 50]); // (UF 5.13 : 50, le peloton)
    expect(REGLAGES_DEFAUT.formes).toBe('identiques');
    for (const n of [4, 8, 20, 50]) for (const formes of FORMES) {
      const r = normaliser({ coureurs: n, formes, graine: 7 });
      expect(lireReglages(ecrireReglages(r))).toEqual(r);
      expect(ecrireReglages(r)).not.toMatch(/[?&](ecart|forme)=/);
      expect(departsDuBanc(r)).toEqual({ paquet_n: n, formes: formes === 'variees' ? formesTirees(7, n) : [] });
    }
    expect(ecrireReglages(normaliser({ coureurs: 8 }))).not.toMatch(/formes=/);
    expect(lireReglages('#banc?n=8&formes=v').formes).toBe('variees');
    expect(lireReglages('#banc?n=8&formes=x').formes).toBe('identiques');
  });

  it('UF 6.16 : profils mêlés dans le paquet ; aller-retour par l’adresse ; rien sans paquet', () => {
    expect(REGLAGES_DEFAUT.profils).toBe('polyvalents');
    const r = normaliser({ coureurs: 8, profils: 'meles', graine: 3 });
    expect(ecrireReglages(r)).toMatch(/&profils=m/);
    expect(lireReglages(ecrireReglages(r))).toEqual(r);
    expect(departsDuBanc(r)).toEqual({ paquet_n: 8, formes: [], profils: profilsMeles(8) });
    expect(ecrireReglages(normaliser({ coureurs: 8 }))).not.toMatch(/profils=/);
    expect(normaliser({ coureurs: 2, profils: 'meles' }).profils).toBe('polyvalents');
  });

  it('UF 5.5 : un coureur faible dans le paquet (forme −20 %), à un rang choisi ; aller-retour par l’adresse ; rien sans paquet', () => {
    const r = normaliser({ coureurs: 20, faible: 9, graine: 3 });
    expect(lireReglages(ecrireReglages(r))).toEqual(r);
    expect(ecrireReglages(r)).toMatch(/&faible=9/);
    const d = departsDuBanc(r);
    if (!('paquet_n' in d)) throw new Error('pas de paquet');
    expect(d.formes?.length).toBe(20);
    expect(d.formes?.[8]).toBe(-0.2);
    expect(d.formes?.filter((f) => f !== 0)).toEqual([-0.2]);
    const v = departsDuBanc(normaliser({ coureurs: 8, faible: 2, formes: 'variees', graine: 7 }));
    if (!('paquet_n' in v)) throw new Error('pas de paquet');
    expect(v.formes?.[1]).toBe(-0.2);
    expect(v.formes?.[0]).toBe(formesTirees(7, 8)[0]);
    expect(normaliser({ coureurs: 2, faible: 1 }).faible).toBe(0);
    expect(normaliser({ coureurs: 8, faible: 30 }).faible).toBe(8);
    expect(ecrireReglages(normaliser({ coureurs: 8 }))).not.toMatch(/faible=/);
  });

  it('UF 5.1 : la lecture « Groupe », depuis les positions (un trou d’une seconde fait un nouveau groupe)', () => {
    const c = (id: string, s_m: number, abri_ratio = 0) => ({ id, s_m, vitesse_m_s: 10, abri_ratio, arrivee_s: null });
    const cs = [c('coureur-3', 100), c('coureur', 97.75, 0.38), c('coureur-2', 95.5, 0.48), c('coureur-4', 50)];
    const l = lireGroupe(cs, 'coureur');
    expect(l.groupes_n).toBe(2);
    expect(l.principal.map((x) => x.id)).toEqual(['coureur-3', 'coureur', 'coureur-2']);
    expect(l.longueur_m).toBeCloseTo(4.5 + 1.75, 9);
    expect(l.abriMoyen_ratio).toBeCloseTo(0.43, 9);
    expect(groupeLisible(l, 'coureur')).toBe('2 groupes · le principal : 3 coureurs sur 6 m, mené par coureur-3, abri moyen 43 % · coureur : 2e sur 3 du 1er groupe');
    expect(groupeLisible(lireGroupe(cs, 'coureur-4'), 'coureur-4')).toMatch(/coureur-4 : seul, 2e groupe sur la route$/);
    expect(lireGroupe([...cs, { ...c('coureur-5', 99), arrivee_s: 10 }], 'coureur').principal).toHaveLength(3); // un arrivé ne compte plus
  });

  it('UF 4.5 : le curseur du sillage (%, par pas de 10, de 0 à 100) ; aller-retour par l’adresse ; à 0 (par défaut), l’adresse ne change pas', () => {
    expect(REGLAGES_DEFAUT.sillage_pourcent).toBe(0);
    expect(ecrireReglages(REGLAGES_DEFAUT)).not.toMatch(/sillage=/);
    const r = normaliser({ coureurs: 2, sillage_pourcent: 60 });
    expect(ecrireReglages(r)).toMatch(/&sillage=60$/);
    expect(lireReglages(ecrireReglages(r))).toEqual(r);
    expect(normaliser({ sillage_pourcent: 64 }).sillage_pourcent).toBe(60);
    expect(normaliser({ sillage_pourcent: 250 }).sillage_pourcent).toBe(SILLAGE_MAX_POURCENT);
    expect(normaliser({ sillage_pourcent: -5 }).sillage_pourcent).toBe(0);
    expect(lireReglages('#banc?type=plaine&sillage=30').sillage_pourcent).toBe(30);
  });

  it('chantier 3 bis : le coureur est autonome, il n’y a plus de réglage de puissance, de ligne ni d’effort ; les anciennes adresses restent lisibles', () => {
    expect(Object.keys(REGLAGES_DEFAUT).sort()).toEqual(['direction', 'graine', 'km', 'multiplicateur', 'type', 'ventKmh', 'zoom', 'coureurs', 'ecartSecond_m', 'formeSecond_pourcent', 'sillage_pourcent', 'formes', 'faible', 'profils'].sort());
    expect(lireReglages('#banc?type=montagne&p=400&l=course&g=main&k=16')).toEqual({ ...REGLAGES_DEFAUT, type: 'montagne', multiplicateur: 16 });
    expect(ecrireReglages(REGLAGES_DEFAUT)).not.toMatch(/[?&](p|l|g)=/);
  });

  it('adresse vide, partielle ou abîmée : réglages par défaut, sans erreur', () => {
    expect(lireReglages('')).toEqual(REGLAGES_DEFAUT);
    expect(lireReglages('#banc')).toEqual(REGLAGES_DEFAUT);
    expect(lireReglages('#banc?km=abc&p=&type=nimporte&k=7')).toEqual(REGLAGES_DEFAUT);
    expect(lireReglages('#banc?k=4')).toEqual({ ...REGLAGES_DEFAUT, multiplicateur: 4 });
  });

  it('directions du vent : l’est est à 0 rad, le nord à π/2, huit directions distinctes', () => {
    expect(provenanceRad('E')).toBe(0);
    expect(provenanceRad('N')).toBeCloseTo(Math.PI / 2, 12);
    expect(provenanceRad('O')).toBeCloseTo(Math.PI, 12);
    expect(provenanceRad('S')).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(new Set(DIRECTIONS_VENT.map((d) => d.rad)).size).toBe(8);
  });
});

describe('banc d’essai : mise en forme', () => {
  it('le vent ressenti se décrit de face, de côté (gauche ou droite) et de dos', () => {
    expect(provenanceLisible(0)).toBe('de face');
    expect(provenanceLisible(0.2)).toBe('de face');
    expect(provenanceLisible(Math.PI / 2)).toBe('de côté (gauche)');
    expect(provenanceLisible(-Math.PI / 2)).toBe('de côté (droite)');
    expect(provenanceLisible(Math.PI)).toBe('de dos');
    expect(provenanceLisible(-Math.PI)).toBe('de dos');
    expect(provenanceLisible(Math.PI / 4)).toBe('de trois quarts face (gauche)');
    expect(provenanceLisible((-3 * Math.PI) / 4)).toBe('de trois quarts dos (droite)');
    expect(n(ventRessentiLisible(10, 0))).toBe('36,0 km/h, de face');
  });

  it('graduations rondes (1, 2 ou 5 × 10^k) et arrondis des échelles', () => {
    expect(pasRond(1000, 3)).toBe(500);
    expect(pasRond(100, 3)).toBe(50);
    expect(pasRond(60, 3)).toBe(20);
    expect(pasRond(2000, 3)).toBe(1000);
    expect(pasRond(0.8, 3)).toBeCloseTo(0.5, 12);
    for (const max of [3, 17, 80, 150, 640, 1200, 99_999]) {
      const p = pasRond(max, 3);
      expect(p * 3).toBeGreaterThanOrEqual(max - 1e-9); // trois graduations couvrent au moins l'étendue
      expect(p).toBeLessThan(max); // pas de pas plus grand que l'étendue
      const mantisse = p / Math.pow(10, Math.floor(Math.log10(p)));
      expect([1, 2, 5]).toContain(Math.round(mantisse * 1e6) / 1e6);
    }
    expect(arrondiHaut(61, 10)).toBe(70);
    expect(arrondiHaut(60, 10)).toBe(60);
    expect(arrondiHaut(0.1, 100)).toBe(100);
  });
});

describe('banc d’essai : fluidité du mouvement (interpolation entre deux pas)', () => {
  const PAS = 0.25;

  it('part du pas précédent et arrive au pas courant, sans jamais sortir de l’intervalle', () => {
    expect(positionAffichee(100, 102.5, 0, PAS, false)).toBe(100);
    expect(positionAffichee(100, 102.5, PAS, PAS, false)).toBe(102.5);
    expect(positionAffichee(100, 102.5, PAS / 2, PAS, false)).toBeCloseTo(101.25, 12);
    expect(positionAffichee(100, 102.5, 3, PAS, false)).toBe(102.5); // jamais au-delà du pas courant : on n'extrapole pas
    expect(positionAffichee(100, 102.5, -1, PAS, false)).toBe(100);
  });

  it('à l’arrêt (pause, arrivée), on montre l’état exact du dernier pas', () => {
    expect(positionAffichee(100, 102.5, 0.1, PAS, true)).toBe(102.5);
    expect(positionAffichee(100, 102.5, 0.1, 0, false)).toBe(102.5);
  });

  it('à ×1 (17 ms par image), la position affichée avance à chaque image ; sans interpolation, elle ne bougeait qu’une image sur quinze', () => {
    const image_s = 1 / 60, v = 11; // 40 km/h
    let accumule = 0, prec = 0, cour = 0, vue = 0;
    const avances: number[] = [], brutes: number[] = [];
    let dernierBrut = 0;
    for (let i = 0; i < 600; i++) {
      accumule += image_s;
      while (accumule >= PAS) { accumule -= PAS; prec = cour; cour += v * PAS; }
      const nouvelle = positionAffichee(prec, cour, accumule, PAS, false);
      if (i > 30) { avances.push(nouvelle - vue); brutes.push(cour - dernierBrut); }
      vue = nouvelle; dernierBrut = cour;
    }
    const moyenne = avances.reduce((a, b) => a + b, 0) / avances.length;
    expect(Math.min(...avances)).toBeGreaterThan(0.5 * moyenne); // aucune image immobile, aucun saut
    expect(Math.max(...avances)).toBeLessThan(1.5 * moyenne);
    expect(brutes.filter((x) => x === 0).length / brutes.length).toBeGreaterThan(0.8); // témoin : sans interpolation, plus de 80 % d'images immobiles
  });

  it('la position affichée ne recule jamais', () => {
    let accumule = 0, prec = 0, cour = 0, vue = 0;
    for (let i = 0; i < 2_000; i++) {
      accumule += 0.0173;
      while (accumule >= PAS) { accumule -= PAS; prec = cour; cour += 3 * PAS + (i % 7) * 0.01; }
      const nouvelle = positionAffichee(prec, cour, accumule, PAS, false);
      expect(nouvelle).toBeGreaterThanOrEqual(vue - 1e-9);
      vue = nouvelle;
    }
  });
});

describe('banc d’essai : lecture « Envies » (UF 5.3)', () => {
  const n = (nom: string, note: number) => ({ nom, poids_ratio: 1, note_ratio: note });
  it('dit le choix retenu, chaque envie avec sa note et son poids, le meilleur autre, la stabilité et le compromis', () => {
    const txt = arbitrageLisible({
      niveau: 'manoeuvre', garde: true,
      retenu: { choix: 'derrière C3, à la puissance de mon plan', notes: [n("m'abriter", 0.8), n('rester dans le groupe', 1), n('suivre mon plan', 1)], total_ratio: 2.8 },
      autre: { choix: 'derrière C5, jusqu\'à 115 % de mon seuil', notes: [n("m'abriter", 0.95), n('rester dans le groupe', 1), n('suivre mon plan', 0.7)], total_ratio: 2.65 },
    }, 'Je me mets derrière C3.');
    expect(txt).toBe("Retenu : derrière C3, à la puissance de mon plan (m'abriter 0,80 × 1 + rester dans le groupe 1,00 × 1 + suivre mon plan 1,00 × 1 = 2,80). "
      + "Meilleur autre : derrière C5, jusqu'à 115 % de mon seuil (m'abriter 0,95 × 1 + rester dans le groupe 1,00 × 1 + suivre mon plan 0,70 × 1 = 2,65). Il garde son choix. « Je me mets derrière C3. »");
  });
  it('sans arbitrage, le dit', () => {
    expect(arbitrageLisible(null, null)).toMatch(/Rien à arbitrer/);
  });
});

describe('banc d’essai : lecture « Intention » (UF 6.1)', () => {
  const n = (nom: string, note: number) => ({ nom, poids_ratio: 1, note_ratio: note });
  it('dit le choix retenu et ses notes, le meilleur autre, les choix écartés avec leur raison, et quand il l’a évaluée', () => {
    const txt = intentionLisible({
      niveau: 'intention', evalueeA_s: 40, but: 'rester_dans_le_groupe', raisons: [], visees: [], cadre: [], echeance_s: 50, declencheurs: [], impossibilite: null,
      arbitrage: {
        niveau: 'intention', garde: false,
        retenu: { choix: 'rester dans le groupe', notes: [n('suivre mon plan', 1), n('rester dans le groupe', 1)], total_ratio: 2 },
        autre: { choix: 'laisser filer le groupe', notes: [n('suivre mon plan', 1), n('rester dans le groupe', 0)], total_ratio: 1 },
        ecartes: [{ choix: 'suivre mon plan', raison: { code: 'pas_seul', explication: 'Je roule avec d’autres : je reste avec eux ou je les laisse filer.' } }],
      },
    }, 46.2);
    expect(txt).toBe('Retenu : rester dans le groupe (suivre mon plan 1,00 × 1 + rester dans le groupe 1,00 × 1 = 2,00). '
      + 'Meilleur autre : laisser filer le groupe (suivre mon plan 1,00 × 1 + rester dans le groupe 0,00 × 1 = 1,00). '
      + 'Écarté : suivre mon plan (Je roule avec d’autres : je reste avec eux ou je les laisse filer). Évaluée il y a 6 s.');
  });
  it('sans arbitrage, un tiret', () => {
    expect(intentionLisible(null, 0)).toBe('–');
  });
  it('UF 6.9 : la lecture « Objectif » dit de même le choix de l’Objectif, sur une vraie évaluation', () => {
    const p = creerPartie(1, { type: 'plaine', longueur_m: 20_000 }, {}, 1);
    const v = pas(p, DEPENDANCES).traces[0]?.vouloir.produit as Volontes;
    expect(intentionLisible(v.objectif, 0)).toMatch(/^Retenu : finir selon mon plan \(finir le plus tôt 0,93 × 1 = 0,93\)\. Écartés : finir en force \(L’arrivée est encore loin/);
  });
});

describe('banc d’essai : lecture « Ce qu’il croit des autres » (UF 6.2)', () => {
  const e = (id: string, verdict: 'plus_fort' | 'egal' | 'plus_faible' | 'inconnu', bas_ratio: number | null, haut_ratio: number | null) => ({
    id, verdict, bas_ratio, haut_ratio, vu_s: 300, tete_s: 0, decroches_n: 0, decrocheEnCote_n: 0, recolles_n: 0, partage: { tete_s: 0, groupe_s: 0 }, nonVuDepuis_s: 0, confiance_ratio: 0.5,
  });
  it('compte ses verdicts et nomme les plus nets de chaque côté', () => {
    const txt = lectureLisible([
      e('C2', 'plus_fort', 1.06, null), e('C7', 'plus_fort', 1.09, 1.2), e('C3', 'egal', 0.98, 1.03), e('C4', 'plus_faible', null, 0.92), e('C5', 'inconnu', null, null),
    ]);
    expect(n(txt)).toBe('2 plus forts, 1 égal, 1 plus faible, 1 pas encore jugé · plus forts : C7 (au moins +9 %), C2 (au moins +6 %) · plus faibles : C4 (au plus −8 %)');
  });
  it('avant de lire qui que ce soit', () => {
    expect(lectureLisible(undefined)).toBe('Il n\'a encore lu personne.');
  });
});

describe('écran d’essai (2026-12-14) : ce qu’on lit de la course par-dessus la scène', () => {
  const c = (id: string, s_m: number, vitesse_m_s = 10, arrivee_s: number | null = null) => ({ id, s_m, vitesse_m_s, arrivee_s });

  it('les groupes sur la route : un trou d’une seconde fait un nouveau groupe ; écart en temps à la tête ; les arrivés n’y sont pas', () => {
    const g = groupesSurLaRoute([c('a', 1000), c('b', 997.5), c('c', 995), c('d', 900), c('e', 2000, 10, 300)]);
    expect(g.map((x) => x.ids)).toEqual([['a', 'b', 'c'], ['d']]);
    expect(g[0]?.ecart_s).toBe(0);
    expect(g[1]?.ecart_s).toBeCloseTo(10, 5);
    expect(g[0]?.queue_m).toBe(995);
    expect(groupesSurLaRoute([])).toEqual([]);
  });

  it('le nom d’un groupe : tête de course, peloton (le plus nombreux, s’il est derrière), isolé', () => {
    const g = groupesSurLaRoute([c('a', 2000), c('b', 1997.5), c('x', 1500), ...Array.from({ length: 6 }, (_, k) => c(`p${k}`, 1000 - 2.5 * k))]);
    expect(g.map((_, k) => nomDuGroupe(g, k))).toEqual(['Tête de course', 'Isolé', 'Peloton']);
    expect(nomDuGroupe(groupesSurLaRoute([c('a', 10)]), 0)).toBe('Seul en course');
    expect(ecartLisible(12.4)).toBe('12 s');
    expect(ecartLisible(65)).toBe('1 min 05');
  });

  it('le rôle : il mène, il cède le relais, il ne relaie pas, il est dans les roues, lâché, arrivé', () => {
    const v = (but: string, relais = false, codes: string[] = []) => ({
      intention: { but }, relais: relais ? {} : null, chasse: null, manoeuvre: { raisons: codes.map((code) => ({ code, explication: '' })) },
    }) as never;
    expect(roleDuCoureur({ arrive: true, volontes: null, rang_n: 1, taille_n: 3 }).texte).toBe('Arrivé');
    expect(roleDuCoureur({ arrive: false, volontes: v('collaborer'), rang_n: 1, taille_n: 3 }).ton).toBe('mene');
    expect(roleDuCoureur({ arrive: false, volontes: v('collaborer', true), rang_n: 1, taille_n: 3 }).texte).toBe('Cède le relais');
    expect(roleDuCoureur({ arrive: false, volontes: v('rester_dans_le_groupe', true), rang_n: 1, taille_n: 3 }).ton).toBe('refus');
    expect(roleDuCoureur({ arrive: false, volontes: v('collaborer', false, ['prendre_le_relais']), rang_n: 2, taille_n: 3 }).texte).toBe('Prend le relais');
    expect(roleDuCoureur({ arrive: false, volontes: v('rester_dans_le_groupe'), rang_n: 3, taille_n: 3 }).texte).toBe('Dans les roues, sans relayer');
    expect(roleDuCoureur({ arrive: false, volontes: v('laisser_filer'), rang_n: 1, taille_n: 1 }).ton).toBe('lache');
    expect(roleDuCoureur({ arrive: false, volontes: v('suivre_mon_plan'), rang_n: 1, taille_n: 1 }).texte).toBe('Seul');
    expect(roleDuCoureur({ arrive: false, volontes: v('finir_seul'), rang_n: 1, taille_n: 3 }).texte).toBe('Part seul'); // UF 6.6
    expect(intentionCourte('finir_seul')).toBe('il finit seul');
    expect(intentionCourte('collaborer')).toBe('il collabore');
    expect(intentionCourte(undefined)).toBe('–');
  });

  it('le zoom automatique cadre le groupe, borné : un coureur ne devient jamais un point, un seul coureur ne remplit pas l’écran', () => {
    expect(zoomAuto(1.75, 450)).toBe(ZOOM_AUTO_MAX_PX_M);
    expect(zoomAuto(500, 450)).toBe(ZOOM_AUTO_MIN_PX_M);
    const z = zoomAuto(40, 450);
    expect(z).toBeGreaterThan(ZOOM_AUTO_MIN_PX_M);
    expect(z * (40 / 2 + 4)).toBeLessThanOrEqual(450);
    expect(ZOOM_AUTO_MIN_PX_M).toBeGreaterThanOrEqual(ZOOM_MIN_SILHOUETTE_PX_M);
  });

  it('le zoom automatique (0) est le zoom par défaut et fait l’aller-retour par l’adresse', () => {
    expect(REGLAGES_DEFAUT.zoom).toBe(0);
    expect(ZOOMS[0]).toBe(0);
    expect(normaliser({}).zoom).toBe(0);
    expect(lireReglages(ecrireReglages({ ...REGLAGES_DEFAUT, zoom: 2 })).zoom).toBe(2);
  });
});

describe('écran d’essai — le mécontentement (UF 6.5)', () => {
  it('tiré de la raison de son Intention : le taux et ceux qu’il nomme ; rien s’il ne l’est pas', () => {
    const raison = { code: 'mecontent', explication: "J'ai mené 38 % du temps ces dernières minutes ; les autres ont fait 20 % de ce que leur force permet (coureur-4, coureur-7). Je suis mécontent (62 %)." };
    expect(mecontentementCourt([raison])).toBe('mécontent (62 %) : coureur-4, coureur-7');
    expect(mecontentementCourt([{ code: 'autre', explication: '' }])).toBe('');
    expect(mecontentementCourt(undefined)).toBe('');
  });
});
