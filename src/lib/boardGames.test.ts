import { describe, expect, it } from 'vitest'
import type { Cd } from '../db/types'
import { buildPlan } from '../classification/engine'
import { defaultBoardRules } from '../classification/themes'
import { candidates, type TonightFilters } from '../services/tonight'
import { guessMapping, rowsToDrafts } from '../services/listImport'
import { titleFromProductName } from '../services/products'
import { boardDraft, boardInfoText, boardSearchLink, parseBoardInfo, playableWith, playersText } from './boardGames'
import { lang } from '../i18n'

// Jeux de société (13/12/2026) : lecture de la boîte, textes, classement, « Ce soir ? », import d'une liste.

let n = 0
const game = (title: string, extra: Partial<Cd> = {}): Cd => ({
  ...boardDraft(title, 'Éditeur'),
  id: `g${++n}`,
  createdAt: 0,
  updatedAt: 0,
  ...extra,
})

describe('jeux de société', () => {
  it('lit les informations de la boîte renvoyées par Claude', () => {
    expect(parseBoardInfo('joueurs=2-4 ; duree=45 ; age=10')).toEqual({ playersMin: 2, playersMax: 4, durationMin: 45, minAge: 10 })
    // Variantes : « 2 à 6 », fourchette de durée (la plus longue), « 8+ », extension.
    expect(parseBoardInfo('joueurs = 2 à 6; durée=30-60 min; age=8+; extension=Catan')).toEqual({
      playersMin: 2,
      playersMax: 6,
      durationMin: 60,
      minAge: 8,
      expansionOf: 'Catan',
    })
    expect(parseBoardInfo('joueurs=1 ; extension=non')).toEqual({ playersMin: 1, playersMax: 1 })
    expect(parseBoardInfo('')).toEqual({})
  })

  it('affiche joueurs, durée et âge en quelques mots', () => {
    expect(playersText({ playersMin: 2, playersMax: 4 })).toBe('2 à 4 joueurs')
    expect(playersText({ playersMin: 2, playersMax: 2 })).toBe('2 joueurs')
    expect(playersText({ playersMin: 1 })).toBe('1 joueur')
    expect(playersText({})).toBe('')
    expect(boardInfoText({ playersMin: 2, playersMax: 4, durationMin: 45, minAge: 10 })).toBe('2 à 4 joueurs · 45 min · dès 10 ans')
  })

  it('sait à combien on peut y jouer (inconnu = oui)', () => {
    expect(playableWith({ playersMin: 2, playersMax: 4 }, 3)).toBe(true)
    expect(playableWith({ playersMin: 2, playersMax: 4 }, 5)).toBe(false)
    expect(playableWith({ playersMin: 3 }, 2)).toBe(false)
    expect(playableWith({}, 7)).toBe(true)
  })

  it('crée une fiche avec une boîte carrée par défaut, et marque une extension', () => {
    const d = boardDraft('Catan : Marins', 'Kosmos', { expansionOf: 'Catan', playersMin: 3, playersMax: 4 })
    expect(d).toMatchObject({ media: 'societe', artist: 'Kosmos', isExpansion: true, series: 'Catan', widthCm: 30, thicknessMm: 70 })
    expect(boardDraft('Dixit').artist).toBe('Éditeur inconnu')
  })

  it('range par type de jeu, et chaque extension juste après son jeu de base', () => {
    const base = game('Catan', { genres: ['Famille'] })
    const ext = game('Marins', { isExpansion: true, series: 'Catan' })
    const other = game('Carcassonne', { genres: ['Famille'] })
    const party = game('Dixit', { genres: ['Ambiance'] })
    const coop = game('Pandemic', { genres: ['Coopératifs'] })
    const plan = buildPlan([ext, other, party, base, coop], defaultBoardRules())
    const order = [...plan.placement.entries()].sort((a, b) => a[1].shelfOrder - b[1].shelfOrder).map(([id]) => id)
    expect(order).toEqual([other.id, base.id, ext.id, party.id, coop.id])
    expect(plan.placement.get(ext.id)?.themeId).toBe('famille')
    expect(plan.placement.get(coop.id)?.themeId).toBe('cooperatif')
  })

  it('« Ce soir ? » : filtre par nombre de joueurs et par durée, sans proposer une extension seule', () => {
    const duo = game('Patchwork', { playersMin: 2, playersMax: 2, durationMin: 30 })
    const big = game('Twilight Imperium', { playersMin: 3, playersMax: 6, durationMin: 480 })
    const ext = game('Marins', { isExpansion: true, series: 'Catan', playersMin: 2, playersMax: 4 })
    const f: TonightFilters = { media: 'societe', genre: '', time: 'any', mood: 'any', minRating: 0, players: 2 }
    expect(candidates([duo, big, ext], f).items.map((c) => c.id)).toEqual([duo.id])
    expect(candidates([duo, big, ext], { ...f, players: 4, time: 'any' }).items.map((c) => c.id)).toEqual([big.id])
    expect(candidates([duo, big, ext], { ...f, players: 0, time: 'court' }).items.map((c) => c.id)).toEqual([duo.id])
  })

  it('importe un export de collection BoardGameGeek (joueurs, durée, âge)', () => {
    const headers = ['objectname', 'minplayers', 'maxplayers', 'playingtime', 'minage']
    const map = guessMapping(headers, 'societe')
    expect(map).toEqual({ title: 0, playersMin: 1, playersMax: 2, duration: 3, minAge: 4 })
    const [row] = rowsToDrafts([['Azul', '2', '4', '45', '8']], map, 'societe')
    expect(row.draft).toMatchObject({ media: 'societe', title: 'Azul', playersMin: 2, playersMax: 4, durationMin: 45, minAge: 8 })
    expect(row.draft.widthCm).toBe(30)
    // Les champs des jeux de société ne sont pas proposés ailleurs.
    expect(guessMapping(headers, 'cd').playersMin).toBeUndefined()
  })

  it('nettoie un nom de produit (code-barres) pour en garder le titre', () => {
    expect(titleFromProductName('Dixit - Jeu de société - Version française', 'societe')).toBe('Dixit')
  })
})

describe('boardSearchLink', () => {
  it('ouvre Wikiludo en français et BoardGameGeek en anglais', () => {
    lang.current = 'fr'
    expect(boardSearchLink(' Les Aventuriers du Rail ').url).toBe(
      'https://wikiludo.bibenligne.fr/opac/catalog/search?allfields%5B%5D=Les+Aventuriers+du+Rail',
    )
    lang.current = 'en'
    const en = boardSearchLink('Dixit')
    expect(en.url).toBe('https://boardgamegeek.com/geeksearch.php?action=search&objecttype=boardgame&q=Dixit')
    expect(en.label).toBe('Search on BoardGameGeek ↗')
    lang.current = 'fr'
  })
})
