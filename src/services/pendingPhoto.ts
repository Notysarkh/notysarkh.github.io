// Une image prise par la caméra du Scanner (« Lire la boîte » sans jeu en attente), à lire sur l'écran « Par photo ».
let pending: string | undefined

export function setPendingPhoto(dataUrl: string): void {
  pending = dataUrl
}

/** L'image en attente (une seule fois). */
export function takePendingPhoto(): string | undefined {
  const p = pending
  pending = undefined
  return p
}
