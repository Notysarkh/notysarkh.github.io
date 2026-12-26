import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchGoogleSheet, googleSheetCsvUrl } from './googleSheet'

const D = 'https://docs.google.com/spreadsheets/d'
afterEach(() => vi.unstubAllGlobals())

describe('lien Google Sheets', () => {
  it('garde l’onglet du lien', () => {
    expect(googleSheetCsvUrl(` ${D}/ID_test-1/edit?usp=sharing `)).toBe(`${D}/ID_test-1/export?format=csv`)
    expect(googleSheetCsvUrl(`${D}/ID/edit?gid=42#gid=42`)).toBe(`${D}/ID/export?format=csv&gid=42`)
    expect(googleSheetCsvUrl('https://docs.google.com/spreadsheets/u/1/d/ID/edit')).toBe(`${D}/ID/export?format=csv`)
    expect(googleSheetCsvUrl(`Mes films ${D}/ID/edit`)).toBe(`${D}/ID/export?format=csv`)
    expect(googleSheetCsvUrl(`${D}/e/2PACX-x/pubhtml?gid=7&single=true`)).toBe(`${D}/e/2PACX-x/pub?output=csv&single=true&gid=7`)
  })
  it('laisse les cellules collées, même si l’une contient un lien', () => {
    expect(googleSheetCsvUrl(`Titre\tLien\nTEST\t${D}/ID/edit`)).toBeUndefined()
    expect(googleSheetCsvUrl('https://exemple.invalid/spreadsheets/d/ID')).toBeUndefined()
  })
  it('dit quoi faire quand la feuille est privée ou introuvable', async () => {
    const answer = (body: string, status = 200) => vi.stubGlobal('fetch', async () => new Response(body, { status }))
    answer('Titre\nTEST')
    expect(await fetchGoogleSheet('x')).toBe('Titre\nTEST')
    answer('<!DOCTYPE html><html>')
    await expect(fetchGoogleSheet('x')).rejects.toThrow('Partager')
    answer('', 404)
    await expect(fetchGoogleSheet('x')).rejects.toThrow('introuvable')
    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')))
    await expect(fetchGoogleSheet('x')).rejects.toThrow('Partager')
  })
})
