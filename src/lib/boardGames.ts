import { labels, lang, t } from '../i18n'
import type { BoardCondition, Candidate, Cd, CdDraft } from '../db/types'

// Jeux de société (13/12/2026) : BoardGameGeek exige depuis fin 2025 une application enregistrée et un jeton.
// Les fiches viennent de Wikidata (titre, joueurs, durée, âge, éditeur ; image de la Wikipedia anglaise depuis le
// 14/12/2026), sont saisies à la main, ou lues sur la boîte par Claude (dont la photo devient l'image si besoin).

/**
 * Lien de recherche externe pour un jeu de société (14/12/2026), selon la langue de l'appli :
 * en français, Wikiludo (base des ludothèques françaises, consultation libre) ; en anglais, BoardGameGeek.
 * Simple lien qui ouvre le site : aucune donnée n'est récupérée (pas d'API ouverte ni de licence de réutilisation).
 */
export function boardSearchLink(title: string): { label: string; url: string } {
  const q = title.trim()
  if (lang.current === 'en') {
    return {
      label: t('Chercher sur BoardGameGeek ↗'),
      url: `https://boardgamegeek.com/geeksearch.php?${new URLSearchParams({ action: 'search', objecttype: 'boardgame', q })}`,
    }
  }
  return {
    label: t('Chercher sur Wikiludo ↗'),
    url: `https://wikiludo.bibenligne.fr/opac/catalog/search?${new URLSearchParams({ 'allfields[]': q })}`,
  }
}

export const BOARD_CONDITION_LABELS: Record<BoardCondition, string> = labels({
  neuf: 'Neuf sous blister',
  complet: 'Complet',
  incomplet: 'Incomplet',
  abime: 'Abîmé',
})

/**
 * Taille de boîte par défaut. HYPOTHÈSE : format carré courant (Catan, Les Aventuriers du Rail…), 30 × 30 cm,
 * 7 cm d'épaisseur. Une petite boîte (jeu de cartes) se règle sur la fiche.
 */
export const BOARD_BOX = { widthCm: 30, heightCm: 30, thicknessMm: 70 }

/** Ce qu'une boîte indique (lu par Claude, ou saisi). */
export interface BoardInfo {
  playersMin?: number
  playersMax?: number
  durationMin?: number
  minAge?: number
  /** Extension : nom du jeu de base. */
  expansionOf?: string
}

const int = (v: string | undefined) => {
  const n = Number.parseInt(v ?? '', 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/**
 * Lit la réponse de Claude « joueurs=2-4 ; duree=45 ; age=10 ; extension=Catan ».
 * Tolère les variantes (« 2 à 4 », « 30-60 min », « 10+ ») ; une durée en fourchette garde la plus longue.
 */
export function parseBoardInfo(text: string): BoardInfo {
  const info: BoardInfo = {}
  for (const part of text.split(/[;\n]/)) {
    const m = /^\s*([a-zéè]+)\s*[=:]\s*(.+?)\s*$/i.exec(part)
    if (!m) continue
    const k = m[1].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    const v = m[2]
    const nums = (v.match(/\d+/g) ?? []).map(Number).filter((n) => n > 0)
    if (k.startsWith('joueur') || k === 'players') {
      if (nums.length) {
        info.playersMin = Math.min(...nums)
        info.playersMax = Math.max(...nums)
      }
    } else if (k.startsWith('duree') || k === 'time') {
      if (nums.length) info.durationMin = Math.max(...nums)
    } else if (k === 'age') {
      info.minAge = int(String(nums[0] ?? ''))
    } else if (k.startsWith('extension')) {
      const base = v.trim()
      if (base && !/^(non|no|false|aucune?)$/i.test(base)) info.expansionOf = base
    }
  }
  return info
}

/** « 2 à 4 joueurs », « 2 joueurs », « 1 joueur et plus » (vide si inconnu). */
export function playersText(cd: Pick<Cd, 'playersMin' | 'playersMax'>): string {
  const min = cd.playersMin
  const max = cd.playersMax
  if (!min && !max) return ''
  if (min && max && min !== max) return t('{min} à {max} joueurs', { min, max })
  const n = (min ?? max)!
  return n === 1 ? t('1 joueur') : t('{n} joueurs', { n })
}

/** « 2 à 4 joueurs · 45 min · dès 10 ans » : ce qu'il faut savoir avant de sortir la boîte. */
export function boardInfoText(cd: Pick<Cd, 'playersMin' | 'playersMax' | 'durationMin' | 'minAge'>): string {
  return [playersText(cd), cd.durationMin ? t('{n} min', { n: cd.durationMin }) : '', cd.minAge ? t('dès {n} ans', { n: cd.minAge }) : '']
    .filter(Boolean)
    .join(' · ')
}

/** Peut-on y jouer à ce nombre de joueurs ? (inconnu = oui, pour ne rien cacher à tort) */
export function playableWith(cd: Pick<Cd, 'playersMin' | 'playersMax'>, players: number): boolean {
  return (!cd.playersMin || cd.playersMin <= players) && (!cd.playersMax || cd.playersMax >= players)
}

/** Fiche d'un jeu de société, à partir de ce qui est connu (saisie, ou lecture de la boîte). */
export function boardDraft(title: string, publisher = '', info: BoardInfo = {}): CdDraft {
  const artist = publisher.trim() || 'Éditeur inconnu'
  return {
    media: 'societe',
    title: title.trim(),
    artist,
    artistSort: publisher.trim() || 'Inconnu',
    genres: [],
    styles: [],
    format: 'autre',
    discCount: 1,
    coverUrls: [],
    isCompilation: false,
    status: 'manuel',
    confidence: 100,
    confidenceReasons: [],
    source: 'manuel',
    ...BOARD_BOX,
    ...(info.playersMin ? { playersMin: info.playersMin } : {}),
    ...(info.playersMax ? { playersMax: info.playersMax } : {}),
    ...(info.durationMin ? { durationMin: info.durationMin } : {}),
    ...(info.minAge ? { minAge: info.minAge } : {}),
    ...(info.expansionOf ? { isExpansion: true, series: info.expansionOf } : {}),
  }
}

/** La « proposition » d'un jeu lu sur la boîte : il n'y a rien à chercher ailleurs, ce qui est lu fait la fiche. */
export function boardCandidate(title: string, publisher?: string, info?: BoardInfo): Candidate {
  return { key: `societe:${title}`, draft: boardDraft(title, publisher, info), enriched: true }
}
