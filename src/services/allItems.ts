import Dexie from 'dexie'
import { shallowRef, type Ref } from 'vue'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { isAppHidden, onAppVisibility } from '../lib/appVisible'

// Toute la collection, lue une fois et partagée par les écrans (24/12/2026). Avant, chaque écran la relisait en s'ouvrant,
// et la page restait vide pendant ce temps ; et chaque fiche complétée en arrière-plan la faisait relire en entier.
// - Un écran qui s'ouvre l'a tout de suite, à jour : elle est relue après chaque modification.
// - Pendant une longue recherche (une modification par seconde), une relecture au plus toutes les 2 secondes.
// - Appli réduite : rien n'est relu avant le retour.

const items = shallowRef<Cd[]>([])
let started = false
/** Modifiée depuis la dernière lecture. */
let stale = true
let reading: Promise<void> | null = null
let readAt = 0
/** Dernière lecture en échec : la liste affichée n'est pas à croire. */
let readError: unknown
let timer: ReturnType<typeof setTimeout> | undefined

export const BUSY_INTERVAL_MS = 2000
let busy: () => boolean = () => false
/** Dit si une longue recherche tourne (réglé au démarrage : ce module ne connaît pas les recherches). */
export function setItemsBusy(fn: () => boolean): void {
  busy = fn
}

async function readAll(): Promise<void> {
  try {
    while (stale) {
      stale = false
      items.value = await db.cds.toArray()
      readAt = Date.now()
      readError = undefined
      // Encore modifiée pendant la lecture : on relit, sans insister pendant une longue recherche.
      if (stale && busy()) return
    }
  } catch (e) {
    stale = true
    readAt = Date.now()
    readError = e
    console.error('Lecture de la base impossible', e)
  }
}

function read(): Promise<void> {
  // ignoreTransaction : on est souvent prévenu à la fin d'une écriture, dont la transaction ne sert plus.
  reading ??= Promise.resolve(Dexie.ignoreTransaction(readAll)).finally(() => {
    reading = null
    if (stale && busy()) schedule()
  })
  return reading
}

function schedule(): void {
  if (isAppHidden()) return
  const wait = busy() ? readAt + BUSY_INTERVAL_MS - Date.now() : 0
  if (wait <= 0) {
    clearTimeout(timer)
    timer = undefined
    void read()
  } else
    timer ??= setTimeout(() => {
      timer = undefined
      if (stale && !isAppHidden()) void read()
    }, wait)
}

/** Prévient à chaque modification de la collection, dans cette fenêtre ou une autre. Renvoie la fonction qui arrête. */
export function onItemsChanged(listener: () => void): () => void {
  const prefix = `idb://${db.name}/${db.cds.name}/`
  const heard = (parts: object) => {
    // « all » : trop de modifications pour les détailler.
    if (Object.keys(parts).some((k) => k.startsWith(prefix) || k === 'all')) listener()
  }
  Dexie.on('storagemutated', heard)
  return () => Dexie.on.storagemutated.unsubscribe(heard)
}

function start(): void {
  if (started) return
  started = true
  onItemsChanged(() => {
    stale = true
    schedule()
  })
  onAppVisibility(() => {
    if (stale) schedule()
  })
  void read()
}

/** Toute la collection, toujours à jour. Commune à tous les écrans : ne jamais la modifier ni la trier sur place. */
export function useAllItems(): Readonly<Ref<Cd[]>> {
  start()
  return items
}

/** La même, à jour, hors d'un écran. Échoue si la base est illisible : une liste vide à tort ferait effacer des pochettes. */
export async function allItemsNow(): Promise<Cd[]> {
  start()
  if (stale || reading) await read()
  if (readError) throw readError
  return items.value
}
