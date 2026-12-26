import { t, tEn } from '../i18n'
import type { IconName } from './icons'

// Les « univers » de Mediamwa : chaque type de média a sa propre collection, ses écrans et ses règles.
// Une fiche sans univers (créée avant la v2) est de la musique (identifiant « cd », gardé pour la compatibilité).

export type MediaKind = 'cd' | 'video' | 'livre' | 'jeu' | 'societe'

export interface MediaInfo {
  id: MediaKind
  icon: IconName
  /** Nom de l'univers (« Livres & BD »). */
  label: string
  /** Un objet de cet univers, au singulier et au pluriel (« CD », « livre »…). */
  one: string
  many: string
  /** Qui l'a créé, pour les textes (« artiste », « auteur »…), au singulier et au pluriel. */
  creator: string
  creators: string
  /** Étape de la v2 qui ajoute le scan, le classement et le rangement de cet univers ; absent = prêt. */
  comingInStep?: string
  /** Tous les mots de l'univers, en français et en anglais (pour relire un fichier, quelle que soit sa langue). */
  allWords: string[]
}

/** Les mots d'un univers, traduits à chaque lecture (ils suivent la langue choisie). */
function words(
  id: MediaKind,
  icon: IconName,
  fr: { label: string; one: string; many: string; creator: string; creators: string },
  /** Anciens noms de l'univers, encore reconnus dans les fichiers exportés avant leur changement. */
  oldLabels: string[] = [],
): MediaInfo {
  return {
    id,
    icon,
    get label() {
      return t(fr.label)
    },
    get one() {
      return t(fr.one)
    },
    get many() {
      return t(fr.many)
    },
    get creator() {
      return t(fr.creator)
    },
    get creators() {
      return t(fr.creators)
    },
    allWords: [fr.label, fr.one, fr.many, tEn(fr.label), tEn(fr.one), tEn(fr.many), ...oldLabels],
  }
}

export const MEDIA: MediaInfo[] = [
  words('cd', 'music', { label: 'Musique', one: 'disque', many: 'disques', creator: 'artiste', creators: 'artistes' }),
  words(
    'livre',
    'book',
    { label: 'Livres & BD', one: 'livre', many: 'livres', creator: 'auteur ou série', creators: 'auteurs et séries' },
    [
      // Nom jusqu'au 06/12/2026.
      'Livres / BD',
      'Books / Comics',
    ],
  ),
  words('video', 'film', { label: 'Films', one: 'film', many: 'films', creator: 'film ou série', creators: 'films et séries' }),
  words('jeu', 'game', { label: 'Jeux vidéo', one: 'jeu', many: 'jeux', creator: 'jeu', creators: 'jeux' }),
  // Jeux de société (13/12/2026) : « artist » = éditeur ; pas de base en ligne (BoardGameGeek exige un jeton).
  words('societe', 'dice', {
    label: 'Jeux de société',
    one: 'jeu de société',
    many: 'jeux de société',
    creator: 'éditeur',
    creators: 'éditeurs',
  }),
]

export function mediaInfo(id: MediaKind): MediaInfo {
  return MEDIA.find((m) => m.id === id) ?? MEDIA[0]
}

/** L'univers d'une fiche (les fiches d'avant la v2 sont des CD). */
export function mediaOf(item: { media?: MediaKind }): MediaKind {
  return item.media ?? 'cd'
}

/** Les univers, du plus rempli au moins rempli (demande du 26/12/2026) ; à égalité, ou vides, l'ordre de MEDIA. */
export function universesByCount(items: readonly { media?: MediaKind }[]): MediaInfo[] {
  const n = new Map<MediaKind, number>()
  for (const item of items) n.set(mediaOf(item), (n.get(mediaOf(item)) ?? 0) + 1)
  return [...MEDIA].sort((a, b) => (n.get(b.id) ?? 0) - (n.get(a.id) ?? 0))
}

/**
 * Nom court d'un objet dans les listes de rangement :
 * CD « Artiste — Album » (compilation : son titre) ; livre « Titre (Auteur) » ; film ou jeu (vidéo ou de société) : son titre.
 */
export function itemLabel(item: { media?: MediaKind; artist: string; title: string; isCompilation: boolean }): string {
  const m = mediaOf(item)
  if (m === 'cd') return item.isCompilation ? item.title : `${item.artist} — ${item.title}`
  if (m === 'livre') return `${item.title} (${item.artist})`
  return item.title
}
