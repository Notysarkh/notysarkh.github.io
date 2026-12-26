import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import { db } from '../db/database'
import type { Cd } from '../db/types'
import { saveItem } from './itemEdit'

// Enregistrer le formulaire n'écrit que ce qui y a été changé.

const item: Cd = {
  id: 'test-edit',
  media: 'societe',
  title: 'TEST Azul',
  artist: 'Éditeur TEST',
  artistSort: 'Éditeur TEST',
  genres: [],
  styles: [],
  format: 'autre',
  discCount: 1,
  thicknessMm: 60,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'manuel',
  notes: 'ancienne note',
  durationMin: 30,
  infoSearched: { at: 1, key: false },
  createdAt: 1,
  updatedAt: 1,
}
const copy = (cd: Cd): Cd => JSON.parse(JSON.stringify(cd))
const stored = async () => (await db.cds.get(item.id))!

describe('saveItem', () => {
  beforeEach(async () => {
    await db.cds.clear()
    await db.cds.add(copy(item))
  })

  it('garde ce qu’une recherche a trouvé pendant que la fiche était ouverte', async () => {
    await db.cds.update(item.id, { genres: ['Famille'], coverUrls: ['https://img/azul.jpg'], infoSearched: { at: 9, key: false } })
    await saveItem(copy(item), { ...copy(item), rating: 80 })
    expect(await stored()).toMatchObject({ rating: 80, genres: ['Famille'], coverUrls: ['https://img/azul.jpg'], infoSearched: { at: 9 } })
    expect((await stored()).updatedAt).toBeGreaterThan(1)
  })

  it('enregistre la durée d’un jeu de société', async () => {
    await saveItem(copy(item), { ...copy(item), durationMin: 45 })
    expect((await stored()).durationMin).toBe(45)
  })

  it('efface un champ vidé, et relance la recherche si le titre change', async () => {
    const after = { ...copy(item), title: 'TEST Azul Duel', notes: undefined }
    await saveItem(copy(item), after)
    expect((await stored()).title).toBe('TEST Azul Duel')
    expect((await stored()).notes).toBeUndefined()
    expect((await stored()).infoSearched).toBeUndefined()
  })
})
