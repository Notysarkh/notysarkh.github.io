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
    await expect(link).toHaveAttribute('href', `/manifest-${mode}.webmanifest`)
    await expect(bar).toHaveAttribute('content', color)
    expect(await manifest()).toEqual({ ...auto, theme_color: color, background_color: color })
  }

  // Au démarrage suivant, le bon manifeste est désigné par la page elle-même, avant le code de l'appli.
  await page.route('**/assets/*.js', (r) => r.abort())
  await page.reload()
  await expect(link).toHaveAttribute('href', '/manifest-sombre.webmanifest')
  await page.unroute('**/assets/*.js')
  await page.reload()

  // Appli Google Play : la page passe sous la barre de gestes, le bandeau des onglets la remplit de sa couleur.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 24 } })
  const tabbar = page.locator('.tabbar')
  await expect(tabbar).toHaveCSS('padding-bottom', '24px')
  await expect(tabbar).toHaveCSS('background-color', 'rgb(12, 12, 15)')
})
