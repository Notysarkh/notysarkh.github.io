import { afterEach, describe, expect, it, vi } from 'vitest'
import { groupLines } from './phoneOcr'

const line = (text: string, left: number, top: number, width = 400, height = 40) => ({
  text,
  boundingBox: { left, top, right: left + width, bottom: top + height },
})
const texts = (lines: ReturnType<typeof line>[]) => groupLines(lines).map((b) => b.map((l) => l.text))

// Vision (iPhone) rend des lignes isolées : on refait les blocs que ML Kit (Android) donne tout faits.
describe('lignes lues par l’iPhone', () => {
  it('réunit un titre écrit sur deux lignes, dans l’ordre de lecture', () => {
    expect(texts([line('Phare', 20, 146), line('Le Dernier', 0, 100)])).toEqual([['Le Dernier', 'Phare']])
  })

  it('sépare les tranches d’une pile', () => {
    expect(texts([line('Sky Gardens', 0, 100), line('Iron Tides', 0, 270)])).toEqual([['Sky Gardens'], ['Iron Tides']])
  })

  it('sépare deux colonnes, et un auteur écrit en petit sous un gros titre', () => {
    expect(texts([line('Gauche', 0, 100), line('Droite', 900, 142)])).toHaveLength(2)
    expect(texts([line('Le Dernier Phare', 0, 100, 400, 80), line('Elsa Varin', 0, 190, 200, 30)])).toHaveLength(2)
  })
})

describe('accord avant d’envoyer une photo, avec sa propre clé', () => {
  afterEach(() => {
    vi.doUnmock('../lib/device')
    vi.resetModules()
  })
  const load = async (ios: boolean) => {
    vi.resetModules()
    vi.doMock('../lib/device', () => ({ isIosApp: () => ios }))
    return import('./demo')
  }

  it('iPhone : demandé une fois, puis de nouveau après l’avoir retiré', async () => {
    const { demo, ensureKeyConsent, answerConsent, withdrawConsent } = await load(true)
    demo.keyConsent = false
    const first = ensureKeyConsent()
    expect(demo.asking).toBe(true)
    answerConsent(true)
    expect(await first).toBe(true)
    expect(await ensureKeyConsent()).toBe(true)
    withdrawConsent()
    const again = ensureKeyConsent()
    expect(demo.asking).toBe(true)
    answerConsent(false)
    expect(await again).toBe(false)
  })

  it('ailleurs : saisir sa clé vaut accord', async () => {
    const { ensureKeyConsent } = await load(false)
    expect(await ensureKeyConsent()).toBe(true)
  })
})
