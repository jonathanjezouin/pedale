import type { CoureurReel, EtatMonde } from './etat.ts';
import type { Etape } from './etape.ts';
import type { Commandes, CoureurId } from '../contrats/index.ts';
import { abris } from './aspiration.ts';
import { seuilEffectif_w, usureFond_j } from './fond.ts';
import { EMPRISE, FORCE, PEINE, PHYSIQUE, VIRAGE } from './parametres.ts';
import { vitesseSecurite_m_s } from './securite.ts';
import { airRelatif, type VentReel } from './vent.ts';

const borner = (x: number, min: number, max: number): number => Math.min(max, Math.max(min, x));

/**
 * Avancement de l'abscisse `s` pendant un pas (UF 3.6). La vitesse du coureur est celle de son trajet réel : en un pas il parcourt `v·dt` de route.
 * Dans le repère (s, d), un déplacement de longueur ℓ qui change le décalage de Δd fait avancer s de √(ℓ² − Δd²) / (1 − κ·d) :
 * à l'extérieur d'un virage (1 − κ·d > 1) il faut plus de route pour la même abscisse ; à l'intérieur, moins ; et changer de ligne coûte de l'avancement.
 */
function avancementAbscisse_m(vitesse_m_s: number, dt_s: number, dDecalage_m: number, courbure_rad_m: number, decalageMoyen_m: number): number {
  const parcouru_m = vitesse_m_s * dt_s;
  return Math.sqrt(Math.max(0, parcouru_m * parcouru_m - dDecalage_m * dDecalage_m)) / Math.max(1 - courbure_rad_m * decalageMoyen_m, 0.05);
}

/**
 * Puissance vers vitesse (UF 3.2). Le coureur fournit la puissance P à la roue ; le bilan des forces le long de la route est :
 *   m·a = P/v − m·g·sin θ − Crr·m·g·cos θ − ½·ρ·CdA·V_air·(v + vent de face) − freinage
 * où θ = atan(pente) et V_air est la vitesse de l'air par rapport au coureur (vent de côté compris : il augmente V_air sans pousser).
 * Une pente négative (descente) devient une force motrice ; un vent arrière plus rapide que le coureur pousse.
 * Simplification assumée : `s` est la distance le long de la route, sans distinguer horizontale et surface (erreur < 1 % à 12 % de pente).
 */
function avancerCoureur(c: CoureurReel, cmd: Commandes | undefined, etape: Etape, vent: VentReel, dt_s: number, abri_ratio = 0): CoureurReel {
  // La physique applique les commandes AVEC ses limites : puissance bornée par le corps réel (sprint),
  // puis par la force restante : au-dessus du seuil, on ne dépense pas plus que ce qu'il reste (à zéro : le seuil).
  // Le seuil est celui du moment : le fond l'a un peu abaissé.
  const seuil_w = seuilEffectif_w(c);
  const visee_w = borner(cmd?.puissanceVisee_w ?? 0, 0, c.puissanceMax_w);
  const puissance_w = visee_w > seuil_w ? Math.min(visee_w, seuil_w + c.force_j / dt_s) : visee_w;
  const force_j = puissance_w > seuil_w
    ? Math.max(0, c.force_j - (puissance_w - seuil_w) * dt_s)
    : c.forceMax_j - (c.forceMax_j - c.force_j) * Math.exp(-FORCE.rendementRecharge_ratio * (seuil_w - puissance_w) * dt_s / c.forceMax_j);
  const frein = borner(cmd?.freinage_ratio ?? 0, 0, 1);
  const v = c.vitesse_m_s;

  const ici = etape.lire(Math.min(c.position.s_m, etape.longueur_m));
  const pente = ici.pente_ratio;
  const cosTheta = 1 / Math.sqrt(1 + pente * pente);
  const sinTheta = pente * cosTheta;
  const air = airRelatif(vent, ici.cap_rad + c.position.capRelatif_rad, v);

  const resistance_N = puissance_w / Math.max(v, PHYSIQUE.vitesseMiniPourForce_m_s);
  const pesanteur_N = c.masse_kg * PHYSIQUE.gravite_m_s2 * sinTheta;
  const roulement_N = PHYSIQUE.resistanceRoulement_ratio * c.masse_kg * PHYSIQUE.gravite_m_s2 * cosTheta;
  // l'aspiration (UF 4.3) réduit la traînée de l'air : abrité à 32 %, il ne pousse que 68 % de l'air qu'il pousserait seul
  const trainee_N = (1 - abri_ratio) * 0.5 * PHYSIQUE.densiteAir_kg_m3 * PHYSIQUE.surfaceAeroEfficace_m2 * air.apparente_m_s * air.enAvant_m_s;
  const freinage_N = frein * c.masse_kg * PHYSIQUE.gravite_m_s2 * PHYSIQUE.freinageCorps_g_ratio;
  const acceleration_m_s2 = (resistance_N - pesanteur_N - roulement_N - trainee_N - freinage_N) / c.masse_kg;

  const vitesseProvisoire_m_s = borner(v + acceleration_m_s2 * dt_s, 0, PHYSIQUE.vitesseMax_m_s);

  // Le décalage latéral reste sur la chaussée, dont la largeur varie avec l'abscisse : on borne à la largeur d'arrivée.
  const sApproche_m = c.position.s_m + vitesseProvisoire_m_s * dt_s;
  const demiChausseeProvisoire_m = etape.demiChaussee(Math.min(sApproche_m, etape.longueur_m));
  const cibleD_m = borner(cmd?.positionLateraleVisee_m ?? c.position.d_m, -demiChausseeProvisoire_m, demiChausseeProvisoire_m);
  // Déplacement latéral avec inertie : la vitesse latérale vise la plus haute vitesse qui permet encore de s'arrêter sur la cible (au plus 1 m/s) et ne change
  // que de 1,2 m/s² au plus. Sans cela une cible qui bouge d'un coup donnait un coude dans la trajectoire (2 m/s² de plus que l'adhérence, mesuré).
  // Avec un pas de dt, après avoir roulé à v' pendant le pas il doit rester de quoi freiner : v'² ≤ 2·a·(écart − v'·dt), soit v' ≤ −a·dt + √((a·dt)² + 2·a·écart).
  const ecart_m = cibleD_m - c.position.d_m;
  const aLat = PHYSIQUE.accelerationLateraleMax_m_s2;
  const vitesseDesiree_m_s = Math.sign(ecart_m) * Math.min(PHYSIQUE.vitesseLateraleMax_m_s, -aLat * dt_s + Math.sqrt((aLat * dt_s) ** 2 + 2 * aLat * Math.abs(ecart_m)));
  let vitesseLaterale_m_s = c.vitesseLaterale_m_s + borner(vitesseDesiree_m_s - c.vitesseLaterale_m_s, -aLat * dt_s, aLat * dt_s);
  let dProvisoire_m = c.position.d_m + vitesseLaterale_m_s * dt_s;
  // arrivé (à un demi-millimètre et pratiquement à l'arrêt) : on s'y pose ; le bord de la chaussée arrête le mouvement
  if (Math.abs(cibleD_m - dProvisoire_m) < PHYSIQUE.accrochageLateral_m && Math.abs(vitesseLaterale_m_s) < PHYSIQUE.accrochageVitesseLaterale_m_s) { dProvisoire_m = cibleD_m; vitesseLaterale_m_s = 0; }
  if (Math.abs(dProvisoire_m) > demiChausseeProvisoire_m) { dProvisoire_m = borner(dProvisoire_m, -demiChausseeProvisoire_m, demiChausseeProvisoire_m); vitesseLaterale_m_s = 0; }
  const dDecalage_m = dProvisoire_m - c.position.d_m;
  const decalageMoyen_m = (dProvisoire_m + c.position.d_m) / 2;
  const sProvisoire_m = c.position.s_m + avancementAbscisse_m(vitesseProvisoire_m_s, dt_s, dDecalage_m, ici.courbure_rad_m, decalageMoyen_m);

  // Sécurité en virage (UF 3.6) : au-delà de la vitesse de sécurité à l'endroit où il arrive, le coureur freine, aussi fort que son corps le permet mais pas plus.
  const limiteVirage_m_s = vitesseSecurite_m_s(etape, Math.min(sProvisoire_m, etape.longueur_m), dProvisoire_m, vitesseProvisoire_m_s);
  const vitesse_m_s = vitesseProvisoire_m_s > limiteVirage_m_s
    ? Math.max(limiteVirage_m_s, v - VIRAGE.freinageMaximal_m_s2 * dt_s, 0)
    : vitesseProvisoire_m_s;
  const s_m = c.position.s_m + avancementAbscisse_m(vitesse_m_s, dt_s, dDecalage_m, ici.courbure_rad_m, decalageMoyen_m);
  const demiChaussee_m = etape.demiChaussee(Math.min(s_m, etape.longueur_m));
  const d_m = borner(dProvisoire_m, -demiChaussee_m, demiChaussee_m);
  if (d_m !== dProvisoire_m) vitesseLaterale_m_s = 0;

  return {
    ...c,
    position: { ...c.position, s_m, d_m },
    vitesseLaterale_m_s,
    vitesse_m_s,
    limiteVirage_m_s,
    ralentiParSecurite_m_s: Math.max(0, vitesseProvisoire_m_s - vitesse_m_s),
    puissanceDelivree_w: puissance_w,
    force_j,
    travail_j: c.travail_j + puissance_w * dt_s,
    fond_j: Math.max(0, c.fond_j - usureFond_j(puissance_w, c.seuil_w, dt_s)),
    abri_ratio,
    signeDePasser: cmd?.signeDePasser ?? false,
    effortLisse_ratio: c.effortLisse_ratio + (puissance_w / seuil_w - c.effortLisse_ratio) * (1 - Math.exp(-dt_s / PEINE.lissage_s)),
  };
}

/** Applique les commandes de tous les coureurs et fait avancer le monde d'un pas. Ne modifie pas son entrée. */
export function appliquerPhysique(
  monde: EtatMonde,
  commandes: ReadonlyMap<CoureurId, Commandes>,
  dt_s: number,
): EtatMonde {
  const L = monde.etape.longueur_m;
  // l'abri de chacun se lit sur les positions au début du pas, les mêmes pour tous (l'ordre des coureurs n'y change rien)
  const abri = monde.coureurs.length > 1 ? abris(monde) : null;
  const apres = monde.coureurs.map((c) => {
      // Un coureur arrivé ne court plus (UF 4.2) : il reste où il a franchi la ligne, arrêté.
      if (c.arrivee_s !== null) return c.vitesse_m_s === 0 && c.puissanceDelivree_w === 0 && c.abri_ratio === 0 ? c : { ...c, vitesse_m_s: 0, puissanceDelivree_w: 0, vitesseLaterale_m_s: 0, abri_ratio: 0, signeDePasser: false };
      const n = avancerCoureur(c, commandes.get(c.id), monde.etape, monde.vent, dt_s, abri?.get(c.id) ?? 0);
      if (n.position.s_m < L) return n;
      // il franchit la ligne pendant ce pas : l'instant d'arrivée est interpolé sur l'avancée du pas
      const part = (L - c.position.s_m) / Math.max(n.position.s_m - c.position.s_m, 1e-9);
      return { ...n, arrivee_s: monde.instant_s + dt_s * Math.min(1, Math.max(0, part)) };
  });
  return { ...monde, instant_s: monde.instant_s + dt_s, coureurs: apres.length > 1 ? separer(monde.coureurs, apres) : apres };
}

const chevauchent = (a: CoureurReel, b: CoureurReel): boolean =>
  Math.abs(a.position.s_m - b.position.s_m) < EMPRISE.longueur_m && Math.abs(a.position.d_m - b.position.d_m) < EMPRISE.largeur_m;

/**
 * Le filet des emprises (UF 5.2) : deux coureurs qui viennent d'entrer l'un dans l'autre pendant le pas sont retenus, et chaque retenue est comptée.
 * S'ils étaient déjà à hauteur l'un de l'autre, c'est un écart de côté : celui qui s'est le plus rapproché de l'autre garde son décalage d'avant.
 * Sinon, celui de derrière est rentré dans la roue de devant : il reste juste derrière, à la vitesse de l'autre s'il allait plus vite.
 * Deux coureurs déjà l'un dans l'autre au début du pas sont laissés à eux-mêmes (ils ne se créent pas en roulant, seulement par un départ mal posé).
 * Pas de chute ; l'ordre des coureurs n'y change rien : on va de l'avant vers l'arrière.
 */
export function separer(avant: readonly CoureurReel[], apres: readonly CoureurReel[]): CoureurReel[] {
  const sortie = [...apres];
  const ordre = sortie.map((_, i) => i).sort((i, j) => (sortie[j] as CoureurReel).position.s_m - (sortie[i] as CoureurReel).position.s_m || i - j);
  for (let a = 0; a < ordre.length; a++) {
    for (let b = a + 1; b < ordre.length; b++) {
      const i = ordre[a] as number, j = ordre[b] as number;
      const ci = sortie[i] as CoureurReel, cj = sortie[j] as CoureurReel;
      if (ci.position.s_m - cj.position.s_m >= EMPRISE.longueur_m + 1) break;
      if (ci.arrivee_s !== null || cj.arrivee_s !== null || !chevauchent(ci, cj)) continue;
      const ai = avant[i] as CoureurReel, aj = avant[j] as CoureurReel;
      if (chevauchent(ai, aj)) continue;
      if (Math.abs(ai.position.s_m - aj.position.s_m) < EMPRISE.longueur_m) {
        // écart de côté : celui qui s'est le plus rapproché garde son décalage d'avant (les deux, s'il le faut)
        const rapprochement = (n: CoureurReel, v: CoureurReel, o: CoureurReel): number =>
          Math.abs(v.position.d_m - o.position.d_m) - Math.abs(n.position.d_m - o.position.d_m);
        const ri = rapprochement(ci, ai, cj), rj = rapprochement(cj, aj, ci);
        const retenir = (k: number, v: CoureurReel): void => {
          const n = sortie[k] as CoureurReel;
          sortie[k] = { ...n, position: { ...n.position, d_m: v.position.d_m }, vitesseLaterale_m_s: 0, contacts_n: n.contacts_n + 1 };
        };
        if (ri >= rj) retenir(i, ai); else retenir(j, aj);
        if (chevauchent(sortie[i] as CoureurReel, sortie[j] as CoureurReel)) { if (ri >= rj) retenir(j, aj); else retenir(i, ai); }
      } else {
        // dans la roue : celui de derrière (j) reste derrière
        sortie[j] = {
          ...cj,
          position: { ...cj.position, s_m: ci.position.s_m - EMPRISE.longueur_m },
          vitesse_m_s: Math.min(cj.vitesse_m_s, ci.vitesse_m_s),
          contacts_n: cj.contacts_n + 1,
        };
      }
    }
  }
  return sortie;
}
