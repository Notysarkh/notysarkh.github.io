import { expect, fill, item, test } from './app.ts'

// Suivre une série (02/01/2027) : épisodes cochés, « À continuer » dans Ce soir, et « Dans la même veine » sur une fiche.

test.beforeEach(async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: {} }))
  await page.route('https://api.tvmaze.com/**', (r) => {
    const episodes = [1, 2].flatMap((season) => [1, 2, 3].map((number) => ({ season, number, name: `TEST épisode ${season}-${number}` })))
    return r.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { name: 'TEST Série', _embedded: { seasons: [{ number: 1 }, { number: 2 }], episodes } },
    })
  })
})

test('une saison se coche épisode par épisode, et Ce soir propose la suite', async ({ page }) => {
  const show = { media: 'video', genres: ['Série TV'], series: 'TEST Série' }
  await fill(page, [
    item('b', 'TEST Série, saisons 1 et 2', { ...show, boxSet: true, seasons: [1, 2] }),
    item('f', 'TEST Film', { media: 'video' }),
  ])
  await page.goto('/#/cd/b/titre/saison-1')
  const seen = (n: number) => page.getByRole('button', { name: `Épisode ${n} : vu` })
  await seen(2).click()
  await page.getByRole('button', { name: 'Cocher aussi le précédent' }).click()
  await expect(seen(1)).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('radio', { name: 'En cours' })).toBeChecked()

  await page.goto('/#/ce-soir')
  const next = page.locator('.continue li')
  await expect(next).toContainText('Saison 1, épisode 3 · TEST épisode 1-3')
  // La série est en haut : elle n'est pas aussi dans les trois idées.
  await expect(page.locator('.pick')).toHaveCount(1)
  await next.getByRole('button', { name: 'Épisode vu : TEST Série' }).click()
  // Saison finie : la suivante du coffret.
  await expect(next).toContainText('Saison 2, épisode 1')
  await next.getByRole('link').click()
  await expect(page).toHaveURL(/titre\/saison-2$/)
  await page.goto('/#/cd/b/titre/saison-1')
  await expect(page.getByRole('radio', { name: 'Vu', exact: true })).toBeChecked()
  await seen(3).click()
  await expect(page.getByRole('radio', { name: 'En cours' })).toBeChecked()
})

test('en bas d’une fiche, ce qui lui ressemble, et le livre de la même saga', async ({ page }) => {
  const others = [1, 2, 3, 4, 5].map((i) => item(`z${i}`, `TEST Autre ${i}`, { media: 'video', genres: ['Comédie'], artist: `TEST ${i}` }))
  await fill(page, [
    item('a', 'TEST Brume', { media: 'video', series: 'TEST Brume', genres: ['Fantastique'] }),
    item('b', 'TEST Lande', { media: 'video', genres: ['Fantastique'], artist: 'TEST Autre' }),
    item('l', 'TEST Brume, le roman', { media: 'livre', series: 'TEST Brume' }),
    ...others,
  ])
  await page.goto('/#/cd/a')
  const alike = page.locator('.alike')
  await expect(alike.getByRole('link')).toHaveCount(2)
  await expect(alike).toContainText('même série')
  await alike.getByRole('link', { name: 'TEST Lande' }).click()
  await expect(page).toHaveURL(/#\/cd\/b$/)
})
