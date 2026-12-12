// Le balancier (UF 5.11) : dans son groupe, il ne vise pas une place. Il choisit une pression (reculer, tenir, remonter, remonter fort : un écart de vitesse
// à l'allure de ceux qu'il a devant lui) et un décalage (rester dans son couloir, glisser d'un pas de côté) ; la carte de chaleur (UF 5.9) lui dit où cela
// le mènerait. La brique « décider » arbitre cinq envies, toutes permanentes : m'abriter, rester dans le groupe, ménager ma force, tenir mon allure, garder
// de la marge. La place est ce qui en résulte. Tout vient de ce qu'il CROIT (`croyances.groupe`, `croyances.autres`, son idée de l'effort).
import type { Arbitrage, Balancier, CroyanceAutre, Croyances, PointCarte, Pression, Raison, RelaisCede, RoueTenue } from '../../contrats/index.ts';
import { ABRI, BALANCIER, CARTE, EFFORT, ENVIES, PLACE, RELAIS, ROUE } from '../parametres.ts';
import { air_w, decrochage, ecartAuGroupe, noteForce, rampe, trace, type Situation } from './chasse.ts';
import { decider, type ChoixNote, type Envie } from './decider.ts';
import { puissanceNecessaire } from './planification.ts';

const L = ABRI.longueurVelo_m;
// (à égalité, il garde le premier : tenir, puis le moindre changement)
const PRESSIONS: readonly Pression[] = ['tenir', 'reculer', 'remonter', 'fort'];
const ecartRoues_m = (a: CroyanceAutre): number => a.ecartDevant_m - L;

/** Un choix du balancier : une pression, et le décalage (à l'axe de la route) où il va. */
export interface ChoixBalancier {
  readonly pression: Pression;
  readonly decalage_m: number;
}

/** Ce qu'il prévoit d'un choix : où il serait sur la carte, ce qu'il y trouverait, ce que cela lui coûterait, à quelle distance du groupe il serait. */
export interface PrevisionBalancier {
  readonly choix: ChoixBalancier;
  /** Où il serait d'ici `BALANCIER.horizon_s`, par rapport à là où il est (m, + devant, + à gauche). */
  readonly devant_m: number;
  readonly gauche_m: number;
  readonly abri_ratio: number;
  readonly avance_ratio: number;
  /** La vitesse qu'il viserait, et celle qu'il tiendrait ensuite. */
  readonly vitesse_m_s: number;
  readonly vitesseTenue_m_s: number;
  /** La puissance moyenne sur `BALANCIER.evaluation_s`, et la force qu'il y laisserait. */
  readonly puissance_w: number;
  readonly force_j: number;
  /** L'écart qu'il aurait au groupe (entre les roues ; 0 : il y est). */
  readonly ecartGroupe_m: number;
  /** La roue qu'il aurait devant lui dans ce couloir (null : personne à portée). */
  readonly roue: CroyanceAutre | null;
}

/** Ce qu'il sait de son groupe et de lui pour choisir. */
export interface Contexte {
  readonly s: Situation;
  /** L'allure qu'il aurait seul ici, à la puissance de son plan. */
  readonly allureSeul_m_s: number;
  /** Où il se mettrait sur la chaussée, s'il menait (sa ligne). */
  readonly ligne_m: number;
  /** Ramène un décalage sur la chaussée qu'il s'autorise. */
  readonly bornerD: (d_m: number) => number;
}

/** Il pourrait être là (par rapport à lui) sans que son emprise touche celle d'un autre (la règle dure de la carte, `CARTE`). */
function libre(autres: readonly CroyanceAutre[], devant_m: number, gauche_m: number): boolean {
  for (const a of autres) if (Math.abs(a.ecartDevant_m - devant_m) < CARTE.libreDevant_m && Math.abs(a.ecartLateral_m - gauche_m) < CARTE.libreCote_m) return false;
  return true;
}

/** La roue qu'il aurait devant lui dans le couloir décalé de `gauche_m` : le plus proche devant lui, à moins d'une emprise de côté, à portée (null : personne). */
export function roueDuCouloir(autres: readonly CroyanceAutre[], gauche_m: number, portee_m: number = ROUE.porteePrise_m): CroyanceAutre | null {
  let r: CroyanceAutre | null = null;
  for (const a of autres) {
    if (a.ecartDevant_m < L - ROUE.ecartViseMin_m || Math.abs(a.ecartLateral_m - gauche_m) >= PLACE.emprise_m || ecartRoues_m(a) > portee_m) continue;
    if (!r || a.ecartDevant_m < r.ecartDevant_m) r = a;
  }
  return r;
}

/** La carte, lue entre ses points : l'abri et l'avance en (devant, gauche), par interpolation ; null : en dehors de ce qu'il en a (hors de la chaussée). */
function lireCarte(carte: readonly PointCarte[], devant_m: number, gauche_m: number): { abri_ratio: number; avance_ratio: number } | null {
  // (ses points de côté : ceux de la carte, plus loin sous un vent de côté, UF 5.12)
  const D = CARTE.devant_m, G = [...new Set(carte.map((p) => p.gauche_m))].sort((a, b) => a - b);
  const x = Math.min(D[D.length - 1] as number, Math.max(D[0] as number, devant_m));
  if (gauche_m < (G[0] as number) - 1e-9 || gauche_m > (G[G.length - 1] as number) + 1e-9) return null;
  const indice = (T: readonly number[], v: number): number => {
    let k = 0;
    while (k < T.length - 2 && v >= (T[k + 1] as number) - 1e-9) k++;
    return k;
  };
  const i = indice(D, x), j = indice(G, gauche_m);
  const d0 = D[i] as number, d1 = D[i + 1] as number, g0 = G[j] as number, g1 = G[j + 1] as number;
  const u = (x - d0) / (d1 - d0), w = Math.min(1, Math.max(0, (gauche_m - g0) / (g1 - g0)));
  const pt = (d: number, g: number): PointCarte | undefined => carte.find((p) => p.devant_m === d && p.gauche_m === g);
  const coins = [[pt(d0, g0), (1 - u) * (1 - w)], [pt(d1, g0), u * (1 - w)], [pt(d0, g1), (1 - u) * w], [pt(d1, g1), u * w]] as const;
  let abri = 0, avance = 0, poids = 0;
  for (const [p, k] of coins) {
    if (k < 1e-9) continue;
    if (!p) return null;
    abri += k * p.abri_ratio; avance += k * p.avance_ratio; poids += k;
  }
  return poids > 0 ? { abri_ratio: abri / poids, avance_ratio: avance / poids } : null;
}

/** Ceux de son groupe qu'il voit, et ceux d'entre eux qui sont devant lui, du plus proche au plus loin. */
function sonGroupe(c: Croyances): { membres: CroyanceAutre[]; devant: CroyanceAutre[] } {
  const ids = new Set(c.groupe?.membres ?? []);
  const membres = c.autres.filter((a) => ids.has(a.id));
  return { membres, devant: membres.filter((a) => a.ecartDevant_m > 0).sort((a, b) => a.ecartDevant_m - b.ecartDevant_m) };
}

/** L'allure du groupe autour de lui : la vitesse moyenne des plus proches devant lui (pas ceux qui font signe de passer : ils reculent) ; null : il mène. */
export function allureDevant(devant: readonly CroyanceAutre[]): { vitesse_m_s: number; ref: CroyanceAutre } | null {
  // (devant lui, seulement des coureurs qui font signe de passer : c'est lui qui mène désormais)
  const proches = devant.filter((a) => !a.signeDePasser).slice(0, BALANCIER.reference_n);
  const ref = proches[0];
  if (!ref) return null;
  return { vitesse_m_s: proches.reduce((x, a) => x + a.vitesse_m_s, 0) / proches.length, ref };
}

/** Ce qu'il prévoit de chacun de ses choix ; les choix interdits (un point qui n'est pas libre, hors de la carte, ou qu'il ne pourrait atteindre) n'y sont pas. */
export function prevoirBalancier(c: Croyances, precedent: Balancier | null, x: Contexte): PrevisionBalancier[] {
  const g = c.groupe;
  if (!g) return [];
  const { s } = x;
  const soi_m = c.soi.decalage_m, v = c.soi.vitesse_m_s;
  const { membres, devant } = sonGroupe(c);
  const allure = allureDevant(devant);
  // (sans personne devant lui qui donne l'allure, il roule à celle de son plan ; il ne mène que s'il n'a personne du tout devant lui)
  const tete = allure === null;
  const mene = devant.length === 0;
  const vRef = allure?.vitesse_m_s ?? x.allureSeul_m_s;
  // les décalages qu'il envisage : son couloir (dans l'axe de la roue qu'il a devant lui ; en tête, sa ligne), un pas de côté, et celui où il allait
  const roue0 = roueDuCouloir(c.autres, 0);
  const couloir_m = tete ? x.ligne_m : roue0 ? soi_m + roue0.ecartLateral_m : soi_m;
  // sous un vent de côté (UF 5.12), le sillage du coureur le plus proche devant lui n'est plus dans l'axe de sa roue : il l'envisage aussi
  const derive = c.soi.deriveSillage_ratio;
  const proche = Math.abs(derive) > CARTE.sousLeVent.derive_ratio
    ? devant.filter((a) => a.ecartDevant_m > 0).reduce<CroyanceAutre | null>((p, a) => (!p || a.ecartDevant_m < p.ecartDevant_m ? a : p), null) : null;
  const sillage_m = proche ? [soi_m + proche.ecartLateral_m + derive * Math.max(proche.ecartDevant_m, L + ROUE.ecartVise_m)] : [];
  const decalages: number[] = [];
  for (const d of [couloir_m, ...sillage_m, ...(precedent ? [precedent.decalage_m] : []), soi_m - BALANCIER.derive_m, soi_m + BALANCIER.derive_m]) {
    const b = x.bornerD(d);
    if (Math.abs(b - d) > BALANCIER.memeDecalage_m) continue;
    if (decalages.some((e) => Math.abs(e - b) < BALANCIER.memeDecalage_m)) continue;
    decalages.push(b);
  }
  const E = BALANCIER.evaluation_s, H = BALANCIER.horizon_s, m = EFFORT.masse_kg;
  const P = (vit: number, abri: number): number => puissanceNecessaire(vit, s.pente_ratio, s.ventDeFace_m_s, s.ventDeTravers_m_s, abri);
  const pMax_w = s.force_j > 0 ? s.puissanceMax_w : Math.min(s.puissanceMax_w, s.seuil_w);
  const queue_m = membres.reduce((q, a) => Math.min(q, a.ecartDevant_m), Infinity);
  const ici = lireCarte(g.carte, 0, 0);
  // (au vent, il ne recule que le long du groupe : une fois derrière ceux qui le précèdent, reculer encore ouvrirait un trou)
  const trou_m = devant.reduce((t, a) => Math.min(t, a.ecartDevant_m - L), Infinity);
  // (la tête du groupe : remonter ne le fait pas passer devant, ce serait attaquer)
  const teteDuGroupe_m = devant.reduce((t, a) => Math.max(t, a.ecartDevant_m), -Infinity);
  const auVent = mene || (c.soi.abriEstime_ratio < BALANCIER.auVent_ratio && trou_m < ROUE.ecartVise_m);
  const sorties: PrevisionBalancier[] = [];
  for (const decalage_m of decalages) {
    const gauche_m = decalage_m - soi_m;
    const roue = roueDuCouloir(c.autres, gauche_m);
    const lateral = Math.abs(gauche_m) > BALANCIER.memeDecalage_m;
    // se décaler à sa hauteur : il faut que la place y soit
    if (lateral && !libre(c.autres, 0, gauche_m)) continue;
    for (const pression of PRESSIONS) {
      const dv = BALANCIER.pressions_m_s[pression];
      // tenir derrière une roue : la refermer (à la vitesse d'approche d'Agir) ; sinon, l'écart de vitesse pendant l'horizon
      const fermeture_m = roue && pression === 'tenir' ? Math.max(0, ecartRoues_m(roue) - ROUE.ecartVise_m) : 0;
      const devant_m = pression === 'tenir' ? Math.min(Math.max(...CARTE.devant_m), fermeture_m) : dv * H;
      // il ne passe pas à travers la roue de son couloir
      if (roue && pression !== 'reculer' && pression !== 'tenir' && devant_m > ecartRoues_m(roue) - ROUE.ecartVise_m) continue;
      if (pression === 'fort' && devant.length > 0 && devant_m > teteDuGroupe_m) continue;
      // (en tête, ou au vent, reculer dans son couloir, si : celui qui est dans sa roue la tient, et les autres le passent)
      const verifie = !(auVent && pression === 'reculer' && !lateral);
      if (verifie && devant_m !== 0 && !libre(c.autres, devant_m, gauche_m)) continue;
      if (verifie && Math.abs(devant_m) > 2 && !libre(c.autres, Math.sign(devant_m) * 2, gauche_m)) continue;
      const carte = lireCarte(g.carte, devant_m, gauche_m);
      if (!carte) continue;
      // reculer, en tête ou au vent, avec des coureurs de son groupe derrière lui : il ne s'arrêtera qu'à l'abri, au moins celui d'une roue (UF 4.5), même
      // s'il ne le voit pas encore sur sa carte (en tête, c'est céder le relais ; au vent sur le côté du groupe, c'est y rentrer)
      const lu = g.derriere_n > 0 && pression === 'reculer' && auVent ? { ...carte, abri_ratio: Math.max(carte.abri_ratio, ABRI.base_ratio * Math.exp(-ROUE.ecartVise_m / ABRI.longueur_m)) } : carte;
      // la vitesse qu'il viserait, et celle qu'il tiendrait ensuite (en tête : celle de son plan ; s'il en part, celle du groupe)
      // (en tête, reculer, c'est lever le pied : il n'accélère pas)
      const vise_m_s = roue && pression === 'tenir' ? roue.vitesse_m_s + Math.min(ROUE.vitesseApprocheMax_m_s, ROUE.gainEcart_par_s * fermeture_m)
        : tete ? (dv < 0 ? Math.min(v, x.allureSeul_m_s + dv) : x.allureSeul_m_s + dv) : vRef + dv;
      // ce qu'il lui faut prendre de vitesse, d'où il en est
      const approche_m_s = vise_m_s - v;
      const tenue_m_s = tete ? (pression === 'reculer' ? vise_m_s : x.allureSeul_m_s + Math.max(0, dv)) : roue && pression === 'tenir' ? roue.vitesse_m_s : vRef;
      // (en tête, revenir à l'allure de son plan, c'est son plan : seul ce qu'il prend au-delà lui coûte)
      const elan_m_s = approche_m_s;
      // ce que cela lui coûte : s'y rendre (l'air en route, et de quoi prendre de la vitesse), puis y rester
      // (il prend l'écart de vitesse sans à-coup, `accelerationAllure_m_s2` : l'énergie qu'il y met s'étale sur ce temps-là, au moins l'horizon)
      const abriRoute = ((ici?.abri_ratio ?? c.soi.abriEstime_ratio) + lu.abri_ratio) / 2;
      const duree_s = approche_m_s > 0
        ? Math.min(E, Math.max(H, approche_m_s / BALANCIER.accelerationAllure_m_s2, pression === 'tenir' && devant_m > 0 ? devant_m / Math.max(0.1, vise_m_s - tenue_m_s) : 0)) : H;
      const route_w = P(Math.max(1, tenue_m_s + Math.max(0, approche_m_s) / 2), abriRoute) + Math.max(0, m * tenue_m_s * elan_m_s) / duree_s;
      const tenir_w = P(Math.max(1, tenue_m_s), lu.abri_ratio);
      const puissance_w = (Math.min(route_w, pMax_w) * duree_s + tenir_w * (E - duree_s)) / E;
      // (sa force, il la dépense au-delà de son seuil, et de son plan s'il passe au-dessus : ce que son plan en dépense, il l'a déjà compté)
      const fond_w = Math.max(s.seuil_w, s.plan_w);
      const force_j = Math.max(0, Math.min(route_w, pMax_w) - fond_w) * duree_s + Math.max(0, Math.min(tenir_w, pMax_w) - fond_w) * (E - duree_s);
      // s'il ne peut pas tenir là, il recule d'autant (son modèle : la puissance croît comme 2,5 fois la vitesse près de là)
      const manque_m_s = tenir_w > pMax_w ? ((tenir_w - pMax_w) * tenue_m_s) / (2.5 * tenir_w) : 0;
      const fin_m = devant_m - manque_m_s * E;
      // l'écart au groupe : nul tant qu'un coureur de son groupe serait derrière lui ; sinon, derrière le dernier ; derrière une roue qui décroche (UF 5.5),
      // le groupe devant elle
      let ecartGroupe_m = mene || queue_m < fin_m ? 0 : Math.max(0, queue_m - fin_m - L);
      const dec = roue && pression === 'tenir' ? decrochage(c.autres, roue) : null;
      if (dec) ecartGroupe_m = Math.max(ecartGroupe_m, ecartAuGroupe(dec, ROUE.ecartVise_m, E));
      sorties.push({
        choix: { pression, decalage_m }, devant_m, gauche_m, abri_ratio: lu.abri_ratio, avance_ratio: lu.avance_ratio,
        vitesse_m_s: vise_m_s, vitesseTenue_m_s: tenue_m_s, puissance_w, force_j, ecartGroupe_m, roue,
      });
    }
  }
  // (en tête, céder le relais, c'est s'écarter : il ne recule tout droit, devant celui qui est dans sa roue, que s'il n'a pas la place de le faire sur le côté)
  if (mene && sorties.some((p) => p.choix.pression === 'reculer' && Math.abs(p.gauche_m) > BALANCIER.memeDecalage_m)) {
    return sorties.filter((p) => p.choix.pression !== 'reculer' || Math.abs(p.gauche_m) > BALANCIER.memeDecalage_m);
  }
  return sorties;
}

/** Les envies du balancier (UF 5.11), toutes permanentes et continues. */
export function enviesBalancier(c: Croyances, x: Contexte): Envie<PrevisionBalancier>[] {
  const { s } = x;
  const B = BALANCIER, P = B.poids;
  // (en tête, ses jambes fraîches le gardent devant : l'abri compte moins tant qu'il n'a pas fait son tour)
  const mene = (c.groupe?.devant_n ?? 0) === 0;
  const jambes = mene ? 0 : 1;
  const acoups = c.groupe?.acoups_m_s2 ?? 0;
  return [
    // m'abriter : ce que l'endroit où il serait lui épargne contre l'air, en watts, rapporté à son seuil (UF 5.7) ; moins, les jambes fraîches
    { nom: "m'abriter", poids: P.abri, noter: (p) => (p.abri_ratio * air_w(p.vitesseTenue_m_s, s)) / (ENVIES.abriPlein_ratio * s.seuil_w) * jambes },
    // rester dans le groupe : le contact d'ici la fin de l'évaluation
    { nom: 'rester dans le groupe', poids: P.groupe, noter: (p) => rampe(p.ecartGroupe_m, ENVIES.contactPlein_m, ENVIES.contactNul_m) },
    // ménager ma force (UF 5.10) : ce que le choix en laisserait, à son prix
    { nom: 'ménager ma force', poids: P.force, noter: (p) => noteForce(p.force_j, s) },
    // tenir mon allure : plus vite que son plan lui coûte, plus lent le retarde, dès le premier km/h sous l'allure qu'il aurait seul (si son plan, refait
    // avec la force qu'il a gardée dans les roues, va plus vite que le groupe, il remonte, et passe devant s'il le faut : « sortir en avant »)
    {
      nom: 'tenir mon allure', poids: P.allure, noter: (p) => (1 - Math.min(1, Math.max(0, p.puissance_w - s.plan_w) / s.seuil_w / ENVIES.excesPlanNul_ratio))
        * (1 - Math.min(1, Math.max(0, x.allureSeul_m_s - p.vitesse_m_s) / B.lenteurNulle_m_s)),
    },
    // garder de la marge : son avance dans le groupe, d'autant plus qu'il y subit des à-coups
    { nom: 'garder de la marge', poids: P.marge * Math.min(1, B.marge.base_ratio + acoups / B.marge.acoupsPlein_m_s2), noter: (p) => p.avance_ratio },
  ];
}

const VERBES: Record<Pression, string> = { reculer: 'je recule', tenir: 'je tiens', remonter: 'je remonte', fort: 'je remonte fort' };
const pc = (r: number): string => `${Math.round(r * 100)} %`;
const virgule = (x: number): string => x.toFixed(2).replace('.', ',');

/** Le choix en mots : « je remonte par la gauche, à 30 % d'abri ». */
export function lisible(p: PrevisionBalancier): string {
  const cote = p.gauche_m > BALANCIER.memeDecalage_m ? ' par la gauche' : p.gauche_m < -BALANCIER.memeDecalage_m ? ' par la droite' : '';
  const ou = p.choix.pression === 'tenir' ? (p.roue ? ` dans la roue de ${p.roue.id}${cote ? `,${cote.replace(' par', ' sur')}` : ''}` : cote.replace(' par', ' en glissant sur')) : cote;
  return `${VERBES[p.choix.pression]}${ou}, à ${pc(p.abri_ratio)} d'abri`;
}

/** Ce qu'il dit de son balancier : le choix, et les notes de ses envies. */
function raisonDe(r: ChoixNote<PrevisionBalancier>, tete: boolean): Raison {
  const notes = r.notes.map((n) => `${n.nom} ${virgule(n.note)}`).join(', ');
  const groupe = r.notes.find((n) => n.nom === 'rester dans le groupe')?.note ?? 1;
  if (groupe < 0.5) return { code: 'laisser_filer', explication: `Je laisse filer : ${lisible(r.choix)} (${notes}).` };
  if (tete && r.choix.choix.pression !== 'reculer') return { code: 'mener', explication: `Je mène à mon allure : ${notes}.` };
  return { code: `balancier_${r.choix.choix.pression}`, explication: `${lisible(r.choix).replace(/^./, (x) => x.toUpperCase())} : ${notes}.` };
}

/** La roue de son couloir décroche (UF 5.5) et il ne la tient plus : il la passe pour rester avec le groupe, et il le dit. */
function passeCeluiQuiDecroche(c: Croyances, r: PrevisionBalancier): Raison | null {
  const ici = roueDuCouloir(c.autres, 0);
  if (!ici || !decrochage(c.autres, ici)) return null;
  if (r.choix.pression === 'tenir' && r.roue?.id === ici.id) return null;
  return { code: 'viser_le_groupe', explication: `${ici.id} décroche : ${lisible(r)}, pour rester avec le groupe.` };
}

/** Ce que rend le balancier : son choix (dont il se souvient), ce qu'il veut qu'Agir tienne, où il va sur la chaussée, et le relais qu'il cède. */
export interface DecisionBalancier {
  readonly balancier: Balancier;
  readonly prevision: PrevisionBalancier;
  readonly roue: RoueTenue | null;
  readonly positionVisee_m: number;
  readonly relais: RelaisCede | null;
  readonly arbitrage: Arbitrage;
  readonly raison: Raison;
}

/**
 * Le balancier décide (UF 5.11) : chaque choix est noté par ses envies ; « décider » retient le meilleur, et garde le sien tant qu'un autre ne vaut pas nettement
 * mieux. Puis il le traduit pour Agir : derrière une roue qu'il tient, la tenue de roue (UF 4.4) ; sinon, une allure à viser (celle de ceux qu'il a devant lui,
 * plus la pression ; en tête, celle de son plan, sans à-coup). Il ne rentre jamais dans le coureur juste devant lui dans son couloir. Null : pas de groupe.
 */
export function deciderBalancier(c: Croyances, precedent: Balancier | null, x: Contexte, ecartVise_m: number): DecisionBalancier | null {
  const previsions = prevoirBalancier(c, precedent, x);
  // (tenir la roue de son couloir, c'est la même roue, où qu'elle aille ; sinon, le même décalage)
  const roueTenue = (p: PrevisionBalancier): string | null =>
    p.choix.pression === 'tenir' && p.roue && Math.abs(p.gauche_m) <= BALANCIER.memeDecalage_m ? p.roue.id : null;
  const meme = (a: PrevisionBalancier, b: PrevisionBalancier): boolean => {
    const ra = roueTenue(a), rb = roueTenue(b);
    if (ra !== null || rb !== null) return ra === rb;
    return a.choix.pression === b.choix.pression && Math.abs(a.choix.decalage_m - b.choix.decalage_m) < BALANCIER.memeDecalage_m;
  };
  const ancien = !precedent ? undefined : precedent.roue
    ? previsions.find((p) => roueTenue(p) === precedent.roue)
    : previsions.find((p) => roueTenue(p) === null && p.choix.pression === precedent.pression && Math.abs(p.choix.decalage_m - precedent.decalage_m) < BALANCIER.memeDecalage_m);
  const d = decider(previsions, enviesBalancier(c, x), c.instant_s, ancien && precedent ? { choix: ancien, depuis_s: precedent.depuis_s } : null, meme, BALANCIER.stabilite);
  if (!d) return null;
  const r = d.retenu.choix;
  const { devant } = sonGroupe(c);
  const allure = allureDevant(devant);
  const tete = allure === null;
  const mene = devant.length === 0;
  const v = c.soi.vitesse_m_s, soi_m = c.soi.decalage_m;
  const dv = BALANCIER.pressions_m_s[r.choix.pression];
  // il quitte son couloir et quelqu'un est dans sa roue : il ne ralentit pas avant de l'avoir laissé de côté (la file ne freine pas derrière lui) ; s'il
  // recule dans son couloir, il lève le pied en douceur, et celui qui le suit en tient l'écart
  const suiveur = c.autres.some((a) => a.ecartDevant_m < 0 && -a.ecartDevant_m - L <= RELAIS.porteeRoueSuivie_m && Math.abs(a.ecartLateral_m) < PLACE.emprise_m);
  const retenu = dv < 0 && suiveur && Math.abs(r.choix.decalage_m - soi_m) > BALANCIER.memeDecalage_m;
  const base = (id: string, vitesseRoue_m_s: number, ecartRoues_m_: number, ecartLateral_m: number, ecartVise: number) => ({
    id, ecartVise_m: ecartVise, ecartRoues_m: ecartRoues_m_, ecartLateral_m, vitesseRoue_m_s, vitesse_m_s: v, pente_ratio: x.s.pente_ratio,
    abri_ratio: c.soi.abriEstime_ratio, puissanceMax_w: x.s.puissanceMax_w,
  });
  const vraieRoue = (a: CroyanceAutre): RoueTenue => base(a.id, a.vitesse_m_s, ecartRoues_m(a), a.ecartLateral_m, ecartVise_m);
  let roue: RoueTenue | null;
  if (r.choix.pression === 'tenir' && r.roue) roue = vraieRoue(r.roue);
  else if (tete && r.choix.pression === 'tenir') roue = null;
  else if (tete) {
    // (reculer, en tête : rouler un peu moins vite que son plan ; ceux qui le suivent ne le prennent plus pour l'allure du groupe, ils le passent)
    // (en tête, reculer, c'est lever le pied : jamais accélérer)
    const cible_m_s = retenu ? v : dv < 0 ? Math.min(v, x.allureSeul_m_s + dv) : x.allureSeul_m_s + dv;
    const vise_m_s = v + Math.min(BALANCIER.teteAcceleration_m_s2, Math.max(-BALANCIER.teteDeceleration_m_s2, cible_m_s - v)) * ROUE.tempsReponse_s;
    roue = { ...base('allure', retenu ? Math.max(v, vise_m_s) : vise_m_s, 0, 0, 0), allure: 'tete' };
  } else {
    const vise_m_s = allure.vitesse_m_s + (retenu ? 0 : dv);
    roue = { ...base(allure.ref.id, vise_m_s, 0, 0, 0), allure: 'groupe' };
  }
  // le coureur juste devant lui dans son couloir, ou dans celui où il va, tout près : il en tient l'écart, quoi qu'il ait choisi
  if (roue === null || roue.allure) {
    const vise_m_s = roue?.vitesseRoue_m_s ?? x.allureSeul_m_s;
    const bouchons = [roueDuCouloir(c.autres, 0, ROUE.attentePassage_m), roueDuCouloir(c.autres, r.gauche_m, ROUE.attentePassage_m)]
      .filter((a): a is CroyanceAutre => a !== null && a.vitesse_m_s <= vise_m_s + ROUE.gainEcart_par_s * Math.max(0, ecartRoues_m(a) - ecartVise_m));
    const bouchon = bouchons.sort((a, b) => a.ecartDevant_m - b.ecartDevant_m)[0];
    if (bouchon) roue = vraieRoue(bouchon);
  }
  // en tête, sur sa ligne ; dans une roue qu'il tient, dans son axe ; sinon, là où il a choisi d'aller
  const positionVisee_m = r.choix.pression === 'tenir' && r.roue && Math.abs(r.gauche_m) <= BALANCIER.memeDecalage_m ? soi_m + r.roue.ecartLateral_m : r.choix.decalage_m;
  const suiveurId = c.autres.find((a) => a.ecartDevant_m < 0 && -a.ecartDevant_m - L <= RELAIS.porteeRoueSuivie_m && Math.abs(a.ecartLateral_m) < PLACE.emprise_m)?.id ?? null;
  const relais: RelaisCede | null = mene && r.choix.pression === 'reculer' ? { id: suiveurId, decalage_m: r.choix.decalage_m } : null;
  const garde = d.garde && precedent !== null;
  return {
    balancier: { pression: r.choix.pression, decalage_m: r.choix.decalage_m, roue: roueTenue(d.retenu.choix), depuis_s: garde ? (precedent as Balancier).depuis_s : c.instant_s },
    prevision: r,
    roue,
    positionVisee_m,
    relais,
    arbitrage: { niveau: 'manoeuvre', retenu: trace(d.retenu, lisible), autre: d.autre ? trace(d.autre, lisible) : null, garde: d.garde },
    raison: passeCeluiQuiDecroche(c, r) ?? raisonDe(d.retenu, mene),
  };
}
