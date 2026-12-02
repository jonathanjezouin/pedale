// Vue « Banc d'essai » (UF 3.4) : un coureur seul roule sur une étape à la puissance que l'on règle à la main ;
// on le voit sur la route et on lit, le long de l'étape, sa vitesse, sa puissance et ses réserves.
// La simulation est celle du chantier 1 : le réglage manuel passe par le point d'injection du pilote (Perçu + Croyances en entrée, Commandes en sortie).
import { TYPES_ETAPE, creerSimulation, type Commandes, type Instantane, type Percu, type PlanEffort, type Simulation, type Trajectoire } from '@pedale/sim';
import { biomeEffectif } from '../defilement/biomes.ts';
import { orientationEffective, versEcran } from '../defilement/camera.ts';
import { Rendu } from '../defilement/rendu.ts';
import {
  altitude, distance, duree, kmh, NOMS_TYPE_ETAPE, penteSignee, pourcent, positionKm, ventRessentiLisible, watts,
} from '../format.ts';
import { positionAffichee } from './affichage.ts';
import { monterGraphiques } from './graphiques.ts';
import {
  DIRECTIONS_VENT, ERREUR_RESTE_MAX_PROCENT, KM_MAX, KM_MIN, LIGNES_BANC, MULTIPLICATEURS, NOMS_LIGNE, PUISSANCE_MAX_W, VENT_MAX_KMH, ecrireReglages, lireReglages, normaliser, provenanceRad,
  type CleDirection, type LigneBanc, type ReglagesBanc, type ReglagesPartiels,
} from './reglages.ts';
import { Serie, type Echantillon } from './serie.ts';

const COUREUR = 'temoin';
const ZOOM_SCENE_PX_M = 6;
/** Au plus ce nombre de pas de simulation par image : au-delà, on ralentit plutôt que de figer l'écran. */
const PAS_MAX_PAR_IMAGE = 4_000;
/** Temps maximal passé à simuler à chaque image (ms) : au-delà, la simulation ralentit (le temps en trop est abandonné) au lieu de bloquer le navigateur. */
const BUDGET_SIMULATION_MS = 8;
/** Une image plus longue que cela est signalée dans la console du navigateur, avec les réglages et la position, pour pouvoir cerner un ralentissement. */
const IMAGE_LENTE_MS = 300;

/** Résultat d'une mesure : l'état lu à un instant, pour les contrôles automatiques. */
export interface EtatBanc {
  readonly t_s: number; readonly s_m: number; readonly longueur_m: number;
  readonly vitesse_m_s: number; readonly puissance_w: number; readonly seuil_w: number;
  readonly explosion_ratio: number; readonly fond_ratio: number; readonly travail_j: number;
  readonly pointsSerie: number; readonly pasSerie_s: number; readonly capaciteSerie: number;
  readonly enPause: boolean; readonly arrive: boolean; readonly visible: boolean;
  readonly reglages: ReglagesBanc;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
};

export interface VueBanc { readonly racine: HTMLElement; ouvrir(): void; fermer(): void }

export function monterVueBanc(parent: HTMLElement): VueBanc {
  const racine = el('section', 'banc');
  racine.hidden = true;

  // — réglages de l'essai (étape et vent) —
  const form = el('form', 'etape-commandes');
  const champ = (texte: string, c: HTMLElement): HTMLLabelElement => { const l = el('label', 'champ'); l.append(texte, c); return l; };
  const selType = el('select'); for (const t of TYPES_ETAPE) selType.append(new Option(NOMS_TYPE_ETAPE[t] ?? t, t));
  const inKm = el('input'); inKm.type = 'number'; inKm.min = String(KM_MIN); inKm.max = String(KM_MAX); inKm.step = '5';
  const inGraine = el('input'); inGraine.type = 'number'; inGraine.min = '0'; inGraine.step = '1';
  const inVent = el('input'); inVent.type = 'number'; inVent.min = '0'; inVent.max = String(VENT_MAX_KMH); inVent.step = '5';
  const selDirection = el('select'); selDirection.title = 'D\'où vient le vent, sur la carte (nord en haut)';
  for (const d of DIRECTIONS_VENT) selDirection.append(new Option(d.nom, d.cle));
  const selLigne = el('select'); selLigne.title = 'La ligne que suit le coureur sur la chaussée (le changement agit tout de suite). « Le coureur choisit » : il décide lui-même de sa ligne et de son freinage, seule la puissance reste la vôtre.';
  for (const l of LIGNES_BANC) selLigne.append(new Option(NOMS_LIGNE[l], l));
  const selEffort = el('select'); selEffort.title = 'Qui règle la puissance. « Le coureur dose son effort » : il connaît le profil de l\'étape, fait son plan et le suit (seulement avec la ligne « Le coureur choisit »).';
  selEffort.append(new Option('Réglée à la main', 'main'), new Option('Le coureur la dose', 'coureur'));
  const inErreur = el('input'); inErreur.type = 'number'; inErreur.min = String(-ERREUR_RESTE_MAX_PROCENT); inErreur.max = String(ERREUR_RESTE_MAX_PROCENT); inErreur.step = '5';
  inErreur.title = 'Erreur du coureur sur ce qui lui reste à parcourir, en % (−10 : il croit qu\'il lui reste 10 % de moins). Agit au prochain essai.';
  const bNouvel = el('button', undefined, 'Nouvel essai'); bNouvel.type = 'submit'; bNouvel.title = 'Repart du départ avec ces réglages (Entrée)';
  form.append(champ('Type', selType), champ('Longueur (km)', inKm), champ('Graine', inGraine), champ('Vent (km/h)', inVent), champ('Vent venant du', selDirection), champ('Ligne', selLigne), champ('Puissance', selEffort), champ('Erreur sur le reste (%)', inErreur), bNouvel);

  // — pilotage : la puissance —
  const pilotage = el('div', 'banc-pilotage');
  const curseurP = el('input', 'banc-curseur'); curseurP.type = 'range'; curseurP.min = '0'; curseurP.max = String(PUISSANCE_MAX_W); curseurP.step = '5';
  curseurP.setAttribute('aria-label', 'Puissance demandée, en watts');
  const inP = el('input', 'banc-p'); inP.type = 'number'; inP.min = '0'; inP.max = String(PUISSANCE_MAX_W); inP.step = '5'; inP.setAttribute('aria-label', 'Puissance demandée (W)');
  const labelP = el('label', 'champ banc-puissance'); labelP.append('Puissance demandée (W) — flèches haut/bas : ±10 W', el('span', 'banc-p-ligne'));
  (labelP.lastChild as HTMLElement).append(curseurP, inP);
  const raccourcis = el('div', 'banc-raccourcis');
  const bR = (texte: string, titre: string, valeur: () => number): HTMLButtonElement => {
    const b = el('button', undefined, texte); b.type = 'button'; b.title = titre;
    b.addEventListener('click', () => fixerPuissance(valeur()));
    return b;
  };
  raccourcis.append(
    bR('0 W', 'Roue libre', () => 0), bR('150 W', 'Récupération', () => 150), bR('250 W', 'Allure d\'entretien', () => 250),
    bR('Seuil', 'La puissance du seuil du moment', () => Math.round(dernierInst?.coureurs[0]?.seuil_w ?? 280)), bR('Sprint', 'Puissance maximale', () => PUISSANCE_MAX_W),
  );
  const selTemps = el('select'); selTemps.title = 'Secondes simulées par seconde réelle';
  for (const k of MULTIPLICATEURS) selTemps.append(new Option(`Temps ×${k}`, String(k)));
  const bPause = el('button', undefined, 'Pause'); bPause.type = 'button'; bPause.title = 'Espace';
  const bRecommencer = el('button', undefined, 'Recommencer'); bRecommencer.type = 'button'; bRecommencer.title = 'Repart du départ, mêmes réglages';
  pilotage.append(labelP, raccourcis, selTemps, bPause, bRecommencer);

  // — scène et lecture —
  const cvScene = el('canvas', 'cv-banc-scene'); cvScene.setAttribute('role', 'img'); cvScene.setAttribute('aria-label', 'Vue de dessus : le coureur sur la route');
  const scene = el('div', 'scene banc-scene'); scene.append(cvScene);
  const lecture = el('dl', 'lecture banc-lecture');
  const champsLecture = ['Distance', 'Temps', 'Vitesse', 'Limite de sécurité', 'Pente et altitude', 'Puissance', 'Seuil du moment', 'Explosion', 'Fond', 'Travail', 'Vent ressenti', 'Ligne choisie', 'Freinage décidé', 'Plan d\'effort', 'Effort planifié ici', 'Reste estimé'];
  const valeurs = new Map<string, HTMLElement>();
  for (const nom of champsLecture) { const dd = el('dd'); valeurs.set(nom, dd); lecture.append(el('dt', undefined, nom), dd); }
  const statut = el('p', 'banc-statut');
  statut.setAttribute('role', 'status');
  const diag = el('p', 'banc-diag');
  const haut = el('div', 'banc-haut'); haut.append(scene, lecture);

  const graphiques = monterGraphiques(racine);
  racine.insertBefore(form, graphiques.racine);
  racine.insertBefore(pilotage, graphiques.racine);
  racine.insertBefore(haut, graphiques.racine);
  racine.insertBefore(statut, graphiques.racine);
  racine.insertBefore(diag, graphiques.racine);
  parent.append(racine);

  // — état de l'essai —
  let reglages: ReglagesBanc = lireReglages('');
  let sim: Simulation | null = null;
  let rendu: Rendu | null = null;
  const serie = new Serie();
  let dernierInst: Instantane | null = null;
  /** Position avant le dernier pas de simulation : sert à interpoler l'affichage (voir `affichage.ts`). */
  let sPrecedent = 0;
  /** La trajectoire que suit le coureur (null : l'axe). */
  let trajectoire: Trajectoire | null = null;
  let dernierPercu: Percu | null = null;
  let puissance_w = reglages.puissance_w;
  /** Le plan d'effort affiché devant le coureur (le dernier reçu). */
  let planAffiche: PlanEffort | null = null;
  /** Le chemin réellement parcouru (points du monde), tracé sur la route. */
  let chemin: { x: number; y: number; s: number }[] = [];
  let dernierS_chemin = -1e9;
  const LONGUEUR_CHEMIN_M = 400, PAS_CHEMIN_M = 1.5;
  let enPause = false;
  let arrive = false;
  let visible = false;
  let dernierT: number | null = null;
  let accumule_s = 0;
  let derniereLecture = 0;
  let derniereDiag = 0;
  const recents: number[] = [];

  const pilote = (entree: { readonly percu: Percu }): Commandes => {
    dernierPercu = entree.percu;
    // La ligne : le décalage de la trajectoire un peu devant le coureur (le temps de se déplacer de côté). Le banc lit la route par la façade `Etape` : c'est un outil de diagnostic.
    const devant_m = Math.max(10, 0.8 * entree.percu.corps.vitesse_m_s);
    const d_m = trajectoire ? trajectoire.decalage(entree.percu.position.s_m + devant_m) : 0;
    return { etage: 'commandes', instant_s: entree.percu.instant_s, puissanceVisee_w: puissance_w, positionLateraleVisee_m: d_m, freinage_ratio: 0 };
  };

  function echantillon(i: Instantane): Echantillon {
    const c = i.coureurs[0];
    const s = c ? sim?.etape.lire(Math.min(c.s_m, sim.etape.longueur_m)) : undefined;
    if (!c || !s) throw new Error('Pas de coureur');
    const volontes = planActif() ? sim?.journal.derniere(COUREUR)?.vouloir.produit : undefined;
    const voulue = volontes?.etage === 'volontes' ? volontes.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur : undefined;
    return {
      planifiee_w: voulue ?? null,
      t_s: i.instant_s, s_m: c.s_m, vitesse_m_s: c.vitesse_m_s, puissance_w: c.puissance_w, seuil_w: c.seuil_w, limite_m_s: c.limite_m_s, explosion_ratio: c.explosion_ratio,
      fond_ratio: c.fond_ratio, travail_j: c.travail_j, altitude_m: s.altitude_m, pente_ratio: s.pente_ratio,
    };
  }

  function instantane(): Instantane { return (sim as Simulation).instantane(); }

  function demarrer(r: ReglagesBanc): void {
    reglages = r;
    selType.value = r.type; inKm.value = String(r.km); inGraine.value = String(r.graine); inVent.value = String(r.ventKmh); selDirection.value = r.direction;
    selTemps.value = String(r.multiplicateur); selLigne.value = r.ligne; selEffort.value = r.effort; inErreur.value = String(r.erreurResteProcent);
    puissance_w = r.puissance_w; curseurP.value = String(puissance_w); inP.value = String(puissance_w);
    sim = creerSimulation(r.graine, {
      capaciteJournal_n: 50,
      connaissance: { biaisReste_ratio: r.erreurResteProcent / 100 },
      parcours: { type: r.type, longueur_m: r.km * 1000, vent: { vitesse_m_s: r.ventKmh / 3.6, provenance_rad: provenanceRad(r.direction) } },
    });
    const etape = sim.etape;
    chemin = []; dernierS_chemin = -1e9;
    appliquerLigne();
    sim.avancer(1);
    const ech = etape.echantillonner(Math.max(20, etape.longueur_m / 1500));
    serie.vider();
    arrive = false; enPause = false; accumule_s = 0; dernierT = null; derniereLecture = 0;
    bPause.textContent = 'Pause'; bPause.disabled = false; statut.textContent = '';
    dernierInst = instantane();
    sPrecedent = dernierInst.coureurs[0]?.s_m ?? 0;
    serie.ajouter(echantillon(dernierInst), true);
    graphiques.definir({ serie, longueur_m: etape.longueur_m, profil: { s_m: ech.s_m, altitude_m: ech.altitude_m } });
    rendu = new Rendu(cvScene, etape, {
      orientation: orientationEffective('auto', r.multiplicateur), zoom_px_m: ZOOM_SCENE_PX_M, controle: false, biome: biomeEffectif('auto', r.type),
      surcouche: (ctx, cam) => {
        if (chemin.length < 2) return;
        ctx.save();
        ctx.beginPath();
        chemin.forEach((p, k) => { const e = versEcran(cam, p.x, p.y); if (k === 0) ctx.moveTo(e.x_px, e.y_px); else ctx.lineTo(e.x_px, e.y_px); });
        ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.strokeStyle = '#ffd400'; ctx.stroke();
        ctx.lineWidth = 1; ctx.strokeStyle = '#1a1a1a'; ctx.stroke();
        ctx.restore();
      },
    });
    history.replaceState(null, '', ecrireReglages(r));
    majLecture(true);
  }

  /** Le coureur dose lui-même son effort (UF 3.8) : seulement quand il choisit aussi sa ligne. */
  const planActif = (): boolean => reglages.ligne === 'auto' && reglages.effort === 'coureur';

  /** Branche la conduite : un pilote qui suit la ligne réglée, ou (« auto ») l'IA du coureur avec la seule puissance imposée. */
  function appliquerLigne(): void {
    if (!sim) return;
    planAffiche = null; graphiques.definirPlan(null);
    const aLaMain = !planActif();
    curseurP.disabled = inP.disabled = !aLaMain;
    raccourcis.querySelectorAll('button').forEach((b) => { b.disabled = !aLaMain; });
    if (reglages.ligne === 'auto') {
      trajectoire = null;
      sim.definirPilote(COUREUR, null);
      sim.imposerPuissance(COUREUR, planActif() ? null : puissance_w);
    } else {
      trajectoire = reglages.ligne === 'mediane' ? null : sim.etape.trajectoire(reglages.ligne);
      sim.imposerPuissance(COUREUR, null);
      sim.definirPilote(COUREUR, pilote as never);
    }
  }

  function fixerPuissance(w: number): void {
    puissance_w = Math.min(PUISSANCE_MAX_W, Math.max(0, Math.round(w)));
    if (sim && reglages.ligne === 'auto' && !planActif()) sim.imposerPuissance(COUREUR, puissance_w);
    curseurP.value = String(puissance_w); inP.value = String(puissance_w);
    reglages = { ...reglages, puissance_w };
    history.replaceState(null, '', ecrireReglages(reglages));
  }

  function lireFormulaire(): ReglagesBanc {
    return normaliser({
      type: selType.value as ReglagesBanc['type'], km: Number(inKm.value), graine: Number(inGraine.value), ventKmh: Number(inVent.value),
      direction: selDirection.value as CleDirection, puissance_w, multiplicateur: Number(selTemps.value), ligne: selLigne.value as LigneBanc,
      effort: selEffort.value as ReglagesBanc['effort'], erreurResteProcent: Number(inErreur.value),
    });
  }

  form.addEventListener('submit', (e) => { e.preventDefault(); demarrer(lireFormulaire()); });
  bRecommencer.addEventListener('click', () => demarrer({ ...reglages, puissance_w }));
  curseurP.addEventListener('input', () => fixerPuissance(Number(curseurP.value)));
  inP.addEventListener('change', () => fixerPuissance(Number(inP.value)));
  selEffort.addEventListener('change', () => {
    reglages = { ...reglages, effort: selEffort.value as ReglagesBanc['effort'] };
    appliquerLigne();
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  selLigne.addEventListener('change', () => {
    reglages = { ...reglages, ligne: selLigne.value as LigneBanc };
    appliquerLigne();
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  selTemps.addEventListener('change', () => {
    reglages = { ...reglages, multiplicateur: Number(selTemps.value) };
    if (rendu) rendu.options = { ...rendu.options, orientation: orientationEffective('auto', reglages.multiplicateur) };
    history.replaceState(null, '', ecrireReglages(reglages));
  });
  const basculerPause = (): void => { if (arrive) return; enPause = !enPause; dernierT = null; bPause.textContent = enPause ? 'Reprendre' : 'Pause'; };
  bPause.addEventListener('click', basculerPause);
  addEventListener('keydown', (e) => {
    if (!visible) return;
    const c = e.target as HTMLElement;
    if (c.tagName === 'INPUT' || c.tagName === 'SELECT' || c.tagName === 'TEXTAREA') return;
    if (e.key === ' ' && c.tagName !== 'BUTTON') { e.preventDefault(); basculerPause(); }
    else if (e.key === 'ArrowUp' && c !== graphiques.canvas) { e.preventDefault(); fixerPuissance(puissance_w + (e.shiftKey ? 50 : 10)); }
    else if (e.key === 'ArrowDown' && c !== graphiques.canvas) { e.preventDefault(); fixerPuissance(puissance_w - (e.shiftKey ? 50 : 10)); }
  });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => rendu?.rafraichirPalette());

  /** Avance la simulation de `dtSim_s` secondes simulées, en enregistrant les courbes ; s'arrête à l'arrivée. */
  let pasDerniereImage = 0;
  let budgetAtteint = false;
  function avancer(dtSim_s: number, plafond = PAS_MAX_PAR_IMAGE, budget_ms = BUDGET_SIMULATION_MS): void {
    pasDerniereImage = 0; budgetAtteint = false;
    if (!sim || arrive) return;
    accumule_s += dtSim_s;
    const pas_s = (dernierInst as Instantane).pas_s;
    let n = Math.floor(accumule_s / pas_s);
    accumule_s -= n * pas_s;
    if (n > plafond) n = plafond; // on ralentit plutôt que de figer l'écran (le temps en trop est abandonné, pas rattrapé)
    const longueur = sim.etape.longueur_m;
    const debut_ms = performance.now();
    for (let k = 0; k < n; k++) {
      // Budget de temps : on regarde l'horloge tous les 16 pas ; si on l'a dépassé, on s'arrête là et le temps simulé restant est abandonné.
      if (k % 16 === 15 && performance.now() - debut_ms > budget_ms) { budgetAtteint = true; accumule_s = 0; break; }
      sPrecedent = dernierInst?.coureurs[0]?.s_m ?? 0;
      sim.avancer(1);
      pasDerniereImage++;
      const i = instantane();
      dernierInst = i;
      // Garde : une valeur non finie ne doit jamais atteindre le dessin (une position infinie ou indéfinie peut faire boucler le rendu).
      const c0 = i.coureurs[0];
      if (!c0 || !Number.isFinite(c0.s_m + c0.vitesse_m_s + c0.d_m)) { echecSimulation(i); return; }
      if (c0.s_m - dernierS_chemin >= PAS_CHEMIN_M || c0.s_m < dernierS_chemin) {
        const q = sim.etape.versMonde(c0.s_m, c0.d_m);
        chemin.push({ x: q.x_m, y: q.y_m, s: c0.s_m }); dernierS_chemin = c0.s_m;
        while (chemin.length > 0 && c0.s_m - (chemin[0] as { s: number }).s > LONGUEUR_CHEMIN_M) chemin.shift();
      }
      if (i.instant_s - (serie.dernier?.t_s ?? -Infinity) >= serie.pasCourant_s - 1e-9) serie.ajouter(echantillon(i));
      if ((i.coureurs[0]?.s_m ?? 0) >= longueur) { terminer(); break; }
    }
    graphiques.marquerSale();
  }

  function echecSimulation(i: Instantane): void {
    enPause = true; bPause.textContent = 'Arrêté'; bPause.disabled = true;
    statut.textContent = 'La simulation s\'est arrêtée : une valeur n\'est plus un nombre fini. Cliquez sur « Recommencer ». (Détail dans la console du navigateur.)';
    console.error('[banc] valeur non finie', JSON.stringify({ reglages, t_s: i.instant_s, coureur: i.coureurs[0] }));
  }

  function terminer(): void {
    arrive = true; enPause = true;
    const i = dernierInst as Instantane;
    serie.ajouter(echantillon(i), true);
    bPause.textContent = 'Arrivée'; bPause.disabled = true;
    const c = i.coureurs[0];
    statut.textContent = c
      ? `Arrivée en ${duree(i.instant_s)} sur la ligne « ${NOMS_LIGNE[reglages.ligne].toLowerCase()} » (moyenne ${kmh((c.s_m) / Math.max(1, i.instant_s))}), travail ${Math.round(c.travail_j / 1000).toLocaleString('fr-FR')} kJ, fond restant ${pourcent(c.fond_ratio)}, explosion ${pourcent(c.explosion_ratio)}.`
      : '';
    majLecture(true);
  }

  function majLecture(force = false): void {
    const i = dernierInst;
    if (!i || !sim) return;
    const maintenant = performance.now();
    if (!force && maintenant - derniereLecture < 100) return;
    derniereLecture = maintenant;
    const c = i.coureurs[0];
    if (!c) return;
    const lieu = sim.etape.lire(Math.min(c.s_m, sim.etape.longueur_m));
    const poser = (nom: string, texte: string): void => { const dd = valeurs.get(nom); if (dd && dd.textContent !== texte) dd.textContent = texte; };
    poser('Distance', `${positionKm(c.s_m)} sur ${positionKm(sim.etape.longueur_m)}`);
    poser('Temps', duree(i.instant_s));
    poser('Vitesse', kmh(c.vitesse_m_s));
    poser('Limite de sécurité', c.limite_m_s >= 24.99 ? 'aucune (ligne droite)' : kmh(c.limite_m_s));
    poser('Pente et altitude', `${penteSignee(lieu.pente_ratio)} · ${altitude(lieu.altitude_m)}`);
    poser('Puissance', Math.abs(puissance_w - c.puissance_w) > 1 ? `${watts(c.puissance_w)} (demandés : ${watts(puissance_w)})` : watts(c.puissance_w));
    poser('Seuil du moment', watts(c.seuil_w));
    poser('Explosion', pourcent(c.explosion_ratio));
    poser('Fond', pourcent(c.fond_ratio));
    poser('Travail', `${Math.round(c.travail_j / 1000).toLocaleString('fr-FR')} kJ`);
    const t = sim.journal.derniere(COUREUR);
    if (reglages.ligne === 'auto' && t?.vouloir.produit.etage === 'volontes') {
      const m = t.vouloir.produit.manoeuvre;
      poser('Ligne choisie', (m.raisons.find((r) => r.code === 'ligne_course' || r.code === 'ligne_mediane')?.explication) ?? '–');
      const decel = m.visees.find((x) => x.grandeur === 'decelerationVisee_m_s2')?.valeur ?? 0;
      poser('Freinage décidé', decel > 0 ? (m.raisons.find((r) => r.code === 'freinage_virage')?.explication ?? `Je freine à ${decel.toFixed(1)} m/s².`) : 'Je ne freine pas.');
      if (t.percevoir.produit.etage === 'percu') dernierPercu = t.percevoir.produit;
    } else { poser('Ligne choisie', `Imposée : ${NOMS_LIGNE[reglages.ligne].toLowerCase()}`); poser('Freinage décidé', 'Aucun (réglé à la main)'); }
    const volontes = t?.vouloir.produit;
    const plan = planActif() && volontes?.etage === 'volontes' ? volontes.plan : null;
    if (plan !== planAffiche) {
      planAffiche = plan;
      graphiques.definirPlan(plan ? { s_m: plan.puissance_w.map((_, k) => (plan.premierTroncon_n + k + 0.5) * plan.pas_m), puissance_w: plan.puissance_w } : null);
    }
    if (plan && volontes?.etage === 'volontes') {
      poser('Plan d\'effort', t?.vouloir.raisons.find((r) => r.code === 'objectif:plan_effort')?.explication.replace(/^\[objectif\] /, '') ?? '–');
      const voulue = volontes.manoeuvre.visees.find((x) => x.grandeur === 'puissanceVisee_w')?.valeur ?? 0;
      poser('Effort planifié ici', `${watts(voulue)} (réalisée : ${watts(c.puissance_w)})`);
      const crue = t?.interpreter.produit.etage === 'croyances' ? t.interpreter.produit.resteAParcourir.distance_m : plan.fin_m - c.s_m;
      poser('Reste estimé', `${distance(crue)} en ${duree(plan.tempsRestant_s)} (vrai : ${distance(Math.max(0, sim.etape.longueur_m - c.s_m))})`);
    } else {
      poser('Plan d\'effort', 'Pas de plan : la puissance est réglée à la main'); poser('Effort planifié ici', '–'); poser('Reste estimé', '–');
    }
    poser('Vent ressenti', dernierPercu ? ventRessentiLisible(dernierPercu.vent.vitesse_m_s, dernierPercu.vent.provenance_rad) : '–');
  }

  let sAffichee = 0;
  function dessinerScene(): void {
    if (!rendu || !dernierInst) return;
    sAffichee = positionAffichee(sPrecedent, dernierInst.coureurs[0]?.s_m ?? 0, accumule_s, dernierInst.pas_s, enPause || arrive);
    rendu.options.decalage_m = dernierInst.coureurs[0]?.d_m ?? 0;
    rendu.dessiner(sAffichee);
  }

  function image(t: number): void {
    requestAnimationFrame(image);
    // Ni simulation ni dessin hors de la vue : ce serait du travail (et de la mémoire) pris sur les autres vues.
    if (!visible || !sim) { dernierT = null; return; }
    const intervalle_ms = dernierT === null ? 0 : t - dernierT;
    const dt = dernierT === null ? 0 : Math.min(intervalle_ms / 1000, 0.1);
    dernierT = t;
    if (intervalle_ms > IMAGE_LENTE_MS) {
      console.warn('[banc] image lente', Math.round(intervalle_ms), 'ms', JSON.stringify({ reglages, s_m: Math.round(dernierInst?.coureurs[0]?.s_m ?? 0), points: serie.longueur_n, pasDerniereImage, budgetAtteint }));
    }
    recents.push(intervalle_ms); if (recents.length > 60) recents.shift();
    if (!enPause && !arrive) avancer(dt * reglages.multiplicateur);
    dessinerScene();
    graphiques.dessiner();
    majLecture();
    if (t - derniereDiag > 500) {
      derniereDiag = t;
      const moy = recents.length > 1 ? recents.slice(1).reduce((a, b) => a + b, 0) / (recents.length - 1) : 0;
      const texte = `image ${moy ? moy.toFixed(0) : '–'} ms · ${pasDerniereImage} pas simulés par image${budgetAtteint ? ' · limite de temps atteinte : la simulation ralentit' : ''}`;
      if (diag.textContent !== texte) diag.textContent = texte;
    }
  }
  requestAnimationFrame(image);

  // — crochets pour la mesure automatique (navigateur piloté) —
  const hooks = {
    etat(): EtatBanc {
      const i = dernierInst as Instantane;
      const c = i.coureurs[0];
      return {
        t_s: i.instant_s, s_m: c?.s_m ?? 0, longueur_m: sim?.etape.longueur_m ?? 0, vitesse_m_s: c?.vitesse_m_s ?? 0, puissance_w: c?.puissance_w ?? 0, seuil_w: c?.seuil_w ?? 0,
        explosion_ratio: c?.explosion_ratio ?? 0, fond_ratio: c?.fond_ratio ?? 0, travail_j: c?.travail_j ?? 0,
        pointsSerie: serie.longueur_n, pasSerie_s: serie.pasCourant_s, capaciteSerie: serie.capacite_n, enPause, arrive, visible, reglages: { ...reglages, puissance_w },
      };
    },
    /** Modifie la puissance demandée et/ou relance un essai avec d'autres réglages. */
    regler(r: ReglagesPartiels, relancer = false): void {
      if (r.puissance_w !== undefined) fixerPuissance(r.puissance_w);
      if (r.multiplicateur !== undefined) { selTemps.value = String(r.multiplicateur); selTemps.dispatchEvent(new Event('change')); }
      if (relancer) demarrer(normaliser({ ...reglages, ...r, puissance_w }));
    },
    pause(valeur: boolean): void { if (enPause !== valeur) basculerPause(); },
    /** Fait avancer la simulation de `duree_s` secondes simulées, sans attendre le temps réel (comme le ferait la boucle). */
    simuler(duree_s: number): void { avancer(duree_s, Infinity, Infinity); graphiques.dessiner(true); majLecture(true); },
    echantillons: (): readonly Echantillon[] => serie.tous,
    /** Position (m) à laquelle la scène a été dessinée à la dernière image. */
    positionAffichee: (): number => sAffichee,
    couleurs: () => graphiques.couleurs(),
    geometrie: () => graphiques.geometrie(),
    dessins: () => graphiques.dessins(),
    diagnostic: () => diag.textContent ?? '',
    lecture: (): Record<string, string> => Object.fromEntries([...valeurs].map(([k, v]) => [k, v.textContent ?? ''])),
  };
  (window as unknown as { __banc: typeof hooks }).__banc = hooks;

  return {
    racine,
    ouvrir() {
      racine.hidden = false; visible = true;
      if (!sim) demarrer(lireReglages(location.hash));
      dernierT = null;
      graphiques.marquerSale();
    },
    fermer() { racine.hidden = true; visible = false; },
  };
}
