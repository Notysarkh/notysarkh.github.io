import { expect, fill, item, setSetting, test, titles } from './app.ts'

// Sagas et séries : la fiche dit où l'objet se place, la Collection les garde dans l'ordre, Mes manques donne les vrais titres.

const film = (id: string, title: string, volume: number | undefined, o: Record<string, unknown> = {}) =>
  item(`TEST-${id}`, title, { media: 'video', videoFormat: 'dvd', series: 'TEST Mages', volume, ...o })

const films = [
  film('f3', 'TEST Alpha', 3),
  film('f1', 'TEST Zoulou', 1),
  film('box', 'TEST Coffret', undefined, { boxSet: true, contents: ['TEST Film rouge', 'TEST Film bleu'], series: 'TEST Autre saga' }),
  item('TEST-n', 'TEST Nuit', { media: 'video', videoFormat: 'dvd' }),
]

test('la fiche montre la saga ; un appui la donne entière, dans l’ordre, même depuis un autre univers', async ({ page }) => {
  await fill(page, films)
  await page.goto('/#/cd/TEST-box')
  await expect(page.getByText('TEST Film rouge, TEST Film bleu')).toBeVisible()
  await page.goto('/#/cd/TEST-f3')
  await page.getByRole('link', { name: 'TEST Mages · n° 3' }).click()
  await expect(titles(page).first()).toHaveText('TEST Zoulou')
  await expect(titles(page).nth(1)).toHaveText('TEST Alpha')
  await expect(page.locator('.cd-list .artist').first()).toContainText('TEST Mages n° 1')
})

test('Mes manques : les vrais titres d’une saga, mis en envie sous le nom de la saga', async ({ page }) => {
  await fill(page, films)
  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await setSetting(page, 'gapsOnline', {
    at: Date.now(),
    totals: {},
    lists: [
      {
        key: 'video:test mages',
        media: 'video',
        name: 'TEST Mages',
        at: Date.now(),
        entries: ['Zoulou', 'Milieu', 'Alpha'].map((t, i) => ({ id: `${i}`, title: `TEST ${t}`, year: 2001 + i })),
      },
    ],
  })
  await page.goto('/#/a-completer')
  const card = page.locator('article.serie')
  await expect(card).toHaveCount(1)
  await expect(card).toContainText('2 sur 3')
  const star = page.getByRole('button', { name: 'Mes envies : TEST Milieu', exact: true })
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/#/envies')
  await expect(page.getByText('TEST Milieu')).toBeVisible()
})

test('Mes manques sans clé TMDB : les numéros restent, et les titres se débloquent avec la clé', async ({ page }) => {
  await fill(page, films)
  await page.goto('/#/a-completer')
  await expect(page.locator('article.serie')).toContainText('film 2')
  await page.getByRole('button', { name: 'Titres des films qui manquent' }).click()
  await expect(page.getByText('Il manque ta clé TMDB')).toBeVisible()
})
