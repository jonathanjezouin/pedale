// Mesures d'un groupe de coureurs (UF 5.1), lues depuis les positions seulement, comme le banc de l'archive (`archives/v0.1.2/docs/v0.1.2-groupe.md` §1) :
// jamais depuis l'esprit des coureurs, pour qu'aucune mesure ne dépende de ce qu'ils croient ou veulent. Utilisées par `tools/mesure-groupe.mjs` et par les tests.

export interface CoureurMesure {
  readonly id: string;
  readonly s_m: number;
  readonly d_m: number;
  readonly vitesse_m_s: number;
  readonly abri_ratio: number;
  readonly travail_j: number;
  readonly arrivee_s: number | null;
  /** Fois où la physique l'a retenu de rentrer dans un autre, depuis le départ (UF 5.2 ; absent : non compté). */
  readonly contacts_n?: number;
  /** Sa puissance et son seuil au dernier pas (UF 5.3 ; absents : efforts non mesurés). */
  readonly puissance_w?: number;
  readonly seuil_w?: number;
}

/** Les définitions, en un seul endroit (elles sont reprises dans `chantiers.md`, UF 5.1). */
export const DEFINITIONS = {
  longueurVelo_m: 1.75,
  /** L'éventail (UF 5.12) : le décalage se mesure au coureur le plus proche devant, à moins de 4 m (milieu à milieu). */
  diagonale_m: 4,
  /** Largeur de l'emprise d'un coureur (épaules, guidon) : deux axes à moins de 0,5 m l'un de l'autre, c'est se toucher. */
  largeurCoureur_m: 0.5,
  /** Un nouveau groupe commence derrière un trou d'une seconde ou plus entre les roues (la règle des chronométreurs). */
  trouGroupe_s: 1,
  /** Un changement de meneur compte quand le nouveau garde l'avant du groupe 3 s d'affilée. */
  maintienMeneur_s: 3,
  /** Être dans une roue : à moins de 2 m entre les roues du coureur devant, 5 s d'affilée. La perdre : l'écart dépasse 6 m. */
  contactRoue_m: 2, contactTenu_s: 5, perteRoue_m: 6,
  /** Frôler : les emprises sont à moins de 0,2 m l'une de l'autre sans se chevaucher. */
  frolement_m: 0.2,
  /** Abri faible : moins de 10 %. */
  abriFaible_ratio: 0.1,
  /** Côte à côte (UF 5.2) : un autre à moins d'une longueur de vélo devant ou derrière, et à 0,5-1,6 m de côté (un rang de deux ou plus). */
  coteACoteMin_m: 0.5,
  coteACoteMax_m: 1.6,
  /** Un effort : au-dessus de 105 % de son seuil (UF 5.3). */
  effortSeuil_ratio: 1.05,
  /**
   * L'accordéon à la relève (UF 5.4) : à chaque changement de meneur, la vitesse de référence de chacun est celle qu'il avait 10 s avant le changement ;
   * le creux, la baisse jusqu'à sa vitesse la plus basse entre ces 10 s avant et 20 s après. Mesuré pour le nouveau meneur (tête) et le dernier du groupe (queue).
   */
  releveAvant_s: 10, releveApres_s: 20,
  /**
   * Un décrochage du groupe (UF 5.5) : un coureur du groupe principal (5 s d'affilée au moins) qui se retrouve derrière lui, encore en course, et n'y revient
   * pas dans les 30 s (un trou refermé aussitôt n'est pas un décrochage ; être devant le groupe principal, quand il est derrière soi, non plus).
   */
  dansLeGroupe_s: 5, horsDuGroupe_s: 30,
  /** En position décalée (UF 5.5) : sa roue avant chevauche la roue arrière d'un autre (à moins d'une longueur de vélo derrière lui), décalé de 0,25 à 1 m. */
  decaleMin_m: 0.25, decaleMax_m: 1,
  /** Compté dès 20 s de course, avant le début des autres mesures : la coupure du départ est un décrochage. */
  debutDecrochages_s: 20,
  /**
   * Un rang (UF 5.7) : du plus avancé au moins avancé, un coureur ouvre un rang ; ceux qui sont à moins d'une longueur de vélo derrière lui (en abscisse,
   * de milieu à milieu) en sont. Une file serrée fait un coureur par rang ; un paquet en quinconce, deux ou trois.
   */
  rang_m: 1.75,
} as const;

/** Les groupes, de l'avant vers l'arrière (indices dans `cs`, triés du plus avancé au moins avancé). */
export function groupes(cs: readonly CoureurMesure[]): CoureurMesure[][] {
  const D = DEFINITIONS;
  const tries = cs.filter((c) => c.arrivee_s === null).sort((a, b) => b.s_m - a.s_m);
  const out: CoureurMesure[][] = [];
  for (const c of tries) {
    const g = out[out.length - 1];
    const devant = g?.[g.length - 1];
    if (g && devant && (devant.s_m - c.s_m - D.longueurVelo_m) / Math.max(c.vitesse_m_s, 3) < D.trouGroupe_s) g.push(c);
    else out.push([c]);
  }
  return out;
}

/** Le groupe principal : le plus nombreux (à égalité, le plus en avant). */
export function groupePrincipal(cs: readonly CoureurMesure[]): CoureurMesure[] {
  let best: CoureurMesure[] = [];
  for (const g of groupes(cs)) if (g.length > best.length) best = g;
  return best;
}

/** Les rangs d'un groupe (UF 5.7, `DEFINITIONS` : un rang commence à un coureur et prend ceux à moins d'une longueur de vélo derrière lui). */
export function rangs(g: readonly CoureurMesure[]): number {
  const s = g.map((c) => c.s_m).sort((a, b) => b - a);
  let n = 0, ouvre = Infinity;
  for (const x of s) if (ouvre - x >= DEFINITIONS.rang_m) { n++; ouvre = x; }
  return n;
}

/** Distance entre les emprises de deux coureurs (m) ; négative : elles se chevauchent. */
export function distanceEmprises(a: CoureurMesure, b: CoureurMesure): number {
  const D = DEFINITIONS;
  const gl = Math.abs(a.s_m - b.s_m) - D.longueurVelo_m, gt = Math.abs(a.d_m - b.d_m) - D.largeurCoureur_m;
  if (gl < 0 && gt < 0) return Math.max(gl, gt);
  return gl >= 0 && gt >= 0 ? Math.hypot(gl, gt) : Math.max(gl, gt);
}

export interface BilanGroupe {
  readonly duree_s: number;
  readonly coureurs_n: number;
  /** Changements de meneur du groupe principal (confirmés), et durée des tours entre deux changements. */
  readonly changementsDeTete_n: number;
  readonly toursMedian_s: number;
  readonly toursP10_s: number;
  readonly toursP90_s: number;
  readonly toursCourts_ratio: number; // part des tours de moins de 10 s
  readonly meneursDistincts_n: number;
  /** Part du temps en tête du groupe principal : le coureur le plus présent, et le moins présent. */
  readonly tempsEnTeteMax_ratio: number;
  readonly tempsEnTeteMin_ratio: number;
  /** Part du temps en tête de chacun (UF 5.4). */
  readonly tempsEnTete_ratio: Readonly<Record<string, number>>;
  readonly pertesDeRoue_n: number;
  /** Décrochages du groupe principal (UF 5.5). */
  readonly decrochages_n: number;
  /** Part du temps des coureurs du groupe principal, meneur exclu, passée en position décalée (UF 5.5). */
  readonly decale_ratio: number;
  /** Chevauchements : épisodes (une paire qui commence à se chevaucher) et pas × paires. */
  readonly chevauchements_n: number;
  readonly pasChevauches_n: number;
  readonly frolements_n: number;
  /** Abri des coureurs du groupe principal hors meneur : moyenne et part du temps sous 10 %. */
  readonly abriHorsTete_ratio: number;
  readonly abriFaible_ratio: number;
  readonly longueurGroupe_m: number;
  /** L'évasement (UF 5.2) : part des coureurs du groupe principal, meneur exclu, qui ont un autre côte à côte ; largeur moyenne du groupe (m, d'axe à axe). */
  readonly coteACote_ratio: number;
  readonly largeurGroupe_m: number;
  /** En file ou en paquet (UF 5.7) : coureurs par rang dans le groupe principal (une file : 1), et sa longueur par coureur (m ; une file serrée : ≈ 2,2). */
  readonly coureursParRang_n: number;
  readonly longueurParCoureur_m: number;
  /**
   * L'éventail (UF 5.12) : décalage latéral moyen de chaque coureur du groupe principal (meneur exclu) au coureur le plus proche devant lui, à moins de
   * 4 m (+ : à sa gauche). Une file : 0 ; une diagonale : du côté où le vent pousse les sillages.
   */
  readonly decalageDerriere_m: number;
  /** Fois où la physique a retenu un coureur de rentrer dans un autre (UF 5.2). */
  readonly contacts_n: number;
  /** Les efforts au-dessus du seuil (UF 5.3) : combien par coureur et par heure, leur durée médiane et au 90e centile (s). */
  readonly effortsParHeure_n: number;
  readonly effortMedian_s: number;
  readonly effortP90_s: number;
  /** L'accordéon à la relève (UF 5.4) : creux de vitesse médian (km/h) de la tête et de la queue du groupe principal, et au 90e centile. */
  readonly creuxTete_kmh: number;
  readonly creuxQueue_kmh: number;
  readonly creuxQueueP90_kmh: number;
  readonly vitesseMoyenne_kmh: number;
  /** Partage de l'effort : travail du coureur qui en a fait le plus sur celui qui en a fait le moins, sur la fenêtre de mesure. */
  readonly travailMaxSurMin_ratio: number;
  /** À la fin : nombre de groupes et taille du principal. */
  readonly groupesFin_n: number;
  readonly principalFin_n: number;
  /** À la fin : écart du premier au dernier coureur en course (m). */
  readonly ecartFin_m: number;
}

const centile = (xs: readonly number[], q: number): number => {
  if (!xs.length) return NaN;
  const t = [...xs].sort((a, b) => a - b);
  return t[Math.min(t.length - 1, Math.max(0, Math.round(q * (t.length - 1))))] as number;
};

/** Accumule les mesures, pas après pas, à partir de `debut_s` (le départ arrêté n'est pas un groupe). */
export function creerMesureGroupe(debut_s = 60) {
  const D = DEFINITIONS;
  let premier: { t: number; cs: ReadonlyMap<string, CoureurMesure> } | null = null;
  let dernier: { t: number; cs: readonly CoureurMesure[] } | null = null;
  let tPrec = NaN;
  let meneur: string | null = null, candidat: string | null = null, candidatDepuis = 0, debutTour = NaN;
  const tours: number[] = [];
  let changements = 0;
  const meneurs = new Set<string>();
  const enTete = new Map<string, number>();
  let tempsMesure = 0;
  const contact = new Map<string, { depuis: number; tenu: boolean; roue: string }>();
  let pertes = 0;
  const membre = new Map<string, { dedans: number; dehors: number | null; compte: boolean }>(); // depuis quand il est dans le groupe principal, depuis quand il en est sorti
  let decrochages = 0;
  const enEffort = new Map<string, number>(); // depuis quand il est au-dessus de son seuil
  const efforts: number[] = [];
  const chevauche = new Set<string>(), frole = new Set<string>();
  let chevauchements = 0, pasChevauches = 0, frolements = 0;
  const histoire: { t: number; v: ReadonlyMap<string, number> }[] = []; // les vitesses des dernières secondes
  const releves: { fin: number; tete: string; queue: string; ref: Map<string, number>; min: Map<string, number> }[] = [];
  const creuxTete: number[] = [], creuxQueue: number[] = [];
  let abriSomme = 0, abriN = 0, abriFaibleN = 0, longueurSomme = 0, longueurN = 0, coteACoteN = 0, largeurSomme = 0, decaleN = 0, parRangSomme = 0, parCoureurSomme = 0, diagonaleSomme = 0, diagonaleN = 0;

  return {
    ajouter(t: number, cs: readonly CoureurMesure[]): void {
      // décrochages du groupe principal (UF 5.5) : dès que le paquet du départ s'est mis en route (la coupure du départ en est un)
      if (t >= Math.min(debut_s, D.debutDecrochages_s)) {
        const enCourseD = cs.filter((c) => c.arrivee_s === null);
        const principal = groupePrincipal(enCourseD);
        const dansG = new Set(principal.map((c) => c.id));
        const queue_m = Math.min(...principal.map((c) => c.s_m));
        for (const c of enCourseD) {
          const m = membre.get(c.id);
          if (dansG.has(c.id) || c.s_m > queue_m) {
            if (!m || m.dehors !== null) membre.set(c.id, { dedans: m && m.dehors !== null && !m.compte ? m.dedans : t, dehors: null, compte: false });
          } else if (m) {
            if (m.dehors === null) {
              if (t - m.dedans >= D.dansLeGroupe_s) m.dehors = t; else membre.delete(c.id);
            } else if (!m.compte && t - m.dehors >= D.horsDuGroupe_s) { m.compte = true; decrochages++; }
          }
        }
      }
      if (t < debut_s) return;
      const dt = Number.isFinite(tPrec) ? t - tPrec : 0;
      tPrec = t;
      if (!premier) premier = { t, cs: new Map(cs.map((c) => [c.id, c])) };
      dernier = { t, cs };
      const enCourse = cs.filter((c) => c.arrivee_s === null);
      const g = groupePrincipal(enCourse);
      tempsMesure += dt;
      // meneur du groupe principal
      const devant = g[0];
      if (devant) {
        enTete.set(devant.id, (enTete.get(devant.id) ?? 0) + dt);
        if (devant.id !== candidat) { candidat = devant.id; candidatDepuis = t; }
        if (candidat !== meneur && t - candidatDepuis >= D.maintienMeneur_s) {
          if (meneur !== null) {
            changements++; if (Number.isFinite(debutTour)) tours.push(candidatDepuis - debutTour);
            const queue = g[g.length - 1] as CoureurMesure;
            const avant = histoire.find((h) => h.t >= candidatDepuis - D.releveAvant_s);
            if (avant && g.length >= 3) {
              const ids = [devant.id, queue.id], ref = new Map<string, number>(), min = new Map<string, number>();
              for (const id of ids) {
                const v0 = avant.v.get(id);
                if (v0 === undefined) continue;
                ref.set(id, v0);
                min.set(id, Math.min(...histoire.filter((h) => h.t >= avant.t).map((h) => h.v.get(id) ?? Infinity)));
              }
              if (ref.size === 2) releves.push({ fin: candidatDepuis + D.releveApres_s, tete: devant.id, queue: queue.id, ref, min });
            }
          }
          meneur = candidat; meneurs.add(meneur); debutTour = candidatDepuis;
        }
        for (const c of g.slice(1)) {
          abriSomme += c.abri_ratio; abriN++;
          if (c.abri_ratio < D.abriFaible_ratio) abriFaibleN++;
        }
        const queue = g[g.length - 1] as CoureurMesure;
        longueurSomme += devant.s_m - queue.s_m + D.longueurVelo_m; longueurN++;
        parRangSomme += g.length / rangs(g); parCoureurSomme += (devant.s_m - queue.s_m + D.longueurVelo_m) / g.length;
        largeurSomme += Math.max(...g.map((c) => c.d_m)) - Math.min(...g.map((c) => c.d_m));
        for (const c of g.slice(1)) {
          let o: CoureurMesure | null = null;
          for (const x of g) if (x.s_m > c.s_m && x.s_m - c.s_m < D.diagonale_m && (!o || x.s_m < o.s_m)) o = x;
          if (o) { diagonaleSomme += c.d_m - o.d_m; diagonaleN++; }
        }
        for (const c of g.slice(1)) {
          if (g.some((o) => o.s_m > c.s_m && o.s_m - c.s_m < D.longueurVelo_m
            && Math.abs(o.d_m - c.d_m) >= D.decaleMin_m && Math.abs(o.d_m - c.d_m) <= D.decaleMax_m)) decaleN++;
        }
        for (const c of g.slice(1)) {
          if (g.some((o) => o !== c && Math.abs(o.s_m - c.s_m) < D.longueurVelo_m
            && Math.abs(o.d_m - c.d_m) >= D.coteACoteMin_m && Math.abs(o.d_m - c.d_m) <= D.coteACoteMax_m)) coteACoteN++;
        }
      }
      // l'accordéon (UF 5.4)
      const vitesses = new Map(enCourse.map((c) => [c.id, c.vitesse_m_s]));
      histoire.push({ t, v: vitesses });
      while (histoire.length && (histoire[0] as { t: number }).t < t - D.releveAvant_s - D.maintienMeneur_s - 1) histoire.shift();
      for (let k = releves.length - 1; k >= 0; k--) {
        const r = releves[k] as (typeof releves)[number];
        for (const [id, m] of r.min) { const v = vitesses.get(id); if (v !== undefined && v < m) r.min.set(id, v); }
        if (t >= r.fin) {
          creuxTete.push(((r.ref.get(r.tete) as number) - (r.min.get(r.tete) as number)) * 3.6);
          creuxQueue.push(((r.ref.get(r.queue) as number) - (r.min.get(r.queue) as number)) * 3.6);
          releves.splice(k, 1);
        }
      }
      // roues tenues et perdues : la roue est celle du coureur le plus proche devant ; perdue quand c'est elle qui s'en va devant (UF 5.3 : pas quand il
      // la passe, par exemple pour prendre un relais en tête d'un sous-groupe)
      for (const c of enCourse) {
        let ecart = Infinity, roue: CoureurMesure | null = null;
        for (const o of enCourse) if (o !== c && o.s_m > c.s_m && o.s_m - c.s_m - D.longueurVelo_m < ecart) { ecart = o.s_m - c.s_m - D.longueurVelo_m; roue = o; }
        const k = contact.get(c.id);
        if (ecart < D.contactRoue_m && roue) {
          if (!k) contact.set(c.id, { depuis: t, tenu: false, roue: roue.id });
          else { k.roue = roue.id; if (!k.tenu && t - k.depuis >= D.contactTenu_s) k.tenu = true; }
        } else if (k && ecart > D.perteRoue_m) {
          const tenue = enCourse.find((o) => o.id === k.roue);
          if (k.tenu && tenue && tenue.s_m - c.s_m - D.longueurVelo_m > D.perteRoue_m) pertes++;
          contact.delete(c.id);
        }
      }
      // efforts au-dessus du seuil (UF 5.3)
      for (const c of enCourse) {
        if (c.puissance_w === undefined || c.seuil_w === undefined) continue;
        const depuis = enEffort.get(c.id);
        if (c.puissance_w > c.seuil_w * D.effortSeuil_ratio) { if (depuis === undefined) enEffort.set(c.id, t); }
        else if (depuis !== undefined) { efforts.push(t - depuis); enEffort.delete(c.id); }
      }
      // contacts entre coureurs
      let chev = 0;
      for (let i = 0; i < enCourse.length; i++) {
        for (let j = i + 1; j < enCourse.length; j++) {
          const a = enCourse[i] as CoureurMesure, b = enCourse[j] as CoureurMesure;
          if (Math.abs(a.s_m - b.s_m) > D.longueurVelo_m + D.frolement_m + 1) continue;
          const cle = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
          const dist = distanceEmprises(a, b);
          if (dist < 0) { chev++; if (!chevauche.has(cle)) { chevauche.add(cle); chevauchements++; } } else chevauche.delete(cle);
          if (dist >= 0 && dist < D.frolement_m) { if (!frole.has(cle)) { frole.add(cle); frolements++; } } else frole.delete(cle);
        }
      }
      pasChevauches += chev;
    },
    bilan(): BilanGroupe {
      if (!premier || !dernier) throw new Error('Aucune mesure');
      const p = premier as { t: number; cs: ReadonlyMap<string, CoureurMesure> }, d = dernier as { t: number; cs: readonly CoureurMesure[] };
      const duree = d.t - p.t;
      const ids = [...p.cs.keys()];
      const parts = ids.map((id) => (enTete.get(id) ?? 0) / Math.max(tempsMesure, 1e-9));
      const travaux = d.cs.map((c) => c.travail_j - (p.cs.get(c.id)?.travail_j ?? 0));
      const distances = d.cs.map((c) => c.s_m - (p.cs.get(c.id)?.s_m ?? c.s_m));
      const enCourse = d.cs.filter((c) => c.arrivee_s === null);
      const gs = groupes(enCourse);
      const s = enCourse.map((c) => c.s_m);
      return {
        duree_s: duree,
        coureurs_n: ids.length,
        changementsDeTete_n: changements,
        toursMedian_s: centile(tours, 0.5), toursP10_s: centile(tours, 0.1), toursP90_s: centile(tours, 0.9),
        toursCourts_ratio: tours.length ? tours.filter((x) => x < 10).length / tours.length : NaN,
        meneursDistincts_n: meneurs.size,
        tempsEnTeteMax_ratio: Math.max(...parts), tempsEnTeteMin_ratio: Math.min(...parts),
        tempsEnTete_ratio: Object.fromEntries(ids.map((id, k) => [id, parts[k] as number])),
        pertesDeRoue_n: pertes,
        decrochages_n: decrochages,
        decale_ratio: abriN ? decaleN / abriN : NaN,
        chevauchements_n: chevauchements, pasChevauches_n: pasChevauches, frolements_n: frolements,
        abriHorsTete_ratio: abriN ? abriSomme / abriN : NaN, abriFaible_ratio: abriN ? abriFaibleN / abriN : NaN,
        longueurGroupe_m: longueurN ? longueurSomme / longueurN : NaN,
        coteACote_ratio: abriN ? coteACoteN / abriN : NaN,
        largeurGroupe_m: longueurN ? largeurSomme / longueurN : NaN,
        coureursParRang_n: longueurN ? parRangSomme / longueurN : NaN,
        decalageDerriere_m: diagonaleN ? diagonaleSomme / diagonaleN : NaN,
        longueurParCoureur_m: longueurN ? parCoureurSomme / longueurN : NaN,
        effortsParHeure_n: efforts.length / Math.max(ids.length, 1) / Math.max(duree / 3600, 1e-9),
        effortMedian_s: centile(efforts, 0.5), effortP90_s: centile(efforts, 0.9),
        contacts_n: d.cs.reduce((a, c) => a + (c.contacts_n ?? 0) - (p.cs.get(c.id)?.contacts_n ?? 0), 0),
        creuxTete_kmh: centile(creuxTete, 0.5), creuxQueue_kmh: centile(creuxQueue, 0.5), creuxQueueP90_kmh: centile(creuxQueue, 0.9),
        vitesseMoyenne_kmh: duree > 0 ? (distances.reduce((a, b) => a + b, 0) / distances.length / duree) * 3.6 : NaN,
        travailMaxSurMin_ratio: Math.max(...travaux) / Math.max(Math.min(...travaux), 1e-9),
        groupesFin_n: gs.length, principalFin_n: groupePrincipal(enCourse).length,
        ecartFin_m: s.length ? Math.max(...s) - Math.min(...s) : 0,
      };
    },
  };
}
