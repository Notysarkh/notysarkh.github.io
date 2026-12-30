import { settings } from '../services/settings'
import { playCry, type CryKind } from './voice'

// Son (bip ou voix de Mwa, au choix dans les Réglages) + vibration à chaque scan, pour enchaîner sans regarder l'écran.
// Trois sons différents : aigu = ajouté ; moyen (ou qui monte) = déjà scanné / doublon ; grave = code illisible.

let audio: AudioContext | null = null

/**
 * À appeler lors d'un appui sur un bouton : sur iPhone, le son ne peut être activé
 * qu'à la suite d'un geste de l'utilisateur.
 */
export function unlockAudio(): void {
  try {
    audio ??= new AudioContext()
    void audio.resume()
  } catch {
    // pas de son disponible
  }
}

/** La voix de Mwa quand on la touche, même si le scan fait « Bip ». Muette si le son est sur « Aucun ». */
export function playVoice(kind: CryKind): void {
  if (settings.scanSound === 'aucun') return
  unlockAudio()
  try {
    if (audio) playCry(audio, kind)
  } catch {
    // pas de son disponible
  }
}

export function signal(kind: 'ok' | 'warn' | 'error'): void {
  if (settings.scanVibration) navigator.vibrate?.(kind === 'ok' ? 60 : [60, 60, 60])
  if (settings.scanSound === 'aucun') return
  try {
    audio ??= new AudioContext()
    if (settings.scanSound === 'mwa') {
      playCry(audio, kind)
      return
    }
    const osc = audio.createOscillator()
    const gain = audio.createGain()
    osc.frequency.value = kind === 'ok' ? 1046 : kind === 'warn' ? 523 : 220
    gain.gain.setValueAtTime(0.15, audio.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.15)
    osc.connect(gain).connect(audio.destination)
    osc.start()
    osc.stop(audio.currentTime + 0.15)
  } catch {
    // Pas de son disponible : tant pis, la vibration et l'écran suffisent.
  }
}
