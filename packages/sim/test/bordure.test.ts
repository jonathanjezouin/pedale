import { describe, expect, it } from 'vitest';
import type { Croyances, Volontes } from '../src/contrats/index.ts';
import { suiveurDansLaRoue } from '../src/esprit/vouloir/relais.ts';
import { ABRI, RELAIS } from '../src/esprit/parametres.ts';
import { creerPartie, DEPENDANCES, formesTirees, pas } from '../src/moteur/index.ts';

// UF 6.7 — Choisir son groupe, sous le vent. La vérification d'abord (l'éventail tourne-t-il de lui-même avec les relais ?), puis les deux décisions
// individuelles qui manquaient : le meneur reconnaît qui s'abrite dans son sillage, décalé sous le vent ; celui qui mène et veut rester avec son groupe se
// met au vent, pour laisser la place sous le vent. Aucune règle ne parle d'« éventail », de « tourniquet » ni de « bordure ».

const NORD = Math.PI / 2, SUD = -Math.PI / 2; // la route va à peu près vers l'est : un vent du nord vient de la gauche (d > 0)
const vent = (provenance_rad: number) => ({ vitesse_m_s: 20 / 3.6, provenance_rad });

describe('UF 6.7 — qui est dans sa roue, sous un vent de côté', () => {
  const derriere = (ecartLateral_m: number, ecartDevant_m = -2.4) => ({ id: 'b', ecartDevant_m, ecartLateral_m });
  const croyances = (derive: number, autre: ReturnType<typeof derriere>): Croyances => ({ soi: { deriveSillage_ratio: derive }, autres: [autre] }) as unknown as Croyances;

  it('sans vent, celui qui est dans l’axe de sa roue ; sous le vent, celui qui est dans son sillage, décalé de la dérive', () => {
    expect(suiveurDansLaRoue(croyances(0, derriere(0)))?.id).toBe('b');
    expect(suiveurDansLaRoue(croyances(0, derriere(-1.3)))).toBeNull();
    // 20 km/h de vent de la gauche à 36 km/h : le sillage dérive de 0,55 m par mètre vers la droite ; à 2,4 m, son axe est à 1,3 m sous le vent
    expect(suiveurDansLaRoue(croyances(-0.55, derriere(-1.3)))?.id).toBe('b');
    expect(suiveurDansLaRoue(croyances(-0.55, derriere(0)))).toBeNull();
    expect(suiveurDansLaRoue(croyances(-0.55, derriere(1.3)))).toBeNull(); // au vent de lui : pas dans son sillage
    expect(RELAIS.ecartLateralRoueSuivie_m).toBeLessThan(1.3 / 2);
  });
});

describe('UF 6.7 — à deux, sous 20 km/h de vent de côté', () => {
  it('ils se relaient (en 0.6.6, celui qui menait ne voyait personne dans sa roue : il menait tout le temps)', () => {
    let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000, vent: vent(NORD) }, {}, [{ s_m: 0, d_m: 0 }, { s_m: 4, d_m: 0 }]);
    let tete: string | null = null, changements = 0;
    const enTete = new Map<string, number>();
    while (p.monde.instant_s < 600) {
      p = pas(p, DEPENDANCES).partie;
      if (p.monde.instant_s < 120) continue;
      const [a, b] = p.monde.coureurs;
      if (!a || !b) break;
      const t = a.position.s_m > b.position.s_m ? a.id : b.id;
      if (t !== tete) { changements++; tete = t; }
      enTete.set(t, (enTete.get(t) ?? 0) + 0.25);
    }
    expect(changements).toBeGreaterThanOrEqual(6);
    for (const s of enTete.values()) expect(s).toBeGreaterThan(0.3 * 480);
  }, 60_000);
});

/** La part du temps (après 2 min) où celui qui mène est au vent de la chaussée (à plus d'un mètre du centre, du côté d'où vient le vent). */
function meneurAuVent(provenance_rad: number, retirerDerive = false): number {
  const a = ABRI as unknown as Record<string, number>, avant = a.deriveMax_ratio as number;
  if (retirerDerive) a.deriveMax_ratio = 0;
  try {
    let p = creerPartie(1, { type: 'plaine', longueur_m: 30_000, vent: vent(provenance_rad) }, {}, { paquet_n: 8, formes: formesTirees(1, 8) });
    const cote = provenance_rad === NORD ? 1 : -1;
    let auVent = 0, n = 0, menes = 0;
    while (p.monde.instant_s < 600) {
      const r = pas(p, DEPENDANCES); p = r.partie;
      if (p.monde.instant_s < 120) continue;
      const tete = [...p.monde.coureurs].sort((x, y) => y.position.s_m - x.position.s_m)[0];
      if (!tete) continue;
      n++;
      if (cote * tete.position.d_m > 1) auVent++;
      const v = r.traces.find((t) => t.coureurId === tete.id)?.vouloir.produit as Volontes | undefined;
      if (v?.manoeuvre.but === 'mener_mon_relais') menes++;
    }
    expect(menes).toBeGreaterThan(0);
    return auVent / n;
  } finally { a.deriveMax_ratio = avant; }
}

describe('UF 6.7 — celui qui mène se met au vent', () => {
  it('à huit, sous 20 km/h de vent de côté : le meneur est au vent la plupart du temps, du côté d’où vient le vent ; s’il ne sait pas que le sillage dérive, non', () => {
    expect(meneurAuVent(NORD)).toBeGreaterThan(0.5);
    expect(meneurAuVent(SUD)).toBeGreaterThan(0.5);
    expect(meneurAuVent(NORD, true)).toBeLessThan(0.1);
  }, 120_000);
});
