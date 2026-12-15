import { describe, expect, it, vi } from 'vitest'

// Lecture de photos hors connexion : son module n'est téléchargé qu'à la première utilisation.
// S'il ne peut pas l'être, on affiche un message clair (et non l'erreur technique du navigateur).
vi.mock('@anthropic-ai/sdk', () => {
  throw new TypeError('Failed to fetch dynamically imported module: https://x/assets/sdk-1.js')
})

import { settings } from './settings'
import { readItemsFromPhoto } from './vision'

describe('lecture de photos hors connexion', () => {
  it('explique qu’il faut internet', async () => {
    settings.anthropicKey = 'sk-ant-test'
    await expect(readItemsFromPhoto('data:image/jpeg;base64,AAAA', 'jeu')).rejects.toThrow(
      'La lecture de photos a besoin d’internet : vérifie ta connexion, puis réessaie.',
    )
  })
})
