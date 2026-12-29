import { expect, fakeClaude, setSetting, test } from './app.ts'

// « Lire une photo » : une série côte à côte, et la liste lue qui ne se perd pas.

test('trois tomes sur la photo : les trois à ajouter, et la liste reste si on change d’écran', async ({ page }) => {
  await setSetting(page, 'lastMedia', 'livre')
  await fakeClaude(
    page,
    ['1', '2', '3'].map((volume) => ({ title: 'TEST Saga', volume })),
  )
  await page.goto('/#/photo')
  await page.locator('input[type=file]').setInputFiles('public/pwa-192x192.png')
  const ticked = page.locator('li.item input[type=checkbox]:checked')
  await expect(ticked).toHaveCount(3)
  await page.getByRole('link', { name: 'Collection' }).click()
  await page.getByRole('link', { name: 'Scanner', exact: true }).click()
  await page.getByRole('link', { name: 'Lire une photo' }).click()
  await expect(ticked).toHaveCount(3)
  await page.getByRole('button', { name: 'Vider la liste' }).click()
  await expect(ticked).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await page.getByRole('button', { name: '✓ Ajouter 3 livres' }).click()
  await expect(page.getByText('3 livres ajoutés à ta collection.')).toBeVisible()
})
