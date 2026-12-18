import { shallowRef } from 'vue'

// Menu « Partager » du navigateur, avec un bouton de secours (audit iOS du 18/12/2026).
// Safari (iPhone) n'ouvre « Partager » que juste après un toucher. Quand le fichier met trop longtemps à se préparer
// (grosse collection), le toucher a « expiré » et Safari refuse. Au lieu de basculer sur un téléchargement (peu fiable
// sur iPhone), on affiche un bouton « Envoyer le fichier » : le toucher sur ce bouton ouvre le menu tout de suite.
// Quand le partage marche du premier coup (presque partout), rien ne change.

export type ShareOutcome = 'partage' | 'annule' | undefined

/** Partage en attente d'un nouveau toucher (bandeau « Envoyer le fichier », components/ShareRetry.vue). */
export const pendingShare = shallowRef<{ data: ShareData; done: (r: ShareOutcome) => void } | null>(null)

function outcomeOf(e: unknown): ShareOutcome {
  // Menu fermé sans choisir d'appli : rien n'a été envoyé.
  return e instanceof DOMException && e.name === 'AbortError' ? 'annule' : undefined
}

/** Le navigateur a refusé faute de toucher récent : on le redemande avec un bouton. */
export function needsNewTap(e: unknown): boolean {
  return e instanceof DOMException && e.name === 'NotAllowedError'
}

/**
 * Ouvre le menu « Partager ». 'partage' : envoyé ; 'annule' : menu fermé (par toi ou le bandeau) ;
 * undefined : partage impossible, à l'appelant de télécharger le fichier à la place.
 */
export async function webShare(data: ShareData): Promise<ShareOutcome> {
  try {
    await navigator.share(data)
    return 'partage'
  } catch (e) {
    if (!needsNewTap(e)) return outcomeOf(e)
  }
  // Un bandeau déjà ouvert (partage précédent jamais envoyé) est remplacé par le nouveau.
  pendingShare.value?.done('annule')
  return new Promise<ShareOutcome>((resolve) => {
    const entry = {
      data,
      done: (r: ShareOutcome) => {
        if (pendingShare.value === entry) pendingShare.value = null
        resolve(r)
      },
    }
    pendingShare.value = entry
  })
}

/** Toucher sur « Envoyer le fichier » : navigator.share est appelé tout de suite, dans le toucher. */
export function sendPendingShare(): void {
  const p = pendingShare.value
  if (!p) return
  navigator.share(p.data).then(
    () => p.done('partage'),
    (e: unknown) => p.done(outcomeOf(e)),
  )
}

export function cancelPendingShare(): void {
  pendingShare.value?.done('annule')
}
