import { expect, fill, item, test } from './app.ts'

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
