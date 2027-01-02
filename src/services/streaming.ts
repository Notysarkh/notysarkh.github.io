import { isTv } from '../lib/seriesKind'
import { groupName } from './titleInfo'
import { Capacitor, registerPlugin } from '@capacitor/core'
import type { Cd } from '../db/types'
import { mediaOf } from '../lib/media'
import { pickAlbumLinks, streamMedia, type ExactLinks, type ServiceId, type ServiceLink } from '../lib/streaming'
import { normalizeText } from '../lib/text'
import { albumUrls, lookupRelease } from './musicbrainz'
import { settings } from './settings'
import { hasTmdbKey, searchTmdb, tmdbOffers } from './tmdb'
import { filmPages } from './wikidata'

// « Écouter / Regarder / Lire » : ce qu'on sait trouver en ligne pour un objet, seulement quand on ouvre le volet.
// - Musique : MusicBrainz connaît souvent la page exacte de l'album.
// - Films et séries : TMDB (avec la clé) dit dans quels abonnements du pays il est annoncé (données JustWatch, à citer) ;
//   Wikidata donne alors la page exacte. Un numéro Netflix seul ne prouve pas que le film est visible en France.
// - Livres : aucune source ne relie un livre papier à son édition numérique, donc recherche par titre.

export interface Found {
  links: ExactLinks
  offered: ServiceId[]
}

const cache = new Map<string, Promise<Found>>()

/** Réponse gardée jusqu'à la fermeture de l'appli ; une panne n'est pas retenue. */
export function findOnline(cd: Cd): Promise<Found> {
  const key = [cd.id, settings.country, cd.barcode, cd.title, cd.mbReleaseGroupId, cd.mbReleaseId, cd.tmdbId, hasTmdbKey()].join('|')
  let p = cache.get(key)
  if (!p) {
    p = search(cd)
    p.catch(() => cache.delete(key))
    cache.set(key, p)
  }
  return p
}

async function search(cd: Cd): Promise<Found> {
  const media = streamMedia(mediaOf(cd))
  if (media === 'cd') return { links: await albumLinks(cd), offered: [] }
  if (media === 'video') return film(cd)
  return { links: {}, offered: [] }
}

async function albumLinks(cd: Cd): Promise<ExactLinks> {
  const group = cd.mbReleaseGroupId ?? (cd.mbReleaseId ? (await lookupRelease(cd.mbReleaseId))['release-group']?.id : undefined)
  return group ? pickAlbumLinks(await albumUrls(group), settings.country, cd.barcode) : {}
}

/** Le film chez TMDB : son identifiant s'il est sur la fiche, sinon même titre et même année (à un an près). */
async function tmdbIdOf(cd: Cd): Promise<string | undefined> {
  if (cd.tmdbId) return cd.tmdbId
  if (!cd.year) return undefined
  const title = normalizeText(cd.title)
  const same = (await searchTmdb(cd.title)).find(
    (r) => [r.title, r.originalTitle].some((x) => x && normalizeText(x) === title) && Math.abs((r.year ?? 0) - cd.year!) <= 1,
  )
  return same && `${same.kind}:${same.id}`
}

async function film(cd: Cd): Promise<Found> {
  // Un coffret contient plusieurs films : on ne sait pas duquel il s'agit.
  if (!hasTmdbKey() || (cd.boxSet && !cd.tmdbId)) return { links: {}, offered: [] }
  const id = await tmdbIdOf(cd)
  const offered = id ? await tmdbOffers(id, settings.country) : []
  // Sans la page exacte, il reste la recherche du service : une panne de Wikidata n'empêche rien.
  const links = id && offered.length ? await filmPages(id).catch(() => ({})) : {}
  return { links, offered }
}

/** Ce qu'on tape dans la recherche d'un service. */
export function searchTextOf(cd: Cd): string {
  // Un film se cherche par son seul titre ; un disque ou un livre, avec son artiste ou son auteur.
  // Une saison, par le nom de sa série : les services n'ont pas de page par saison.
  if (mediaOf(cd) === 'video') return isTv(cd) ? groupName(cd) : cd.title
  const volume = mediaOf(cd) === 'livre' && cd.series && cd.volume ? `${cd.series} ${cd.volume}` : cd.title
  return [volume, cd.isCompilation ? '' : cd.artist].filter(Boolean).join(' ')
}

/** Module maison (OpenServicePlugin.java) : l'appli du service si elle est installée, sinon le site. */
const OpenService = registerPlugin<{
  open(o: { appUrl: string; url: string; packages: string[]; text: string }): Promise<{ how: 'link' | 'app' | 'web' }>
}>('OpenService')

/** Appli Android : ouvre le service dans son appli. Ailleurs, rend `false` : le lien fait son travail tout seul. */
export function openInApp(l: ServiceLink, text: string): boolean {
  if (Capacitor.getPlatform() !== 'android') return false
  // Sans page ni recherche à donner, on ouvre l'appli elle-même ; le module copie le titre.
  OpenService.open({ appUrl: l.copy ? '' : l.appUrl, url: l.url, packages: l.android, text }).catch(() => window.open(l.url, '_blank'))
  return true
}
