import type { Cd } from '../db/types'
import { gameCopyText } from '../lib/gameInfo'
import { universesByCount, type MediaInfo, itemLabel, mediaOf, type MediaKind } from '../lib/media'
import { platformLabel } from '../lib/platforms'
import { fmtDate, t } from '../i18n'
import { money } from './prices'
import { activeWishes, type Wish } from './wishlist'

// Listes à partager avec des amis (échanges, ventes, cadeaux) : ce que je cherche (mes envies)
// et ce dont je veux me séparer (fiches cochées « À échanger / à vendre »). En texte, ou en page à imprimer (PDF).

export interface ShareGroup {
  media: MediaKind
  label: string
  lines: string[]
}

/** « Zelda (Game Boy) · 15 € max · édition originale ». */
export function wishLine(w: Wish): string {
  const who = w.media === 'jeu' ? (w.platform ? platformLabel(w.platform) : '') : (w.creator ?? '')
  return [who ? `${w.title} (${who})` : w.title, w.maxPrice != null ? t('{price} max', { price: money(w.maxPrice) }) : '', w.note ?? '']
    .filter(Boolean)
    .join(' · ')
}

/** « Mario Kart 64 (Nintendo 64, complet · PAL) ». */
export function tradeLine(cd: Cd): string {
  if (mediaOf(cd) === 'jeu') {
    const more = [cd.platform && platformLabel(cd.platform), gameCopyText(cd)].filter(Boolean).join(', ')
    return more ? `${cd.title} (${more})` : cd.title
  }
  return itemLabel(cd)
}

/** Lignes regroupées par univers (le plus rempli de la collection d'abord), triées par titre. */
function grouped<T>(universes: MediaInfo[], items: T[], mediaOfItem: (x: T) => MediaKind, line: (x: T) => string): ShareGroup[] {
  return universes
    .map((m) => ({
      media: m.id,
      label: m.label,
      lines: items
        .filter((x) => mediaOfItem(x) === m.id)
        .map(line)
        .sort((a, b) => a.localeCompare(b, 'fr', { sensitivity: 'base' })),
    }))
    .filter((g) => g.lines.length)
}

export function shareLists(all: Cd[], wishlist: Wish[]): { wanted: ShareGroup[]; trade: ShareGroup[] } {
  const universes = universesByCount(all)
  return {
    wanted: grouped(universes, activeWishes(wishlist), (w) => w.media, wishLine),
    trade: grouped(
      universes,
      all.filter((c) => c.forTrade),
      (c) => mediaOf(c),
      tradeLine,
    ),
  }
}

/** Le texte à envoyer (message, mail…). */
export function shareText(lists: { wanted: ShareGroup[]; trade: ShareGroup[] }, now = Date.now()): string {
  const count = (gs: ShareGroup[]) => gs.reduce((n, g) => n + g.lines.length, 0)
  const block = (title: string, gs: ShareGroup[]) =>
    gs.length
      ? [
          `${title} (${count(gs)})`,
          ...gs.flatMap((g) => (gs.length > 1 ? [`${g.label} :`, ...g.lines.map((l) => `- ${l}`)] : g.lines.map((l) => `- ${l}`))),
        ].join('\n')
      : ''
  return [
    t('Mes listes Mediamwa ({date})', { date: fmtDate(now) }),
    block(t('Je cherche'), lists.wanted),
    block(t('J’échange ou je vends'), lists.trade),
  ]
    .filter(Boolean)
    .join('\n\n')
}
