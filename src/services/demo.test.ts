import { describe, expect, it, vi } from 'vitest'
import { answerConsent, demo, demoStepLabel, readWithDemo } from './demo'
import { perf, photoReadRest } from './perf'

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

// Pendant une lecture offerte, l'écran montre l'étape en cours ; le Diagnostic reçoit le temps de chaque étape.
describe('mode démo : étapes et mesures', () => {
  it('passe par Vérification, Envoi puis Lecture, et note les durées', async () => {
    const steps: string[] = []
    const host = { appendChild: () => {} }
    vi.stubGlobal('window', {
      turnstile: {
        render: (_el: unknown, o: { callback: (token: string) => void }) => {
          steps.push(demoStepLabel())
          o.callback('jeton-test')
          return 'id'
        },
        remove: () => {},
      },
    })
    vi.stubGlobal('document', {
      getElementById: () => host,
      createElement: () => ({ remove: () => {} }),
      body: host,
      documentElement: { lang: 'fr' },
    })
    class FakeXhr {
      upload: { onload?: () => void } = {}
      status = 200
      responseText = JSON.stringify({ items: [], remaining: 5, timing: { upload: 300, check: 200, claude: 1900 } })
      onload?: () => void
      onerror?: () => void
      ontimeout?: () => void
      open() {}
      setRequestHeader() {}
      send() {
        steps.push(demoStepLabel())
        setTimeout(() => {
          this.upload.onload?.()
          steps.push(demoStepLabel())
          this.onload?.()
        })
      }
    }
    vi.stubGlobal('XMLHttpRequest', FakeXhr)
    demo.consent = true
    try {
      await readWithDemo('data:image/jpeg;base64,AAAA', 'livre')
    } finally {
      vi.unstubAllGlobals()
    }
    expect(steps).toEqual(['Vérification…', 'Envoi…', 'Lecture…'])
    expect(demoStepLabel()).toBe('')
    const last = perf.photoReads.at(-1)!
    expect(last).toMatchObject({ how: 'offerte', uploadMs: 300, checkMs: 200, claudeMs: 1900 })
    expect(last.sendMs).toEqual(expect.any(Number))
    expect(photoReadRest(last)).toEqual(expect.any(Number))
  })

  it('calcule le reste non expliqué (réseau), sinon ne devine pas', () => {
    const base = { how: 'offerte' as const, kb: 400, totalMs: 52000, tokenMs: 25400, checkMs: 200, claudeMs: 1900, at: '' }
    expect(photoReadRest({ ...base, sendMs: 20000, uploadMs: 19000 })).toBe(4500)
    expect(photoReadRest({ ...base, uploadMs: 19000 })).toBe(5500)
    expect(photoReadRest(base)).toBeUndefined()
  })
})

// Le jeton anti-robot est préparé avant la photo, puis renouvelé tant que l'appli est à l'écran (6 fois au plus).
describe('mode démo : jeton préparé à l’avance', () => {
  it('se renouvelle toutes les 4 min 30 à l’écran, puis s’arrête', async () => {
    // Relais « configuré » (adresse factice, jamais appelée) : module rechargé avec ces valeurs.
    vi.stubEnv('VITE_DEMO_RELAY_URL', 'http://localhost:0')
    vi.stubEnv('VITE_TURNSTILE_SITE_KEY', 'local-test-placeholder')
    vi.resetModules()
    const { demo, prefetchDemoToken } = await import('./demo')
    vi.useFakeTimers()
    let renders = 0
    vi.stubGlobal('window', {
      turnstile: {
        render: (_el: unknown, o: { callback: (token: string) => void }) => {
          renders++
          o.callback(`jeton-${renders}`)
          return 'id'
        },
        remove: () => {},
      },
    })
    const host = { appendChild: () => {} }
    vi.stubGlobal('document', {
      getElementById: () => host,
      createElement: () => ({ remove: () => {} }),
      body: host,
      documentElement: { lang: 'fr' },
      visibilityState: 'visible',
    })
    demo.consent = true
    demo.left = 7
    demo.pausedUntil = 0
    try {
      prefetchDemoToken()
      await vi.advanceTimersByTimeAsync(1000)
      expect(renders).toBe(1)
      prefetchDemoToken() // déjà prêt : rien de plus
      await vi.advanceTimersByTimeAsync(1000)
      expect(renders).toBe(1)
      await vi.advanceTimersByTimeAsync(270_000 * 10)
      expect(renders).toBe(7)
    } finally {
      vi.useRealTimers()
      vi.unstubAllGlobals()
      vi.unstubAllEnvs()
    }
  })
})
