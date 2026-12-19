import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { fmtDate, locale, t } from '../i18n'

// « Prêtés » (2.1, lot G) : les prêts groupés par personne, le bandeau de rappel de l'accueil et le message de relance.
// Aucun champ nouveau sur les fiches : on se sert du prêt déjà noté (à qui, depuis quand).

const DAY = 24 * 3600 * 1000
const WEEK = 7 * DAY
/** ✕ sur le bandeau : plus de rappel pendant 2 semaines. */
export const SNOOZE_DAYS = 14
/** Choix du rappel (semaines) ; 0 = jamais. */
export const REMIND_CHOICES = [2, 4, 6, 8, 12]

export interface Borrower {
  name: string
  /** Ses objets, du plus ancien prêt au plus récent. */
  items: Cd[]
  /** Date du plus ancien prêt. */
  since: number
}

/** Les prêts en cours, par personne (le nom est comparé sans majuscules ni espaces) ; le plus ancien prêt d'abord. */
export function borrowers(all: Cd[]): Borrower[] {
  const map = new Map<string, Borrower>()
  for (const cd of all) {
    const name = cd.loan?.to.trim()
    if (!name || !cd.loan) continue
    const key = name.toLocaleLowerCase()
    const b = map.get(key) ?? { name, items: [], since: Infinity }
    b.items.push(cd)
    b.since = Math.min(b.since, cd.loan.at)
    map.set(key, b)
  }
  const list = [...map.values()]
  for (const b of list) b.items.sort((x, y) => x.loan!.at - y.loan!.at)
  return list.sort((a, b) => a.since - b.since || a.name.localeCompare(b.name, 'fr'))
}

/** Semaines écoulées depuis une date (arrondi par défaut). */
export const weeksSince = (at: number, now = Date.now()): number => Math.max(0, Math.floor((now - at) / WEEK))

/** Prêté depuis plus de `weeks` semaines (date inconnue : jamais en retard). */
export function isLate(cd: Pick<Cd, 'loan'>, weeks: number, now = Date.now()): boolean {
  return !!cd.loan?.at && weeks > 0 && now - cd.loan.at >= weeks * WEEK
}

/** Bandeau de l'accueil : des prêts en retard, rappel activé, pas fermé récemment. Renvoie le nombre de prêts concernés. */
export function lateCount(all: Cd[], weeks: number, snoozedUntil: number, now = Date.now()): number {
  if (!weeks || now < snoozedUntil) return 0
  return all.filter((cd) => isLate(cd, weeks, now)).length
}

/** « mon livre « Dune » », « ma BD « Blacksad » », « mon film « Alien » »… */
export function itemPhrase(cd: Cd): string {
  const title = cd.title
  switch (mediaOf(cd)) {
    case 'livre':
      if (cd.bookKind === 'bd') return t('ma BD « {title} »', { title })
      if (cd.bookKind === 'manga') return t('mon manga « {title} »', { title })
      if (cd.bookKind === 'comics') return t('mon comics « {title} »', { title })
      return t('mon livre « {title} »', { title })
    case 'video':
      return t('mon film « {title} »', { title })
    case 'jeu':
    case 'societe':
      return t('mon jeu « {title} »', { title })
    default:
      return t('mon disque « {title} »', { title })
  }
}

/** Date courte : « 14 octobre », avec l'année si ce n'est pas l'année en cours. */
function shortDate(at: number, now: number): string {
  const sameYear = new Date(at).getFullYear() === new Date(now).getFullYear()
  return fmtDate(at, sameYear ? { day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long', year: 'numeric' })
}

/** Le message de relance, un seul pour tous les objets de la personne. Ton amical, sans reproche. */
export function reminderMessage(b: Borrower, now = Date.now()): string {
  const items = new Intl.ListFormat(locale(), { type: 'conjunction' }).format(b.items.map(itemPhrase))
  const dates = new Set(b.items.map((cd) => new Date(cd.loan!.at).toDateString()))
  const date = shortDate(b.since, now)
  return dates.size > 1
    ? t('Coucou {name} ! Tu as encore {items} (prêtés depuis le {date}) ? Pas d’urgence, c’est juste pour savoir 🙂', {
        name: b.name,
        items,
        date,
      })
    : t('Coucou {name} ! Tu as encore {items} (prêt du {date}) ? Pas d’urgence, c’est juste pour savoir 🙂', { name: b.name, items, date })
}
