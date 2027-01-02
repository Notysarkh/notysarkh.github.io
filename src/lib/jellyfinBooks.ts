import { seriesSortKey } from '../classification/engine'
import type { Cd } from '../db/types'
import { JELLYFIN, type Comparison } from './jellyfinCompare'
import { hasStore } from './digital'
import type { JellyfinItem } from './jellyfin'
import { sameSeries } from './releases'
import { boxNumbers } from './seriesKind'
import { normalizeText, similarity } from './text'

// Livres et BD de la bibliothèque Jellyfin (02/01/2027, point 6). Le serveur ne sait presque rien d'une BD en fichier :
// pas d'ISBN, souvent pas de numéro, et le dossier à la place de la série. Le nom du fichier dit le reste.
// Vérifié sur un vrai 12.4 : « Koro T07.cbz » n'a ni série ni tome ; « 01 - La digue.cbz » a son tome, et son dossier pour série.
// Ordre : ISBN, puis série et tome, puis titre. Au moindre doute, la question est posée.

/** Ce qu'un nom de fichier (ou un titre) dit d'un livre. */
export interface NameParts {
  series?: string
  number?: number
  /** Ce qui suit le numéro ; sans numéro, le nom entier. */
  title: string
  /** Le numéro est peut-être dans le titre (« Halte 9 », « Fahrenheit 451 »). */
  unsure?: boolean
}

const COMIC = /\.(cb[rz7t]|cbr|pdf)$/i
/** « T07 », « tome 7 », « vol. 7 », « v07 », « #7 », « n° 7 ». */
const MARKED = /^(?:(.*?)[\s,:–—-]+)?(?:(?:tome|volume|vol|livre|t|v)\.?\s*|(?:#|n°)\s*)0*(\d{1,3})(?![\d\p{L}])[\s,:.–—-]*(.*)$/iu
/** « Halte 9 - 12 - Le dernier » */
const BETWEEN = /^(.+?)\s+[–—-]\s+0*(\d{1,3})\s+[–—-]\s+(.+)$/
/** « 01 - La digue », « 01. La digue » : la série est dans le dossier. */
const LEADING = /^0*(\d{1,3})(?:\s*[–—-]\s*|\.\s+)(.+)$/
/** « Brume 05 » */
const TRAILING = /^(.+?)[\s–—-]+(0*)(\d{1,3})$/

const tidy = (s: string) => {
  const bare = s.replace(/\.[a-z\d]{3,4}$/i, '').replace(/[[({][^\])}]*[\])}]/g, ' ')
  // « Koro.T08.La.digue » : des points à la place des espaces.
  return (/\s/.test(bare.trim()) ? bare : bare.replace(/\./g, ' ')).replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
}

export function readName(raw: string): NameParts {
  const name = tidy(raw)
  const found = (series: string | undefined, n: string, title: string): NameParts => ({
    ...(series?.trim() ? { series: series.trim() } : {}),
    number: Number(n),
    title: title.trim(),
  })
  let m = MARKED.exec(name) ?? BETWEEN.exec(name)
  if (m) return found(m[1], m[2], m[3])
  m = LEADING.exec(name)
  if (m) return found(undefined, m[1], m[2])
  m = TRAILING.exec(name)
  if (m) return { ...found(m[1], m[3], ''), ...(m[2] || COMIC.test(raw) ? {} : { unsure: true }) }
  return { title: name }
}

const seriesKey = (s?: string) => normalizeText(seriesSortKey(s ?? ''))
const filled = (list: (string | undefined)[]) => [...new Set(list.map(seriesKey).filter(Boolean))]
/** Le cœur d'un ISBN : le même à 10 et à 13 chiffres. */
const isbnCore = (code?: string) => {
  const digits = (code ?? '').replace(/[\s-]/g, '')
  return /^97[89]\d{10}$/.test(digits) ? digits.slice(3, 12) : /^\d{9}[\dXx]$/.test(digits) ? digits.slice(0, 9) : ''
}

/** Un livre du serveur, une fois son fichier lu. */
export interface HomeBook {
  item: JellyfinItem
  /** À montrer et à ajouter. */
  title: string
  series?: string
  volume?: number
  author?: string
  isbn?: string
  /** À comparer. */
  seriesKeys: string[]
  /** Ses dossiers, quand son nom dit autre chose : de quoi poser la question. */
  folderKeys: string[]
  numbers: number[]
  titleKeys: string[]
  /** Dossiers et morceaux du nom : l'auteur y est parfois. */
  around: string[]
}

const known = new WeakMap<JellyfinItem, HomeBook>()
export function homeBook(item: JellyfinItem): HomeBook {
  let book = known.get(item)
  if (!book) known.set(item, (book = readBook(item)))
  return book
}

function readBook(item: JellyfinItem): HomeBook {
  const path = (item.Path ?? '').split(/[\\/]/).filter(Boolean)
  const file = path.at(-1) ?? item.Name ?? ''
  const folders = path.slice(-3, -1).reverse().map(tidy)
  const [fromFile, fromName] = [readName(file), readName(item.Name ?? '')]
  const said = item.IndexNumber ?? undefined
  const sure = [fromFile, fromName].find((x) => x.number !== undefined && !x.unsure)
  const volume = said ?? sure?.number ?? item.ParentIndexNumber ?? undefined
  const unsure = volume === undefined ? [fromFile, fromName].find((x) => x.unsure) : undefined
  // Le dossier d'un tome seul peut s'appeler « Tome 1 » : la série est au-dessus.
  const folder = folders.find((f) => readName(f).title || readName(f).series)
  // La série dite par le serveur est le dossier ; celle du nom est plus sûre quand elle y est.
  const inName = sure?.series ?? (volume === undefined ? undefined : (fromFile.series ?? fromName.series))
  const series = volume === undefined ? undefined : (inName ?? (item.SeriesName || folder))
  const author = item.People?.find((p) => p.Type === 'Author')?.Name
  const isbn = Object.entries(item.ProviderIds ?? {}).find(([k]) => k.toLowerCase() === 'isbn')?.[1]

  const around = [item.SeriesName ?? '', ...folders, readName(folders[0] ?? '').series]
  // « XIII Mystery T01 » rangé dans le dossier « XIII » n'est pas le tome 1 de XIII : le nom du fichier l'emporte.
  const seriesKeys =
    volume === undefined
      ? filled([unsure?.series])
      : inName
        ? filled([inName, said === undefined ? '' : (item.SeriesName ?? '')])
        : filled(around)
  const pieces = volume === undefined ? tidy(file).split(/\s+[–—-]\s+/) : []
  const titles = filled([fromName.title, fromFile.title, tidy(item.Name ?? ''), ...pieces])
  // Un tome nommé comme sa série (« Nuages », tome 2) n'est pas le livre « Nuages ».
  const titleKeys = volume === undefined ? titles : titles.filter((x) => !seriesKeys.includes(x))
  const own = fromName.number === undefined ? tidy(item.Name ?? '') : fromName.title
  const shown = own && seriesKey(own) !== seriesKey(series) ? own : fromFile.number === undefined ? '' : fromFile.title
  return {
    item,
    title: volume === undefined ? tidy(item.Name ?? '') || tidy(file) : shown,
    ...(series ? { series } : {}),
    ...(volume === undefined ? {} : { volume }),
    ...(author ? { author } : {}),
    ...(isbn ? { isbn } : {}),
    seriesKeys,
    folderKeys: volume === undefined ? [] : filled(around).filter((x) => !seriesKeys.includes(x)),
    numbers: [...new Set([volume ?? unsure?.number].filter((n): n is number => n !== undefined))],
    titleKeys,
    around: [...folders, ...pieces].map(normalizeText).filter(Boolean),
  }
}

const noAuthor = (name: string) => !name || /inconnu|^divers|collectif/i.test(name)
const closeNames = (a: string, b: string) => similarity(normalizeText(a), normalizeText(b)) >= 0.6

/** Les numéros d'une fiche, et les noms de sa série. Importée d'une liste, elle n'a parfois que son titre (« One Piece T03 »). */
function mine(cd: Cd) {
  const read = readName(cd.title)
  const box = boxNumbers(cd)
  const numbers = box.length ? box : [cd.volume ?? read.number].filter((n): n is number => n !== undefined && n > 0)
  return {
    numbers,
    series: filled([cd.series, read.series]),
    titles: filled([cd.title, read.title]),
    isbn: isbnCore(cd.barcode),
  }
}

export function compareBooks(
  cds: readonly Cd[],
  items: readonly JellyfinItem[],
  choices: Readonly<Record<string, string>> = {},
): Comparison {
  const out: Comparison = { both: [], doubt: [], mineOnly: [], links: [], serverOnly: [] }
  const books = items.map(homeBook)
  const index = new Map<string, HomeBook[]>()
  const add = (key: string, b: HomeBook) => void (index.get(key)?.push(b) ?? index.set(key, [b]))
  /** Les séries du serveur qui ont ce numéro : pour un nom proche, mais pas pareil. */
  const byNumber = new Map<number, Map<string, HomeBook[]>>()
  for (const b of books) {
    if (isbnCore(b.isbn)) add(`#${isbnCore(b.isbn)}`, b)
    for (const x of b.titleKeys) add(`t ${x}`, b)
    for (const n of b.numbers)
      for (const s of [...b.seriesKeys, ...b.folderKeys]) {
        if (b.seriesKeys.includes(s)) add(`s ${n} ${s}`, b)
        const names = byNumber.get(n) ?? new Map<string, HomeBook[]>()
        byNumber.set(n, names)
        names.set(s, [...(names.get(s) ?? []), b])
      }
  }
  const all = (keys: string[]) => [...new Set(keys.flatMap((k) => index.get(k) ?? []))]
  const used = new Set<string>()
  const use = (cd: Cd, list: HomeBook[]) => {
    for (const { item } of list) {
      used.add(item.Id)
      out.links.push({ cd, item })
    }
  }
  /** Le serveur nomme un autre auteur : un autre livre. */
  const sameAuthor = (cd: Cd, b: HomeBook) => !b.author || noAuthor(cd.artist) || closeNames(b.author, cd.artist)

  for (const cd of cds) {
    const me = mine(cd)
    const byCode = me.isbn ? all([`#${me.isbn}`]) : []
    const byVolume = me.numbers.map((n) => all(me.series.map((s) => `s ${n} ${s}`)))
    const found = byVolume.filter((list) => list.length)
    if (byCode.length || found.length) {
      use(cd, [...new Set([...byCode, ...found.flat()])])
      if (!byCode.length && found.length < me.numbers.length)
        out.mineOnly.push({ cd, part: { found: found.length, total: me.numbers.length, what: 'tomes' } })
      else out.both.push(cd)
      continue
    }
    const titled = all(me.titles.map((x) => `t ${x}`)).filter(
      (b) => sameAuthor(cd, b) && (!me.numbers.length || b.volume === undefined || me.numbers.includes(b.volume)),
    )
    // L'auteur est dit quelque part, ou le titre est assez long pour ne pas être celui d'un autre livre.
    const sure = titled.filter(
      (b) =>
        (!noAuthor(cd.artist) && (!!b.author || b.around.some((x) => closeNames(x, cd.artist)))) ||
        b.titleKeys.some((x) => me.titles.includes(x) && x.split(' ').length > 1 && x.length > 7),
    )
    if (sure.length) {
      use(cd, sure)
      out.both.push(cd)
      continue
    }
    const near = me.numbers.flatMap((n) =>
      [...(byNumber.get(n) ?? [])].filter(([s]) => me.series.some((x) => sameSeries(x, s))).flatMap(([, list]) => list),
    )
    const maybe = [...new Set([...titled, ...near])].filter((b) => sameAuthor(cd, b))
    if (!maybe.length) out.mineOnly.push({ cd })
    // Déjà marquée : la question a eu sa réponse.
    else if (hasStore(cd.digital, JELLYFIN)) {
      use(cd, maybe.slice(0, 1))
      out.both.push(cd)
    } else out.doubt.push({ cd, candidates: maybe.map((b) => b.item) })
  }
  const settled = new Set(used)
  const doubts = out.doubt
  out.doubt = []
  for (const { cd, candidates } of doubts) {
    const left = candidates.filter((i) => !settled.has(i.Id))
    if (left.length) out.doubt.push({ cd, candidates: left })
    else out.mineOnly.push({ cd })
    const chosen = left.find((i) => i.Id === choices[cd.id])
    if (chosen) use(cd, [homeBook(chosen)])
  }
  out.serverOnly = items.filter((i) => !used.has(i.Id)).map((item) => ({ item }))
  return out
}

/** Le nom du fichier, sûr pour Android : la liseuse l'affiche, et reconnaît le livre à son extension. */
export function bookFileName(item: JellyfinItem): string {
  const raw = (item.Path ?? '').split(/[\\/]/).at(-1) || item.Name || 'livre'
  const [, name, ext] = /^(.*?)(\.[a-z\d]{2,5})?$/is.exec(raw)!

  const safe = name
    .replace(/[\p{Cc}:*?"<>|]/gu, ' ')
    .replace(/^[.\s]+/, '')
    .slice(0, 80)
    .trim()
  return `${safe || 'livre'}${(ext ?? '').toLowerCase()}`
}

/** Types à essayer, du plus précis au plus large : d'une liseuse à l'autre, une BD ne porte pas le même. */
export function bookTypes(file: string): string[] {
  const ext = /\.([a-z\d]+)$/i.exec(file)?.[1].toLowerCase() ?? ''
  const exact: Record<string, string[]> = {
    epub: ['application/epub+zip'],
    pdf: ['application/pdf'],
    cbz: ['application/vnd.comicbook+zip', 'application/x-cbz', 'application/zip'],
    cbr: ['application/vnd.comicbook-rar', 'application/x-cbr', 'application/x-rar-compressed'],
    cb7: ['application/x-cb7'],
    cbt: ['application/x-cbt'],
    mobi: ['application/x-mobipocket-ebook'],
    azw3: ['application/vnd.amazon.ebook', 'application/x-mobi8-ebook'],
  }
  return [...(exact[ext] ?? []), 'application/octet-stream']
}
