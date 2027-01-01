import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Lecture des jeux sur photo : on simule la réponse de Claude (aucune vraie demande, aucun coût).
// Vérifie que le SDK et zod se chargent, le format de la demande, et la conversion de la réponse.

const parse = vi.fn()
const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    opts: unknown
    constructor(opts: unknown) {
      this.opts = opts
    }
    messages = { parse, create }
  },
}))

import { db } from '../db/database'
import { perf } from './perf'
import { settings } from './settings'
import {
  promptsForRelay,
  readGamesFromPhoto,
  readItemsFromPhoto,
  readListPage,
  visionErrorMessage,
  PAGE_FIELDS,
  VISION_MODEL,
  type PageRow,
} from './vision'
import { pageTable } from './pdfList'
import { guessMapping } from './listImport'

afterEach(() => {
  parse.mockReset()
  create.mockReset()
})

describe('lecture des jeux sur photo (Claude simulé)', () => {
  it('envoie la photo à Claude Haiku 5.5 et convertit les consoles', async () => {
    settings.anthropicKey = 'sk-ant-test'
    parse.mockResolvedValue({
      stop_reason: 'end_turn',
      parsed_output: {
        items: [
          { title: 'Ōkami', creator: '', format: 'ps2', volume: '', confidence: 'haute' },
          { title: 'Pokémon Cristal', creator: '', format: 'Game Boy Color', volume: '', confidence: 'moyenne' },
          { title: 'Tekken 3', creator: '', format: 'inconnue', volume: '', confidence: 'haute' },
          { title: ' ', creator: '', format: 'ps1', volume: '', confidence: 'basse' },
        ],
      },
    })
    const games = await readGamesFromPhoto('data:image/jpeg;base64,AAAA', 'ps1')
    expect(games).toEqual([
      { title: 'Ōkami', platform: 'ps2', confidence: 'haute' },
      { title: 'Pokémon Cristal', platform: 'gbc', confidence: 'moyenne' },
      // Console illisible : celle choisie à l'écran.
      { title: 'Tekken 3', platform: 'ps1', confidence: 'haute' },
    ])
    const req = parse.mock.calls[0][0]
    expect(req.model).toBe(VISION_MODEL)
    expect(VISION_MODEL).toBe('claude-haiku-5-5')
    expect(req.output_config.effort).toBe('low')
    expect(req.output_config.format).toBeTruthy()
    expect(req.messages[0].content[0]).toEqual({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAAA' } })
    expect(req.messages[0].content[1].text).toMatch(/PlayStation 1/)
  })

  it('refus ou réponse coupée : un message clair', async () => {
    parse.mockResolvedValue({ stop_reason: 'refusal', parsed_output: null })
    await expect(readGamesFromPhoto('data:image/jpeg;base64,AAAA')).rejects.toThrow(/refusé/)
    parse.mockResolvedValue({ stop_reason: 'max_tokens', parsed_output: null })
    await expect(readGamesFromPhoto('data:image/jpeg;base64,AAAA')).rejects.toThrow(/deux fois/)
  })
})

describe('page d’une liste scannée (Claude simulé)', () => {
  const row = {
    title: 'TEST Un',
    creator: '',
    support: 'PS2',
    year: '',
    barcode: '',
    condition: '',
    paid: '12 €',
    value: '',
    date: '',
    notes: '',
  }
  const answer = (rows: unknown[]) => ({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ rows }) }] })
  it('garde les lignes bien formées, qui deviennent des colonnes reconnues', async () => {
    settings.anthropicKey = 'sk-ant-test'
    create.mockResolvedValue(answer([row, { ...row, title: ' ' }, { title: 'sans le reste' }]))
    const rows = await readListPage('data:image/jpeg;base64,AAAA', 'jeu')
    expect(rows).toEqual([row])
    expect(create.mock.calls[0][0].model).toBe(VISION_MODEL)
    const table = pageTable(rows, 'jeu')
    expect(table).toEqual({ headers: ['Titre', 'Console', 'Prix payé'], rows: [['TEST Un', 'PS2', '12 €']] })
    expect(guessMapping(table.headers, 'jeu')).toEqual({ title: 0, platform: 1, paid: 2 })
  })
  it('chaque colonne retrouve son champ dans l’écran d’import', () => {
    const full = Object.fromEntries(PAGE_FIELDS.map((f) => [f, 'x'])) as PageRow
    const map = guessMapping(pageTable([full], 'cd').headers, 'cd')
    expect(map).toMatchObject({ title: 0, creator: 1, format: 2, year: 3, barcode: 4, paid: 6, value: 7, date: 8, notes: 9 })
  })
  it('page trop longue ou refusée : un message clair', async () => {
    create.mockResolvedValue({ stop_reason: 'max_tokens', content: [] })
    await expect(readListPage('data:image/jpeg;base64,AAAA', 'cd')).rejects.toThrow(/trop longue/)
    create.mockResolvedValue({ stop_reason: 'refusal', content: [] })
    await expect(readListPage('data:image/jpeg;base64,AAAA', 'cd')).rejects.toThrow(/refusé/)
  })
})

describe('compteur de dépense (Claude simulé)', () => {
  it('ajoute le coût de chaque photo lue, d’après les jetons comptés par Anthropic', async () => {
    settings.anthropicKey = 'sk-ant-test'
    settings.visionSpend = { usd: 0, photos: 0, since: 0 }
    parse.mockResolvedValue({
      stop_reason: 'end_turn',
      usage: { input_tokens: 2500, output_tokens: 600, output_tokens_details: { thinking_tokens: 90 } },
      parsed_output: { items: [] },
    })
    await readGamesFromPhoto('data:image/jpeg;base64,AAAA')
    expect(settings.visionSpend.photos).toBe(1)
    expect(settings.visionSpend.usd).toBeCloseTo(0.00055, 8)
    // Le Diagnostic garde le détail de cette lecture (pour savoir ce qui coûte : la photo, la réponse ou la réflexion).
    expect(perf.photoReads.at(-1)).toMatchObject({ how: 'clé', what: 'jeu', found: 0, input: 2500, output: 600, thinking: 90 })
    expect(perf.photoReads.at(-1)!.usd).toBeCloseTo(0.00055, 8)
    // Seule la clé créée par ce test est effacée.
    settings.visionSpend = { usd: 0, photos: 0, since: 0 }
    await new Promise((r) => setTimeout(r, 0))
    await db.settings.delete('visionSpend')
  })
})

describe('réponse coupée : trop d’objets sur la photo (Claude simulé)', () => {
  it('dit de photographier en deux fois, et compte la dépense', async () => {
    settings.anthropicKey = 'sk-ant-test'
    settings.visionSpend = { usd: 0, photos: 0, since: 0 }
    // Comme le vrai module : il lit le texte avec le format demandé, et toute erreur de lecture remonte.
    parse.mockImplementation(async (p: { output_config: { format: { parse(text: string): unknown } } }) => ({
      stop_reason: 'max_tokens',
      usage: { input_tokens: 2500, output_tokens: 8000 },
      parsed_output: p.output_config.format.parse('{"items":[{"title":"TEST cou'),
    }))
    await expect(readGamesFromPhoto('data:image/jpeg;base64,AAAA')).rejects.toThrow(/deux fois/)
    expect(settings.visionSpend.usd).toBeCloseTo(0.00425, 8)
    // Seule la clé créée par ce test est effacée.
    settings.visionSpend = { usd: 0, photos: 0, since: 0 }
    await new Promise((r) => setTimeout(r, 0))
    await db.settings.delete('visionSpend')
  })
})

describe('lecture sur photo dans les autres univers (Claude simulé)', () => {
  const answer = (items: object[]) => parse.mockResolvedValue({ stop_reason: 'end_turn', parsed_output: { items } })

  it('livres : titre, auteur et tome', async () => {
    answer([{ title: 'Astérix le Gaulois', creator: 'Goscinny', format: '', volume: '1', confidence: 'haute' }])
    expect(await readItemsFromPhoto('data:image/jpeg;base64,AAAA', 'livre')).toEqual([
      { title: 'Astérix le Gaulois', creator: 'Goscinny', volume: 1, confidence: 'haute' },
    ])
    expect(parse.mock.calls[0][0].system).toMatch(/livres, bandes dessinées/)
  })

  it('musique : artiste, album et support', async () => {
    answer([
      { title: 'Abbey Road', creator: 'The Beatles', format: 'vinyle', volume: '', confidence: 'haute' },
      { title: 'Nevermind', creator: 'Nirvana', format: 'inconnue', volume: '', confidence: 'moyenne' },
    ])
    expect(await readItemsFromPhoto('data:image/jpeg;base64,AAAA', 'cd')).toEqual([
      { title: 'Abbey Road', creator: 'The Beatles', support: 'vinyle', confidence: 'haute' },
      { title: 'Nevermind', creator: 'Nirvana', support: undefined, confidence: 'moyenne' },
    ])
  })

  it('films : titre et support (libellé ou identifiant)', async () => {
    answer([
      { title: 'Alien', creator: 'Ridley Scott', format: 'Blu-ray', volume: '', confidence: 'haute' },
      { title: 'Friends', creator: '', format: 'dvd', volume: '3', confidence: 'haute' },
    ])
    const films = await readItemsFromPhoto('data:image/jpeg;base64,AAAA', 'video')
    expect(films[0]).toMatchObject({ title: 'Alien', support: 'bluray' })
    expect(films[1]).toMatchObject({ title: 'Friends', support: 'dvd', volume: 3 })
    expect(parse.mock.calls[0][0].messages[0].content[1].text).toMatch(/films ou séries/)
  })
})

describe('erreurs d’Anthropic en clair', () => {
  it('clé refusée, crédit épuisé, trop de demandes, surcharge', () => {
    expect(visionErrorMessage(Object.assign(new Error('401 invalid x-api-key'), { status: 401 }))).toMatch(/refuse ta clé/)
    expect(visionErrorMessage(Object.assign(new Error('Your credit balance is too low'), { status: 400 }))).toMatch(
      /Crédit Anthropic épuisé/,
    )
    expect(visionErrorMessage(Object.assign(new Error('rate'), { status: 429 }))).toMatch(/attends une minute/)
    expect(visionErrorMessage(Object.assign(new Error('overloaded'), { status: 529 }))).toMatch(/surchargé/)
    expect(visionErrorMessage(new Error('Connection error.'))).toMatch(/connexion/)
  })
})

describe('relais du mode démo', () => {
  // Le relais (worker/) construit lui-même la demande à Claude avec une copie figée des consignes de l'appli.
  // Si ce test échoue après une modification des consignes : « npx vitest run -u » met la copie à jour.
  it('a la même copie des consignes que l’appli', async () => {
    await expect(`${JSON.stringify(promptsForRelay(), null, 2)}\n`).toMatchFileSnapshot('../../worker/src/prompts.json')
  })
})
