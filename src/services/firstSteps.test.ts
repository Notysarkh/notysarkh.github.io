import { describe, expect, it } from 'vitest'
import { firstSteps } from './firstSteps'

const none = { furniture: [], brocanteTried: 0, lastBackupAt: 0, autoBackupAt: 0 }
const done = (n: number, s: Partial<Parameters<typeof firstSteps>[1]> = {}) => firstSteps(n, { ...none, ...s }).map((x) => x.done)

describe('premiers pas', () => {
  it('chaque étape se coche seule, dans n’importe quel ordre', () => {
    expect(done(0)).toEqual([false, false, false, false])
    expect(done(1)).toEqual([true, false, false, false])
    expect(done(0, { brocanteTried: 1 })).toEqual([false, false, true, false])
  })
  it('une sauvegarde à la main ou automatique protège la collection', () => {
    expect(done(0, { lastBackupAt: 5 })[3]).toBe(true)
    expect(done(0, { autoBackupAt: 5 })[3]).toBe(true)
  })
})
