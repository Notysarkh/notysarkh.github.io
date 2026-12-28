import type { Candidate, CdDraft, Digital, MusicFormat, Platform, VideoFormat } from '../db/types'
import { mediaOf } from '../lib/media'
import { addCd, deleteCd } from './collection'
import { digitalDraft } from './digital'
import { gameSize } from './games'
import { enrichCandidate } from './identify'
import { withSupport } from './scanQueue'
import { refreshScoresOf } from './scores'

// Résultats d'une recherche par titre → fiches : un seul (relu dans le formulaire), ou plusieurs cochés d'un coup.

/** Détails du résultat choisi (année d'origine, genres, affiche…) ; à défaut, le résultat tel quel. */
export async function pickedDetails(c: Candidate): Promise<Candidate> {
  return c.enriched ? c : enrichCandidate(c, 'high').catch(() => c)
}

/** Fiche du résultat choisi. `platform` : console de la recherche, pour un jeu dont la base ne la donne pas. */
export function pickedDraft(c: Candidate, platform?: Platform): CdDraft {
  const media = mediaOf(c.draft)
  return {
    ...c.draft,
    ...(media === 'jeu' && !c.draft.platform && platform ? { platform, ...gameSize(platform, c.draft.discCount) } : {}),
    status: 'identifie',
    confidence: 85,
    confidenceReasons: [
      media === 'livre' || media === 'video' || media === 'jeu'
        ? 'Choisi par toi après une recherche par titre'
        : 'Choisi par toi après une recherche texte',
    ],
  }
}

/** Ce qui vaut pour tous les résultats cochés. */
export interface PickedOptions {
  platform?: Platform
  support?: VideoFormat | MusicFormat
  digital?: Digital
}

/**
 * Ajoute les résultats cochés, dans l'ordre de la liste, et rend les identifiants créés.
 * `onAdded` est appelé après chaque ajout : en cas d'erreur, un nouvel essai ne reprend pas ceux déjà ajoutés.
 */
export async function addPicked(picked: Candidate[], o: PickedOptions, onAdded: (c: Candidate, id: string) => void): Promise<void> {
  // Les détails partent ensemble : chaque base garde son rythme.
  const details = picked.map(pickedDetails)
  for (const [i, c] of picked.entries()) {
    let draft = pickedDraft(await details[i], o.platform)
    if (o.support && !o.digital?.only) draft = withSupport(draft, o.support)
    const id = await addCd(digitalDraft({ ...draft, digital: o.digital }))
    onAdded(c, id)
    void refreshScoresOf(id)
  }
}

/** « Annuler » : retire les fiches qui viennent d'être ajoutées. */
export async function removeAdded(ids: string[]): Promise<void> {
  for (const id of ids) await deleteCd(id)
}
