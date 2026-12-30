import { expect, fill, item, test, titles } from './app.ts'

// « En numérique » : la fiche, la Collection, et l'import d'une bibliothèque (Kindle, Steam).

test('fiche : ajouter un service, passer en numérique seul, annuler', async ({ page }) => {
  await fill(page, [
    item('a', 'TEST Un', {
      media: 'livre',
      location: { furnitureId: 'f', slotId: 'f:1-1-1-1', position: 1 },
      shelvedAt: 1_700_000_000_000,
    }),
    item('b', 'TEST Deux', { media: 'livre' }),
  ])
  await page.goto('/#/cd/a')
  await page.getByRole('main').getByText('En numérique').click()
  await page.getByRole('button', { name: 'Kobo' }).click()
  await expect(page.locator('.digital-badge')).toHaveText('+ Kobo')
  await expect(page.getByRole('button', { name: 'Prêter', exact: true }).first()).toBeVisible()
  await page.getByRole('radio', { name: 'Numérique seul' }).click()
  await expect(page.locator('.digital-badge')).toHaveText('Kobo')
  await expect(page.getByText('Où il est')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Prêter', exact: true })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Ajouter le code-barres' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByText('Où il est')).toBeVisible()
  await expect(page.locator('.digital-badge')).toHaveText('+ Kobo')
  await page.getByLabel('Autre service', { exact: true }).fill('Service TEST')
  await page.getByLabel('Autre service', { exact: true }).press('Enter')
  await expect(page.getByRole('button', { name: 'Service TEST' })).toHaveAttribute('aria-pressed', 'true')
  // Une modification en cours garde ce qui vient d'être changé.
  await page.getByRole('button', { name: 'Modifier' }).click()
  await page.getByLabel(/^Titre/).fill('TEST Un corrigé')
  await page.getByRole('button', { name: 'Service TEST' }).click()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByText('Modifications enregistrées.')).toBeVisible()
  await expect(page.getByRole('heading', { name: 'TEST Un corrigé' })).toBeVisible()
  await expect(page.locator('.digital-badge')).toHaveText('+ Kobo')
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Livres/ }).click()
  await page.getByRole('button', { name: 'Filtres' }).click()
  await page.getByRole('combobox', { name: 'Filtre' }).selectOption('numerique')
  await expect(titles(page)).toHaveText(['TEST Un corrigé'])
})

test('liste Kindle : choisir, ajouter sans objet, compléter la fiche que j’ai', async ({ page }) => {
  await fill(page, [item('a', 'TEST Dune', { media: 'livre' })])
  await page.goto('/#/importer')
  await page.locator('input[type=file]').setInputFiles({
    name: 'Digital Items.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'ASIN,Title,OrderId,OrderDate\nB1,TEST Dune (French Edition),1,2023-05-02\nB2,TEST Neuf,2,2023-05-02\nB3,TEST Pas un livre,3,2023-05-02\n',
    ),
  })
  await expect(page.getByRole('radio', { name: 'En numérique' })).toBeChecked()
  await expect(page.getByRole('radio', { name: 'Kindle' })).toBeChecked()
  await page.getByRole('checkbox', { name: /Pas un livre/ }).uncheck()
  await page.getByLabel(/Compléter images/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 1 fiche · Compléter 1 fiche' }).click()
  await expect(page.getByText('1 fiche ajoutée. 1 fiche complétée.')).toBeVisible()
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Livres/ }).click()
  await expect(titles(page)).toHaveText(['TEST Dune', 'TEST Neuf'])
  await expect(page.locator('.cd-list li', { hasText: 'TEST Dune' })).toContainText('+ Kindle')
  await expect(page.locator('.cd-list li', { hasText: 'TEST Neuf' })).not.toContainText('+ Kindle')
  await expect(page.locator('.cd-list li', { hasText: 'TEST Neuf' })).not.toContainText('sans code-barres')
})

test('Steam : pas sur le site, et la liste lue passe par le même choix', async ({ page }) => {
  await fill(page, [item('a', 'TEST Hades', { media: 'jeu', platform: 'switch' })])
  await page.goto('/#/importer')
  // Visible dans tous les univers, ici Musique ; la liste lue passe d'elle-même en Jeux vidéo.
  await page.getByText('Lire mes jeux Steam').click()
  await expect(page.getByText('Steam se lit seulement dans l’appli')).toBeVisible()
  // La même liste que celle rendue par l'appli.
  await page
    .getByLabel('Cellules collées')
    .fill('Steam appid\tName\tPlatform\tStatus\tPhoto\n1\tTEST Hades\tPC\t\t\n2\tTEST Portal\tPC\tjamais\t')
  await page.getByRole('button', { name: 'Lire le texte collé' }).click()
  await expect(page.getByRole('heading', { name: 'Mes jeux Steam' })).toBeVisible()
  await expect(page.getByText('aussi sur Nintendo Switch')).toBeVisible()
  await page.getByRole('button', { name: 'Tout décocher' }).click()
  await expect(page.getByRole('button', { name: 'Ajouter 0 fiche' })).toBeDisabled()
  await page.getByRole('button', { name: 'Tout cocher' }).click()
  await page.getByLabel(/Compléter images/).uncheck()
  await page.getByRole('button', { name: 'Ajouter 2 fiches' }).click()
  await expect(page.getByText('2 fiches ajoutées.')).toBeVisible()
})

test('ajout par titre : numérique choisi avant d’enregistrer, sans question sur l’objet', async ({ page }) => {
  await page.goto('/#/ajouter')
  await page.getByLabel('Artiste').first().fill('Artiste TEST')
  await page.getByLabel('Titre').first().fill('TEST Album')
  await page.getByRole('button', { name: 'Saisir à la main' }).click()
  await expect(page.getByLabel('Support')).toBeVisible()
  await page.getByRole('radio', { name: 'Numérique' }).click()
  await expect(page.getByRole('heading', { name: 'Ajouter en numérique' })).toBeVisible()
  await expect(page.getByLabel('Support')).toHaveCount(0)
  await expect(page.getByLabel('Nombre de disques')).toHaveCount(0)
  await page.getByText('Plus de détails').click()
  await expect(page.getByLabel('Label')).toBeVisible()
  await expect(page.getByLabel('Boîtier')).toHaveCount(0)
  await expect(page.getByLabel('Épaisseur (mm)')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Choisis un service' })).toBeDisabled()
  // Service retiré : on reste en numérique.
  await page.getByRole('button', { name: 'Bandcamp' }).click()
  await page.getByRole('button', { name: 'Bandcamp' }).click()
  await expect(page.getByRole('radio', { name: 'Numérique' })).toBeChecked()
  await page.getByRole('button', { name: 'Qobuz' }).click()
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.locator('.digital-badge')).toHaveText('Qobuz')
  await expect(page.getByText('Où il est')).toHaveCount(0)
})
