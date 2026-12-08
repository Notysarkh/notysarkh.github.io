import type { Cd, CdDraft } from '../db/types'
import { canonicalBarcode, digitsOnly, isValidGtin } from '../lib/barcode'
import { formatFromDiscogs } from '../lib/formats'
import { musicFormatFromText, musicSize } from '../lib/musicFormats'
import { cleanDiscogsArtist, guessSortName } from '../lib/sortName'
import { normalizeText, yearFrom } from '../lib/text'
import { t } from '../i18n'
import type { DgCollectionRelease, DgRelease } from './discogs'
import { dateCell, readTable } from './listImport'
import { settings } from './settings'

// Importer sa collection Discogs : le fichier « Export » de Discogs (Collection → Exporter, un CSV)
// est reconnu tel quel. Colonnes : Catalog#, Artist, Title, Label, Format, Rating, Released, release_id,
// CollectionFolder, Date Added, Collection Media Condition, Collection Sleeve Condition, Collection Notes.
// Chaque ligne est un exemplaire. Comme le numéro d'édition Discogs est connu, la fiche est sûre ;
// avec le jeton Discogs, elle est complétée (genres, styles, code-barres, pochette) par la fiche de l'édition.
// Synchroniser (jeton requis) : la collection est lue directement sur Discogs, sans fichier ; seuls les disques
// absents de Mediamwa sont ajoutés (un disque retiré de Discogs reste dans Mediamwa).

export interface DiscogsItem {
  releaseId: number
  artist: string
  title: string
  label?: string
  catno?: string
  /** « CD, Album », « 2xVinyl, LP, Album »… */
  format: string
  /** Note Discogs, de 1 à 5. */
  rating?: number
  year?: number
  dateAdded?: number
  mediaCondition?: string
  sleeveCondition?: string
  notes?: string
  /** Lus par la synchronisation (la fiche courte de l'édition les donne). */
  genres?: string[]
  styles?: string[]
  cover?: string
  masterId?: number
}

/**
 * Un disque de ta collection lu par l'API Discogs, sous la même forme qu'une ligne de l'export.
 * `fields` : noms des champs de notes (« Media Condition », « Sleeve Condition », « Notes »).
 */
export function itemFromApi(r: DgCollectionRelease, fields: Map<number, string>): DiscogsItem {
  const b = r.basic_information
  const artist = (b.artists ?? [])
    .map((a, i, all) => cleanDiscogsArtist(a.name) + (i < all.length - 1 ? (a.join && a.join !== ',' ? ` ${a.join} ` : ', ') : ''))
    .join('')
  const format = (b.formats ?? [])
    .map((x) => [(Number(x.qty) > 1 ? `${x.qty}x` : '') + x.name, ...(x.descriptions ?? [])].join(', '))
    .join(' + ')
  const note = (name: string) => r.notes?.find((n) => fields.get(n.field_id) === name)?.value?.trim() || undefined
  const cover = b.cover_image && !b.cover_image.includes('spacer.gif') ? b.cover_image : undefined
  const catno = b.labels?.[0]?.catno
  return {
    releaseId: b.id || r.id,
    artist,
    title: b.title,
    label: b.labels?.[0]?.name,
    catno: catno && !/^none$/i.test(catno) ? catno : undefined,
    format,
    rating: r.rating && r.rating >= 1 && r.rating <= 5 ? r.rating : undefined,
    year: yearFrom(b.year),
    dateAdded: r.date_added ? dateCell(r.date_added) : undefined,
    mediaCondition: note('Media Condition'),
    sleeveCondition: note('Sleeve Condition'),
    notes: note('Notes'),
    genres: b.genres,
    styles: b.styles,
    cover,
    masterId: b.master_id || undefined,
  }
}

const head = (h: string) =>
  normalizeText(h)
    .replace(/[^a-z0-9#]+/g, ' ')
    .trim()

/** Lit un export de collection Discogs ; null si le fichier n'en est pas un. */
export function readDiscogsExport(text: string): DiscogsItem[] | null {
  const { headers, rows } = readTable(text.replace(/^\uFEFF/, ''))
  const hs = headers.map(head)
  const col = (...names: string[]) => hs.findIndex((h) => names.includes(h))
  const id = col('release id', 'release_id')
  const artist = col('artist')
  const title = col('title')
  if (id < 0 || artist < 0 || title < 0) return null
  const c = {
    catno: col('catalog#', 'catalog'),
    label: col('label'),
    format: col('format'),
    rating: col('rating'),
    released: col('released'),
    added: col('date added'),
    media: col('collection media condition'),
    sleeve: col('collection sleeve condition'),
    notes: col('collection notes'),
  }
  const cell = (row: string[], i: number) => (i >= 0 ? (row[i] ?? '').trim() : '')
  const items: DiscogsItem[] = []
  for (const row of rows) {
    const releaseId = Number(cell(row, id))
    const name = cell(row, title)
    if (!Number.isInteger(releaseId) || releaseId <= 0 || !name) continue
    const rating = Number(cell(row, c.rating))
    const catno = cell(row, c.catno)
    items.push({
      releaseId,
      artist: cell(row, artist),
      title: name,
      label: cell(row, c.label) || undefined,
      catno: catno && !/^none$/i.test(catno) ? catno : undefined,
      format: cell(row, c.format),
      rating: rating >= 1 && rating <= 5 ? rating : undefined,
      year: yearFrom(cell(row, c.released)),
      dateAdded: dateCell(cell(row, c.added)),
      mediaCondition: cell(row, c.media) || undefined,
      sleeveCondition: cell(row, c.sleeve) || undefined,
      notes: cell(row, c.notes) || undefined,
    })
  }
  return items
}

/** « Mint (M) » → « M », « Very Good Plus (VG+) » → « VG+ » : la cote courte. */
const grade = (s: string) => s.match(/\(([^)]+)\)\s*$/)?.[1] ?? s

/** Fiche CD à partir d'une ligne de l'export (sans rien enregistrer). */
export function draftFromDiscogsItem(item: DiscogsItem): CdDraft {
  const qty = Math.max(1, Number(item.format.match(/^(\d+)\s*x/i)?.[1] ?? 1))
  const descriptions = item.format.split(',').map((s) => s.trim().replace(/^\d+\s*x\s*/i, ''))
  const musicFormat = musicFormatFromText(item.format)
  const format = formatFromDiscogs(descriptions, qty)
  const cleaned = cleanDiscogsArtist(item.artist)
  const isCompilation = /^various$/i.test(cleaned)
  const artist = isCompilation ? 'Various Artists' : cleaned || 'Artiste inconnu'
  const media = item.mediaCondition ? grade(item.mediaCondition) : ''
  const sleeve = item.sleeveCondition ? grade(item.sleeveCondition) : ''
  const condition =
    media && sleeve
      ? t('État Discogs : disque {media}, pochette {sleeve}', { media, sleeve })
      : media
        ? t('État Discogs : disque {media}', { media })
        : sleeve
          ? t('État Discogs : pochette {sleeve}', { sleeve })
          : ''
  const notes = [item.notes, condition].filter(Boolean).join('\n')
  return {
    artist,
    artistSort: guessSortName(artist),
    title: item.title,
    year: item.year,
    releaseYear: item.year,
    label: item.label ? cleanDiscogsArtist(item.label) : undefined,
    catalogNumber: item.catno,
    genres: item.genres ?? [],
    styles: item.styles ?? [],
    format,
    discCount: qty,
    thicknessMm: settings.thickness[format],
    ...(musicFormat ? { musicFormat } : {}),
    ...(musicSize(musicFormat, qty) ?? {}),
    coverUrls: item.cover ? [item.cover] : [],
    isCompilation,
    ...(item.masterId ? { discogsMasterId: item.masterId } : {}),
    ...(item.rating ? { rating: item.rating * 20 } : {}),
    ...(item.dateAdded ? { purchase: { date: item.dateAdded } } : {}),
    ...(notes ? { notes } : {}),
    status: 'identifie',
    confidence: 90,
    confidenceReasons: ['Importé de ta collection Discogs'],
    source: 'discogs',
    discogsReleaseId: item.releaseId,
  }
}

/** Ajoute ce que la fiche Discogs de l'édition apporte : genres, styles, pays, code-barres, pochette. */
export function mergeRelease(draft: CdDraft, r: DgRelease): CdDraft {
  const code = (r.identifiers ?? [])
    .filter((i) => /barcode/i.test(i.type ?? ''))
    .map((i) => digitsOnly(i.value ?? ''))
    .find((d) => d.length >= 8 && isValidGtin(d))
  const image = (r.images ?? []).find((i) => i.type === 'primary') ?? r.images?.[0]
  return {
    ...draft,
    genres: r.genres?.length ? r.genres : draft.genres,
    styles: r.styles?.length ? r.styles : draft.styles,
    country: r.country || draft.country,
    discogsMasterId: r.master_id || draft.discogsMasterId,
    ...(code ? { barcode: canonicalBarcode(code), noBarcode: undefined } : {}),
    ...(image?.uri ? { coverUrls: [image.uri] } : {}),
  }
}

/** Clé « même album » : artiste et titre, sans accents ni ponctuation. */
export function albumKey(artist: string, title: string): string {
  const who = normalizeText(cleanDiscogsArtist(artist)).replace(/^various( artists)?$/, 'various artists')
  return `${who}|${normalizeText(title)}`
}

/**
 * Ce qu'il reste à ajouter : pour chaque édition, autant d'exemplaires que dans l'export, moins ceux déjà
 * présents (même numéro Discogs, ou à défaut même artiste et même titre). Réimporter un export plus récent
 * n'ajoute donc que les nouveautés.
 */
export function itemsToAdd(items: DiscogsItem[], owned: Pick<Cd, 'artist' | 'title' | 'discogsReleaseId' | 'media'>[]) {
  const music = owned.filter((c) => !c.media || c.media === 'cd')
  const byId = new Map<number, number>()
  const byKey = new Map<string, number>()
  for (const c of music) {
    if (c.discogsReleaseId) byId.set(c.discogsReleaseId, (byId.get(c.discogsReleaseId) ?? 0) + 1)
    else byKey.set(albumKey(c.artist, c.title), (byKey.get(albumKey(c.artist, c.title)) ?? 0) + 1)
  }
  const add: DiscogsItem[] = []
  let owns = 0
  for (const item of items) {
    const k = albumKey(item.artist, item.title)
    if (byId.get(item.releaseId)) byId.set(item.releaseId, byId.get(item.releaseId)! - 1)
    else if (byKey.get(k)) byKey.set(k, byKey.get(k)! - 1)
    else {
      add.push(item)
      continue
    }
    owns++
  }
  return { add, owned: owns }
}
