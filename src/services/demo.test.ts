import { describe, expect, it } from 'vitest'
import { answerConsent, demo, readWithDemo } from './demo'

// Accord avant la 1re lecture offerte : une demande sans réponse ne doit jamais bloquer la suivante.
describe('mode démo : accord', () => {
  it('un refus annule la lecture', async () => {
    demo.consent = false
    const read = readWithDemo('data:image/jpeg;base64,AAAA', 'livre')
    expect(demo.asking).toBe(true)
    answerConsent(false)
    await expect(read).rejects.toThrow('Lecture annulée.')
    expect(demo.asking).toBe(false)
    expect(demo.consent).toBe(false)
  })

  it('une demande restée sans réponse (fenêtre fermée par Retour) est annulée par la suivante', async () => {
    demo.consent = false
    const first = readWithDemo('data:image/jpeg;base64,AAAA', 'livre')
    const second = readWithDemo('data:image/jpeg;base64,AAAA', 'livre')
    await expect(first).rejects.toThrow('Lecture annulée.')
    expect(demo.asking).toBe(true)
    answerConsent(false)
    await expect(second).rejects.toThrow('Lecture annulée.')
  })
})
