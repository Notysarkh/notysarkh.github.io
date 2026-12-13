import { ref } from 'vue'

// « Annuler » après une action qui retire quelque chose (suppression d'une fiche) :
// un bandeau reste quelques secondes, même si on change d'écran.

export interface UndoOffer {
  text: string
  undo: () => Promise<void> | void
}

export const undoOffer = ref<UndoOffer | null>(null)
let timer: ReturnType<typeof setTimeout> | undefined

/** Propose « Annuler » pendant `ms` millisecondes. */
export function offerUndo(text: string, undo: UndoOffer['undo'], ms = 8000): void {
  clearTimeout(timer)
  undoOffer.value = { text, undo }
  timer = setTimeout(dismissUndo, ms)
}

export function dismissUndo(): void {
  clearTimeout(timer)
  undoOffer.value = null
}

/** Lance l'annulation proposée (une seule fois). */
export async function runUndo(): Promise<void> {
  const offer = undoOffer.value
  dismissUndo()
  if (offer) await offer.undo()
}
