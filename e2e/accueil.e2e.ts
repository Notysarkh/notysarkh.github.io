import { expect, fill, item, test } from './app.ts'

test('accueil : les univers vont du plus rempli au moins rempli, dès l’ouverture', async ({ page }) => {
  const labels = page.locator('.tiles .tile-label')
  await expect(labels).toHaveText(['Musique', 'Livres & BD', 'Films', 'Jeux vidéo', 'Jeux de société'])
  const many = (media: string, n: number) => Array.from({ length: n }, (_, i) => item(`${media}${i}`, `TEST ${media} ${i}`, { media }))
  await fill(page, [...many('cd', 5), ...many('jeu', 4), ...many('livre', 3), ...many('video', 2), ...many('societe', 1)])
  const sorted = ['Musique', 'Jeux vidéo', 'Livres & BD', 'Films', 'Jeux de société']
  await expect(labels).toHaveText(sorted)
  // Retenu sur l'appareil : prêt avant la lecture de la collection.
  expect(await page.evaluate(() => localStorage.getItem('mediamwa-ordre-univers'))).toBe('cd,jeu,livre,video,societe')
  // Le même ordre sur les autres écrans.
  await page.goto('/#/statistiques')
  const chips = page.locator('.universe-chips .chip')
  await expect(chips).toHaveText([/^\s*Tous/, /Musique/, /Jeux vidéo/, /Livres & BD/, /Films/, /Jeux de société/])
  await page.goto('/#/ce-soir')
  await expect(chips).toHaveText([/./, /Musique/, /Jeux vidéo/, /Livres & BD/, /Films/, /Jeux de société/])
})
