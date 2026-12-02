// Banc d'essai (UF 3.4) : les courbes de l'essai, le long de l'étape. Quatre panneaux empilés (altitude, vitesse, puissance, réserves)
// qui partagent l'axe des distances. Une seule mesure par axe : jamais deux échelles sur un même panneau.
import { altitude, duree, kmh, penteSignee, pourcent, positionKm, watts } from '../format.ts';
import type { Echantillon, Serie } from './serie.ts';

export interface ProfilCourbe { readonly s_m: readonly number[]; readonly altitude_m: readonly number[] }
export interface DonneesCourbes { readonly serie: Serie; readonly longueur_m: number; readonly profil: ProfilCourbe }

export interface GeometrieCourbes {
  readonly x0: number; readonly x1: number; readonly longueur_m: number;
  readonly panneaux: readonly { readonly cle: string; readonly top: number; readonly hauteur: number; readonly min: number; readonly max: number }[];
}

/** Le plan d'effort du coureur devant lui : la puissance prévue sur chaque tronçon (au milieu du tronçon). */
export interface PlanCourbe { readonly s_m: readonly number[]; readonly puissance_w: readonly number[] }

export interface VueGraphiques {
  readonly racine: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  /** Nouvel essai : remet les échelles à leur valeur de départ. */
  definir(d: DonneesCourbes): void;
  /** Le plan d'effort du coureur (UF 3.8), tracé devant lui dans le panneau de puissance ; null : pas de plan. */
  definirPlan(plan: PlanCourbe | null): void;
  /** Signale que des points ont été ajoutés (ou que l'affichage doit être refait). */
  marquerSale(): void;
  /** Redessine si nécessaire (au plus 20 fois par seconde, sauf `forcer`). */
  dessiner(forcer?: boolean): void;
  /** Pour les mesures automatiques : les couleurs lues dans la feuille de style. */
  couleurs(): Record<string, string>;
  /** Pour les mesures automatiques : où sont les panneaux et leurs échelles dans la dernière image dessinée (pixels CSS). */
  geometrie(): GeometrieCourbes | null;
  /** Pour les mesures automatiques : nombre de fois où les courbes ont été réellement redessinées. */
  dessins(): number;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, classe?: string, texte?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texte !== undefined) e.textContent = texte;
  return e;
};

type Cle = 'altitude' | 'vitesse' | 'puissance' | 'reserves';
interface Panneau { readonly cle: Cle; readonly titre: string; readonly hauteur: number }
const PANNEAUX: readonly Panneau[] = [
  { cle: 'altitude', titre: 'Altitude', hauteur: 92 },
  { cle: 'vitesse', titre: 'Vitesse', hauteur: 92 },
  { cle: 'puissance', titre: 'Puissance', hauteur: 120 },
  { cle: 'reserves', titre: 'Réserves', hauteur: 108 },
];
// `entre` contient la ligne de titre et de légende du panneau qui suit : rien ne chevauche les courbes.
const MARGE = { gauche: 52, droite: 14, haut: 26, bas: 26, entre: 30 };
const HAUTEUR_TOTALE = MARGE.haut + PANNEAUX.reduce((a, p) => a + p.hauteur, 0) + MARGE.entre * (PANNEAUX.length - 1) + MARGE.bas;

/** Graduation « ronde » : un pas de 1, 2 ou 5 × 10^k tel qu'il y ait environ `n` graduations sur [0, max]. */
export function pasRond(max: number, n: number): number {
  const brut = Math.max(max, 1e-9) / n;
  const p = Math.pow(10, Math.floor(Math.log10(brut)));
  for (const m of [1, 2, 5, 10]) if (m * p >= brut) return m * p;
  return 10 * p;
}

/** Plus petit multiple de `pas` qui contient `x`. */
export const arrondiHaut = (x: number, pas: number): number => Math.ceil(x / pas - 1e-9) * pas;

interface Echelles { vitesseMax_kmh: number; puissanceMax_w: number }
const ECHELLES_DEPART: Echelles = { vitesseMax_kmh: 50, puissanceMax_w: 400 };

export function monterGraphiques(parent: HTMLElement): VueGraphiques {
  const racine = el('div', 'courbes');
  const canvas = el('canvas', 'cv-courbes');
  canvas.tabIndex = 0;
  canvas.style.width = '100%';
  canvas.style.height = `${HAUTEUR_TOTALE}px`;
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', 'Courbes de l\'essai selon la distance : altitude, vitesse et limite de sécurité, puissance et seuil, explosion et fond. Flèches gauche et droite : lire les valeurs ; un tableau suit.');
  const info = el('div', 'courbes-info');
  info.hidden = true;
  info.setAttribute('role', 'status');
  const details = el('details', 'courbes-tableau');
  const resume = el('summary', undefined, 'Voir les valeurs en tableau');
  const tableau = el('table', 'tableau');
  details.append(resume, tableau);
  racine.append(canvas, info, details);
  parent.append(racine);

  let donnees: DonneesCourbes | null = null;
  let planAvenir: PlanCourbe | null = null;
  let echelles: Echelles = { ...ECHELLES_DEPART };
  let sale = true;
  let survol: number | null = null; // indice du point survolé ou choisi au clavier
  let tableauSale = false;
  let geometrie: GeometrieCourbes | null = null;
  let dernierDessin = 0;
  let nbDessins = 0;

  const cs = () => getComputedStyle(document.documentElement);
  function palette() {
    const s = cs();
    const v = (n: string) => s.getPropertyValue(n).trim();
    return {
      carte: v('--carte'), texte: v('--texte'), discret: v('--discret'), trait: v('--trait'), accent: v('--accent'),
      vitesse: v('--serie-1'), puissance: v('--serie-2'), explosion: v('--serie-3'), fond: v('--serie-4'),
    };
  }

  /** Haut du panneau `i` (pixels CSS). */
  const hautPanneau = (i: number): number => MARGE.haut + PANNEAUX.slice(0, i).reduce((a, p) => a + p.hauteur + MARGE.entre, 0);

  function domaine(cle: Cle): { min: number; max: number } {
    const d = donnees;
    if (cle === 'altitude' && d) {
      let min = Infinity, max = -Infinity;
      for (const z of d.profil.altitude_m) { min = Math.min(min, z); max = Math.max(max, z); }
      const marge = Math.max(20, (max - min) * 0.08);
      return { min: min - marge, max: max + marge };
    }
    if (cle === 'vitesse') return { min: 0, max: echelles.vitesseMax_kmh };
    if (cle === 'puissance') return { min: 0, max: echelles.puissanceMax_w };
    return { min: 0, max: 100 };
  }

  function majEchelles(): void {
    const s = donnees?.serie;
    if (!s) return;
    let v = echelles.vitesseMax_kmh, p = echelles.puissanceMax_w;
    for (const e of s.tous) {
      v = Math.max(v, e.vitesse_m_s * 3.6 * 1.08);
      p = Math.max(p, Math.max(e.puissance_w, e.seuil_w, e.planifiee_w ?? 0) * 1.1);
    }
    if (planAvenir) for (const w of planAvenir.puissance_w) p = Math.max(p, w * 1.1);
    // les échelles ne font que croître pendant un essai : les courbes déjà tracées ne « sautent » pas
    echelles = { vitesseMax_kmh: arrondiHaut(v, 10), puissanceMax_w: arrondiHaut(p, 100) };
  }

  function dessiner(): void {
    if (!sale) return;
    sale = false;
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(320, canvas.clientWidth);
    const h = HAUTEUR_TOTALE;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    nbDessins++;
    const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const c = palette();
    ctx.fillStyle = c.carte; ctx.fillRect(0, 0, w, h);
    const d = donnees;
    if (!d) return;
    majEchelles();

    const L = d.longueur_m;
    const x0 = MARGE.gauche, x1 = w - MARGE.droite, plotW = x1 - x0;
    const X = (s_m: number): number => x0 + (s_m / L) * plotW;
    ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
    ctx.textBaseline = 'middle';

    const pts = d.serie.tous;
    const dernier = d.serie.dernier;
    geometrie = { x0, x1, longueur_m: L, panneaux: PANNEAUX.map((p, i) => ({ cle: p.cle, top: hautPanneau(i), hauteur: p.hauteur, ...domaine(p.cle) })) };

    PANNEAUX.forEach((pan, i) => {
      const top = hautPanneau(i), bas = top + pan.hauteur;
      const dom = domaine(pan.cle);
      const Y = (v: number): number => bas - ((v - dom.min) / (dom.max - dom.min)) * pan.hauteur;

      // grille : filets d'un pixel, discrets, et graduations de l'axe
      const pas = pasRond(dom.max - dom.min, 3);
      ctx.lineWidth = 1; ctx.strokeStyle = c.trait; ctx.fillStyle = c.discret; ctx.textAlign = 'right';
      for (let g = Math.ceil(dom.min / pas) * pas; g <= dom.max + 1e-9; g += pas) {
        const y = Math.round(Y(g)) + 0.5;
        ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke();
        ctx.fillText(String(Math.round(g)), x0 - 8, y);
      }

      // titre et légende (au moins deux séries : légende toujours présente)
      ctx.textAlign = 'left'; ctx.fillStyle = c.discret;
      const unite = { altitude: 'm', vitesse: 'km/h', puissance: 'W', reserves: '%' }[pan.cle];
      let lx = x0;
      const titre = `${pan.titre} (${unite})`;
      ctx.font = '600 12px system-ui, -apple-system, "Segoe UI", sans-serif';
      ctx.fillText(titre, lx, top - 12); lx += ctx.measureText(titre).width + 16;
      ctx.font = '11px system-ui, -apple-system, "Segoe UI", sans-serif';
      const cle = (couleur: string, texte: string, tirets: boolean): void => {
        ctx.strokeStyle = couleur; ctx.lineWidth = 2; ctx.setLineDash(tirets ? [4, 3] : []);
        ctx.beginPath(); ctx.moveTo(lx, top - 12); ctx.lineTo(lx + 16, top - 12); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = c.discret; ctx.fillText(texte, lx + 22, top - 12); lx += 22 + ctx.measureText(texte).width + 14;
      };
      if (pan.cle === 'vitesse') { cle(c.vitesse, 'vitesse', false); cle(c.discret, 'limite de sécurité (zone grisée : interdite)', false); }
      if (pan.cle === 'puissance') { cle(c.puissance, 'délivrée', false); cle(c.discret, 'seuil du moment', true); if (planAvenir) cle(c.accent, 'planifiée (plan en pointillés devant)', true); }
      if (pan.cle === 'reserves') { cle(c.explosion, 'explosion', false); cle(c.fond, 'fond', false); }

      ctx.save();
      // un peu de marge au-dessus et au-dessous : une courbe à 0 % ou à 100 % ne doit pas être rognée de moitié par le bord du panneau
      ctx.beginPath(); ctx.rect(x0, top - 4, plotW, pan.hauteur + 8); ctx.clip();
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      const ligne = (couleur: string, f: (e: Echantillon) => number, epaisseur = 2, tirets = false): void => {
        if (pts.length === 0) return;
        ctx.strokeStyle = couleur; ctx.lineWidth = epaisseur; ctx.setLineDash(tirets ? [5, 4] : []);
        ctx.beginPath();
        pts.forEach((e, k) => { const x = X(e.s_m), y = Y(f(e)); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.stroke(); ctx.setLineDash([]);
      };

      if (pan.cle === 'altitude') {
        // le profil entier de l'étape (contexte), la part déjà parcourue en plus marqué
        ctx.beginPath(); ctx.moveTo(X(0), bas);
        d.profil.s_m.forEach((s, k) => ctx.lineTo(X(s), Y(d.profil.altitude_m[k] as number)));
        ctx.lineTo(X(L), bas); ctx.closePath();
        ctx.fillStyle = c.discret; ctx.globalAlpha = 0.12; ctx.fill(); ctx.globalAlpha = 1;
        ctx.strokeStyle = c.trait; ctx.lineWidth = 1.5; ctx.beginPath();
        d.profil.s_m.forEach((s, k) => { const x = X(s), y = Y(d.profil.altitude_m[k] as number); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
        ctx.stroke();
        ligne(c.texte, (e) => e.altitude_m, 2);
      } else if (pan.cle === 'vitesse') {
        // La limite de sécurité est un plafond : plafonnée au haut du graphique en ligne droite, elle plonge en encoche dans chaque virage ; la zone interdite au-dessus est teintée.
        if (pts.length > 0) {
          const haut = (e: Echantillon): number => Y(Math.min(e.limite_m_s * 3.6, dom.max));
          ctx.beginPath(); ctx.moveTo(X((pts[0] as Echantillon).s_m), top - 4);
          pts.forEach((e) => ctx.lineTo(X(e.s_m), haut(e)));
          ctx.lineTo(X((pts[pts.length - 1] as Echantillon).s_m), top - 4); ctx.closePath();
          ctx.fillStyle = c.discret; ctx.globalAlpha = 0.14; ctx.fill(); ctx.globalAlpha = 1;
        }
        ligne(c.discret, (e) => Math.min(e.limite_m_s * 3.6, dom.max), 1.5); // en trait plein : les pointillés sur de longues polylignes sont ce que le Canvas dessine le plus lentement
        ligne(c.vitesse, (e) => e.vitesse_m_s * 3.6);
      } else if (pan.cle === 'puissance') {
        ligne(c.discret, (e) => e.seuil_w, 2, true);
        if (planAvenir && planAvenir.s_m.length > 0) {
          // le plan d'effort devant le coureur (le dernier qu'il a fait), en pointillés fins
          ctx.strokeStyle = c.accent; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.7; ctx.setLineDash([2, 3]); ctx.beginPath();
          planAvenir.s_m.forEach((s, k) => { const x = X(s), y = Y(planAvenir?.puissance_w[k] as number); if (k === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); });
          ctx.stroke(); ctx.setLineDash([]); ctx.globalAlpha = 1;
        }
        if (pts.some((e) => e.planifiee_w != null)) ligne(c.accent, (e) => e.planifiee_w ?? e.puissance_w, 1.5, true);
        ligne(c.puissance, (e) => e.puissance_w);
      } else {
        ligne(c.fond, (e) => e.fond_ratio * 100);
        ligne(c.explosion, (e) => e.explosion_ratio * 100);
      }
      ctx.restore();

      // repères : extrémité de chaque courbe (point plein cerclé de la couleur de fond)
      const marque = (e: Echantillon, v: number, couleur: string): void => {
        const x = X(e.s_m), y = Y(v);
        ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.fillStyle = c.carte; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fillStyle = couleur; ctx.fill();
      };
      const cible = survol !== null ? (d.serie.lire(survol) ?? dernier) : dernier;
      if (cible) {
        if (pan.cle === 'altitude') marque(cible, cible.altitude_m, c.accent);
        else if (pan.cle === 'vitesse') { if (cible.limite_m_s * 3.6 < dom.max) marque(cible, cible.limite_m_s * 3.6, c.discret); marque(cible, cible.vitesse_m_s * 3.6, c.vitesse); }
        else if (pan.cle === 'puissance') { marque(cible, cible.seuil_w, c.discret); marque(cible, cible.puissance_w, c.puissance); }
        else { marque(cible, cible.fond_ratio * 100, c.fond); marque(cible, cible.explosion_ratio * 100, c.explosion); }
      }
    });

    // repère vertical du survol, sur tous les panneaux
    if (survol !== null) {
      const e = d.serie.lire(survol);
      if (e) {
        const x = Math.round(X(e.s_m)) + 0.5;
        ctx.strokeStyle = c.discret; ctx.lineWidth = 1; ctx.beginPath();
        ctx.moveTo(x, MARGE.haut); ctx.lineTo(x, h - MARGE.bas); ctx.stroke();
      }
    }

    // axe des distances, en bas
    ctx.fillStyle = c.discret; ctx.textAlign = 'center'; ctx.strokeStyle = c.trait; ctx.lineWidth = 1;
    const pasKm = pasRond(L / 1000, 8) * 1000;
    for (let g = 0; g <= L + 1e-6; g += pasKm) {
      const x = X(g);
      ctx.fillText(`${Math.round(g / 1000)}`, x, h - MARGE.bas + 14);
    }
    ctx.textAlign = 'right'; ctx.fillText('km', x0 - 8, h - MARGE.bas + 14);
    ctx.textAlign = 'left';
  }

  function indiceAuClavierOuSouris(clientX: number): number | null {
    const d = donnees;
    if (!d || d.serie.longueur_n === 0) return null;
    const r = canvas.getBoundingClientRect();
    const x = clientX - r.left;
    const s = ((x - MARGE.gauche) / (r.width - MARGE.gauche - MARGE.droite)) * d.longueur_m;
    const dernier = d.serie.dernier as Echantillon;
    if (s > dernier.s_m + d.longueur_m * 0.01 || s < -d.longueur_m * 0.01) return null; // hors de la partie parcourue
    return d.serie.plusProche(s);
  }

  function montrerInfo(clientX: number | null, clientY = 0): void {
    const d = donnees;
    if (!d || survol === null) { info.hidden = true; return; }
    const e = d.serie.lire(survol);
    if (!e) { info.hidden = true; return; }
    info.replaceChildren();
    const c = palette();
    const entete = el('div', 'info-tete', `${positionKm(e.s_m)} · ${duree(e.t_s)}`);
    info.append(entete);
    const ligne = (couleur: string, tirets: boolean, nom: string, valeur: string): void => {
      const l = el('div', 'info-ligne');
      const cle = el('span', 'info-cle'); cle.style.borderTopColor = couleur; cle.style.borderTopStyle = tirets ? 'dashed' : 'solid';
      const v = el('strong', undefined, valeur); const n = el('span', 'info-nom', nom);
      l.append(cle, v, n); info.append(l);
    };
    ligne(c.vitesse, false, 'vitesse', kmh(e.vitesse_m_s));
    ligne(c.discret, false, 'limite de sécurité', e.limite_m_s >= 24.99 ? 'aucune' : kmh(e.limite_m_s));
    ligne(c.puissance, false, 'puissance', watts(e.puissance_w));
    if (e.planifiee_w != null) ligne(c.accent, true, 'planifiée', watts(e.planifiee_w));
    ligne(c.discret, true, 'seuil du moment', watts(e.seuil_w));
    ligne(c.explosion, false, 'explosion', pourcent(e.explosion_ratio));
    ligne(c.fond, false, 'fond', pourcent(e.fond_ratio));
    const route = el('div', 'info-route', `altitude ${altitude(e.altitude_m)} · pente ${penteSignee(e.pente_ratio)}`);
    info.append(route);
    info.hidden = false;
    // placement : près du pointeur, du côté où il reste de la place
    const r = racine.getBoundingClientRect();
    const largeur = info.offsetWidth;
    const px = clientX === null ? r.width / 2 : clientX - r.left;
    const gauche = px + 16 + largeur > r.width ? px - 16 - largeur : px + 16;
    info.style.left = `${Math.max(0, gauche)}px`;
    info.style.top = `${Math.max(0, Math.min(clientY - r.top - 20, HAUTEUR_TOTALE - info.offsetHeight))}px`;
  }

  canvas.addEventListener('pointermove', (ev) => {
    const i = indiceAuClavierOuSouris(ev.clientX);
    if (i !== survol) { survol = i; sale = true; }
    montrerInfo(ev.clientX, ev.clientY);
  });
  canvas.addEventListener('pointerleave', () => { survol = null; sale = true; info.hidden = true; });
  canvas.addEventListener('keydown', (ev) => {
    const d = donnees;
    if (!d || d.serie.longueur_n === 0) return;
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'Escape') return;
    ev.preventDefault();
    if (ev.key === 'Escape') { survol = null; info.hidden = true; sale = true; return; }
    const n = d.serie.longueur_n;
    const base = survol ?? n - 1;
    survol = Math.max(0, Math.min(n - 1, base + (ev.key === 'ArrowRight' ? 1 : -1) * Math.max(1, Math.round(n / 100))));
    sale = true;
    const e = d.serie.lire(survol);
    const r = canvas.getBoundingClientRect();
    montrerInfo(e ? r.left + MARGE.gauche + (e.s_m / d.longueur_m) * (r.width - MARGE.gauche - MARGE.droite) : null, r.top + 60);
  });
  canvas.addEventListener('blur', () => { survol = null; info.hidden = true; sale = true; });
  new ResizeObserver(() => { sale = true; }).observe(canvas);
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { sale = true; });

  // — tableau de valeurs (toujours disponible : rien n'est réservé à l'infobulle) —
  const ENTETES = ['Distance', 'Temps', 'Vitesse', 'Limite', 'Puissance', 'Seuil du moment', 'Explosion', 'Fond', 'Altitude', 'Pente'];
  function remplirTableau(): void {
    tableauSale = false;
    const d = donnees;
    const thead = el('thead'); const tr = el('tr');
    for (const t of ENTETES) tr.append(el('th', undefined, t));
    thead.append(tr);
    const tbody = el('tbody');
    const n = d?.serie.longueur_n ?? 0;
    const lignes = Math.min(n, 14);
    for (let k = 0; k < lignes; k++) {
      const e = d?.serie.lire(lignes === 1 ? 0 : Math.round((k * (n - 1)) / (lignes - 1)));
      if (!e) continue;
      const l = el('tr');
      for (const v of [positionKm(e.s_m), duree(e.t_s), kmh(e.vitesse_m_s), e.limite_m_s >= 24.99 ? 'aucune' : kmh(e.limite_m_s), watts(e.puissance_w), watts(e.seuil_w), pourcent(e.explosion_ratio), pourcent(e.fond_ratio), altitude(e.altitude_m), penteSignee(e.pente_ratio)]) l.append(el('td', undefined, v));
      tbody.append(l);
    }
    tableau.replaceChildren(thead, tbody);
  }
  details.addEventListener('toggle', () => { if (details.open) remplirTableau(); });
  let dernierTableau = 0;

  return {
    racine, canvas,
    definirPlan(plan) { planAvenir = plan; if (plan) majEchelles(); sale = true; },
    definir(d) { donnees = d; planAvenir = null; echelles = { ...ECHELLES_DEPART }; survol = null; info.hidden = true; sale = true; tableauSale = true; },
    marquerSale() { sale = true; tableauSale = true; },
    dessiner(forcer = false) {
      // Les courbes n'ont pas besoin de 60 images par seconde : on les redessine au plus 20 fois par seconde (le coût croît avec le nombre de points).
      if (!forcer && sale && performance.now() - dernierDessin < 50) return;
      if (sale) dernierDessin = performance.now();
      dessiner();
      if (details.open && tableauSale && performance.now() - dernierTableau > 1000) { dernierTableau = performance.now(); remplirTableau(); }
    },
    couleurs() { const c = palette(); return { ...c }; },
    geometrie() { return geometrie; },
    dessins() { return nbDessins; },
  };
}
