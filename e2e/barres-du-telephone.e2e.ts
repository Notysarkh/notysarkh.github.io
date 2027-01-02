import { expect, setSetting, test } from './app.ts'

// Bugs vus le 30/12/2026 sur le site installé (Android) : bande blanche sous les onglets en sombre, puis noire en clair.
// Chrome peint la barre de gestes avec le theme_color du manifeste : il y en a un par mode choisi dans l'appli.
test('barres du téléphone : elles suivent le mode choisi dans l’appli', async ({ page }) => {
  const bar = page.locator('meta[name="theme-color"]')
  const link = page.locator('link[rel="manifest"]')
  const manifest = async () => (await page.request.get((await link.getAttribute('href'))!)).json()

  // Auto : aucune couleur imposée, les deux barres suivent le téléphone.
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(bar).toHaveAttribute('content', '#0c0c0f')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bar).toHaveAttribute('content', '#ffffff')
  const auto = await manifest()
  expect(auto).not.toHaveProperty('theme_color')

  // Mode choisi à l'inverse du téléphone : c'est l'appli qui compte, et c'est toujours la même appli installée.
  for (const [mode, phone, color] of [
    ['clair', 'dark', '#ffffff'],
    ['sombre', 'light', '#0c0c0f'],
  ] as const) {
    await page.emulateMedia({ colorScheme: phone })
    await setSetting(page, 'appearance', mode)
    await page.reload()
    await expect(link).toHaveAttribute('href', `/manifest-telephone-${mode}.webmanifest`)
    await expect(bar).toHaveAttribute('content', color)
    expect(await manifest()).toEqual({ ...auto, theme_color: color, background_color: color })
  }

  // Au démarrage suivant, le bon manifeste est désigné par la page elle-même, avant le code de l'appli.
  await page.route('**/assets/*.js', (r) => r.abort())
  await page.reload()
  await expect(link).toHaveAttribute('href', '/manifest-telephone-sombre.webmanifest')
  await page.unroute('**/assets/*.js')
  await page.reload()

  // Appli Google Play : la page passe sous la barre de gestes, le bandeau des onglets la remplit de sa couleur.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 24 } })
  const tabbar = page.locator('.tabbar')
  await expect(tabbar).toHaveCSS('padding-bottom', '24px')
  await expect(tabbar).toHaveCSS('background-color', 'rgb(12, 12, 15)')
})

// Bug vu le 30/12/2026 dans l'appli Android : le bandeau de la fiche descendait de la hauteur de la barre d'état, sur la
// pochette. Le site ne le montre pas : cette hauteur y est nulle.
test('sous la barre d’état, le bandeau est à la même place sur tous les écrans, fiche comprise', async ({ page }) => {
  await page.route(/^https?:\/\/(?!localhost)/, (r) => r.abort())
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 48, bottom: 24 } })
  const bar = page.locator('.universe-bar')
  const top = async () => (await bar.boundingBox())?.y

  for (const path of ['collection', 'scan', 'rangement', 'brocante', 'reglages', 'envies']) {
    await page.goto(`/#/${path}`)
    await expect.poll(top, path).toBe(48)
  }

  // Le vrai parcours : saisie à la main, formulaire déroulé jusqu'en bas, puis la fiche.
  await page.goto('/#/ajouter')
  await page.getByLabel('Titre de l’album').fill('TEST Album')
  await page.getByLabel('Artiste').fill('Artiste TEST')
  await page.getByRole('button', { name: 'Saisir à la main' }).click()
  await expect.poll(top).toBe(48)
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.getByRole('button', { name: 'Enregistrer' }).click()
  await expect(page.getByRole('heading', { name: 'TEST Album' })).toBeVisible()
  await expect.poll(top).toBe(48)
  const header = (await bar.boundingBox())!
  expect((await page.locator('.cover-col .cover').boundingBox())!.y).toBeGreaterThanOrEqual(header.y + header.height)

  // La même fiche, ouverte depuis la Collection.
  await page.goto('/#/collection')
  await page
    .getByRole('link', { name: /TEST Album/ })
    .first()
    .click()
  await expect(page.getByRole('heading', { name: 'TEST Album' })).toBeVisible()
  await expect.poll(top).toBe(48)
})

// 02/01/2027 : le paysage est bloqué sur téléphone seulement. Le manifeste vaut pour tout appareil : chacun a donc le sien.
test('site installé : debout sur un téléphone, libre sur une tablette ou un pliant déjà ouvert', async ({ page }) => {
  const orientation = async () => {
    await page.reload()
    const href = (await page.locator('link[rel="manifest"]').getAttribute('href'))!
    return (await (await page.request.get(href)).json()).orientation
  }
  expect(await orientation()).toBe('portrait')
  // Ouvert alors que le téléphone est couché.
  await page.setViewportSize({ width: 850, height: 412 })
  expect(await orientation()).toBe('portrait')
  await page.setViewportSize({ width: 1133, height: 744 })
  expect(await orientation()).toBeUndefined()
  // Pliant refermé.
  await page.setViewportSize({ width: 412, height: 850 })
  expect(await orientation()).toBeUndefined()
})
