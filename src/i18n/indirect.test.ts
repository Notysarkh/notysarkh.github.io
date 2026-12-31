import 'fake-indexeddb/auto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { EN } from './en'
import { normKey, rawLabels } from './index'
import { BOOK_KIND_LABELS, FORMAT_LABELS } from '../lib/formats'
import { MUSIC_FORMAT_LABELS } from '../lib/musicFormats'
import { VIDEO_FORMAT_LABELS } from '../lib/videoFormats'
import { COUNTRIES, CURRENCIES } from '../lib/region'
import { csvColumnNames } from '../services/csvExport'
import { defaultNames } from '../services/languageDefaults'
import { PLATFORMS } from '../lib/platforms'

// Le test de couverture lit seulement les t('…') écrits en toutes lettres. Ici, tout ce qui est traduit
// indirectement : tables de libellés, colonnes du tableur, noms par défaut, erreurs, raisons enregistrées,
// et les tables marquées « Libellés en français, traduits à l'affichage ».

const EN_KEYS = new Set(Object.keys(EN).map(normKey))
/** Noms propres et sigles identiques dans les deux langues. */
const SAME = new Set([
  'JustWatch',
  'Phosphor',
  'PDF.js',
  'id',
  'Label',
  'Pop',
  'Rock',
  'Animation',
  'DVD',
  'Blu-ray',
  'Blu-ray 4K',
  'HD DVD',
  'LaserDisc',
  'VHS',
  'Betamax',
  'CD',
  'MiniDisc',
  'SA-CD',
  'DVD-Audio',
  'Blu-ray Pure Audio',
  'Digipak',
  'Manga',
  'Comics',
  'Metacritic',
  'IMDb',
  'Rotten Tomatoes',
  'Billy',
  'Kallax',
  'Genres',
  'Styles',
  'Collection',
  'Notes',
  'Pages',
  'Console',
  'Format',
  'Compilation',
  'Discogs',
  'Hip-hop / Rap',
  'Jazz / Blues',
  'Folk / Country',
  'Metal / Hard rock',
  'Soul / Funk / R&B',
  'Euro (€)',
  'Anime',
  'BnF',
  'Cover Art Archive',
  'GameUPC',
  'Google Books',
  'MusicBrainz',
  'OMDb',
  'Open Library',
  'Open Products Facts',
  'RAWG',
  'TMDB',
  'Wikidata',
])
// Les noms de consoles sont des noms propres.
for (const p of PLATFORMS) SAME.add(p.label)
const missing = (list: string[]) =>
  [...new Set(list)].filter((s) => s && !/^(https?:|\/)/.test(s) && !SAME.has(s) && !EN_KEYS.has(normKey(s)))

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return name === 'i18n' ? [] : files(p)
    return /\.(ts|vue)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : []
  })
}
const strings = (text: string) =>
  [...text.matchAll(/'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g)].map((m) => (m[1] ?? m[2]).replace(/\\'/g, "'"))

describe('traductions indirectes', () => {
  it('tables de libellés, pays et monnaies', () => {
    const tables = [FORMAT_LABELS, BOOK_KIND_LABELS, MUSIC_FORMAT_LABELS, VIDEO_FORMAT_LABELS].flatMap((m) => Object.values(rawLabels(m)))
    expect(missing([...tables, ...COUNTRIES.map((c) => c.label), ...CURRENCIES.map((c) => c.label)])).toEqual([])
  })

  it('colonnes du tableur', () => {
    expect(
      missing(
        csvColumnNames()
          .filter((c) => !c.en)
          .map((c) => c.header),
      ),
    ).toEqual([])
  })

  it('noms par défaut des thèmes et des meubles', () => {
    expect(missing(defaultNames())).toEqual([])
  })

  it('erreurs, raisons enregistrées et tables « traduites à l’affichage »', () => {
    const found: string[] = []
    for (const f of files('src')) {
      const src = readFileSync(f, 'utf8').replace(/\r\n/g, '\n')
      // Messages d'erreur (affichés avec t(e.message)) et raisons de confiance enregistrées (affichées avec t(r)).
      for (const m of src.matchAll(/new (?:Http)?Error\((?:[^,()]*,\s*)?('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")\)/g))
        found.push(...strings(m[1]))
      for (const m of src.matchAll(/confidenceReasons:\s*\[([^\]]*)\]/g)) found.push(...strings(m[1]).filter((s) => / /.test(s)))
      for (const m of src.matchAll(/reason(?:s)?\s*[=:]\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g)) found.push(...strings(m[1]))
      // Tables marquées : leurs valeurs (pas les clés techniques).
      for (const m of src.matchAll(/traduits à l'affichage[^\n]*\n([\s\S]*?)\n(?:\}|\]|\s*\} as const|$)/g)) {
        for (const v of m[1].matchAll(/:\s*('(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*")/g)) found.push(...strings(v[1]))
      }
    }
    expect(missing(found.filter((s) => /[a-zà-ÿ]{3}/i.test(s) && !/^[a-z_]+$/.test(s)))).toEqual([])
  })
})
