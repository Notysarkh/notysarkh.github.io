import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { EN } from './en'
import { fmtDate, fmtDateTime, fmtDayMonth, fmtMonth, frenchSpaces, lang, normKey, plural, t } from './index'

// Vérifie que chaque texte passé à t(), plural() ou <T k="…"> a sa traduction anglaise,
// avec les mêmes paramètres {…} des deux côtés.

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) return files(p)
    return /\.(ts|vue)$/.test(name) && !/\.test\.ts$/.test(name) ? [p] : []
  })
}

const STR = String.raw`'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"|\x60((?:[^\x60\\$]|\\.)*)\x60`
const unescape = (s: string) => s.replace(/\\(['"\x60\\])/g, '$1')

/** Tous les textes à traduire trouvés dans le code, avec leur fichier. */
export function extractKeys(): { key: string; file: string }[] {
  const out: { key: string; file: string }[] = []
  const callT = new RegExp(String.raw`\bt\(\s*(?:${STR})`, 'g')
  const callPlural = new RegExp(String.raw`\bplural\(\s*[^,]+,\s*(?:${STR})\s*,\s*(?:${STR})`, 'g')
  const tagT = /<T\b[^>]*?\sk="([^"]*)"/g
  for (const file of files('src')) {
    if (file.includes(join('src', 'i18n'))) continue
    const src = readFileSync(file, 'utf8')
    for (const m of src.matchAll(callT)) out.push({ key: unescape(m[1] ?? m[2] ?? m[3]), file })
    for (const m of src.matchAll(callPlural)) {
      out.push({ key: unescape(m[1] ?? m[2] ?? m[3]), file })
      out.push({ key: unescape(m[4] ?? m[5] ?? m[6]), file })
    }
    for (const m of src.matchAll(tagT)) out.push({ key: m[1].replace(/&quot;/g, '"'), file })
  }
  return out
}

const params = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort()
const EN_KEYS = new Map(Object.entries(EN).map(([k, v]) => [normKey(k), v]))

afterEach(() => {
  lang.current = 'fr'
  lang.country = 'FR'
})

describe('traductions', () => {
  it('chaque texte de l’appli a sa traduction anglaise', () => {
    const missing = [
      ...new Set(
        extractKeys()
          .filter((k) => !EN_KEYS.has(normKey(k.key)))
          .map((k) => `${k.file} : ${k.key}`),
      ),
    ]
    expect(missing).toEqual([])
  })

  it('mêmes paramètres {…} en français et en anglais', () => {
    const wrong = Object.entries(EN).filter(([fr, en]) => params(fr).join() !== params(en).join())
    expect(wrong).toEqual([])
  })

  it('français inchangé, anglais traduit, repli sur le français', () => {
    expect(t('Musique')).toBe('Musique')
    lang.current = 'en'
    expect(t('Musique')).toBe('Music')
    expect(t('Texte pas encore traduit')).toBe('Texte pas encore traduit')
  })

  it('pluriel selon la langue : 0 est singulier en français, pluriel en anglais', () => {
    expect(plural(0, '{n} disque', '{n} disques')).toBe('0 disque')
    expect(plural(2, '{n} disque', '{n} disques')).toBe('2 disques')
    lang.current = 'en'
    expect(plural(0, '{n} disque', '{n} disques')).toBe('0 records')
    expect(plural(1, '{n} disque', '{n} disques')).toBe('1 record')
  })

  it('dates : jour/mois/année partout, mois/jour/année seulement aux États-Unis', () => {
    const d = new Date(2026, 11, 5, 14, 30)
    expect(fmtDate(d)).toBe('05/12/2026')
    expect(fmtDayMonth(d)).toBe('05/12')
    expect(fmtDateTime(d)).toBe('05/12/2026 14:30')
    lang.current = 'en'
    expect(fmtDate(d)).toBe('05/12/2026') // appli en anglais, collection en France : jour/mois/année
    lang.country = 'GB'
    expect(fmtDate(d)).toBe('05/12/2026')
    lang.country = 'US'
    expect(fmtDate(d)).toBe('12/05/2026')
    expect(fmtDayMonth(d)).toBe('12/05')
    lang.current = 'fr'
    expect(fmtDate(d)).toBe('12/05/2026') // c'est le pays qui décide, pas la langue
    lang.country = 'FR'
    expect(fmtMonth(d, { month: 'long', year: 'numeric' })).toBe('décembre 2026')
  })
})

describe('typographie française', () => {
  afterEach(() => {
    lang.current = 'fr'
  })
  it('rend insécable l’espace devant : ; ! ? et dans les guillemets, en français seulement', () => {
    expect(frenchSpaces('Ma note : 97 ! « Oui » ?')).toBe('Ma note\u00A0: 97\u00A0! «\u00A0Oui\u00A0»\u00A0?')
    lang.current = 'fr'
    expect(t('{label} : {code}', { label: 'Code-barres', code: '123 : 4' })).toBe('Code-barres\u00A0: 123 : 4')
    lang.current = 'en'
    expect(t('{label} : {code}', { label: 'Barcode', code: '1' })).toBe('Barcode: 1')
  })
})
