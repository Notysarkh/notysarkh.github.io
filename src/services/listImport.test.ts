import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import type { CdDraft } from '../db/types'
import {
  conditionCell,
  dateCell,
  guessMapping,
  mergeFound,
  moneyCell,
  platformCell,
  playCell,
  readTable,
  regionCell,
  rowsToDrafts,
  sameKey,
} from './listImport'

// Import d'une liste tenue dans Excel ou exportée de PriceCharting.

describe('import de liste : colonnes', () => {
  it('devine les colonnes d’un export PriceCharting', () => {
    const { headers } = readTable(
      'id,product-name,console-name,condition-string,price-paid,loose-price,date-entered\n1,Zelda,PAL Super Nintendo,CIB,$12.50,30,2026-01-02',
    )
    const map = guessMapping(headers, 'jeu')
    expect(map.title).toBe(1)
    expect(map.platform).toBe(2)
    expect(map.condition).toBe(3)
    expect(map.paid).toBe(4)
    expect(map.value).toBe(5)
  })

  it('devine les colonnes d’un tableur en français (cellules collées, tabulations)', () => {
    const { headers, rows } = readTable('Titre\tConsole\tÉtat\tPrix payé (€)\tTerminé ?\nMario 64\tN64\tloose\t15\toui')
    const map = guessMapping(headers, 'jeu')
    expect(map).toMatchObject({ title: 0, platform: 1, condition: 2, paid: 3 })
    expect(rows).toHaveLength(1)
  })

  it('sans colonne « titre » reconnue : la première colonne libre', () => {
    expect(guessMapping(['Machin', 'Prix'], 'cd').title).toBe(0)
  })

  it('les champs propres aux jeux ne sont pas proposés pour les autres univers', () => {
    const map = guessMapping(['Titre', 'Console', 'État'], 'livre')
    expect(map.platform).toBeUndefined()
    expect(map.condition).toBeUndefined()
  })
})

describe('import de liste : cellules', () => {
  it('console et région', () => {
    expect(platformCell('PAL Super Nintendo')).toEqual({ platform: 'snes', region: 'pal' })
    expect(platformCell('JP Nintendo 64')).toEqual({ platform: 'n64', region: 'ntscj' })
    expect(platformCell('PS2').platform).toBe('ps2')
    expect(platformCell('')).toEqual({})
  })

  it('état', () => {
    expect(conditionCell('CIB')).toBe('cib')
    expect(conditionCell('Complet')).toBe('cib')
    expect(conditionCell('Loose')).toBe('loose')
    expect(conditionCell('boîte sans notice')).toBe('boite')
    expect(conditionCell('Neuf sous blister')).toBe('neuf')
    expect(conditionCell('???')).toBeUndefined()
  })

  it('région, où j’en suis', () => {
    expect(regionCell('Europe')).toBe('pal')
    expect(regionCell('NTSC-J')).toBe('ntscj')
    expect(regionCell('USA')).toBe('ntscu')
    expect(playCell('oui')).toBe('termine')
    expect(playCell('100 %')).toBe('cent')
    expect(playCell('en cours')).toBe('en_cours')
    expect(playCell('jamais')).toBe('jamais')
    // Une négation ne devient pas « terminé ».
    expect(playCell('pas fini')).toBeUndefined()
    expect(playCell('non terminé')).toBeUndefined()
    expect(playCell('unfinished')).toBeUndefined()
  })

  it('prix et dates', () => {
    expect(moneyCell('12,50 €')).toBe(12.5)
    expect(moneyCell('$1,234.50')).toBe(1234.5)
    expect(moneyCell('1.234,5')).toBe(1234.5)
    expect(moneyCell('')).toBeUndefined()
    // Séparateur de milliers seul.
    expect(moneyCell('$1,234')).toBe(1234)
    expect(moneyCell('1.234 €')).toBe(1234)
    expect(moneyCell('12,5')).toBe(12.5)
    expect(new Date(dateCell('05/12/2026')!).getMonth()).toBe(11)
    expect(new Date(dateCell('2026-12-05')!).getDate()).toBe(5)
    // Format américain reconnu quand le « mois » dépasse 12.
    expect(new Date(dateCell('12/25/2026')!).getDate()).toBe(25)
    expect(dateCell('n’importe quoi')).toBeUndefined()
  })
})

describe('import de liste : lignes → fiches', () => {
  const map = { title: 0, platform: 1, condition: 2, paid: 3, quantity: 4 }

  it('un jeu complet, avec prix et quantité', () => {
    const [r] = rowsToDrafts([['Zelda', 'PAL SNES', 'loose', '12,5', '2']], map, 'jeu')
    expect(r.quantity).toBe(2)
    expect(r.draft).toMatchObject({ media: 'jeu', title: 'Zelda', platform: 'snes', region: 'pal', condition: 'loose', noBox: true })
    expect(r.draft.purchase?.price).toBe(12.5)
    expect(r.draft.status).toBe('a_verifier')
  })

  it('les lignes sans titre sont ignorées ; console inconnue signalée ; quantité absurde ramenée à 1', () => {
    const rows = rowsToDrafts(
      [
        ['', 'SNES'],
        ['Jeu mystère', 'Console imaginaire', '', '', '5000'],
      ],
      map,
      'jeu',
    )
    expect(rows).toHaveLength(1)
    expect(rows[0].line).toBe(2)
    expect(rows[0].quantity).toBe(1)
    expect(rows[0].draft.platform).toBeUndefined()
    expect(rows[0].draft.confidenceReasons).toContain('Console à choisir')
  })

  it('un livre : auteur inconnu, pas de console', () => {
    const [r] = rowsToDrafts([['Dune']], { title: 0 }, 'livre')
    expect(r.draft).toMatchObject({ media: 'livre', title: 'Dune', artist: 'Auteur inconnu' })
    expect(r.draft.platform).toBeUndefined()
  })

  it('« déjà dans ma collection » : même titre (sans mention d’édition) et même console', () => {
    expect(sameKey({ media: 'jeu', title: 'Zelda', platform: 'snes' })).toBe(sameKey({ media: 'jeu', title: 'zelda', platform: 'snes' }))
    expect(sameKey({ media: 'jeu', title: 'Zelda', platform: 'snes' })).not.toBe(sameKey({ media: 'jeu', title: 'Zelda', platform: 'nes' }))
  })

  it('complétée en ligne : garde ce qui vient de ma liste', () => {
    const [mine] = rowsToDrafts([['Zelda', 'SNES', 'CIB', '20']], map, 'jeu')
    const found = {
      ...mine.draft,
      title: 'The Legend of Zelda: A Link to the Past',
      artist: 'Nintendo',
      year: 1992,
      coverUrls: ['x.jpg'],
      purchase: undefined,
    } as CdDraft
    const merged = mergeFound(mine.draft, found)
    expect(merged).toMatchObject({
      title: 'Zelda',
      artist: 'Nintendo',
      year: 1992,
      condition: 'cib',
      platform: 'snes',
      status: 'identifie',
    })
    expect(merged.coverUrls).toEqual(['x.jpg'])
    expect(merged.purchase?.price).toBe(20)
    expect(mergeFound(mine.draft, undefined)).toBe(mine.draft)

    // Pas de console dans ma liste : celle trouvée par la recherche est reprise, mais la fiche reste à vérifier.
    const [noConsole] = rowsToDrafts([['Zelda', '', '', '']], map, 'jeu')
    const guessed = mergeFound(noConsole.draft, { ...found, platform: 'switch' })
    expect(guessed.platform).toBe('switch')
    expect(guessed.status).toBe('a_verifier')
    expect(guessed.confidenceReasons).toContain('Console trouvée par la recherche : à vérifier')
  })
})
