import 'fake-indexeddb/auto'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Cd } from '../db/types'

// La sauvegarde automatique de l'appli Android, avec un faux téléphone : ce qui est écrit, et ce qui ne doit jamais l'être.

const phone = vi.hoisted(() => ({
  chosen: vi.fn(async (_: { uri: string; text: string }) => ({ bytes: 1 })),
  local: vi.fn(async (_: { data: string }) => ({ uri: '' })),
  /** La copie déjà sur le téléphone ('' : aucune). */
  copy: '',
  listeners: new Map<string, () => void>(),
}))
vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => 'android' },
  registerPlugin: () => ({ write: phone.chosen }),
}))
vi.mock('@capacitor/filesystem', () => ({
  Filesystem: {
    writeFile: phone.local,
    readFile: async () => {
      if (!phone.copy) throw new Error('absente')
      return { data: phone.copy }
    },
  },
  Directory: { Data: 'DATA' },
  Encoding: { UTF8: 'utf8' },
}))
vi.mock('@capacitor/app', () => ({
  App: { addListener: (name: string, run: () => void) => void phone.listeners.set(name, run) },
}))

import { db } from '../db/database'
import { replaceHeldBackup, restoreHeldBackup, runAutoBackup, startAutoBackup } from './autoBackup'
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
  await saveSetting('backupCount', 0)
  await saveSetting('backupHeld', 0)
  phone.copy = ''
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

describe('sauvegarde auto : collection qui a fondu', () => {
  const twenty = Array.from({ length: 20 }, (_, i) => item(`TEST-${i}`))
  /** 20 objets sauvegardés, puis tout effacé et un seul objet ajouté. */
  async function shrink() {
    await db.cds.bulkAdd(twenty)
    await runAutoBackup('manual')
    phone.copy = phone.local.mock.lastCall![0].data
    vi.clearAllMocks()
    await db.cds.clear()
    await db.cds.add(item('TEST-neuf'))
  }

  it('n’écrase rien sans accord, même sur demande, et la question reste après d’autres ajouts', async () => {
    await shrink()
    await runAutoBackup('pause')
    expect(settings.backupHeld).toBe(20)
    await db.cds.bulkAdd(twenty.slice(0, 15))
    await runAutoBackup('manual')
    expect(phone.chosen).not.toHaveBeenCalled()
    expect(phone.local).not.toHaveBeenCalled()
  })

  it('nouveau téléphone : la copie rendue par Google n’est pas écrasée par les premiers scans', async () => {
    phone.copy = JSON.stringify({ cds: twenty })
    await db.cds.add(item('TEST-neuf'))
    await runAutoBackup('pause')
    expect(phone.local).not.toHaveBeenCalled()
    expect(settings.backupHeld).toBe(20)
  })

  it('« Remplacer la sauvegarde » écrit la petite collection', async () => {
    await shrink()
    await runAutoBackup('pause')
    await replaceHeldBackup()
    expect(idsIn(phone.chosen.mock.lastCall![0].text)).toEqual(['TEST-neuf'])
    expect(settings.backupHeld).toBe(0)
  })

  it('« Remplacer » sur une collection vide : le premier ajout ne repose pas la question', async () => {
    await shrink()
    await runAutoBackup('pause')
    await db.cds.clear()
    await replaceHeldBackup()
    await db.cds.add(item('TEST-neuf'))
    await runAutoBackup('pause')
    expect(settings.backupHeld).toBe(0)
    expect(idsIn(phone.local.mock.lastCall![0].data)).toEqual(['TEST-neuf'])
  })

  it('« Reprendre » fait revenir les objets sans perdre le nouveau', async () => {
    await shrink()
    await runAutoBackup('pause')
    await restoreHeldBackup()
    expect(await db.cds.count()).toBe(21)
    expect(idsIn(phone.chosen.mock.lastCall![0].text)).toHaveLength(21)
    expect(settings.backupHeld).toBe(0)
  })

  it('un tri ordinaire se sauvegarde sans question', async () => {
    await db.cds.bulkAdd(twenty)
    await runAutoBackup('manual')
    await db.cds.bulkDelete(twenty.slice(0, 8).map((c) => c.id))
    await runAutoBackup('pause')
    expect(idsIn(phone.chosen.mock.lastCall![0].text)).toHaveLength(12)
  })
})
