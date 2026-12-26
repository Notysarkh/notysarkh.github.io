import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { isOldOffice, readXls } from './xls'

// Classeur Excel 97 fabriqué avec LibreOffice (données inventées) : 1re ligne vide, 40 lignes de textes assez longs pour
// que la liste des textes déborde sur plusieurs enregistrements, dates, formules, et une 2e feuille à ignorer.
const fixture = () => new Uint8Array(readFileSync('src/lib/__fixtures__/liste.xls')).buffer

describe('readXls', () => {
  it('lit la première feuille : textes accentués, codes-barres, prix, dates, formules', () => {
    const t = readXls(fixture())
    expect(t.headers).toEqual(['Titre', 'Artiste', 'Code-barres', 'Prix payé', 'Date achat', 'Vu', 'Double', 'Écho'])
    expect(t.rows).toHaveLength(40)
    t.rows.forEach((r, i) => {
      expect(r[0]).toBe(`TEST Été ${i} ` + (i % 3 ? 'é' : '日本').repeat(150 + i))
      expect(r[2]).toBe(String(3760123456789 + i))
      expect(Number(r[3])).toBeCloseTo(12.5 + i / 100)
      expect(r[4]).toBe(`2026-12-${String((i % 28) + 1).padStart(2, '0')}`)
      expect(r[5]).toBe(i % 2 ? 'FALSE' : 'TRUE')
      expect(Number(r[6])).toBeCloseTo(25 + i / 50)
      expect(r[7]).toBe('Artiste TEST!')
    })
  })
  it('fichier coupé ou abîmé : erreur, sans rester bloqué', () => {
    expect(isOldOffice(fixture())).toBe(true)
    expect(isOldOffice(new ArrayBuffer(3))).toBe(false)
    expect(() => readXls(fixture().slice(0, 600))).toThrow()
  })
})
