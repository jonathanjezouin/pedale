import type { CoureurId, Pilote } from '../contrats/index.ts';
import { deriveDuSillage, seuilEffectif_w, type DepartCoureur, type Etape } from '../monde/index.ts';
import { creerJournal, type JournalTraces } from '../trace/index.ts';
import { pas, type Dependances } from './pas.ts';
import { creerPartie, DEPENDANCES, type ConnaissanceCoureur, type DepartEnPaquet, type ParcoursEtape } from './partie.ts';

/** Photo immuable de ce qu'une interface a besoin d'afficher. Elle ne permet d'écrire dans rien. */
export interface Instantane {
  readonly instant_s: number;
  readonly pas_s: number;
  readonly coureurs: readonly {
    readonly id: CoureurId;
    readonly s_m: number;
    readonly d_m: number;
    readonly vitesse_m_s: number;
    readonly puissance_w: number;
    readonly fond_ratio: number;
    readonly force_ratio: number;
    readonly travail_j: number;
    /** Seuil soutenable du moment (le seuil nominal, abaissé par le fond) : pour les diagnostics, pas pour un coureur. */
    readonly seuil_w: number;
    /** Vitesse de sécurité du moment (UF 3.6) : la plus haute vitesse que la route devant permet au coureur, avec ce qu'il lui faut pour ralentir à temps. */
    readonly limite_m_s: number;
    /** Vitesse retirée par le filet de sécurité de la physique au dernier pas (m/s) : 0 si le coureur a freiné de lui-même. */
    readonly ralentiParSecurite_m_s: number;
    /** Instant où il a franchi la ligne (null : il court encore) ; arrivé, il ne court plus (UF 4.2). */
    readonly arrivee_s: number | null;
    /** Abri du dernier pas (UF 4.3) : part de la traînée de l'air évitée dans le sillage des autres. Vérité du monde, pour les diagnostics. */
    readonly abri_ratio: number;
    /** De combien son sillage dérive sur le côté par mètre derrière lui, sous le vent de côté (UF 5.12 ; + : vers sa gauche). Pour le dessin. */
    readonly deriveSillage_ratio: number;
    /** Fois où la physique l'a retenu de rentrer dans un autre (UF 5.2). */
    readonly contacts_n: number;
    /** Il fait signe de passer, coude levé (UF 5.4 : il cède le relais). */
    readonly signeDePasser: boolean;
  }[];
}

/**
 * Seul moyen d'avancer le temps pour une interface. Chaque pas enregistre forcément les traces de
 * toutes les décisions prises : il n'existe pas de décision sans trace.
 */
export interface Simulation {
  /** Avance de `nbPas_n` pas fixes. Le résultat ne dépend pas de la façon dont on découpe les appels. */
  avancer(nbPas_n: number): void;
  readonly journal: JournalTraces;
  /** La route que court la simulation, en lecture seule. */
  readonly etape: Etape;
  instantane(): Instantane;
  /** Confie (ou reprend, avec `null`) les décisions d'un coureur à une source externe. */
  definirPilote(coureurId: CoureurId, pilote: Pilote | null): void;
}

export interface OptionsSimulation {
  readonly capaciteJournal_n?: number;
  /** Type et longueur de l'étape (par défaut : `ETAPE_PAR_DEFAUT`). */
  readonly parcours?: ParcoursEtape;
  /** Ce que le coureur sait du parcours et de ce qui lui reste (par défaut : il connaît tout le profil et ne se trompe pas). */
  readonly connaissance?: ConnaissanceCoureur;
  /** Les coureurs : leur nombre, le départ de chacun (position, forme ; UF 4.2) ou un paquet (UF 5.1). Par défaut, le coureur de référence seul. */
  readonly coureurs?: number | readonly DepartCoureur[] | DepartEnPaquet;
  readonly dependances?: Dependances;
  readonly pilotes?: ReadonlyMap<CoureurId, Pilote>;
}

export function creerSimulation(graine: number, options: OptionsSimulation = {}): Simulation {
  const dep = options.dependances ?? DEPENDANCES;
  const journal = creerJournal(options.capaciteJournal_n ?? 2000);
  let partie = creerPartie(graine, options.parcours, options.connaissance, options.coureurs);
  const pilotes = new Map<CoureurId, Pilote>(options.pilotes ?? dep.pilotes ?? []);

  return {
    journal,
    etape: partie.monde.etape,
    avancer(nbPas_n) {
      for (let i = 0; i < nbPas_n; i++) {
        const r = pas(partie, { ...dep, pilotes });
        partie = r.partie;
        for (const trace of r.traces) journal.enregistrer(trace);
      }
    },
    definirPilote(coureurId, pilote) {
      if (pilote) pilotes.set(coureurId, pilote);
      else pilotes.delete(coureurId);
    },
    instantane: () => ({
      instant_s: partie.monde.instant_s,
      pas_s: partie.pas_s,
      coureurs: partie.monde.coureurs.map((c) => ({
        id: c.id,
        s_m: c.position.s_m,
        d_m: c.position.d_m,
        vitesse_m_s: c.vitesse_m_s,
        puissance_w: c.puissanceDelivree_w,
        fond_ratio: c.fond_j / c.fondMax_j,
        force_ratio: c.force_j / c.forceMax_j,
        travail_j: c.travail_j,
        seuil_w: seuilEffectif_w(c),
        limite_m_s: c.limiteVirage_m_s,
        ralentiParSecurite_m_s: c.ralentiParSecurite_m_s,
        arrivee_s: c.arrivee_s,
        abri_ratio: c.abri_ratio,
        deriveSillage_ratio: deriveDuSillage(partie.monde, c),
        contacts_n: c.contacts_n,
        signeDePasser: c.signeDePasser,
      })),
    }),
  };
}
