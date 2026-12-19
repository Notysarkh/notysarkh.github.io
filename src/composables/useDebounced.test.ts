import { afterEach, describe, expect, it, vi } from 'vitest'
import { effectScope, nextTick, ref } from 'vue'
import { useDebounced } from './useDebounced'

describe('useDebounced', () => {
  afterEach(() => vi.useRealTimers())

  it('ne suit le texte qu’après une pause de frappe, et tout de suite quand il est vidé', async () => {
    vi.useFakeTimers()
    const scope = effectScope()
    const src = ref('')
    const out = scope.run(() => useDebounced(src, 150))!
    src.value = 's'
    await nextTick()
    src.value = 'so'
    await nextTick()
    vi.advanceTimersByTime(100)
    expect(out.value).toBe('')
    vi.advanceTimersByTime(60)
    expect(out.value).toBe('so')
    src.value = ''
    await nextTick()
    expect(out.value).toBe('')
    scope.stop()
  })
})
