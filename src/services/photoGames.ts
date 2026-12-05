import type { Candidate, Cd, CdDraft, Platform } from '../db/types'
import { alreadyOwnedItem, bestCandidate, draftForPhotoItem, resolveSeenItem, sameItem, type PhotoItem } from './photoItems'
import type { SeenGame } from './vision'

// Jeux lus sur une photo : raccourcis vers la version commune à tous les univers (photoItems.ts).

export type PhotoGame = PhotoItem

/** Le résultat le plus proche du titre lu. */
export function bestGameCandidate(cands: Candidate[], title: string): Candidate | undefined {
  return bestCandidate(cands, { title })
}

/** Deux jeux lus sont-ils le même (même titre, même console ou console inconnue) ? */
export function sameGame(a: { title: string; platform?: Platform }, b: { title: string; platform?: Platform }): boolean {
  return sameItem(a, b)
}

/** Ce jeu (même titre, même console) est-il déjà dans la collection ? */
export function alreadyOwned(all: Cd[], title: string, platform: Platform | undefined): Cd | undefined {
  return alreadyOwnedItem(all, 'jeu', { title, platform })
}

/** Cherche un jeu lu sur la photo (RAWG + BnF, sur sa console si elle est connue). */
export function resolveSeenGame(seen: SeenGame): Promise<PhotoGame> {
  return resolveSeenItem(seen, 'jeu')
}

/** La fiche à ajouter : le résultat retenu (ou le titre lu seul), sur la console choisie. */
export function draftForPhotoGame(g: PhotoGame, platform: Platform | undefined): CdDraft {
  return draftForPhotoItem(g, 'jeu', { platform })
}
