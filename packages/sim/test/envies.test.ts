import { describe, expect, it } from 'vitest';
import { ENVIES } from '../src/esprit/parametres.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas, type Partie } from '../src/moteur/index.ts';
import { creerMesureGroupe, type BilanGroupe } from './aide/groupe.ts';

// UF 5.3 — les envies dans un groupe : rester dans le groupe, pas coûte que coûte ; retrait des causes.

/** Une course de 8 coureurs partis en paquet, sur le plat (ou vallonné) ; `chaquePas` voit la partie à chaque pas. */
function courir(graine: number, formes: readonly number[], duree_s: number, chaquePas?: (p: Partie) => void, type: 'plaine' | 'vallonne' = 'plaine'): BilanGroupe {
  let partie = creerPartie(graine, { type, longueur_m: 60_000 }, {}, { paquet_n: formes.length, formes: [...formes] });
  const m = creerMesureGroupe(60);
  while (partie.monde.instant_s < duree_s) {
    partie = pas(partie, DEPENDANCES).partie;
    chaquePas?.(partie);
    m.ajouter(partie.monde.instant_s, partie.monde.coureurs.map((c) => ({
      id: c.id, s_m: c.position.s_m, d_m: c.position.d_m, vitesse_m_s: c.vitesse_m_s, abri_ratio: c.abri_ratio, travail_j: c.travail_j, arrivee_s: c.arrivee_s,
    })));
  }
  return m.bilan();
}

/** Le poids d'une envie mis à 0 le temps de `f` (retrait d'une cause). */
function sans<T>(envie: keyof typeof ENVIES.poids, f: () => T): T {
  const poids = ENVIES.poids as Record<string, number>;
  const avant = poids[envie] as number;
  poids[envie] = 0;
  try { return f(); } finally { poids[envie] = avant; }
}

describe('UF 5.3 — rester dans le groupe, pas coûte que coûte', () => {
  // UF 5.5 (décision du propriétaire) : depuis l'abri décalé, il tient le groupe sur le plat, même au vent ; le test passe sur un parcours vallonné, où son
  // plan lui-même vide sa force dans les côtes : « en gardant de sa force » se lit par rapport à ce qu'il en garde seul, sur le même parcours
  it('un coureur 20 % moins en forme que les autres tient le groupe un moment, abrité, puis le laisse filer en gardant de sa force, et le dit', () => {
    let seul = creerPartie(2, { type: 'vallonne', longueur_m: 60_000 }, {}, { paquet_n: 1, formes: [-0.2] });
    let forceSeul = 1;
    while (seul.monde.instant_s < 1500) {
      seul = pas(seul, DEPENDANCES).partie;
      const c = seul.monde.coureurs[0];
      if (c) forceSeul = Math.min(forceSeul, c.force_j / c.forceMax_j);
    }
    let faible = '';
    const retard: { t: number; m: number }[] = [];
    let forceMin = 1;
    const codes = new Set<string>();
    courir(2, [0, 0, 0, 0, 0, 0, 0, -0.2], 1500, (p) => {
      const cs = p.monde.coureurs;
      faible ||= cs[7]?.id ?? '';
      const f = cs.find((c) => c.id === faible);
      if (!f) return;
      retard.push({ t: p.monde.instant_s, m: Math.min(...cs.filter((c) => c !== f).map((c) => c.position.s_m)) - f.position.s_m });
      forceMin = Math.min(forceMin, f.force_j / f.forceMax_j);
      for (const r of p.memoires[faible]?.vouloir.courantes?.manoeuvre.raisons ?? []) codes.add(r.code);
    }, 'vallonne');
    // à 4 min, il est encore dans le groupe ; il l'a lâché avant la fin (UF 5.6, décision du propriétaire : depuis qu'une chasse se juge jusqu'à être de
    // nouveau à l'abri, il s'accroche plus longtemps et ne lâche que vers 1440 s ; « loin derrière, à plus de 100 m » devient « il a lâché »)
    // (UF 5.11, adapté : sans relais, le meneur roule son plan, plus vite qu'avant ; le faible lâche dans la première côte, vers 270 s, au lieu de 1440)
    expect(retard.find((x) => x.t === 240)?.m ?? Infinity).toBeLessThan(10);
    expect(retard.at(-1)?.m ?? 0).toBeGreaterThan(30);
    // il a poussé pour rester, puis il a laissé filer, sans se vider jusqu'au bout
    expect(codes.has('pousser_pour_rester')).toBe(true);
    expect(codes.has('laisser_filer')).toBe(true);
    expect(forceMin).toBeGreaterThan(forceSeul - 0.05);
  }, 60_000);

  it('retrait des causes, à 8 coureurs (4 courses) : sans « m’abriter » ni « rester dans le groupe », le groupe se casse ; chacune des deux suffit presque à le tenir', () => {
    const graines = [1, 2, 3, 4];
    const groupesFin = (): number => graines.reduce((a, g) => a + courir(g, formesTirees(g, 8), 1500).groupesFin_n, 0);
    const avec = groupesFin();
    const sansLesDeux = sans('abri', () => sans('groupe', groupesFin));
    expect(avec).toBeLessThanOrEqual(8);
    // (UF 6.3 : celui qui mène en comptant sur l'abri du groupe roule plus fort ; à ±10 % de forme, le plus faible lâche plus souvent : 6 groupes au lieu
    // de 4 avec les envies, 8 sans ; avant, 4 et 8)
    expect(sansLesDeux).toBeGreaterThanOrEqual(avec + 2);
  }, 180_000);
});
