import { settings } from './settings'

// « Premiers pas » (31/12/2026, option B) : quatre étapes sur l'accueil d'un nouvel utilisateur, une par grande fonction.
// Elles se cochent seules, d'après ce qui est déjà fait dans l'appli. L'ordre est libre.

/** Carte « Premiers pas » : pas encore décidé, à montrer, ou fermée / finie. */
export const FIRST_STEPS = { undecided: 0, open: 1, closed: 2 } as const

export interface FirstStep {
  to: string
  label: string
  done: boolean
}

type StepSettings = Pick<typeof settings, 'furniture' | 'brocanteTried' | 'lastBackupAt' | 'autoBackupAt'>

/** Les étapes et leur état. Textes en français, traduits à l'affichage. */
export function firstSteps(itemCount: number, s: StepSettings = settings): FirstStep[] {
  return [
    { to: '/scan', label: 'Ajouter un premier objet', done: itemCount > 0 },
    { to: '/rangement', label: 'Choisir un meuble', done: s.furniture.length > 0 },
    { to: '/brocante', label: 'Vérifier un objet en brocante', done: !!s.brocanteTried },
    { to: '/reglages?ouvrir=sauvegarde', label: 'Protéger ma collection', done: !!(s.lastBackupAt || s.autoBackupAt) },
  ]
}
