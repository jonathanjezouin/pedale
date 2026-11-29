// Aide aux contrôles de l'UF 3.6 : faire courir un coureur sur une ligne avec la vraie physique, et mesurer ce qui s'est passé.
// Partagée par `test/virage.test.ts` et par `tools/verifier-virages.mjs` (1 000 routes).
import { LIGNES, appliquerPhysique, creerMondeTemoin, type EtatMonde, type Etape, type Ligne } from '../../src/monde/index.ts';

export interface Course {
  /** Temps (s) de passage à chaque abscisse entière, interpolé entre deux pas (NaN au-delà de l'arrivée). */
  readonly temps_s: Float64Array;
  /** Accélération latérale maximale (m/s²) mesurée sur le trajet réellement parcouru : v² × courbure du cercle passant par trois positions successives. */
  readonly accelerationLateraleMax_m_s2: number;
  /** Nombre de pas où le coureur était hors de la chaussée. */
  readonly pasHorsChaussee_n: number;
  /** Plus grand dépassement de la vitesse de sécurité du pas (m/s) : 0 si elle n'est jamais dépassée. */
  readonly depassementSecurite_m_s: number;
  /** Plus forte décélération (m/s²). */
  readonly decelerationMax_m_s2: number;
  readonly vitesseMax_m_s: number;
}

/** Fait courir un coureur sur `ligne` jusqu'à l'abscisse `jusqu_m`, à puissance constante : le coureur « agit » en visant le décalage de la ligne un peu devant lui. */
export function courirLigne(etape: Etape, ligne: Ligne, puissance_w: number, jusqu_m: number, dt_s = 0.25): Course {
  const trajectoire = etape.trajectoire(ligne);
  let m: EtatMonde = creerMondeTemoin(etape);
  // un coureur dont ni le seuil, ni l'explosion, ni le fond ne limitent la puissance : on mesure la route et la physique du virage, pas la fatigue
  m = { ...m, coureurs: m.coureurs.map((c) => ({ ...c, puissanceMax_w: 2_000, seuil_w: 5_000, sensibiliteFond_ratio: 0, fond_j: 1e12, fondMax_j: 1e12 })) };
  const temps_s = new Float64Array(Math.floor(jusqu_m) + 2).fill(Number.NaN);
  temps_s[0] = 0;
  let sPrec = 0, tPrec = 0, vPrec = 0;
  let p0: { x: number; y: number; v: number } | null = null, p1: { x: number; y: number; v: number } | null = null;
  let acc = 0, hors = 0, depassement = 0, decel = 0, vMax = 0;
  for (;;) {
    const c = m.coureurs[0];
    if (!c || c.position.s_m >= jusqu_m) break;
    const cible = trajectoire.decalage(c.position.s_m + Math.max(10, 0.8 * c.vitesse_m_s));
    m = appliquerPhysique(m, new Map([['temoin', { etage: 'commandes', instant_s: m.instant_s, puissanceVisee_w: puissance_w, positionLateraleVisee_m: cible, freinage_ratio: 0 }]]), dt_s);
    const q = m.coureurs[0];
    if (!q) break;
    for (let k = Math.floor(sPrec) + 1; k <= Math.floor(q.position.s_m) && k < temps_s.length; k++) temps_s[k] = tPrec + (m.instant_s - tPrec) * ((k - sPrec) / (q.position.s_m - sPrec));
    if (Math.abs(q.position.d_m) > etape.demiChaussee(q.position.s_m) + 1e-9) hors++;
    depassement = Math.max(depassement, q.vitesse_m_s - q.limiteVirage_m_s);
    decel = Math.max(decel, (vPrec - q.vitesse_m_s) / dt_s);
    vMax = Math.max(vMax, q.vitesse_m_s);
    // accélération latérale sur le trajet réel (plan)
    const w = etape.versMonde(q.position.s_m, q.position.d_m);
    const p = { x: w.x_m, y: w.y_m, v: q.vitesse_m_s };
    if (p0 && p1) {
      const ab = Math.hypot(p1.x - p0.x, p1.y - p0.y), bc = Math.hypot(p.x - p1.x, p.y - p1.y), ac = Math.hypot(p.x - p0.x, p.y - p0.y);
      if (ab > 0.2 && bc > 0.2) acc = Math.max(acc, p1.v * p1.v * Math.abs((2 * ((p1.x - p0.x) * (p.y - p0.y) - (p1.y - p0.y) * (p.x - p0.x))) / (ab * bc * ac)));
    }
    p0 = p1; p1 = p;
    sPrec = q.position.s_m; tPrec = m.instant_s; vPrec = q.vitesse_m_s;
  }
  return { temps_s, accelerationLateraleMax_m_s2: acc, pasHorsChaussee_n: hors, depassementSecurite_m_s: depassement, decelerationMax_m_s2: decel, vitesseMax_m_s: vMax };
}

export interface Virage { readonly debut_m: number; readonly fin_m: number; readonly rayon_m: number }

/** Les virages d'au moins 60° et de rayon d'au plus 400 m (suites de même côté, courbure d'au moins 1/400). */
export function virages(etape: Etape): Virage[] {
  const k = (s: number) => etape.lire(s).courbure_rad_m;
  const res: Virage[] = [];
  let i = 0;
  while (i * 2 < etape.longueur_m) {
    if (Math.abs(k(i * 2)) < 1 / 400) { i++; continue; }
    const sg = Math.sign(k(i * 2)); let j = i;
    while ((j + 1) * 2 < etape.longueur_m && Math.sign(k((j + 1) * 2)) === sg && Math.abs(k((j + 1) * 2)) >= 1 / 400) j++;
    const c0 = i * 2, c1 = j * 2;
    if (Math.abs((c1 - c0) * k((c0 + c1) / 2)) >= Math.PI / 3) res.push({ debut_m: c0, fin_m: c1, rayon_m: 1 / Math.abs(k((c0 + c1) / 2)) });
    i = j + 1;
  }
  return res;
}

export interface ResultatRoute {
  readonly courses: Readonly<Record<Ligne, Course>>;
  readonly virages: readonly Virage[];
  /** Pour chaque virage : temps passé de 150 m avant l'entrée à 150 m après la sortie, par ligne. */
  readonly tempsVirages_s: readonly Readonly<Record<Ligne, number>>[];
  readonly fin_m: number;
}

/** Les trois lignes sur une même étape. */
export function courirLesTroisLignes(etape: Etape, puissance_w: number): ResultatRoute {
  const fin = etape.longueur_m - 5;
  const courses = Object.fromEntries(LIGNES.map((l) => [l, courirLigne(etape, l, puissance_w, fin)])) as Record<Ligne, Course>;
  const lesVirages = virages(etape);
  const f = Math.floor(fin) - 1;
  const tempsVirages_s = lesVirages.map((v) => {
    const a = Math.floor(Math.max(0, v.debut_m - 150)), b = Math.floor(Math.min(f, v.fin_m + 150));
    return Object.fromEntries(LIGNES.map((l) => [l, (courses[l].temps_s[b] as number) - (courses[l].temps_s[a] as number)])) as Record<Ligne, number>;
  });
  return { courses, virages: lesVirages, tempsVirages_s, fin_m: f };
}
