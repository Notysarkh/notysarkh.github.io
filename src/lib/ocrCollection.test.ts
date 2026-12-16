import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { cleanOcrTitle, isNotTitle } from './ocrItems'

// Vérification locale avec les titres de la vraie collection (fichier ignoré par git, jamais publié) :
// une règle de nettoyage ne doit déformer ni écarter un vrai titre. Sans le fichier (CI), le test est sauté.
const file = new URL('./fixtures/collection-titles.local.json', import.meta.url)
const rows: { media: string; title: string }[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []

/** Ce que le nettoyage a le droit de changer : guillemets, ™ ®, espace avant « : », points de fin. */
const normal = (t: string) =>
  t
    .replace(/["“”™®©]/g, '')
    .replace(/\s+:/g, ':')
    .replace(/[\s.,]+$/, '')
    .replace(/^\.+/, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Titres trop courts pour être distingués d'un reste de lecture (« ICO », « War », « #1 ») : écartés, c'est connu. */
/** Conflits connus : « Platinum » est aussi le bandeau des boîtes PS2 ; « p·u·l·s·e » est écrit lettre par lettre. */
const KNOWN = new Set(['Platinum', 'p·u·l·s·e'])

const tooShort = (t: string) => t.replace(/[^\p{L}]/gu, '').length < 4 || /[぀-ヿ一-鿿]/u.test(t)

describe.skipIf(!rows.length)('titres de la vraie collection (local)', () => {
  it('le nettoyage ne déforme aucun vrai titre', () => {
    expect(rows.filter((r) => cleanOcrTitle(r.title) !== normal(r.title)).map((r) => r.title)).toEqual([])
  })

  it('aucun vrai titre de 4 lettres ou plus n’est pris pour un reste de lecture', () => {
    expect(rows.filter((r) => !tooShort(r.title) && !KNOWN.has(r.title) && isNotTitle(r.title)).map((r) => r.title)).toEqual([])
  })
})
