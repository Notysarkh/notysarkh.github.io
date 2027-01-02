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

test('la fiche montre la saga ; un appui ouvre sa page, et Retour y revient', async ({ page }) => {
  await fill(page, films)
  await page.goto('/#/cd/TEST-box')
  await expect(page.locator('.titles li')).toHaveText([/1\. TEST Film rouge/, /2\. TEST Film bleu/])
  await page.getByRole('link', { name: 'TEST Autre saga' }).click()
  const rows = page.locator('.rows li')
  await expect(rows).toHaveText([/1\. TEST Film rouge.*Dans le coffret/, /2\. TEST Film bleu.*Dans le coffret/])
  await rows.nth(1).getByRole('link').click()
  await expect(page.getByRole('heading', { name: 'TEST Film bleu' })).toBeVisible()
  await page.getByRole('link', { name: 'Retour' }).click()
  await expect(rows).toHaveCount(2)
  await page.goto('/#/cd/TEST-f3')
  await page.getByRole('link', { name: 'TEST Mages · n° 3' }).click()
  await expect(rows).toHaveText([/1\. TEST Zoulou/, /Film 2.*Manque/, /3\. TEST Alpha/])
  await expect(page.getByText('2 sur 3')).toBeVisible()
  const seen = page.getByRole('button', { name: '« 1. TEST Zoulou » : vu' })
  await seen.click()
  await expect(seen).toHaveAttribute('aria-pressed', 'true')
  await rows.nth(0).getByRole('link').click()
  await expect(page.getByRole('radio', { name: 'Vu' })).toBeChecked()
})

test('coffret de saisons : le lien porte le nom de la série, pas « saisons 1 à 2 »', async ({ page }) => {
  await fill(page, [film('tv', 'TEST Halte, l’intégrale', undefined, { series: 'TEST Halte', seasons: [1, 2], genres: ['Série TV'] })])
  await page.goto('/#/cd/TEST-tv')
  await expect(page.locator('.titles li')).toHaveText([/Saison 1/, /Saison 2/])
  await expect(page.locator('.series-link')).toHaveText('TEST Halte')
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
  // La page de la saga : la même étoile, et le film qui manque s'ouvre.
  await card.getByRole('link', { name: 'TEST Mages' }).click()
  await expect(page.locator('.rows li')).toHaveCount(3)
  await expect(page.getByRole('button', { name: 'Mes envies : 2. TEST Milieu' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('link', { name: /TEST Milieu/ }).click()
  await expect(page.getByRole('button', { name: 'Retirer de mes envies' })).toBeVisible()
  // La flèche recule : la page de la saga, puis Mes manques, sans tourner en rond entre les deux.
  const back = page.getByRole('link', { name: 'Retour :' })
  await back.click()
  await expect(page.locator('.rows li')).toHaveCount(3)
  await back.click()
  await expect(card).toHaveCount(1)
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

const cors = { 'access-control-allow-origin': '*' }

test('coffret : chaque film a sa page, son « Vu », et Retour ramène au coffret', async ({ page }) => {
  await page.route('https://api.themoviedb.org/**', (r) => {
    const path = new URL(r.request().url()).pathname.replace('/3/', '')
    const part = (id: number, title: string, year: number) => ({ id, title, release_date: `${year}-01-01`, genre_ids: [] })
    const answers: Record<string, object> = {
      'genre/movie/list': { genres: [] },
      'genre/tv/list': { genres: [] },
      'search/collection': { results: [{ id: 9, name: 'TEST Autre saga - Saga' }] },
      'collection/9': { id: 9, name: 'TEST Autre saga', parts: [part(1, 'TEST Film rouge', 2001), part(2, 'TEST Film bleu', 2004)] },
    }
    const details = {
      runtime: 95,
      overview: 'TEST une tempête.',
      credits: { cast: [{ name: 'Ana TEST' }], crew: [{ job: 'Director', name: 'Léo TEST' }] },
    }
    return r.fulfill({ headers: cors, json: answers[path] ?? details })
  })
  await fill(page, films)
  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await page.goto('/#/cd/TEST-box')
  const rows = page.locator('.titles li')
  await expect(rows.nth(0)).toContainText('2001 · Léo TEST · 1 h 35')
  await page.getByRole('button', { name: '« TEST Film bleu » : vu' }).click()
  await expect(page.getByRole('button', { name: '« TEST Film bleu » : vu' })).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: '« TEST Film rouge » : vu' })).toHaveAttribute('aria-pressed', 'false')
  await rows.nth(0).getByRole('link').click()
  await expect(page.getByText('TEST une tempête.')).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Vu' })).not.toBeChecked()
  await page.getByRole('button', { name: 'TEST Film bleu' }).click()
  await expect(page.getByRole('heading', { name: 'TEST Film bleu' })).toBeVisible()
  await expect(page.getByRole('radio', { name: 'Vu' })).toBeChecked()
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'TEST Coffret' })).toBeVisible()
  // Le coffret reste un seul objet.
  await setSetting(page, 'lastMedia', 'video')
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveCount(4)
})
