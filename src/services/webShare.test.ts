import { afterEach, describe, expect, it, vi } from 'vitest'
import { cancelPendingShare, pendingShare, sendPendingShare, webShare } from './webShare'

afterEach(() => {
  vi.unstubAllGlobals()
  pendingShare.value = null
})

const data = { title: 'test-webshare' }

describe('partage avec bouton de secours', () => {
  it('partage réussi du premier coup : pas de bandeau', async () => {
    vi.stubGlobal('navigator', { share: vi.fn().mockResolvedValue(undefined) })
    expect(await webShare(data)).toBe('partage')
    expect(pendingShare.value).toBeNull()
  })
  it('menu fermé : annulé, pas de bandeau', async () => {
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(new DOMException('x', 'AbortError')) })
    expect(await webShare(data)).toBe('annule')
    expect(pendingShare.value).toBeNull()
  })
  it('autre erreur : à l’appelant de télécharger', async () => {
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(new TypeError('x')) })
    expect(await webShare(data)).toBeUndefined()
  })
  it('refus faute de toucher récent : bandeau, puis envoi au toucher', async () => {
    const share = vi.fn().mockRejectedValueOnce(new DOMException('x', 'NotAllowedError')).mockResolvedValueOnce(undefined)
    vi.stubGlobal('navigator', { share })
    const result = webShare(data)
    await vi.waitFor(() => expect(pendingShare.value).not.toBeNull())
    sendPendingShare()
    expect(share).toHaveBeenCalledTimes(2)
    expect(await result).toBe('partage')
    expect(pendingShare.value).toBeNull()
  })
  it('bandeau fermé : annulé', async () => {
    vi.stubGlobal('navigator', { share: vi.fn().mockRejectedValue(new DOMException('x', 'NotAllowedError')) })
    const result = webShare(data)
    await vi.waitFor(() => expect(pendingShare.value).not.toBeNull())
    cancelPendingShare()
    expect(await result).toBe('annule')
    expect(pendingShare.value).toBeNull()
  })
})
