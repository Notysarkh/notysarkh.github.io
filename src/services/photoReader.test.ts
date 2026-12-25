import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Qui lit les photos : le téléphone (ML Kit, appli Android) ou Claude. Aucune vraie demande : Claude est simulé.

const parse = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { parse }
  },
}))

import { settings } from './settings'
import { sameItem } from './photoItems'
import {
  averageClaudeCostUsd,
  currentReader,
  isDoubtful,
  mergeReread,
  phoneReaderAvailable,
  readPhoto,
  readerReady,
  registerPhoneReader,
} from './photoReader'
import type { SeenItem } from './vision'

const PHOTO = 'data:image/jpeg;base64,AAAA'

afterEach(() => {
  registerPhoneReader(undefined)
  settings.photoReader = ''
  settings.anthropicKey = ''
  settings.visionSpend = { usd: 0, photos: 0, since: 0 }
  parse.mockReset()
})

describe('choix du lecteur de photos', () => {
  it('sur le web (pas de ML Kit) : Claude par défaut, le téléphone n’est pas prêt mais reste choisissable', () => {
    expect(phoneReaderAvailable()).toBe(false)
    expect(currentReader()).toBe('claude')
    settings.photoReader = 'telephone'
    expect(currentReader()).toBe('telephone')
    expect(readerReady()).toBe(false)
  })

  it('dans l’appli Android (ML Kit enregistré) : Claude par défaut aussi, le téléphone si on le choisit', () => {
    registerPhoneReader(async () => [])
    expect(currentReader()).toBe('claude')
    expect(readerReady()).toBe(false) // pas de clé
    settings.photoReader = 'telephone'
    expect(currentReader()).toBe('telephone')
    expect(readerReady()).toBe(true)
    settings.photoReader = 'claude'
    settings.anthropicKey = 'local-test-placeholder'
    expect(readerReady()).toBe(true)
  })

  it('lit avec le lecteur demandé, et explique quand il ne peut pas', async () => {
    await expect(readPhoto(PHOTO, 'jeu', undefined, 'telephone')).rejects.toThrow('n’existe que dans l’appli')
    await expect(readPhoto(PHOTO, 'jeu', undefined, 'claude')).rejects.toThrow('Clé Anthropic')
    const phone = vi.fn(async () => [{ title: 'Okami', confidence: 'haute' as const }])
    registerPhoneReader(phone)
    settings.photoReader = 'telephone'
    expect(await readPhoto(PHOTO, 'jeu', 'ps2')).toEqual([{ title: 'Okami', confidence: 'haute' }])
    expect(phone).toHaveBeenCalledWith(PHOTO, 'jeu', 'ps2')
    expect(parse).not.toHaveBeenCalled()
  })

  it('Claude choisi : la photo part chez Claude, pas chez ML Kit', async () => {
    const phone = vi.fn(async () => [])
    registerPhoneReader(phone)
    settings.photoReader = 'claude'
    settings.anthropicKey = 'local-test-placeholder'
    parse.mockResolvedValue({
      stop_reason: 'end_turn',
      parsed_output: { items: [{ title: 'Astérix le Gaulois', creator: 'Goscinny', format: '', volume: '1', confidence: 'haute' }] },
    })
    const items = await readPhoto(PHOTO, 'livre')
    expect(items[0].title).toBe('Astérix le Gaulois')
    expect(phone).not.toHaveBeenCalled()
  })
})

describe('relire avec Claude', () => {
  const seen = (title: string, confidence: SeenItem['confidence']): SeenItem => ({ title, confidence })

  it('garde les lectures sûres du téléphone, remplace les douteuses, sans doublon', () => {
    const phone = [seen('Final Fantasy X', 'haute'), seen('ZeldaM', 'basse'), seen('Kingdom Hearts', 'moyenne')]
    const claude = [seen('Final Fantasy X', 'haute'), seen('Zelda', 'haute'), seen('Kingdom Hearts II', 'haute')]
    const { kept, added } = mergeReread(phone, claude, (a, b) => sameItem(a, b))
    expect(kept.map((s) => s.title)).toEqual(['Final Fantasy X'])
    expect(added.map((s) => s.title)).toEqual(['Zelda', 'Kingdom Hearts II'])
    expect(phone.filter(isDoubtful)).toHaveLength(2)
  })
})

describe('coût affiché', () => {
  it('moyenne réelle des photos lues sur cet appareil, rien tant qu’aucune n’est lue', () => {
    expect(averageClaudeCostUsd()).toBeUndefined()
    settings.visionSpend = { usd: 0.014, photos: 28, since: 1 }
    expect(averageClaudeCostUsd()).toBeCloseTo(0.0005)
  })
})
