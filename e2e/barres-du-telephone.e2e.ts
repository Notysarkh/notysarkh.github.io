import { expect, setSetting, test } from './app.ts'

// Bug vu le 30/12/2026 sur le site installé (Android) : une bande blanche sous les onglets en mode sombre.
test('barres du téléphone : la page donne la couleur du haut, le manifeste n’impose pas celle du bas', async ({ page }) => {
  // Chrome peint la barre de gestes avec le theme_color du manifeste, le même en clair et en sombre : il ne doit pas revenir.
  const manifest = await (await page.request.get('/manifest.webmanifest')).json()
  expect(manifest.name).toBe('MediaMwa')
  expect(manifest).not.toHaveProperty('theme_color')

  const bar = page.locator('meta[name="theme-color"]')
  await page.emulateMedia({ colorScheme: 'dark' })
  await expect(bar).toHaveAttribute('content', '#0c0c0f')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(bar).toHaveAttribute('content', '#ffffff')

  // Mode choisi dans l'appli, à l'inverse du téléphone : la barre du haut suit l'appli.
  await setSetting(page, 'appearance', 'sombre')
  await page.reload()
  await expect(bar).toHaveAttribute('content', '#0c0c0f')
  // Appli Google Play : la page passe sous la barre de gestes, le bandeau des onglets la remplit de sa couleur.
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { bottom: 24 } })
  const tabbar = page.locator('.tabbar')
  await expect(tabbar).toHaveCSS('padding-bottom', '24px')
  await expect(tabbar).toHaveCSS('background-color', 'rgb(12, 12, 15)')
})
