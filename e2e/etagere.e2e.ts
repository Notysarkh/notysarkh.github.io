import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// « Scanner une étagère » (29/12/2026) : rien n'est effacé ni ajouté à la collection sans un geste clair.

const CODE = '3259130172423'
const at = (level: number, position: number) => ({ furnitureId: 'TEST', slotId: `TEST:${level}-1-1-1`, position })
const SHELF = {
  id: 'TEST',
  name: 'Tiroirs TEST',
  model: 'test',
  levels: 3,
  columns: 1,
  innerWidthCm: 40,
  innerHeightCm: 30,
  depthCm: 25,
  depthRows: 1,
  layers: 1,
  reserved: [],
  freeShelving: true,
}

test.beforeEach(async ({ page }) => {
  await setSetting(page, 'furniture', [SHELF])
  await fill(page, [
    item('a', 'TEST Un', { media: 'jeu', location: at(1, 1) }),
    item('b', 'TEST Deux', { media: 'jeu', location: at(1, 2) }),
    item('c', 'TEST Trois', { media: 'jeu', barcode: CODE, location: at(2, 1) }),
  ])
})

/** Claude simulé : les titres lus sur la photo, de gauche à droite. */
async function fakeClaude(page: Page, titles: string[]) {
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  page.on('dialog', (d) => void d.accept())
  await page.route('https://api.anthropic.com/**', (r) =>
    r.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        content: [
          {
            type: 'text',
            text: JSON.stringify({ items: titles.map((title) => ({ title, creator: '', format: '', volume: '', confidence: 'haute' })) }),
          },
        ],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }),
  )
}
const typeCode = async (page: Page, code: string) => {
  await page.getByRole('textbox', { name: 'Code-barres' }).fill(code)
  await page.getByRole('button', { name: 'Noter sur ce niveau' }).click()
}

test('codes-barres : rien ne bouge avant « Valider », et le niveau s’annule même appli rouverte', async ({ page }) => {
  page.on('dialog', (d) => void d.accept())
  await page.goto('/#/scan')
  await page.getByRole('link', { name: 'Scanner une étagère' }).click()
  await expect(page.locator('.universe')).toHaveCount(0)
  await page.getByRole('link', { name: /Niveau 1/ }).click()
  await page.getByRole('button', { name: 'Scanner les codes-barres' }).click()
  await expect(page.getByLabel(/l’ajouter dans/)).toHaveValue('jeu')
  await typeCode(page, CODE)
  await expect(page.locator('ol.lines li')).toHaveCount(1)
  // Appli fermée en plein scan : il reprend, et le niveau n'a pas changé.
  await page.reload()
  await expect(page.locator('ol.lines li')).toHaveCount(2)
  await page.getByRole('button', { name: 'Reprendre le scan (1)' }).click()
  await page.getByRole('button', { name: 'Voir le bilan' }).click()
  await expect(page.getByRole('heading', { name: /Viennent d’ailleurs/ })).toBeVisible()
  await expect(page.getByText('Pas vus, laissés en place')).toBeVisible()
  await page.getByRole('button', { name: '✓ Valider ce niveau' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(3)
  await page.reload()
  await page.getByRole('button', { name: 'Annuler : remettre comme avant' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(2)
})

test('photo des tranches : retrouvés, nouveau, retiré', async ({ page }) => {
  await fakeClaude(page, ['TEST Trois', 'TEST Un', 'TEST Inconnu au bataillon'])
  await page.goto('/#/rangement/sur-place?meuble=TEST&niveau=1')
  await page.getByRole('button', { name: 'Photographier la rangée' }).click()
  await page.locator('input[type=file]').setInputFiles('public/pwa-192x192.png')
  await expect(page.locator('ol.lines li')).toHaveCount(3)
  await expect(page.getByText('1 retrouvés sur 2')).toBeVisible()
  await page.getByRole('button', { name: 'Voir le bilan' }).click()
  // Introuvable en ligne : décoché, à toi de l'ajouter.
  const unknown = page.getByRole('checkbox', { name: 'Ajouter TEST Inconnu au bataillon' })
  await expect(unknown).toBeEnabled()
  await expect(unknown).not.toBeChecked()
  await unknown.check()
  await page.getByRole('button', { name: 'Retirer', exact: true }).click()
  await page.getByRole('button', { name: '✓ Valider et ajouter 1 objet' }).click()
  await expect(page.locator('ol.lines li .name')).toHaveText([/TEST Trois/, /TEST Un/, /TEST Inconnu/])
})

test('code inconnu : il attend, la collection ne change pas ; « Ne rien changer » oublie tout', async ({ page }) => {
  await page.goto('/#/rangement/sur-place?meuble=TEST&niveau=1')
  await page.getByRole('button', { name: 'Scanner les codes-barres' }).click()
  await typeCode(page, '5030917298998')
  await expect(page.locator('ol.lines li')).toHaveCount(1)
  await page.getByRole('button', { name: 'Voir le bilan' }).click()
  await page.getByRole('button', { name: 'Ne rien changer' }).click()
  await expect(page.locator('ol.lines li')).toHaveCount(2)
  await expect(page.getByRole('button', { name: 'Photographier la rangée' })).toBeVisible()
  await page.goto('/#/collection')
  await expect(page.locator('.page')).not.toContainText('5030917298998')
})

test('la fiche ouvre le bon niveau', async ({ page }) => {
  await page.goto('/#/cd/c')
  await page.getByRole('link', { name: 'Voir ce niveau' }).click()
  await expect(page.getByRole('heading', { name: 'Tiroirs TEST · niveau 2' })).toBeVisible()
})
