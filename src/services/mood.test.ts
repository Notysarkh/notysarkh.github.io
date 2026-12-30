import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { effectScope, ref } from 'vue'
import type { MwaFace } from '../components/Mwa.vue'
import { noteAddition } from './additions'
import { importRun } from './importRun'
import { mood, react, REACTION_MS, useMood } from './mood'
import { screenKey } from './screenState'

// La seule Mwa de l'écran montre ce qui se passe, puis revient au calme.

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.runAllTimers()
  expect(mood.value).toBe('calm')
  vi.useRealTimers()
})
const settle = () => vi.advanceTimersByTime(200)

describe('humeur de Mwa', () => {
  it('l’écran passe devant la recherche en arrière-plan, qui revient quand on le quitte', () => {
    const app = effectScope()
    const screen = effectScope()
    app.run(() => useMood(() => 'search'))
    const face = ref<MwaFace>('asleep')
    screen.run(() => useMood(() => face.value))
    settle()
    expect(mood.value).toBe('asleep')
    face.value = 'puzzled'
    settle()
    expect(mood.value).toBe('puzzled')
    screen.stop()
    settle()
    expect(mood.value).toBe('search')
    app.stop()
  })

  it('une réaction passe devant l’état, puis le rend', () => {
    const screen = effectScope()
    screen.run(() => useMood(() => 'search'))
    settle()
    react('wide')
    expect(mood.value).toBe('wide')
    vi.advanceTimersByTime(REACTION_MS)
    expect(mood.value).toBe('search')
    screen.stop()
  })

  it('un état très court ne se voit pas (liste pas encore lue)', () => {
    const empty = ref(true)
    const screen = effectScope()
    screen.run(() => useMood(() => empty.value && 'asleep'))
    vi.advanceTimersByTime(50)
    empty.value = false
    settle()
    expect(mood.value).toBe('calm')
    screen.stop()
  })

  it('un ajout la rend contente, même sur l’écran d’après ; « rien trouvé » ne suit pas', async () => {
    noteAddition('x')
    expect(mood.value).toBe('happy')
    screenKey.value = '1:/cd/x'
    await Promise.resolve()
    expect(mood.value).toBe('happy')
    react('puzzled')
    screenKey.value = '2:/collection'
    await Promise.resolve()
    expect(mood.value).toBe('calm')
  })

  it('import d’une liste : pas une réaction par ligne', () => {
    importRun.value = { done: ref(0), total: ref(2), stop: ref(false) }
    noteAddition('y')
    expect(mood.value).toBe('calm')
    importRun.value = undefined
  })
})
