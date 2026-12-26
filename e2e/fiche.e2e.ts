import { expect, fill, item, test, titles } from './app.ts'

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
  await page.getByText('Prêter ou vendre').click()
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
