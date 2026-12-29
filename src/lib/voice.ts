// La voix de Mwa (« Pop », choisie le 29/12/2026) : un petit bruit de lèvres, comme une goutte d'eau.
// Fabriquée par l'appli, aucun fichier audio. Très courte et pas plus forte que le bip, pour enchaîner les scans.

export type CryKind = 'ok' | 'warn' | 'error'

export interface Drop {
  /** Départ, en secondes. */
  at: number
  /** Hauteur du son, du début à la fin de la goutte (Hz). */
  from: number
  to: number
  duration: number
  volume: number
}

export const CRIES: Record<CryKind, Drop[]> = {
  // Ajouté : une goutte.
  ok: [{ at: 0, from: 420, to: 1000, duration: 0.09, volume: 0.3 }],
  // Déjà là : deux gouttes, la 2e plus haute.
  warn: [
    { at: 0, from: 420, to: 800, duration: 0.08, volume: 0.21 },
    { at: 0.12, from: 560, to: 1200, duration: 0.09, volume: 0.2 },
  ],
  // Illisible : une goutte qui descend.
  error: [{ at: 0, from: 620, to: 240, duration: 0.17, volume: 0.26 }],
}

const SILENCE = 0.0001

/** Hauteur un peu différente à chaque fois (2 % au plus) : une série de scans lasse moins. */
export const vary = (random = Math.random()) => 1 + (random - 0.5) * 0.04

export function playCry(ctx: BaseAudioContext, kind: CryKind): void {
  const pitch = vary()
  for (const { at, from, to, duration, volume } of CRIES[kind]) {
    const start = ctx.currentTime + at
    const osc = ctx.createOscillator()
    osc.frequency.setValueAtTime(from * pitch, start)
    osc.frequency.exponentialRampToValueAtTime(to * pitch, start + duration * 0.7)
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(SILENCE, start)
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.004)
    gain.gain.exponentialRampToValueAtTime(SILENCE, start + duration)
    osc.connect(gain).connect(ctx.destination)
    osc.start(start)
    osc.stop(start + duration + 0.01)
  }
}
