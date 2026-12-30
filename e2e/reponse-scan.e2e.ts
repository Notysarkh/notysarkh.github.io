import type { Page } from '@playwright/test'
import { expect, fill, item, test } from './app.ts'

// Caméra allumée, la réponse à un scan se lit sur son image (avant : plus bas que l'écran). Et les retouches du 29/12/2026.

test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

const CODE = '3259130172423'

async function scan(page: Page, code: string, button: string) {
  await page.getByRole('textbox', { name: 'Code-barres' }).fill(code)
  await page.getByRole('button', { name: button }).click()
}
async function openCamera(page: Page) {
  await page.getByRole('button', { name: 'Scanner un code-barres' }).click()
  await expect(page.getByRole('button', { name: 'Arrêter le scan' })).toBeVisible()
}

test('Brocante : « Tu l’as déjà » sur la caméra, une seule mascotte, et dit aux lecteurs d’écran', async ({ page }) => {
  await fill(page, [item('a', 'TEST Un', { barcode: CODE })])
  await page.goto('/#/brocante')
  await openCamera(page)
  await scan(page, CODE, 'Je l’ai déjà ?')
  const answer = page.locator('.viewport .answer')
  await expect(answer).toContainText("Tu l'as déjà")
  await expect(answer).toContainText('TEST Un')
  await expect(answer).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.mwa')).toHaveCount(1)
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'wide')
  await expect(page.locator('.sr-only[role=status]')).toContainText("Tu l'as déjà")
  // Un objet pas à toi : même regard, reconnu ou non.
  await scan(page, '9782070360024', 'Je l’ai déjà ?')
  await expect(answer).toContainText('Pas dans ta collection')
  await expect(page.locator('h1 .mwa')).toHaveAttribute('data-face', 'happy')
  // Caméra éteinte, puis rallumée : la vieille réponse ne revient pas.
  await page.getByRole('button', { name: 'Arrêter le scan' }).click()
  await openCamera(page)
  await expect(answer).toHaveCount(0)
})

test('Scanner : le message sur la caméra, et pas de « Ajouter 0 »', async ({ page }) => {
  await page.goto('/#/scan')
  await openCamera(page)
  await scan(page, CODE, 'Chercher ce code')
  await expect(page.locator('.viewport .answer')).toBeInViewport({ ratio: 1 })
  await expect(page.locator('.mwa')).toHaveCount(1)
  await expect(page.getByText('File d’attente (1)')).toBeVisible()
  await expect(page.getByRole('button', { name: /Ajouter 0/ })).toHaveCount(0)
})

test('une fiche ouverte depuis Prêtés porte son univers, dans l’aide aussi', async ({ page }) => {
  await fill(page, [item('f', 'TEST Film', { media: 'video', loan: { to: 'TEST Ami', at: 1_700_000_000_000 } })])
  await page.goto('/#/prets')
  await page.getByText('TEST Film').click()
  await expect(page.locator('.universe')).toContainText('Films')
  await page.getByRole('button', { name: 'Aide de cet écran' }).click()
  await page.locator('dialog[open]').getByRole('button', { name: 'Mode d’emploi de MediaMwa' }).click()
  await expect(page.locator('dialog[open] h2')).toContainText('Films')
  const close = await page.locator('dialog[open]').getByRole('button', { name: 'Fermer' }).first().boundingBox()
  expect(close!.width).toBeGreaterThanOrEqual(40)
})

test('l’onglet Rangement reste allumé sur les écrans qu’il ouvre', async ({ page }) => {
  for (const path of ['/rangement/meubles', '/rangement/ranger', '/rangement/sur-place', '/sans-code']) {
    await page.goto('/#' + path)
    await expect(page.locator('.tab.active')).toHaveText('Rangement')
  }
})
