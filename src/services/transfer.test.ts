import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { saveSetting, settings } from './settings'
import {
  buildTransferFile,
  filledKeys,
  importTransfer,
  keyLabel,
  needsNativeWelcome,
  summarizeTransfer,
  transferFileName,
} from './transfer'
import { pendingTransfer, routeIncomingText } from './native'
import { takeSharedFile } from './sharedCollection'

// Passage à l'appli Android native (2.0) : transfert de la collection depuis Chrome. Données marquées TEST.

const item = (id: string, extra: Partial<Cd> = {}): Cd =>
  ({
    id,
    artist: 'Artiste TEST',
    artistSort: 'TEST',
    title: `Titre TEST ${id}`,
    genres: [],
    styles: [],
    format: 'standard',
    discCount: 1,
    thicknessMm: 10,
    coverUrls: [],
    isCompilation: false,
    status: 'identifie',
    confidence: 100,
    confidenceReasons: [],
    source: 'manuel',
    createdAt: 1,
    updatedAt: 1,
    ...extra,
  }) as Cd

const fileOf = (cds: Cd[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ format: 'trieur-cd', version: 1, exportedAt: '2026-12-20T17:04:00Z', cds, ...extra })

// Valeurs factices (jamais de vraie clé dans les tests).
const FAKE = 'local-test-placeholder'
const before = { anthropicKey: settings.anthropicKey, tmdbKey: settings.tmdbKey, done: settings.nativeWelcomeDone }

afterEach(async () => {
  await db.cds.where('id').startsWith('test-').delete()
  await saveSetting('anthropicKey', before.anthropicKey)
  await saveSetting('tmdbKey', before.tmdbKey)
  await saveSetting('nativeWelcomeDone', before.done)
  await saveSetting('deletedItems', [])
  pendingTransfer.value = null
})

describe('Transfert vers l’appli native', () => {
  it('nomme le fichier en .txt (seul type accepté par « Partager » dans Chrome)', () => {
    expect(transferFileName(Date.UTC(2026, 11, 20))).toBe('transfert-mediamwa-2026-12-20.txt')
  })

  it('dit quelles clés retaper, sans jamais mettre leur valeur dans le fichier', async () => {
    await saveSetting('anthropicKey', FAKE)
    await saveSetting('tmdbKey', '  ')
    expect(filledKeys()).toContain('anthropicKey')
    expect(filledKeys()).not.toContain('tmdbKey')
    const file = await buildTransferFile()
    expect(file.type).toBe('text/plain')
    const text = await file.text()
    expect(text).not.toContain(FAKE)
    expect(summarizeTransfer(text).keys).toContain('anthropicKey')
    expect(keyLabel('anthropicKey')).toBe('Clé Claude (Anthropic)')
  })

  it('résume le fichier par univers avant l’import', () => {
    const s = summarizeTransfer(
      fileOf([item('test-1'), item('test-2', { media: 'livre' }), item('test-3', { media: 'livre' })], {
        wishlist: [{ id: 'w' }],
        layoutAppliedAt: 5,
        keysToRetype: ['tmdbKey', 'pas-une-cle'],
      }),
    )
    expect(s.total).toBe(3)
    expect(s.perMedia).toEqual([
      { media: 'livre', count: 2 },
      { media: 'cd', count: 1 },
    ])
    expect(s.wishes).toBe(1)
    expect(s.arranged).toBe(true)
    expect(s.keys).toEqual(['tmdbKey'])
    expect(summarizeTransfer(fileOf([])).arranged).toBe(false)
  })

  it('refuse un fichier qui n’est pas une collection complète', () => {
    expect(() => summarizeTransfer('{"app":"mediamwa-collection","items":[]}')).toThrow()
    expect(() => summarizeTransfer('pas du json')).toThrow()
  })

  it('importe après validation, et ne montre plus l’accueil ensuite', async () => {
    await saveSetting('nativeWelcomeDone', false)
    const report = await importTransfer(fileOf([item('test-a'), item('test-b')]))
    expect(report.added).toBe(2)
    expect(await db.cds.get('test-a')).toBeTruthy()
    expect(settings.nativeWelcomeDone).toBe(true)
    expect(await needsNativeWelcome(5)).toBe(false)
  })

  it('s’ouvre seul au premier lancement si le téléphone a une sauvegarde, jamais pour un nouvel utilisateur', async () => {
    await saveSetting('nativeWelcomeDone', false)
    const others = await db.cds.count()
    expect(await needsNativeWelcome(0)).toBe(false)
    expect(settings.nativeWelcomeDone).toBe(false)
    expect(await needsNativeWelcome(5)).toBe(others === 0)
    await db.cds.add(item('test-deja'))
    await saveSetting('nativeWelcomeDone', false)
    expect(await needsNativeWelcome(5)).toBe(false)
    // Collection déjà là (appli réinstallée, sauvegarde importée…) : on ne le propose plus.
    expect(settings.nativeWelcomeDone).toBe(true)
  })

  it('dirige un fichier reçu : transfert si l’appli est vide, sinon page « Collection partagée »', async () => {
    const push = vi.fn(async () => undefined)
    const text = fileOf([item('test-r')])
    const empty = (await db.cds.count()) === 0
    if (empty) {
      await routeIncomingText(text, { push })
      expect(push).toHaveBeenLastCalledWith('/bienvenue-appli')
      expect(pendingTransfer.value).toBe(text)
      pendingTransfer.value = null
    }
    await db.cds.add(item('test-la'))
    await routeIncomingText(text, { push })
    expect(push).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/partage' }))
    expect(await takeSharedFile()).toBe(text)
    expect(await takeSharedFile()).toBe(null)
    // Collection d'un proche (pas une sauvegarde) : toujours la page « Collection partagée ».
    await routeIncomingText('{"app":"mediamwa-collection","items":[]}', { push })
    expect(push).toHaveBeenLastCalledWith(expect.objectContaining({ path: '/partage' }))
  })
})
