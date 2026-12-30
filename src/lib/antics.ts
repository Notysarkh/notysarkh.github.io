import type { MwaFace } from '../components/Mwa.vue'
import type { CryKind } from './voice'

// Les pitreries de Mwa : quand on la touche, une petite animation, chaque fois la suivante.
// Chacune a un des trois sons du scan, celui qui va avec le même regard (demande du 30/12/2026).
// Le dessin garde ses règles : seuls le corps entier et les yeux bougent, toujours deux yeux visibles.

export interface Antic {
  name: 'tickle' | 'flip' | 'dizzy'
  duration: number
  sound: CryKind
  /** Regards successifs : à partir de `at` ms. */
  faces: { at: number; face: MwaFace }[]
  /** Retour au calme, en ms (le regard final peut durer un peu plus que le mouvement). */
  end: number
  frames: Keyframe[]
}

/** Une pose. x et y en % de la taille, y vers le haut. Écrasée ou étirée, Mwa garde les pieds par terre. */
function pose(offset: number, { x = 0, y = 0, turn = 0, wide = 1, tall = 1 } = {}): Keyframe {
  const down = (1 - tall) * 50 - y
  return { offset, transform: `translate(${x}%, ${down.toFixed(1)}%) rotate(${turn}deg) scale(${wide}, ${tall})`, easing: 'ease-in-out' }
}

export const ANTICS: Antic[] = [
  {
    // Chatouille : elle se tortille en riant des yeux.
    name: 'tickle',
    duration: 900,
    sound: 'ok',
    faces: [{ at: 0, face: 'happy' }],
    end: 1150,
    frames: [
      pose(0),
      pose(0.1, { wide: 1.14, tall: 0.8 }),
      pose(0.22, { x: -7, y: 14, turn: -13 }),
      pose(0.34, { x: 7, turn: 12, wide: 1.06, tall: 0.92 }),
      pose(0.46, { x: -6, y: 11, turn: -11 }),
      pose(0.58, { x: 6, turn: 9, wide: 1.05, tall: 0.94 }),
      pose(0.7, { x: -4, y: 6, turn: -6 }),
      pose(0.84, { x: 2, turn: 3 }),
      pose(1),
    ],
  },
  {
    // Salto : elle prend son élan, fait un tour complet et retombe toute contente.
    name: 'flip',
    duration: 1050,
    sound: 'warn',
    faces: [
      { at: 120, face: 'wide' },
      { at: 740, face: 'happy' },
    ],
    end: 1500,
    frames: [
      pose(0),
      pose(0.18, { wide: 1.22, tall: 0.66 }),
      pose(0.3, { y: 14, turn: 20, wide: 0.88, tall: 1.14 }),
      pose(0.5, { y: 28, turn: 190, wide: 0.94, tall: 0.94 }),
      pose(0.68, { y: 10, turn: 350, wide: 0.92, tall: 1.08 }),
      pose(0.76, { turn: 360, wide: 1.28, tall: 0.62 }),
      pose(0.87, { turn: 360, y: 6, wide: 0.94, tall: 1.08 }),
      pose(0.94, { turn: 360, wide: 1.05, tall: 0.95 }),
      pose(1, { turn: 360 }),
    ],
  },
  {
    // Tournis : ses pupilles tournent chacune dans leur sens, elle tangue, puis se demande ce qui s'est passé.
    name: 'dizzy',
    duration: 1500,
    sound: 'error',
    faces: [
      { at: 0, face: 'dizzy' },
      { at: 1500, face: 'puzzled' },
    ],
    end: 2200,
    frames: [
      pose(0),
      pose(0.18, { x: -5, turn: -9 }),
      pose(0.38, { x: 7, turn: 12 }),
      pose(0.58, { x: -8, turn: -14 }),
      pose(0.78, { x: 6, turn: 10 }),
      pose(0.9, { x: -2, turn: -4 }),
      pose(1),
    ],
  },
]
