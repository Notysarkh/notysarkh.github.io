import type { Page } from '@playwright/test'
import { expect, fill, item, test } from './app.ts'

// Mes manques cherchés tout seuls après un ajout : seulement l'artiste ajouté, et rien à l'ouverture.

/** Artistes demandés à MusicBrainz (réponse inventée : deux albums). */
async function answerAlbums(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.route(/musicbrainz\.org\/ws\/2\/release-group/, async (route) => {
    const name = /artist:"([^"]+)"/.exec(new URL(route.request().url()).searchParams.get('query') ?? '')?.[1] ?? ''
    asked.push(name)
    await route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: {
        'release-groups': ['TEST Un', 'TEST Trois'].map((title, i) => ({
          id: `rg-${i}`,
          title,
          'first-release-date': `200${i}-01-01`,
          'primary-type': 'Album',
          'artist-credit': [{ name, artist: { id: `id-${name}`, name } }],
        })),
      },
    })
  })
  return asked
}

test('un ajout à la main lance la recherche pour son artiste, une ouverture ne lance rien', async ({ page }) => {
  await page.clock.install()
  const asked = await answerAlbums(page)
  const done = { infoSearched: { at: 1, key: false }, year: 2000, genres: ['Rock'], coverPhoto: 'data:,', durationMin: 40 }
  await fill(page, [
    item('TEST-a', 'TEST Un', { artist: 'TEST Ajout', ...done }),
    item('TEST-b', 'TEST A', { artist: 'TEST Autre', ...done }),
    item('TEST-c', 'TEST B', { artist: 'TEST Autre', ...done }),
  ])
  await page.clock.runFor(120_000)
  expect(asked).toEqual([])

  await page.goto('/#/ajouter')
  await page.getByRole('button', { name: 'Saisir à la main' }).click()
  await page.getByLabel('Artiste', { exact: true }).fill('TEST Ajout')
  await page.getByLabel('Titre de l’album').fill('TEST Deux')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('button', { name: 'Enregistrer' })).toHaveCount(0)
  await page.clock.runFor(20_000)
  expect(asked).toEqual([])
  await page.clock.runFor(20_000)
  await expect.poll(() => asked).toEqual(['TEST Ajout'])

  await page.goto('/#/a-completer')
  await expect(page.locator('article.serie').filter({ hasText: 'TEST Ajout' })).toContainText('TEST Trois')
})
