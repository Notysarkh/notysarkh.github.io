// Accès à la caméra, partagé par le scanner de codes-barres et les photos (jaquette, rangée de jeux).
//
// 1. Toujours la caméra ARRIÈRE PRINCIPALE : les téléphones récents ont plusieurs caméras arrière (grand-angle,
//    ultra grand-angle, téléobjectif, macro) ; le navigateur ne choisit pas toujours la principale. Au premier usage,
//    l'appli la repère d'après le nom des caméras (« camera2 0, facing back » sur Android, « Caméra arrière » /
//    « Back Camera » sur iPhone), puis la retient sur cet appareil.
// 2. Une caméra ne peut servir qu'à une chose à la fois : si une ouverture précédente n'a pas été refermée
//    (écran quitté pendant l'ouverture, appareil photo du téléphone pas encore relâché…), le navigateur répond
//    « Could not start video source » (NotReadableError). Avant d'ouvrir la caméra, on referme TOUT ce que
//    l'appli a encore ouvert ; si elle est occupée, on réessaie après une courte pause.

import { t } from '../i18n'
import { watchHeld } from './upright'
/** Les ouvertures en cours, chacune avec ce que son écran doit faire si une autre prend la caméra. */
const open = new Map<MediaStream, (() => void) | undefined>()
/** Le sens du téléphone est suivi tant que la caméra est ouverte (photo prise couché). */
const heldWatches = new WeakMap<MediaStream, () => void>()
const SAVED_KEY = 'mediamwa-camera-principale'

/** Referme une ouverture de la caméra (sans erreur si elle l'est déjà). */
export function closeCamera(stream: MediaStream | null | undefined): void {
  if (!stream) return
  stream.getTracks().forEach((t) => t.stop())
  heldWatches.get(stream)?.()
  open.delete(stream)
}

/** Referme toutes les ouvertures de la caméra faites par l'appli, et prévient les écrans qui s'en servaient. */
export function closeAllCameras(): void {
  for (const [s, onTaken] of [...open]) {
    closeCamera(s)
    onTaken?.()
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const errName = (e: unknown) => (e && typeof e === 'object' && 'name' in e ? String((e as { name: unknown }).name) : '')

/** Caméra occupée (ou qui n'a pas démarré) : on peut réessayer. */
function isBusyError(e: unknown): boolean {
  const name = errName(e)
  return (
    name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError' || /could not start video source/i.test(String(e))
  )
}

/** Réglage impossible sur cet appareil (caméra retenue disparue, pas de caméra arrière…) : on passe au suivant. */
function isUnavailable(e: unknown): boolean {
  const name = errName(e)
  return name === 'OverconstrainedError' || name === 'NotFoundError' || name === 'ConstraintNotSatisfiedError'
}

// --- Caméra arrière principale ---

const BACK = /back|rear|arri[eè]re|environment/i
/** Caméras arrière secondaires (ou virtuelles qui en combinent plusieurs). */
const SECONDARY = /ultra|wide|grand[\s-]?angle|tele|t[ée]l[ée]objectif|macro|depth|profondeur|dual|double|triple|infra|\bir\b|monochrome/i

/** La caméra arrière principale parmi celles de l'appareil (d'après leur nom), ou undefined. */
export function pickMainBack(devices: { deviceId: string; label: string; kind?: string }[]): string | undefined {
  const back = devices.filter((d) => (d.kind ?? 'videoinput') === 'videoinput' && d.deviceId && BACK.test(d.label))
  if (!back.length) return undefined
  const main = back.filter((d) => !SECONDARY.test(d.label))
  const pool = main.length ? main : back
  // Android : « camera2 0, facing back » est la principale (le plus petit numéro).
  const num = (label: string) => Number(label.match(/camera2?\s*(\d+)/i)?.[1] ?? 99)
  return [...pool].sort((a, b) => num(a.label) - num(b.label))[0].deviceId
}

function readSaved(): string | undefined {
  try {
    return localStorage.getItem(SAVED_KEY) ?? undefined
  } catch {
    return undefined
  }
}
function save(id: string | undefined) {
  try {
    if (id) localStorage.setItem(SAVED_KEY, id)
    else localStorage.removeItem(SAVED_KEY)
  } catch {
    // stockage indisponible (navigation privée) : on la recherchera la prochaine fois
  }
}

function track(stream: MediaStream, onTaken?: () => void): MediaStream {
  open.set(stream, onTaken)
  heldWatches.set(stream, watchHeld())
  // Mise au point continue (quand la caméra le permet) : net quand on approche ou recule l'objet, code ou photo.
  const video = stream.getVideoTracks()[0]
  const caps = (video?.getCapabilities?.() ?? {}) as { focusMode?: string[] }
  if (caps.focusMode?.includes('continuous')) {
    video.applyConstraints({ advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet] }).catch(() => {})
  }
  // La caméra s'arrête (reprise par une autre appli…) : on l'oublie.
  stream.getVideoTracks()[0]?.addEventListener('ended', () => {
    heldWatches.get(stream)?.()
    open.delete(stream)
  })
  return stream
}

/** Essaie chaque réglage dans l'ordre : caméra occupée → pause et suivant ; réglage impossible → suivant. */
async function tryAll(attempts: MediaStreamConstraints[]): Promise<MediaStream> {
  let last: unknown
  for (let i = 0; i < attempts.length; i++) {
    try {
      return await navigator.mediaDevices.getUserMedia(attempts[i])
    } catch (e) {
      last = e
      if (isBusyError(e)) await wait(i === 0 ? 700 : 300)
      else if (!isUnavailable(e)) throw e
    }
  }
  throw last
}

/**
 * Ouvre la caméra arrière principale. `width`/`height` : résolution souhaitée (pas obligatoire).
 * Essais : caméra principale retenue → caméra arrière (exigée) → caméra arrière (souhaitée, deux fois)
 * → caméra arrière sans résolution → n'importe quelle caméra.
 * `onTaken` : appelé si un autre endroit de l'appli prend la caméra (sinon l'aperçu resterait figé).
 */
export async function openCamera(size: { width: number; height: number }, onTaken?: () => void): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Ce navigateur ne donne pas accès à la caméra. L'appli doit être ouverte via une adresse sécurisée (https).")
  }
  closeAllCameras()
  const res = { width: { ideal: size.width }, height: { ideal: size.height } }
  const saved = readSaved()
  const attempts: MediaStreamConstraints[] = [
    ...(saved ? [{ video: { deviceId: { exact: saved }, ...res }, audio: false }] : []),
    { video: { facingMode: { exact: 'environment' }, ...res }, audio: false },
    { video: { facingMode: { ideal: 'environment' }, ...res }, audio: false },
    { video: { facingMode: { ideal: 'environment' }, ...res }, audio: false },
    { video: { facingMode: { ideal: 'environment' } }, audio: false },
    { video: true, audio: false },
  ]
  let stream = await tryAll(attempts)
  const current = stream.getVideoTracks()[0]?.getSettings?.().deviceId
  if (saved && current === saved) return track(stream, onTaken)

  // Première fois (ou caméra retenue disparue) : on repère la principale et on bascule dessus si besoin.
  try {
    const main = pickMainBack(await navigator.mediaDevices.enumerateDevices())
    if (main && main !== current) {
      stream.getTracks().forEach((t) => t.stop())
      try {
        stream = await tryAll([{ video: { deviceId: { exact: main }, ...res }, audio: false }])
      } catch {
        // La principale refuse de s'ouvrir : on reprend celle du navigateur.
        stream = await tryAll(attempts.slice(saved ? 1 : 0))
        save(undefined)
        return track(stream, onTaken)
      }
    }
    save(main)
  } catch {
    // Liste des caméras indisponible : on garde celle choisie par le navigateur.
  }
  return track(stream, onTaken)
}

/** Ce que la caméra ouverte sait faire (vide si le navigateur ne le dit pas). */
type Caps = MediaTrackCapabilities & { torch?: boolean }
const capsOf = (stream: MediaStream | null | undefined): Caps => stream?.getVideoTracks()[0]?.getCapabilities?.() ?? {}

/** La lampe du téléphone se commande-t-elle ici ? (Pas d'ordinateur, ni de vieil iPhone.) */
export const hasTorch = (stream: MediaStream | null | undefined): boolean => !!capsOf(stream).torch

/** La caméra peut-elle filmer en 2160p ? Oui si le navigateur ne dit rien : elle donnera ce qu'elle peut. */
export function canFilm2160(stream: MediaStream | null | undefined): boolean {
  const { width, height } = capsOf(stream)
  return !width?.max || Math.max(width.max, height?.max ?? 0) >= 2560
}

/** Allume ou éteint la lampe ; rend son état réel. Elle s'éteint seule quand la caméra se ferme. */
export async function setTorch(stream: MediaStream | null | undefined, on: boolean): Promise<boolean> {
  const video = stream?.getVideoTracks()[0]
  if (!video) return false
  try {
    await video.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] })
    return on
  } catch {
    return false
  }
}

/** La caméra ne donne plus d'image (téléphone pliant plié ou déplié pendant le scan : iOS peut la couper). */
export function isCameraDead(stream: MediaStream | null | undefined): boolean {
  const video = stream?.getVideoTracks()[0]
  return !video || video.readyState === 'ended' || video.muted
}

/** Message clair pour une erreur de caméra. */
export function cameraErrorMessage(e: unknown): string {
  const name = errName(e)
  if (name === 'NotAllowedError') return t('Caméra refusée : autorise-la dans les réglages du navigateur, puis réessaie.')
  if (name === 'NotFoundError') return t('Aucune caméra trouvée sur cet appareil.')
  if (isBusyError(e)) {
    return t('Caméra occupée par une autre appli : ferme-la, puis « Réessayer ». Sinon, ferme complètement MediaMwa et rouvre-la.')
  }
  return e instanceof Error ? t(e.message) : t('Impossible de démarrer la caméra.')
}
