import { describe, expect, it } from 'vitest'
import { bestCover, mayHaveCover, toKeep } from './coverCache'

const none = () => false

describe('Quelle pochette montrer', () => {
  it('la première, sauf si on sait qu’elle n’existe pas', () => {
    expect(bestCover(['a', 'b'], new Set())).toBe('a')
    expect(bestCover(['a', 'b'], new Set(['a']))).toBe('b')
  })
  it('toutes absentes : la première quand même (elle a pu revenir)', () => {
    expect(bestCover(['a', 'b'], new Set(['a', 'b']))).toBe('a')
    expect(bestCover([], new Set())).toBeUndefined()
  })
})

describe('Fiche avec une pochette', () => {
  it('non si toutes ses images sont absentes, ou sans adresse', () => {
    expect(mayHaveCover(['a', 'b'], new Set(['a']))).toBe(true)
    expect(mayHaveCover(['a', 'b'], new Set(['a', 'b']))).toBe(false)
    expect(mayHaveCover([], new Set())).toBe(false)
  })
})

describe('Quelles pochettes garder', () => {
  it('rien si la première est gardée', () => {
    expect(toKeep(['a', 'b'], new Set(['a']), none)).toEqual([])
  })
  it('une nouvelle pochette mise en tête est gardée, même si l’ancienne l’est déjà', () => {
    expect(toKeep(['neuve', 'ancienne'], new Set(['ancienne']), none)).toEqual(['neuve'])
  })
  it('une image absente n’est pas redemandée tant que la suivante est gardée', () => {
    expect(toKeep(['absente', 'b'], new Set(['b']), (u) => u === 'absente')).toEqual([])
  })
  it('deux essais au plus par passage', () => {
    expect(toKeep(['a', 'b', 'c'], new Set(), none)).toEqual(['a', 'b'])
  })
})
