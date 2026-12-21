import { describe, expect, it, vi } from 'vitest'
import { isTransient, Stopped, withRetry } from './retry'
import { HttpError } from './throttle'

// Nouveaux essais de « Chercher en ligne » (Mes manques) quand la connexion se perd.

const noSleep = async () => {}

describe('withRetry', () => {
  it('réessaie après une coupure, puis réussit', async () => {
    const task = vi.fn().mockRejectedValueOnce(new Error('Pas de réponse du service (connexion internet ?)')).mockResolvedValue('ok')
    expect(await withRetry(task, { sleep: noSleep, isOnline: () => true })).toBe('ok')
    expect(task).toHaveBeenCalledTimes(2)
  })

  it('abandonne après le dernier essai', async () => {
    const task = vi.fn().mockRejectedValue(new HttpError(503, 'surchargé'))
    await expect(withRetry(task, { delays: [1, 1], sleep: noSleep, isOnline: () => true })).rejects.toThrow('surchargé')
    expect(task).toHaveBeenCalledTimes(3)
  })

  it('ne réessaie pas une erreur définitive (404)', async () => {
    const task = vi.fn().mockRejectedValue(new HttpError(404, 'introuvable'))
    await expect(withRetry(task, { sleep: noSleep, isOnline: () => true })).rejects.toThrow('introuvable')
    expect(task).toHaveBeenCalledTimes(1)
  })

  it('hors connexion : attend le retour du réseau sans compter d’essai', async () => {
    let online = false
    const waitOnline = vi.fn(async () => ((online = true), true))
    const task = vi.fn().mockResolvedValue('ok')
    expect(await withRetry(task, { delays: [], sleep: noSleep, isOnline: () => online, waitOnline })).toBe('ok')
    expect(waitOnline).toHaveBeenCalledTimes(1)
  })

  it('arrêt demandé pendant l’attente du réseau', async () => {
    const task = vi.fn()
    await expect(withRetry(task, { isOnline: () => false, waitOnline: async () => false })).rejects.toBeInstanceOf(Stopped)
    expect(task).not.toHaveBeenCalled()
  })

  it('erreurs passagères reconnues', () => {
    expect(isTransient(new HttpError(429, 'x'))).toBe(true)
    expect(isTransient(new HttpError(502, 'x'))).toBe(true)
    expect(isTransient(new HttpError(400, 'x'))).toBe(false)
    expect(isTransient(new Error('Le service met trop de temps à répondre.'))).toBe(true)
  })
})
