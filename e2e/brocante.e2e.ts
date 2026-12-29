import { expect, fill, item, test, titles } from './app.ts'

// Brocante : « je l'ai déjà ? », achat d'un objet, puis d'un lot dont le prix est réparti.

const CODE = '3259130172423'

test('code-barres connu : « Tu l’as déjà », avec le lien vers la fiche', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un', { barcode: CODE })])
  await page.goto('/#/brocante')
  await page.getByLabel('Code-barres').fill('123')
  await page.getByRole('button', { name: 'Je l’ai déjà ?' }).click()
  await expect(page.getByRole('alert')).toContainText('semble faux')
  await page.getByLabel('Code-barres').fill(CODE)
  await page.getByRole('button', { name: 'Je l’ai déjà ?' }).click()
  await expect(page.locator('article').getByText("Tu l'as déjà")).toBeVisible()
  await page.getByRole('link', { name: 'Exactement celui-ci' }).click()
  await expect(page.getByRole('heading', { name: 'TEST Un' })).toBeVisible()
})

test('acheter un objet, puis un lot', async ({ page }) => {
  test.setTimeout(40_000)
  await page.goto('/#/brocante')
  await page.getByRole('button', { name: 'Chercher par titre' }).click()
  await page.getByRole('radio', { name: 'Jeux de société' }).click()
  for (const [i, name] of ['TEST Un', 'TEST Deux', 'TEST Trois'].entries()) {
    await page.getByRole('searchbox', { name: 'Titre' }).fill(name)
    await page.locator('form').getByRole('button', { name: 'Je l’ai déjà ?' }).last().click()
    await expect(page.locator('article')).toHaveCount(i + 1)
  }
  const card = page.locator('article').filter({ hasText: 'TEST Un' })
  // Étoile : allumée, éteinte, rallumée, sans bandeau « Annuler ».
  const star = card.getByRole('button', { name: 'Mes envies' })
  for (const on of ['true', 'false', 'true']) {
    await star.click()
    await expect(star).toHaveAttribute('aria-pressed', on)
  }
  await expect(page.getByRole('button', { name: 'Annuler' })).toHaveCount(0)
  await card.getByRole('button', { name: 'Je l’achète' }).click()
  await card.getByLabel(/^Prix payé/).fill('2,50')
  await card.getByRole('button', { name: 'Ajouter à ma collection' }).click()
  await expect(card.getByText(/Acheté 2,50/)).toBeVisible()

  await page.getByRole('button', { name: 'Acheter un lot' }).click()
  await page.getByLabel(/^Prix du lot/).fill('9')
  await page.locator('article').filter({ hasText: 'TEST Deux' }).getByLabel('Dans le lot').check()
  await page.locator('article').filter({ hasText: 'TEST Trois' }).getByLabel('Dans le lot').check()
  await expect(page.getByText(/2 objets · 4,50.* par objet/)).toBeVisible()
  await page.getByRole('button', { name: 'J’achète le lot' }).click()
  await expect(page.getByText(/Acheté 4,50/)).toHaveCount(2)
  await expect(page.getByText(/3 achats · dépensé 11,50/)).toBeVisible()

  await page.getByRole('button', { name: 'Vider la liste vérifiée' }).click()
  await expect(page.locator('article')).toHaveCount(0)
  await page.goto('/#/')
  await page.getByRole('button', { name: /^Jeux de société/ }).click()
  await expect(titles(page)).toHaveText(['TEST Deux', 'TEST Trois', 'TEST Un'])
})
