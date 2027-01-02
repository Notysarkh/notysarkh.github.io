import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { DEFAULT_THICKNESS } from '../lib/formats'
import { buildBackup, importBackup } from './backup'
import { saveSetting, settings, type Settings } from './settings'

// Audit des tests du 29/12/2026 : ce qu'une erreur dans la sauvegarde ferait perdre sans bruit. Données marquées TEST.

const T = 1_800_000_000_000
const item = (id: string, o: Partial<Cd> = {}): Cd => ({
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
  ...o,
})
const wish = (id: string, updatedAt: number, title = `Envie TEST ${id}`) => ({ id, media: 'livre' as const, title, addedAt: 1, updatedAt })
const point = (month: string, value: number, at: number) => ({ month, media: 'cd' as const, value, counted: 1, currency: 'EUR', at })
const sale = (id: string, soldAt = T) => ({ item: item(id), soldAt })
const fileOf = (o: Record<string, unknown>) =>
  new File([JSON.stringify({ format: 'trieur-cd', version: 1, noBarcodeChosen: true, cds: [], ...o })], 'TEST.json')

/** Réglages gardés dans la sauvegarde sous un autre nom. */
const RENAMED: Partial<Record<keyof Settings, string>> = { deletedItems: 'deleted' }
/** Réglages laissés exprès hors de la sauvegarde : clés, état de cet appareil, résultats qui se recherchent. */
const NOT_SAVED: (keyof Settings)[] = [
  // Clés et comptes : jamais dans un fichier.
  ...([
    'discogsToken',
    'tmdbKey',
    'rawgKey',
    'omdbKey',
    'steamKey',
    'steamId',
    'anthropicKey',
    'googleBooksKey',
    'visionSpend',
    'jellyfin',
  ] as const),
  // Façon de se servir de cet appareil.
  ...(['lastMedia', 'language', 'appearance', 'collectionView', 'burstMode', 'scanSound', 'scanVibration'] as const),
  ...(['whereWindow', 'scanPlatform', 'photoReader', 'photo2160', 'streamServices', 'loanRemindWeeks', 'shareName', 'shareId'] as const),
  // Dates et état propres à cet appareil.
  ...(['lastBackupAt', 'autoBackupOn', 'autoBackupUri', 'autoBackupName', 'autoBackupProvider', 'autoBackupAt'] as const),
  ...(['autoBackupError', 'autoBackupHash', 'localBackupAt', 'localBackupHash', 'backupCount', 'backupHeld'] as const),
  ...(['nativeWelcomeDone', 'welcomeDone', 'firstSteps', 'brocanteTried', 'launched', 'jellyfinSeen'] as const),
  ...(['backupWatchSince', 'backupSnoozedUntil', 'loanSnoozedUntil', 'householdSentAt', 'householdReceivedAt'] as const),
  ...(['platformsSetupDone', 'furnitureV2', 'platformsVersion'] as const),
  // Trouvé en ligne : se recherche de nouveau.
  ...(['gapsOnline', 'releases'] as const),
]

const before = JSON.parse(JSON.stringify(settings)) as Settings
const TOUCHED = ['wishlist', 'soldItems', 'deletedItems', 'valueHistory', 'seriesTotals', 'gapsIgnored', 'releasesIgnored'] as const

beforeEach(async () => {
  await db.cds.clear()
  for (const k of TOUCHED) await saveSetting(k, before[k])
})

describe('contenu de la sauvegarde', () => {
  it('chaque réglage est dans le fichier, ou laissé dehors exprès', async () => {
    const saved = JSON.parse(await (await buildBackup()).text()) as Record<string, unknown>
    const missing = (Object.keys(settings) as (keyof Settings)[]).filter((k) => !((RENAMED[k] ?? k) in saved) && !NOT_SAVED.includes(k))
    // Un nouveau réglage arrive ici : l'ajouter à buildBackup (et à importBackup), ou à NOT_SAVED.
    expect(missing).toEqual([])
  })
  it('envies, ventes, valeurs et titres écartés reviennent sur un appareil neuf', async () => {
    const mine = {
      wishlist: [wish('w1', 5)],
      soldItems: [sale('TEST-vendu')],
      valueHistory: [point('2026-12', 12, 5)],
      seriesTotals: { 'livre:test': 3 },
      gapsIgnored: ['TEST-g'],
      releasesIgnored: ['TEST-r'],
    }
    const keys = Object.keys(mine) as (keyof typeof mine)[]
    for (const k of keys) await saveSetting(k, mine[k])
    const file = await buildBackup()
    for (const k of keys) await saveSetting(k, before[k])
    await importBackup(file, false, true)
    for (const k of keys) expect(settings[k], k).toEqual(mine[k])
  })
})

describe('restaurer ou recevoir un fichier', () => {
  it.each([
    ['restauration', true],
    ['foyer', false],
  ])('une vieille fiche n’écrase jamais une fiche plus récente (%s)', async (_, restore) => {
    await db.cds.add(item('TEST-a', { updatedAt: 50, notes: 'récent' }))
    const r = await importBackup(fileOf({ cds: [item('TEST-a', { updatedAt: 10, notes: 'vieux' })] }), false, restore)
    expect(r).toMatchObject({ added: 0, updated: 0, unchanged: 1 })
    expect((await db.cds.get('TEST-a'))?.notes).toBe('récent')
  })

  it('une collection restaurée ferme « Premiers pas » ; un envoi du foyer, non', async () => {
    await saveSetting('firstSteps', 1)
    await importBackup(fileOf({ cds: [item('TEST-a')] }), false, false)
    expect(settings.firstSteps).toBe(1)
    await importBackup(fileOf({ cds: [item('TEST-b')] }), false, true)
    expect(settings.firstSteps).toBe(2)
    await saveSetting('firstSteps', before.firstSteps)
  })

  it('un objet absent du fichier reste dans la collection', async () => {
    await db.cds.add(item('TEST-ici'))
    await importBackup(fileOf({ cds: [item('TEST-autre')] }), false, true)
    expect((await db.cds.toCollection().primaryKeys()).sort()).toEqual(['TEST-autre', 'TEST-ici'])
  })

  it.each([
    ['d’une version plus récente de l’appli', fileOf({ version: 2, cds: [item('TEST-x')] })],
    ['d’une autre appli', fileOf({ format: 'autre', cds: [item('TEST-x')] })],
    ['coupé en route', new File(['{"format":"trieur-cd","version":1,"cds":[{"id":"TEST-x"'], 'TEST.json')],
  ])('un fichier %s est refusé, sans rien toucher', async (_, file) => {
    await db.cds.add(item('TEST-ici'))
    await expect(importBackup(file, true, true)).rejects.toThrow()
    expect(await db.cds.toCollection().primaryKeys()).toEqual(['TEST-ici'])
  })

  it('les listes des deux appareils sont réunies, la version la plus récente l’emporte', async () => {
    await saveSetting('wishlist', [wish('w1', 50, 'récent'), wish('w2', 5)])
    await saveSetting('soldItems', [sale('TEST-v1')])
    await saveSetting('valueHistory', [point('2026-11', 10, 5)])
    await saveSetting('gapsIgnored', ['TEST-g1'])
    await saveSetting('releasesIgnored', ['TEST-r1'])
    await importBackup(
      fileOf({
        wishlist: [wish('w1', 10, 'vieux'), wish('w3', 5)],
        soldItems: [sale('TEST-v2')],
        valueHistory: [point('2026-12', 12, 5)],
        gapsIgnored: ['TEST-g2'],
        releasesIgnored: ['TEST-r2'],
      }),
    )
    expect(settings.wishlist.map((w) => w.id)).toEqual(['w1', 'w2', 'w3'])
    expect(settings.wishlist[0].title).toBe('récent')
    expect(settings.soldItems.map((s) => s.item.id).sort()).toEqual(['TEST-v1', 'TEST-v2'])
    expect(settings.valueHistory.map((p) => p.month).sort()).toEqual(['2026-11', '2026-12'])
    expect(settings.gapsIgnored).toEqual(['TEST-g1', 'TEST-g2'])
    expect(settings.releasesIgnored).toEqual(['TEST-r1', 'TEST-r2'])
  })
})

describe('épaisseurs des boîtiers', () => {
  const mine = { ...DEFAULT_THICKNESS, double: 21, slim: 6 }
  beforeEach(() => saveSetting('thickness', { ...DEFAULT_THICKNESS }))

  it('réglées à la main, elles reviennent sur un appareil neuf', async () => {
    await saveSetting('thickness', mine)
    const file = await buildBackup()
    await saveSetting('thickness', { ...DEFAULT_THICKNESS })
    await importBackup(file, false, true)
    expect(settings.thickness).toEqual(mine)
  })

  it('celles de ce téléphone restent, sauf si je reprends les règles du fichier', async () => {
    await saveSetting('thickness', mine)
    const file = () => fileOf({ thickness: { ...DEFAULT_THICKNESS, slim: 8 } })
    await importBackup(file(), false, true)
    expect(settings.thickness).toEqual(mine)
    await importBackup(file(), true, true)
    expect(settings.thickness).toEqual({ ...DEFAULT_THICKNESS, slim: 8 })
  })

  it.each([false, true])('une ancienne sauvegarde sans épaisseurs se restaure et n’y touche pas (règles reprises : %s)', async (rules) => {
    await saveSetting('thickness', mine)
    expect((await importBackup(fileOf({ cds: [item('TEST-a')] }), rules, true)).added).toBe(1)
    expect(settings.thickness).toEqual(mine)
  })

  it('une valeur illisible est laissée de côté', async () => {
    await importBackup(fileOf({ thickness: { slim: 'x', double: 0, coffret: 40, inconnu: 3 } }), true, true)
    expect(settings.thickness).toEqual({ ...DEFAULT_THICKNESS, coffret: 40 })
  })
})
