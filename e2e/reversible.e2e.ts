import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// « Explicite et réversible » (26/12/2026) : un bouton qui reste à l'écran défait l'action d'un 2e appui, sans bandeau ;
// ce qui disparaît de l'écran propose « Annuler ».

const undo = (page: Page) => page.getByRole('status').getByRole('button', { name: 'Annuler' })

test('étoile d’un tome : deux appuis ne changent rien, le prix max est gardé, pas de bandeau', async ({ page }) => {
  await fill(
    page,
    [1, 2, 4].map((n) => item(`t${n}`, `TEST Tome ${n}`, { media: 'livre', series: 'TEST Série', volume: n })),
  )
  await setSetting(page, 'wishlist', [
    { id: 'w', media: 'livre', title: 'TEST Série, tome 3', series: 'TEST Série', volume: 3, maxPrice: 7, addedAt: 1, updatedAt: 1 },
  ])
  await page.goto('/#/a-completer')
  await page.getByRole('button', { name: 'Mes envies : TEST Série', exact: true }).click()
  const star = page.getByRole('button', { name: 'Mes envies : TEST Série, tome 3', exact: true })
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(undo(page)).toHaveCount(0)
  await star.click()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await page.goto('/#/envies')
  await expect(page.getByLabel('Prix max')).toHaveValue('7')
})

test('nouveauté écartée : « Annuler » la ramène', async ({ page }) => {
  await setSetting(page, 'releases', {
    checked: { '*': Date.now() },
    found: [
      { id: 'wd:T1', series: 'jeu:T1', media: 'jeu', seriesName: 'TEST Licence', title: 'TEST Suite', date: '2099', source: 'wikidata' },
    ],
  })
  await page.goto('/#/a-completer')
  await page.getByRole('button', { name: 'Écarter TEST Suite' }).click()
  await expect(page.locator('.release')).toHaveCount(0)
  await undo(page).click()
  await expect(page.locator('.release')).toHaveCount(1)
})

test('« Lu ce soir » : un 2e appui l’enlève et remet « À lire »', async ({ page }) => {
  await fill(page, [item('a', 'TEST Livre', { media: 'livre', pileStatus: 'a_faire' })])
  await page.goto('/#/cd/a')
  const mark = page.getByRole('button', { name: 'Lu ce soir' })
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('radio', { name: 'Lu', exact: true })).toBeChecked()
  await mark.click()
  await expect(mark).toHaveAttribute('aria-pressed', 'false')
  await expect(page.getByRole('radio', { name: 'À lire' })).toBeChecked()
  await expect(page.getByText(/^Lu une fois/)).toHaveCount(0)
})

test('fiche : étiquette retirée encore proposée, « Rendu » s’annule avec sa date', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un', { tags: ['TEST rare'], loan: { to: 'Voisin TEST', at: Date.UTC(2026, 0, 15, 12) } })])
  await page.goto('/#/cd/a')
  await page.getByText('Mes étiquettes').click()
  await page.getByRole('button', { name: 'Retirer TEST rare' }).click()
  await page.getByRole('button', { name: 'TEST rare', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Retirer TEST rare' })).toBeVisible()
  await page.getByRole('button', { name: '✓ Rendu' }).click()
  await expect(page.getByText('Prêté à Voisin TEST depuis le 15/01/2026')).toHaveCount(0)
  await undo(page).click()
  await expect(page.getByText('Prêté à Voisin TEST depuis le 15/01/2026').first()).toBeVisible()
})

test('« C’est bon » : même « Annuler » dans la liste et sur la fiche', async ({ page }) => {
  await fill(page, [item('a', 'TEST Doute', { status: 'a_verifier', confidenceReasons: ['TEST raison'] })])
  await page.goto('/#/a-verifier')
  const ok = page.getByRole('button', { name: '✓ C’est bon' })
  await ok.click()
  await expect(page.getByText('TEST Doute', { exact: true })).toHaveCount(0)
  await undo(page).click()
  await expect(page.getByText('TEST Doute', { exact: true })).toBeVisible()
  await page.goto('/#/cd/a')
  // La fiche est là (la liste a un bouton du même nom).
  await expect(page.getByText('À vérifier : TEST raison')).toBeVisible()
  await ok.click()
  await expect(ok).toHaveCount(0)
  await undo(page).click()
  await expect(page.getByText('À vérifier : TEST raison')).toBeVisible()
})

test('vente annulée : sans question, et « Annuler » remet la vente', async ({ page }) => {
  await setSetting(page, 'soldItems', [{ item: item('v', 'TEST Vendu'), price: 12, soldAt: Date.now() }])
  await page.goto('/#/ventes')
  await page.getByRole('button', { name: 'Annuler la vente de' }).click()
  await expect(page.getByText(/^Aucune vente/)).toBeVisible()
  await undo(page).click()
  await expect(page.getByText(/^Vendu 12/)).toBeVisible()
})
