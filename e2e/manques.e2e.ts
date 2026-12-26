import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// Mes manques avec beaucoup de séries : les cartes arrivent par paquets, rien ne doit manquer ni bouger au Retour.

const SERIES = 60
const GAMES = 60

/** Part par la barre du bas, comme au doigt (une adresse changée à la main ne retient pas le défilement). */
const leave = (page: Page) => page.locator('a.tab[href="#/rangement"]').first().click()

test.beforeEach(async ({ page }) => {
  const books = Array.from({ length: SERIES }, (_, i) =>
    [1, 3].map((volume) =>
      item(`TEST-l${i}-${volume}`, `TEST tome ${volume}`, { media: 'livre', series: `TEST Série ${String(i).padStart(2, '0')}`, volume }),
    ),
  ).flat()
  const games = Array.from({ length: GAMES }, (_, i) => item(`TEST-j${i}`, `TEST Jeu ${i} : Un`, { media: 'jeu', platform: 'ps2' }))
  await fill(page, [...books, ...games])
  await setSetting(page, 'myPlatforms', ['ps2'])
  await setSetting(page, 'gapsOnline', {
    at: 1_700_000_000_000,
    totals: {},
    lists: Array.from({ length: GAMES }, (_, i) => ({
      key: `jeu:TEST${i}`,
      media: 'jeu',
      name: `TEST Licence ${String(i).padStart(2, '0')}`,
      entries: ['Un', 'Deux', 'Trois'].map((n) => ({ id: `${i}-${n}`, title: `TEST Jeu ${i}: ${n}`, platforms: ['ps2'] })),
    })),
  })
  await page.goto('/#/a-completer')
})

test('toutes les cartes arrivent, et le Retour rend la même place', async ({ page }) => {
  const cards = page.locator('article.serie')
  await expect(cards).toHaveCount(SERIES + GAMES)
  const last = cards.filter({ hasText: 'TEST Licence 59' })
  await last.scrollIntoViewIfNeeded()
  const y = await page.evaluate(() => window.scrollY)
  expect(y).toBeGreaterThan(1000)
  await leave(page)
  await expect(cards).toHaveCount(0)
  await page.goBack()
  await expect(cards).toHaveCount(SERIES + GAMES)
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(y)
  await expect(last).toBeInViewport()
})

test('le filtre par univers est gardé au Retour', async ({ page }) => {
  const cards = page.locator('article.serie')
  await expect(cards).toHaveCount(SERIES + GAMES)
  await page.getByRole('radio', { name: /Jeux/ }).click()
  await expect(cards).toHaveCount(GAMES)
  await leave(page)
  await expect(cards).toHaveCount(0)
  await page.goBack()
  await expect(cards).toHaveCount(GAMES)
})

test('☆ met dans les envies, ✕ écarte un titre ou une série', async ({ page }) => {
  const cards = page.locator('article.serie')
  await expect(cards).toHaveCount(SERIES + GAMES)
  const star = page.getByRole('button', { name: 'Mes envies : TEST Jeu 7: Deux', exact: true })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Écarter TEST Jeu 7: Trois', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Écarter TEST Jeu 7: Trois', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: 'Ne plus suivre TEST Série 05', exact: true }).click()
  await expect(cards).toHaveCount(SERIES + GAMES - 1)
  await page.goto('/#/envies')
  await expect(page.getByText('TEST Jeu 7: Deux')).toBeVisible()
})

test('nouveautés : l’étoile ajoute aux envies, un 2e appui la retire', async ({ page }) => {
  await setSetting(page, 'releases', {
    checked: { '*': Date.now() },
    found: [
      {
        id: 'wd:TEST1',
        series: 'jeu:TEST1',
        media: 'jeu',
        seriesName: 'TEST Licence 01',
        title: 'TEST Suite',
        date: '2099',
        source: 'wikidata',
      },
      {
        id: 'wd:TEST2',
        series: 'jeu:TEST2',
        media: 'jeu',
        seriesName: 'TEST Licence 02',
        title: 'TEST Autre',
        date: '2099',
        source: 'wikidata',
      },
    ],
  })
  await page.goto('/#/a-completer')
  const star = page.locator('.release').getByRole('button', { name: 'Mes envies : TEST Suite', exact: true })
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await page.goto('/#/envies')
  await expect(page.getByText('TEST Suite', { exact: true })).toHaveCount(0)
})
