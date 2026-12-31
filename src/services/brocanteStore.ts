import { reactive, watch } from 'vue'
import { db } from '../db/database'
import type { BrocanteItem } from './brocante'
import { saveSetting, settings } from './settings'

// Les objets vérifiés pendant la brocante : gardés le temps de la sortie, même si Android ferme l'appli
// (on peut ouvrir une fiche ou une autre appli et revenir). Pas enregistrés dans la collection ni dans la sauvegarde.

export const brocante = reactive({
  items: [] as BrocanteItem[],
  nextId: 1,
  /** Dernier lieu d'achat saisi (proposé pour les suivants). */ place: 'Brocante',
})

/** Ajoute ou met à jour un objet (le plus récent en haut). */
export function putItem(item: BrocanteItem): void {
  if (!settings.brocanteTried) void saveSetting('brocanteTried', 1).catch(() => {})
  const i = brocante.items.findIndex((x) => x.id === item.id)
  if (i >= 0) brocante.items.splice(i, 1, item)
  else brocante.items.unshift(item)
}

/** Rangée à part dans la table des réglages : ce n'est pas un réglage (loadSettings l'ignore). */
const KEY = 'brocanteEnCours'
/** Une journée de brocante : au-delà, on repart d'une liste vide. */
const KEEP_MS = 24 * 3600_000

interface SavedList {
  at: number
  items: BrocanteItem[]
  nextId: number
  place: string
}

export async function saveBrocante(now = Date.now()): Promise<void> {
  const { items, nextId, place } = JSON.parse(JSON.stringify(brocante)) as typeof brocante
  await db.settings.put({ key: KEY, value: { at: now, items, nextId, place } satisfies SavedList })
}

/** Au démarrage : reprend la liste de la journée, puis enregistre chaque changement. */
export async function restoreBrocante(now = Date.now()): Promise<void> {
  try {
    const saved = (await db.settings.get(KEY))?.value as SavedList | undefined
    if (saved?.items?.length && now - saved.at < KEEP_MS) {
      brocante.items = saved.items.map((i) =>
        i.state === 'recherche' ? { ...i, state: 'erreur', error: 'Recherche interrompue : scanne-le de nouveau.' } : i,
      )
      brocante.nextId = saved.nextId
      brocante.place = saved.place
    }
  } catch (e) {
    console.error('Liste de la brocante illisible', e)
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(
    brocante,
    () => {
      clearTimeout(timer)
      timer = setTimeout(() => void saveBrocante().catch((e) => console.error('Liste de la brocante non enregistrée', e)), 300)
    },
    { deep: true },
  )
}
