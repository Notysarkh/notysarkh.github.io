import { expect, fill, item, setSetting, test } from './app.ts'

// « Écouter / Regarder / Lire » : le bouton de la pochette et le volet de mes services.

const cors = { 'access-control-allow-origin': '*' }

test('album : on choisit ses services, puis la page exacte passe devant la recherche', async ({ page }) => {
  await page.route('https://musicbrainz.org/**', (r) =>
    r.fulfill({
      headers: cors,
      json: { releases: [{ barcode: '1', relations: [{ url: { resource: 'https://www.qobuz.com/gb-en/album/test/0123' } }] }] },
    }),
  )
  await fill(page, [item('a', 'TEST Un', { mbReleaseGroupId: 'TEST' })])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Écouter en ligne' }).click()
  // Premier usage : le volet demande mes services.
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('button', { name: 'Qobuz' }).click()
  await sheet.getByRole('button', { name: 'Deezer' }).click()
  await sheet.getByRole('button', { name: 'Spotify' }).click()
  await sheet.getByRole('button', { name: 'Spotify' }).click()
  await sheet.getByRole('button', { name: 'Voir les liens' }).click()
  await expect(sheet.getByRole('link')).toHaveText([/Qobuz/, /Deezer/])
  await expect(sheet.getByRole('link', { name: /Qobuz/ })).toHaveAttribute('href', 'https://open.qobuz.com/album/0123')
  await expect(sheet.getByRole('link', { name: /Deezer/ })).toHaveAttribute(
    'href',
    'https://www.deezer.com/search/TEST%20Un%20Artiste%20TEST/album',
  )
  // Mes services sont retenus.
  await page.reload()
  await page.getByRole('button', { name: 'Écouter en ligne' }).click()
  await expect(sheet.getByRole('link')).toHaveCount(2)
})

test('film : annoncé selon JustWatch avec la clé TMDB ; sans clé, recherche et invitation', async ({ page }) => {
  await page.route('https://api.themoviedb.org/3/movie/1/watch/providers**', (r) =>
    r.fulfill({ headers: cors, json: { results: { FR: { flatrate: [{ provider_name: 'Netflix' }] } } } }),
  )
  await page.route('https://query.wikidata.org/**', (r) =>
    r.fulfill({ headers: cors, json: { results: { bindings: [{ netflix: { value: '42' } }] } } }),
  )
  await fill(page, [item('v', 'TEST Film', { media: 'video', tmdbId: 'movie:1' }), item('j', 'TEST Jeu', { media: 'jeu' })])
  await setSetting(page, 'platformsSetupDone', 1)
  await setSetting(page, 'country', 'FR')
  await setSetting(page, 'streamServices', ['netflix', 'prime'])
  await page.goto('/#/cd/v')
  const sheet = page.getByRole('dialog')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await expect(sheet.getByRole('button', { name: /^Clé TMDB/ })).toBeVisible()
  await expect(sheet.getByRole('link', { name: /Netflix/ })).toHaveAttribute('href', /search\?q=TEST%20Film/)
  await sheet.getByRole('button', { name: 'Fermer' }).click()

  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await page.goto('/#/cd/v')
  await page.getByRole('button', { name: 'Regarder en ligne' }).click()
  await expect(sheet.getByText('Dans un abonnement, selon JustWatch')).toBeVisible()
  await expect(sheet.getByRole('link', { name: /Netflix/ })).toHaveAttribute('href', 'https://www.netflix.com/title/42')
  await sheet.getByRole('button', { name: 'Fermer' }).click()

  await page.goto('/#/cd/j')
  await expect(page.getByRole('heading', { name: 'TEST Jeu' })).toBeVisible()
  await expect(page.getByRole('button', { name: /^(Écouter|Regarder|Lire) en ligne$/ })).toHaveCount(0)
})

test.describe('sur Android', () => {
  test.use({ userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/140.0 Mobile Safari/537.36' })
  test('téléphone Android : Prime Video et Kindle nomment leur appli', async ({ page }) => {
    await fill(page, [item('v', 'TEST Film', { media: 'video' }), item('l', 'TEST Livre', { media: 'livre' })])
    await setSetting(page, 'platformsSetupDone', 1)
    await setSetting(page, 'country', 'FR')
    await setSetting(page, 'streamServices', ['prime', 'kindle'])
    const sheet = page.getByRole('dialog')
    await page.goto('/#/cd/v')
    await page.getByRole('button', { name: 'Regarder en ligne' }).click()
    await expect(sheet.getByRole('link', { name: /Prime Video/ })).toHaveAttribute(
      'href',
      /^intent:.*package=com\.amazon\.avod\.thirdpartyclient;/,
    )
    await sheet.getByRole('button', { name: 'Fermer' }).click()
    await page.goto('/#/cd/l')
    await page.getByRole('button', { name: 'Lire en ligne' }).click()
    await expect(sheet.getByRole('link', { name: /Kindle/ })).toHaveAttribute(
      'href',
      /^intent:\/\/lire\.amazon\.fr\/.*package=com\.amazon\.kindle;/,
    )
  })
})
