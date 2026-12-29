// La voix de Mwa, fabriquée par l'appli (aucun fichier audio) : un bourdonnement (la hauteur du son)
// passe dans des filtres qui bougent (la bouche qui s'ouvre). Court, pour enchaîner les scans.

type Track = [seconds: number, value: number][]
interface Cry {
  duration: number
  /** Hauteur du son. */
  pitch: Track
  /** Les deux premières résonances de la bouche. */
  mouth: [Track, Track]
  volume: Track
  /** Ronronnement : battements par seconde. */
  purr?: number
}

export type CryKind = 'ok' | 'warn' | 'error'

export const CRIES: Record<CryKind, Cry> = {
  // « mwa ! »
  ok: {
    duration: 0.24,
    pitch: [
      [0, 470],
      [0.09, 760],
      [0.24, 560],
    ],
    mouth: [
      [
        [0, 280],
        [0.05, 320],
        [0.11, 950],
        [0.24, 850],
      ],
      [
        [0, 800],
        [0.05, 850],
        [0.12, 1500],
        [0.24, 1350],
      ],
    ],
    volume: [
      [0, 0.001],
      [0.02, 0.35],
      [0.05, 0.4],
      [0.1, 1],
      [0.17, 0.6],
      [0.24, 0.001],
    ],
  },
  // « mwa ? », qui monte
  warn: {
    duration: 0.4,
    pitch: [
      [0, 430],
      [0.12, 520],
      [0.4, 900],
    ],
    mouth: [
      [
        [0, 280],
        [0.07, 320],
        [0.16, 850],
        [0.4, 950],
      ],
      [
        [0, 800],
        [0.07, 850],
        [0.17, 1350],
        [0.4, 1600],
      ],
    ],
    volume: [
      [0, 0.001],
      [0.02, 0.35],
      [0.07, 0.4],
      [0.16, 1],
      [0.3, 0.8],
      [0.4, 0.001],
    ],
  },
  // « mrrr », grave
  error: {
    duration: 0.34,
    pitch: [
      [0, 250],
      [0.34, 165],
    ],
    mouth: [
      [
        [0, 330],
        [0.34, 300],
      ],
      [
        [0, 800],
        [0.34, 700],
      ],
    ],
    volume: [
      [0, 0.001],
      [0.03, 1],
      [0.24, 0.8],
      [0.34, 0.001],
    ],
    purr: 26,
  },
}

export function playCry(ctx: BaseAudioContext, kind: CryKind): void {
  const cry = CRIES[kind]
  const at = ctx.currentTime
  const follow = (param: AudioParam, track: Track) =>
    track.forEach(([s, v], i) => (i ? param.exponentialRampToValueAtTime(v, at + s) : param.setValueAtTime(v, at + s)))

  const osc = ctx.createOscillator()
  osc.type = 'sawtooth'
  follow(osc.frequency, cry.pitch)
  const volume = ctx.createGain()
  follow(volume.gain, cry.volume)
  const resonances: [Track, number, number][] = [
    [cry.mouth[0], 4, 1],
    [cry.mouth[1], 6, 0.6],
    [[[0, 2900]], 8, 0.15],
  ]
  for (const [track, sharpness, level] of resonances) {
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.Q.value = sharpness
    follow(filter.frequency, track)
    const gain = ctx.createGain()
    gain.gain.value = level
    osc.connect(filter).connect(gain).connect(volume)
  }
  const master = ctx.createGain()
  master.gain.value = 0.5
  if (cry.purr) {
    const beat = ctx.createOscillator()
    beat.frequency.value = cry.purr
    const depth = ctx.createGain()
    depth.gain.value = 0.45
    const throat = ctx.createGain()
    throat.gain.value = 0.55
    beat.connect(depth).connect(throat.gain)
    volume.connect(throat).connect(master)
    beat.start(at)
    beat.stop(at + cry.duration)
  } else volume.connect(master)
  master.connect(ctx.destination)
  osc.start(at)
  osc.stop(at + cry.duration)
}
