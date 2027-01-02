import { Capacitor, registerPlugin } from '@capacitor/core'
import { t } from '../i18n'
import { TICKS } from '../lib/jellyfin'
import { bookTypes } from '../lib/jellyfinBooks'
import { bookAccess, JellyfinError, reportStopped, videoAddress, type BookChoice } from './jellyfin'

// Un film, un épisode ou un livre du serveur de la maison, ouvert dans une appli déjà installée sur ce téléphone (03/01/2027).
// Android seulement. MediaMwa ne lit rien : elle donne l'adresse du film, ou le fichier du livre (OpenMediaPlugin.java).

/** L'appli vidéo s'est refermée. Temps en ms ; `position` -1 : elle ne le dit pas ; `length` 0 : durée inconnue. */
interface Closed {
  id: string
  length: number
  position: number
  ended: boolean
  /** La demande : d'où (ms), et à quelle heure. */
  from: number
  started: number
  vlc: boolean
}
interface OpenMediaPlugin {
  video(o: { id: string; url: string; title: string; position: number; length: number; started: number }): Promise<Closed>
  book(o: { id: string; url: string; authorization: string; name: string; types: string[] }): Promise<void>
  cancelBook(): Promise<void>
  addListener(event: 'progress', heard: (p: { done: number }) => void): Promise<{ remove(): Promise<void> }>
}
const OpenMedia = registerPlugin<OpenMediaPlugin>('OpenMedia')

export const opensHere = (): boolean => Capacitor.getPlatform() === 'android'

/** Un millième de seconde, en unités Jellyfin. */
const MS = TICKS / 1000

/** Rend « vrai » si le serveur sait maintenant où on en est. */
async function closed(c: Closed): Promise<boolean> {
  // Zéro : film jamais commencé, ou appli qui a déjà oublié. Le dire effacerait l'endroit où reprendre.
  // Un film lu jusqu'au bout : VLC se ferme tout seul et répond zéro (vu sur 3.7.1). Le temps passé le distingue d'un film jamais commencé.
  const silentEnd = c.vlc && c.position <= 0 && Date.now() - c.started > (c.length - c.from) / 2
  const at = (c.ended || silentEnd) && c.length ? c.length : c.position
  if (!c.id || at <= 0) return false
  await reportStopped(c.id, at * MS)
  return true
}

const codeOf = (e: unknown) => (e as { code?: string })?.code

/** Ouvre le film, et attend que l'appli vidéo se referme. `at` et `length` en unités Jellyfin. */
export async function watchHere(id: string, title: string, at = 0, length = 0): Promise<boolean> {
  // VLC préfère l'endroit qu'il a retenu lui-même pour une adresse déjà lue, même si la télé est allée plus loin (vu sur 3.7.1).
  // Une adresse jamais vue lui fait suivre le nôtre ; Jellyfin ignore ce mot en plus.
  const url = `${await videoAddress(id)}&lecture=${Date.now()}`
  const end = await OpenMedia.video({
    id,
    url,
    title,
    position: Math.round(at / MS),
    length: Math.round(length / MS),
    started: Date.now(),
  }).catch((e: unknown) => {
    throw codeOf(e) === 'noApp' ? new JellyfinError(t('Aucune appli vidéo sur ce téléphone : VLC est gratuite.')) : e
  })
  return closed(end)
}

/** Android a fermé MediaMwa pendant le film : la réponse de l'appli vidéo arrive au redémarrage. */
export async function startWatchedHere(): Promise<void> {
  if (!opensHere()) return
  const { App } = await import('@capacitor/app')
  await App.addListener('appRestoredResult', (r) => {
    if (r.pluginId === 'OpenMedia' && r.methodName === 'video' && r.success && r.data)
      void closed(r.data as Closed).catch((e: unknown) => console.warn('Jellyfin', e))
  })
}

/** Télécharge le livre et l'ouvre. Rend « faux » s'il est prêt mais pas ouvert : l'appli était réduite. */
export async function readHere(book: BookChoice, progress: (done: number) => void): Promise<boolean> {
  const listener = await OpenMedia.addListener('progress', (p) => progress(p.done))
  try {
    await OpenMedia.book({ id: book.id, ...bookAccess(book.id), name: book.file, types: bookTypes(book.file) })
    return true
  } catch (e) {
    const code = codeOf(e)
    if (code === 'ready' || code === 'cancelled') return false
    throw new JellyfinError(
      {
        '401': t('Jellyfin a oublié cet appareil : reconnecte-le dans les Réglages.'),
        '403': t('Ton compte Jellyfin n’a pas le droit de télécharger.'),
        '404': t('Jellyfin ne trouve plus ce fichier.'),
        space: t('Pas assez de place sur le téléphone pour ce livre.'),
        noApp: t('Aucune appli pour ce fichier : installe une liseuse qui lit {type}.', {
          type: book.file.split('.').at(-1)!.toUpperCase(),
        }),
      }[code ?? ''] ?? t('Jellyfin ne répond pas : même Wi-Fi que le serveur ? Serveur allumé ?'),
    )
  } finally {
    void listener.remove()
  }
}
export const stopReading = (): void => void OpenMedia.cancelBook().catch(() => {})
