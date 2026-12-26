import { expect, fill, item, setSetting, test } from './app.ts'

test('ce soir : 3 idées dès l’ouverture, dans l’univers le plus rempli', async ({ page }) => {
  const many = (media: string, n: number) => Array.from({ length: n }, (_, i) => item(`${media}${i}`, `TEST ${media} ${i}`, { media }))
  await fill(page, [...many('livre', 4), ...many('jeu', 6), ...many('cd', 2)])
  await setSetting(page, 'lastMedia', 'cd')
  const three = async () => {
    await expect(page.getByRole('radio', { name: 'Jeux vidéo' })).toBeChecked()
    await expect(page.locator('main').getByText(/^TEST jeu \d$/)).toHaveCount(3)
    await expect(page.getByText('Rien ne correspond à ces critères.')).toHaveCount(0)
  }
  // Depuis l'Accueil : la collection est déjà lue.
  await expect(page.locator('.tile-count').first()).toHaveText('6')
  await page.getByRole('link', { name: 'Ce soir ?' }).click()
  await three()
  // Appli rouverte directement sur l'écran : elle ne l'est pas encore.
  await page.reload()
  await three()
})

test('ce soir : le Retour garde l’univers choisi et les mêmes idées', async ({ page }) => {
  const many = (media: string, n: number) => Array.from({ length: n }, (_, i) => item(`${media}${i}`, `TEST ${media} ${i}`, { media }))
  await fill(page, [...many('livre', 9), ...many('jeu', 10)])
  await page.getByRole('link', { name: 'Ce soir ?' }).click()
  await page.getByRole('radio', { name: 'Livres & BD' }).click()
  const ideas = page.locator('main').getByText(/^TEST livre \d$/)
  await expect(ideas).toHaveCount(3)
  const before = await ideas.allInnerTexts()
  await page.getByRole('link', { name: 'Mon historique' }).click()
  await expect(page).toHaveURL(/historique/)
  await page.goBack()
  await expect(page.getByRole('radio', { name: 'Livres & BD' })).toBeChecked()
  await expect(ideas).toHaveText(before)
})
