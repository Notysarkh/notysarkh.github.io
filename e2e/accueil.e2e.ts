import { expect, fill, item, setSetting, test, universe } from './app.ts'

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
  const choices = page.locator('.universe-menu button')
  await universe(page).click()
  await expect(choices).toHaveText([/^\s*Tous/, /Musique/, /Jeux vidéo/, /Livres & BD/, /Films/, /Jeux de société/])
  await page.keyboard.press('Escape')
  await page.goto('/#/ce-soir')
  await expect(page).toHaveURL(/ce-soir/)
  await universe(page).click()
  await expect(choices).toHaveText([/./, /Musique/, /Jeux vidéo/, /Livres & BD/, /Films/, /Jeux de société/])
})

test('l’accueil montre l’univers en cours, et d’autres pochettes à chaque retour', async ({ page }) => {
  const cover = (i: number) =>
    `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"><text>${i}</text></svg>`)}`
  await fill(
    page,
    Array.from({ length: 12 }, (_, i) => item(`test-pochette-${i}`, `TEST pochette ${i}`, { media: 'video', coverUrls: [cover(i)] })),
  )
  const shown = () => page.locator('.tile .art img').evaluateAll((list) => list.map((img) => (img as HTMLImageElement).src))
  await expect(page.locator('.tile .art img')).toHaveCount(2)
  const before = await shown()
  await page.getByRole('button', { name: /^Films/ }).click()
  // La Collection est ouverte avant de revenir : sinon l'appui sur Accueil arrive pendant qu'on y est encore.
  await expect(page.locator('.universe-bar .universe')).toContainText('Films')
  await page.getByRole('link', { name: 'Accueil' }).last().click()
  await expect(page.locator('.tile[aria-current]')).toHaveText(/Films/)
  await expect(page.locator('.tile .art img')).toHaveCount(2)
  const after = await shown()
  expect(after.some((src) => before.includes(src))).toBe(false)
})

test('l’accueil remplace une pochette qui ne répond plus par une autre', async ({ page }) => {
  await page.route('https://images.test/**', (r) => r.fulfill({ status: 404 }))
  const good = 'data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="9" height="9"/>'
  await fill(page, [
    ...Array.from({ length: 8 }, (_, i) =>
      item(`test-morte-${i}`, `TEST morte ${i}`, { media: 'livre', coverUrls: [`https://images.test/${i}.jpg`] }),
    ),
    item('test-bonne', 'TEST bonne', { media: 'livre', coverUrls: [good] }),
    item('test-seule', 'TEST seule', { media: 'jeu', coverUrls: ['https://images.test/seule.jpg'] }),
  ])
  const books = page.getByRole('button', { name: /^Livres/ })
  await expect(books.locator('.art')).toHaveCount(1)
  await expect(books.locator('.art img')).toHaveAttribute('src', good)
  // Aucune image dans l'univers : son icône, pas de vignette vide.
  await expect(page.getByRole('button', { name: /^Jeux vidéo/ }).locator('.art')).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Jeux vidéo/ }).locator('.art-icon')).toBeVisible()
})

test('univers Jeux jamais réglé : Prêtés, Santé et une fiche s’ouvrent sans passer par « Mes consoles »', async ({ page }) => {
  await fill(page, [item('f', 'TEST Film', { media: 'video' })])
  await setSetting(page, 'lastMedia', 'jeu')
  for (const [path, title] of [
    ['prets', 'Prêtés'],
    ['sante', 'Santé'],
    ['cd/f', 'TEST Film'],
  ]) {
    await page.goto(`/#/${path}`)
    await expect(page.getByRole('heading', { name: title }).first()).toBeVisible()
  }
  await page.goto('/#/collection')
  await expect(page).toHaveURL(/consoles/)
})
