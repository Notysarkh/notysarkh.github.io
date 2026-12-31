import { expect, fill, item, setSetting, test, titles, universe } from './app.ts'

// Fonctions ressorties des sous-menus (30/12/2026) : chacune se trouve là où on la cherche.

const DAY = 86_400_000

test('fiche : « À échanger / à vendre » se coche dans le bloc du prêt, et compte dans Partager', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un')])
  await page.goto('/#/cd/a')
  await page.locator('summary').filter({ hasText: 'À qui, prêt, échange, vente' }).click()
  const box = page.getByLabel('À échanger / à vendre')
  await box.check()
  await expect(page.locator('.badge').filter({ hasText: 'à échanger / à vendre' })).toBeVisible()
  await page.goto('/#/partager')
  await expect(page.getByText('1 objet à échanger')).toBeVisible()
  await page.goto('/#/cd/a')
  await page.locator('summary').filter({ hasText: 'À qui, prêt, échange, vente' }).click()
  await box.uncheck()
  await expect(page.locator('.badge').filter({ hasText: 'à échanger / à vendre' })).toBeHidden()
})

test('Collection : « Sélectionner » coche sans appui long, et ✕ en sort', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un'), item('b', 'TEST Deux')])
  await page.goto('/#/collection')
  await page.getByRole('button', { name: 'Sélectionner', exact: true }).click()
  await expect(page.getByText('0 sélectionné')).toBeVisible()
  await expect(page.getByRole('navigation', { name: 'Actions sur la sélection' })).toBeHidden()
  await titles(page).first().click()
  await expect(page.getByText('1 sélectionné')).toBeVisible()
  // Tout décoché : on reste en sélection, un appui n'ouvre pas la fiche.
  await titles(page).first().click()
  await expect(page.getByText('0 sélectionné')).toBeVisible()
  await titles(page).first().click()
  await page.getByRole('button', { name: 'Échanger' }).click()
  await expect(page.locator('.badge').filter({ hasText: 'à échanger' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Sélectionner', exact: true }).click()
  await page.getByRole('button', { name: 'Annuler la sélection' }).click()
  await titles(page).first().click()
  await expect(page).toHaveURL(/\/cd\//)
})

test('Statistiques, tous univers : « Estimer les autres » fait défiler chaque univers', async ({ page }) => {
  await fill(page, [item('a', 'TEST Disque'), item('b', 'TEST Livre', { media: 'livre' })])
  await page.goto('/#/statistiques')
  await page.getByRole('link', { name: 'Estimer les autres' }).click()
  await expect(page.getByText('Encore 2 sans valeur')).toBeVisible()
  await expect(universe(page)).toHaveClass(/all/)
  for (const left of ['Encore 1 sans valeur', 'Tout a une valeur !']) {
    await page.getByLabel(/^Ma valeur/).fill('10')
    await page.getByRole('button', { name: 'Enregistrer et suivant' }).click()
    await expect(page.getByText(left)).toBeVisible()
  }
})

test('Rangement, jeux vidéo : « Mes consoles » est là, et y ramène', async ({ page }) => {
  await fill(page, [item('a', 'TEST Jeu', { media: 'jeu', platform: 'switch' })])
  await setSetting(page, 'myPlatforms', ['switch'])
  await setSetting(page, 'platformsSetupDone', 1)
  await setSetting(page, 'lastMedia', 'jeu')
  await page.goto('/#/rangement')
  await page.getByRole('link', { name: 'Mes consoles' }).click()
  await expect(page.getByRole('heading', { name: 'Ordre de rangement' })).toBeVisible()
  await page.getByRole('button', { name: /Valider ma console/ }).click()
  await expect(page).toHaveURL(/#\/rangement$/)
})

test('sauvegarde : rappel sur l’Accueil, et état en icône dans le titre des Réglages', async ({ page }) => {
  await setSetting(page, 'backupWatchSince', Date.now() - 20 * DAY)
  await fill(
    page,
    Array.from({ length: 10 }, (_, i) => item(`t${i}`, `TEST ${i}`)),
  )
  await expect(page.getByText('Pense à sauvegarder ta collection')).toBeVisible()
  await page.goto('/#/reglages')
  const backup = page.locator('summary').filter({ hasText: 'Sauvegarde et export' })
  await expect(backup.getByRole('img', { name: 'jamais faite' })).toBeVisible()
  const today = new Date()
  await setSetting(page, 'lastBackupAt', today.getTime())
  await page.goto('/#/reglages')
  const date = today.toLocaleDateString('fr-FR', { timeZone: 'Europe/Paris' })
  await expect(backup.getByRole('img', { name: `dernière : ${date}` })).toBeVisible()
  // La date exacte reste lisible une fois la rubrique ouverte.
  await backup.click()
  await expect(page.getByText(`Dernière sauvegarde depuis cet appareil : le ${date}.`)).toBeVisible()
})

test('Réglages, petit téléphone : aucun titre de rubrique ne passe sous le chevron', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 })
  await page.goto('/#/reglages')
  await expect(page.locator('details.group > summary')).toHaveCount(8)
  const over = await page.locator('details.group > summary').evaluateAll((all) =>
    all
      .filter((s) => {
        const r = document.createRange()
        r.selectNodeContents(s)
        // Le chevron occupe les 31 derniers pixels.
        return Math.max(...[...r.getClientRects()].map((x) => x.right)) > s.getBoundingClientRect().right - 31
      })
      .map((s) => s.textContent),
  )
  expect(over).toEqual([])
})
