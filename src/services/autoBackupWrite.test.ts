import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// La sauvegarde automatique de l'appli Android, avec un faux téléphone : ce qui est écrit, et ce qui ne doit jamais l'être.

const phone = vi.hoisted(() => ({
  chosen: vi.fn(async (_: { uri: string; text: string }) => ({ bytes: 1 })),
  local: vi.fn(async (_: { data: string }) => ({ uri: '' })),
  listeners: new Map<string, () => void>(),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({ write: phone.chosen }),
}))
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: { writeFile: phone.local },
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: (name: string, run: () => void) => void phone.listeners.set(name, run) },
}))

import { db } from '../db/database'
import { runAutoBackup, startAutoBackup } from './autoBackup'
import { saveSetting, settings } from './settings'

const item = (id: string, o: Partial<Cd> = {}) => ({ id, title: `Titre TEST ${id}`, artist: 'TEST', updatedAt: 1, ...o }) as Cd
const idsIn = (text: string) => (JSON.parse(text) as { cds: Cd[] }).cds.map((c) => c.id)

// Comme au démarrage de l'appli : elle surveille les modifications. (Ses minuteries, 20 s et 10 min, ne partent pas ici.)
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'setInterval'] })
  await startAutoBackup()
  vi.useRealTimers()
})

beforeEach(async () => {
  vi.clearAllMocks()
  await db.cds.clear()
  await saveSetting('autoBackupOn', true)
  await saveSetting('autoBackupUri', 'content://TEST')
  await saveSetting('autoBackupError', '')
  await saveSetting('autoBackupHash', '')
  await saveSetting('autoBackupAt', 0)
  await saveSetting('localBackupHash', '')
  await saveSetting('localBackupAt', 0)
})

describe('sauvegarde auto : écriture', () => {
  it('une collection vide n’écrase jamais la bonne sauvegarde, même sur demande', async () => {
    await runAutoBackup('manual')
    expect(phone.chosen).not.toHaveBeenCalled()
    expect(phone.local).not.toHaveBeenCalled()
  })

  it('écrit la collection, photos comprises, dans le fichier choisi et dans la copie du téléphone', async () => {
    await db.cds.add(item('TEST-1', { coverPhoto: 'data:TEST' }))
    await runAutoBackup('manual')
    const { uri, text } = phone.chosen.mock.lastCall![0]
    expect(uri).toBe('content://TEST')
    expect(idsIn(text)).toEqual(['TEST-1'])
    expect(phone.local.mock.lastCall![0].data).toBe(text)
    expect(text).toContain('data:TEST')
    expect(settings.autoBackupAt).toBeGreaterThan(0)
  })

  it('écriture ratée : l’erreur est retenue, et le prochain passage réessaie sans attendre une heure', async () => {
    await db.cds.add(item('TEST-1'))
    phone.chosen.mockRejectedValueOnce({ code: 'permission' })
    await runAutoBackup('manual')
    expect(settings).toMatchObject({ autoBackupError: 'permission', autoBackupAt: 0, autoBackupHash: '' })
    await runAutoBackup('start')
    expect(phone.chosen).toHaveBeenCalledTimes(2)
    expect(settings.autoBackupError).toBe('')
  })

  it('part en quittant l’appli', async () => {
    await db.cds.add(item('TEST-1'))
    await db.cds.add(item('TEST-2'))
    phone.listeners.get('pause')!()
    await vi.waitFor(() => expect(settings.autoBackupAt).toBeGreaterThan(0))
    expect(idsIn(phone.chosen.mock.lastCall![0].text)).toEqual(['TEST-1', 'TEST-2'])
  })
})
