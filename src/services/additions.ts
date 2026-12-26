// Objets ajoutés à la collection dont « Mes manques » n'a pas encore cherché la série ou l'artiste (services/autoGaps.ts).
// Tout ajout passe par addCd, qui les note ici. Une sauvegarde restaurée, la synchro du foyer, une suppression ou une
// vente annulée n'y passent pas : rien n'est vraiment ajouté.
// La liste est gardée sur l'appareil : appli fermée trop tôt, la recherche se fait à la prochaine ouverture.

const KEY = 'mediamwa-ajouts-a-chercher'

let ids: Set<string> | null = null
let timer: ReturnType<typeof setTimeout> | undefined
const listeners = new Set<() => void>()

function load(): Set<string> {
  if (ids) return ids
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    ids = new Set(Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [])
  } catch {
    ids = new Set()
  }
  return ids
}

/** Écrit la liste, au plus deux fois par seconde (un import ajoute des centaines d'objets à la suite). */
function save(): void {
  timer ??= setTimeout(() => {
    timer = undefined
    try {
      const list = [...load()]
      if (list.length) localStorage.setItem(KEY, JSON.stringify(list))
      else localStorage.removeItem(KEY)
    } catch {
      // Stockage indisponible : la liste ne vaut que jusqu'à la fermeture, rien de grave.
    }
  }, 500)
}

export function pendingAdditions(): string[] {
  return [...load()]
}

export function noteAddition(id: string): void {
  load().add(id)
  save()
  for (const l of listeners) l()
}

export function forgetAdditions(done: string[]): void {
  for (const id of done) load().delete(id)
  save()
}

/** Prévient à chaque ajout ; renvoie la fonction qui arrête. */
export function onAddition(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
