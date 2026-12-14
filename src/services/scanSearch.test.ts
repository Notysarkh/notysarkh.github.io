import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { ScanItem } from '../db/types'
import { gameDraftFromRawg } from './games'
import { boardCandidate } from '../lib/boardGames'
import { finalDraft, isReady, useSearchResult } from './scanQueue'

// Code introuvable : recherche par titre directement dans la file du scanner.

describe('recherche par titre dans la file', () => {
  it('le jeu choisi garde le code-barres scanné et prend la console de la recherche', async () => {
    const item: ScanItem = {
      id: 's1',
      barcode: '5055060923825',
      media: 'jeu',
      scannedAt: 0,
      state: 'introuvable',
      candidates: [],
      chosenByUser: false,
      duplicateOfIds: [],
      include: true,
      attempts: 0,
    }
    await db.scans.add(item)
    // Résultat RAWG d'un jeu sorti sur plusieurs consoles : la console vient de la recherche.
    const draft = gameDraftFromRawg({ id: 3, title: 'Okami', year: 2006, genres: ['Action'], platforms: ['ps2', 'ps3'] })
    await useSearchResult('s1', { key: 'rawg:3', draft, enriched: true }, 'ps2')

    const after = (await db.scans.get('s1'))!
    expect(after.state).toBe('trouve')
    expect(isReady(after)).toBe(true)
    const d = finalDraft(after)!
    expect(d).toMatchObject({
      title: 'Okami',
      barcode: '5055060923825',
      platform: 'ps2',
      heightCm: 19,
      confidence: 85,
      status: 'identifie',
    })
    expect(d.confidenceReasons[0]).toMatch(/recherche par titre/)
  })

  it('jeu de société lu en photo : la photo de la boîte sert d’image seulement si aucune n’a été trouvée', async () => {
    const base: ScanItem = {
      id: 'b1',
      barcode: '3760146640000',
      media: 'societe',
      scannedAt: 0,
      state: 'introuvable',
      candidates: [],
      chosenByUser: false,
      duplicateOfIds: [],
      include: true,
      attempts: 0,
    }
    await db.scans.bulkAdd([base, { ...base, id: 'b2' }])
    const photo = 'data:image/jpeg;base64,BOITE'
    const typed = boardCandidate('Jeu inconnu', '', {})
    await useSearchResult('b1', typed, undefined, undefined, undefined, photo)
    expect(finalDraft((await db.scans.get('b1'))!)?.coverPhoto).toBe(photo)

    const withImage = { ...typed, key: 'wd:Q1', draft: { ...typed.draft, coverUrls: ['https://upload.wikimedia.org/box.jpg'] } }
    await useSearchResult('b2', withImage, undefined, undefined, undefined, photo)
    const d = finalDraft((await db.scans.get('b2'))!)!
    expect(d.coverPhoto).toBeUndefined()
    expect(d.coverUrls).toEqual(['https://upload.wikimedia.org/box.jpg'])
  })
})
