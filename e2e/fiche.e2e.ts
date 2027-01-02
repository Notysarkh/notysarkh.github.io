import { expect, fill, item, setSetting, test, titles } from './app.ts'

// Fiche : étiquettes, prêt, propriétaire, correction du nom de tri, champs vidés, liens.

test('étiquettes, propriétaire et prêt : enregistrés tout de suite', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un')])
  await page.goto('/#/cd/a')
  await page.getByText('Mes étiquettes').click()
  await page.getByLabel('Nouvelle étiquette').pressSequentially('TEST rouge,TEST bleu')
  await page.keyboard.press('Enter')
  await page.getByRole('button', { name: 'Retirer TEST rouge' }).click()
  await page.getByRole('button', { name: 'Prêter', exact: true }).first().click()
  await page.getByLabel('À qui (foyer, facultatif)').fill('Personne TEST')
  await page.getByLabel('Prêté à').fill('Voisin TEST')
  await page.getByLabel('Prêté à').press('Enter')
  await expect(page.getByText(/^Prêté à Voisin TEST depuis le/).first()).toBeVisible()
  await page.reload()
  await page.getByText('Mes étiquettes').click()
  await expect(page.getByRole('button', { name: 'Retirer TEST bleu' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Retirer TEST rouge' })).toHaveCount(0)
  await expect(page.getByLabel('À qui (foyer, facultatif)')).toHaveValue('Personne TEST')
  await page.getByRole('button', { name: '✓ Rendu' }).click()
  await expect(page.getByLabel('Prêté à')).toBeAttached()
})

test('modifier : champ vidé effacé, nom de tri appliqué aux autres disques, étiquette gardée', async ({ page }) => {
  await fill(page, [
    item('a', 'TEST Un', { notes: 'TEST note', tags: ['TEST étiquette'], discogsReleaseId: 5 }),
    item('b', 'TEST Deux'),
    item('c', 'TEST Autre', { artist: 'Autre TEST', artistSort: 'Autre TEST' }),
  ])
  await page.goto('/#/cd/a')
  await expect(page.getByText('TEST note')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Voir sur Discogs' })).toHaveAttribute('href', 'https://www.discogs.com/release/5')
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.locator('details').evaluateAll((all) => all.forEach((d) => ((d as HTMLDetailsElement).open = true)))
  await page.getByLabel(/^Nom de tri/).fill('Tri TEST')
  await page.getByLabel(/^Notes/).fill('')
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText(/^Nom de tri appliqué aussi aux 1/)).toBeVisible()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Modifier' })).toBeVisible()
  await expect(page.getByText('TEST note')).toHaveCount(0)
  await page.getByText('Mes étiquettes').click()
  await expect(page.getByRole('button', { name: 'Retirer TEST étiquette' })).toBeVisible()
})

test('vendre pendant une modification : la saisie part avec la vente', async ({ page }) => {
  await fill(page, [item('a', 'TEST Avant')])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.getByLabel("Titre de l'album").or(page.getByLabel('Titre de l’album')).fill('TEST Après')
  await page.getByText('À qui, prêt, échange, vente').click()
  await page.getByRole('button', { name: 'Je l’ai vendu' }).click()
  await page.getByLabel(/^Vendu/).fill('abc')
  await page.getByRole('button', { name: '✓ Vendu' }).click()
  await expect(page.getByText(/^Prix incompréhensible/)).toBeVisible()
  await page.getByLabel(/^Vendu/).fill('12,50')
  await page.getByRole('button', { name: '✓ Vendu' }).click()
  await expect(page).toHaveURL(/ventes/)
  await expect(page.getByText('TEST Après').first()).toBeVisible()
})

test('jeu de société introuvable par son titre : le code-barres de la boîte le retrouve et se garde', async ({ page }) => {
  await page.route('**/jeu-de-societe/**', (route) =>
    route.fulfill({
      headers: { 'access-control-allow-origin': '*' },
      json: { verified: false, name: 'TEST Pict', games: [{ id: '274165', name: 'TEST Pict', year: 2018, confidence: 66 }] },
    }),
  )
  await page.route('https://query.wikidata.org/**', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { results: { bindings: [] } } }),
  )
  await page.route('https://www.wikidata.org/**', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json: { search: [], query: { search: [] } } }),
  )
  await fill(page, [item('a', 'TEST Pikt', { media: 'societe', artist: 'Éditeur inconnu', noBarcode: true })])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Compléter en ligne' }).click()
  await expect(page.getByText('Aucun résultat.')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible()
  await page.getByLabel('Code-barres', { exact: true }).fill('3770011651009')
  await page.getByLabel('Code-barres', { exact: true }).press('Enter')
  await expect(page.getByText('TEST Pict').first()).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Compléter la fiche' }).click()
  await expect(page.getByText('3770011651009')).toBeVisible()
})

test('saisie à la main : deux appuis sur « Enregistrer » ne font qu’une fiche', async ({ page }) => {
  await page.goto('/#/ajouter')
  await page.getByLabel('Artiste').first().fill('Artiste TEST')
  await page.getByLabel('Titre').first().fill('TEST Double appui')
  await page.getByRole('button', { name: /main/ }).click()
  await page.getByRole('button', { name: 'Enregistrer' }).dblclick()
  await expect(page.getByRole('heading', { name: 'TEST Double appui' })).toBeVisible()
  await page.goto('/#/collection')
  await expect(titles(page)).toHaveText(['TEST Double appui'])
})

test('coffret de série : changer de série ne garde pas les saisons de la première', async ({ page }) => {
  const show = (id: number, name: string, n: number) => ({
    id,
    name,
    seasons: Array.from({ length: n }, (_, i) => ({ season_number: i + 1, name: `Saison ${i + 1}` })),
  })
  await page.route('https://api.themoviedb.org/3/**', (route) => {
    const path = new URL(route.request().url()).pathname
    const json = path.endsWith('/search/tv')
      ? { results: [show(1, 'TEST Longue', 5), show(2, 'TEST Courte', 2)] }
      : path.endsWith('/tv/1')
        ? show(1, 'TEST Longue', 5)
        : path.endsWith('/tv/2')
          ? show(2, 'TEST Courte', 2)
          : { genres: [], results: [] }
    return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json })
  })
  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await setSetting(page, 'lastMedia', 'video')
  await page.goto('/#/ajouter')
  await page.getByRole('button', { name: 'Créer un coffret' }).click()
  await page.getByRole('tab', { name: 'Série TV (saisons)' }).click()
  await page.getByLabel('Nom du coffret').fill('TEST')
  await page.getByRole('button', { name: 'Chercher la série' }).click()
  await page.getByRole('button', { name: 'TEST Longue' }).click()
  await expect(page.getByRole('button', { name: /5 saisons/ })).toBeVisible()
  await page.getByRole('button', { name: 'Chercher la série' }).click()
  await page.getByRole('button', { name: 'TEST Courte' }).click()
  await expect(page.getByRole('button', { name: /2 saisons/ })).toBeVisible()
})

test('fiche : l’onglet Collection reste allumé, et « Modifier » donne le formulaire tout de suite', async ({ page }) => {
  await fill(page, [item('a', 'TEST Fiche', { rating: 80 })])
  await page.goto('/#/cd/a')
  const tab = page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: /Collection/ })
  await expect(tab).toHaveClass(/\bactive\b/)
  await page.getByRole('button', { name: 'Modifier' }).click()
  // Une seule note à l'écran (celle du formulaire), et le premier champ visible sans défiler.
  await expect(page.getByText('Ma note', { exact: true })).toHaveCount(0)
  await expect(page.getByLabel('Ma note sur 100')).toHaveCount(1)
  await expect(page.getByLabel(/^Titre de l.album/)).toBeInViewport()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByText('Ma note', { exact: true })).toHaveCount(1)
})

test('film : sans clé, le synopsis invite à l’ajouter ; avec, il se déplie, et un acteur ouvre ses films', async ({ page }) => {
  const cors = { 'access-control-allow-origin': '*' }
  const overview = 'TEST Un gardien de phare recueille une inconnue. '.repeat(8).trim()
  await page.route('https://api.themoviedb.org/3/movie/1?**', (r) =>
    r.fulfill({ headers: cors, json: { overview, runtime: 112, credits: { cast: [{ name: 'Ana TEST', order: 0 }] } } }),
  )
  await fill(page, [
    item('f', 'TEST Film', { media: 'video', tmdbId: 'movie:1' }),
    item('g', 'TEST Autre film', { media: 'video', actors: ['Ana TEST'] }),
    item('h', 'TEST Sans elle', { media: 'video' }),
  ])
  await setSetting(page, 'lastMedia', 'video')
  await page.goto('/#/cd/f')
  await page.getByRole('button', { name: 'Ajouter ma clé TMDB gratuite' }).click()
  await expect(page.getByText('Il manque ta clé TMDB')).toBeVisible()

  await setSetting(page, 'tmdbKey', 'local-test-placeholder')
  await page.goto('/#/cd/f')
  await expect(page.getByText('1 h 52')).toBeVisible()
  const text = page.getByText(overview)
  const folded = (await text.boundingBox())!.height
  await page.getByRole('button', { name: 'Lire la suite' }).click()
  expect((await text.boundingBox())!.height).toBeGreaterThan(folded)
  await page.getByRole('link', { name: 'Ana TEST' }).click()
  await expect(page.getByText('TEST Autre film')).toBeVisible()
  await expect(page.getByText('TEST Sans elle')).toHaveCount(0)
})

test('jeu vidéo : les quatre choix tiennent à l’écran, sur un petit téléphone et en grand texte', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 })
  await fill(page, [item('TEST-jeu', 'TEST Jeu', { media: 'jeu', platform: 'ps2' })])
  await setSetting(page, 'language', 'en')
  await page.goto('/#/cd/TEST-jeu')
  const choices = page.locator('.pile-switch')
  const hidden = () => choices.evaluate((e) => e.scrollWidth - e.clientWidth)
  await expect(choices.getByRole('radio')).toHaveCount(4)
  expect(await hidden()).toBeLessThanOrEqual(0)
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'))
  expect(await hidden()).toBeLessThanOrEqual(0)
})
