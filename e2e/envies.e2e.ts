import { type Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// Envies et « Compléter en ligne » : par code-barres et par photo, comme au Scanner (23/12/2026). Tout est simulé.

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const field = (tag: string, code: string, value: string) =>
  `<mxc:datafield tag="${tag}" ind1="1" ind2=" "><mxc:subfield code="${code}">${value}</mxc:subfield></mxc:datafield>`
const book = (
  title: string,
) => `<srw:numberOfRecords>1</srw:numberOfRecords><srw:record><srw:recordIdentifier>ark:/12148/cb1</srw:recordIdentifier>
<mxc:record><mxc:leader>00000cam a22000003  450 </mxc:leader>${field('200', 'a', title)}${field('700', 'a', 'Auteur')}</mxc:record></srw:record>`

/** La BnF connaît un ISBN et deux titres ; les autres bases ne répondent rien. */
const mockBooks = (page: Page) =>
  page.route('https://catalogue.bnf.fr/api/SRU**', (route) => {
    const q = decodeURIComponent(route.request().url().replace(/\+/g, ' '))
    const title = /9782070360024|2070360024/.test(q) ? 'TEST Scanné' : (/TEST (?:Alpha|Bravo)/i.exec(q)?.[0] ?? '')
    return route.fulfill({
      headers: cors,
      contentType: 'text/xml',
      body: title ? book(title) : '<srw:numberOfRecords>0</srw:numberOfRecords>',
    })
  })
/** Claude lit ces titres sur la photo. */
const mockClaude = (page: Page, titles: string[]) =>
  page.route('https://api.anthropic.com/**', (route) => {
    const items = titles.map((title) => ({ title, creator: '', format: '', volume: '', confidence: 'haute' }))
    return route.fulfill({
      headers: cors,
      json: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'test',
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
        content: [{ type: 'text', text: JSON.stringify({ items }) }],
      },
    })
  })
/** Attend l'écran Envies : l'Accueil a aussi un bouton « Livres & BD », touché par erreur si on va trop vite. */
const openWishes = async (page: Page) => {
  await page.goto('/#/envies')
  await expect(page.getByRole('tab', { name: /Ma liste/ })).toBeVisible()
}
const photograph = async (page: Page) => {
  await page.getByRole('button', { name: 'Lire une photo' }).click()
  await page.locator('input[type=file]').setInputFiles('public/pwa-192x192.png')
}

test('envie par code-barres : l’univers est trouvé, rien n’est ajouté avant de toucher le résultat', async ({ page }) => {
  await mockBooks(page)
  await page.goto('/#/envies')
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible()
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360025')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByText('semble faux')).toBeVisible()
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360024')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Ma liste (0)' })).toBeVisible()
  await page.getByRole('button', { name: /TEST Scanné/ }).click()
  await page.getByRole('tab', { name: 'Ma liste (1)' }).click()
  await expect(page.getByText('TEST Scanné').first()).toBeVisible()
})

test('un code inconnu efface les résultats du code précédent', async ({ page }) => {
  await mockBooks(page)
  // Les autres bases répondent « rien trouvé » (coupées, le code ne serait pas dit inconnu).
  await page.route(/openlibrary\.org|googleapis\.com/, (route) => route.fulfill({ headers: cors, json: {} }))
  await openWishes(page)
  const look = async (code: string) => {
    await page.getByLabel('Code-barres', { exact: true }).fill(code)
    await page.getByRole('button', { name: 'Chercher ce code' }).click()
  }
  await look('9782070360024')
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toBeVisible()
  await look('9782070408504')
  await expect(page.getByText('Code inconnu : cherche par le titre.')).toBeVisible()
  await expect(page.getByRole('button', { name: /TEST Scanné/ })).toHaveCount(0)
})

test('envies par photo : plusieurs livres, on touche ceux qu’on veut, même inconnus des bases', async ({ page }) => {
  await mockBooks(page)
  await mockClaude(page, ['TEST Alpha', 'TEST Bravo', 'TEST Zoulou'])
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await openWishes(page)
  await page.getByRole('button', { name: 'Livres & BD' }).click()
  await photograph(page)
  await page.getByRole('button', { name: /TEST Alpha/ }).click({ timeout: 15_000 })
  await expect(page.getByRole('tab', { name: 'Ma liste (1)' })).toBeVisible()
  await page.getByRole('button', { name: /TEST Zoulou/ }).click({ timeout: 15_000 })
  await expect(page.getByRole('tab', { name: 'Ma liste (2)' })).toBeVisible()
  await expect(page.getByRole('button', { name: /TEST Bravo/ })).toBeVisible()
  await expect(page.getByRole('button', { name: /TEST Alpha/ })).toHaveCount(0)
})

test('envie par photo d’un seul livre : la recherche habituelle, avec le titre lu', async ({ page }) => {
  await mockBooks(page)
  await mockClaude(page, ['TEST Alpha'])
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await openWishes(page)
  await page.getByRole('button', { name: 'Livres & BD' }).click()
  await photograph(page)
  await expect(page.getByLabel('Titre', { exact: true })).toHaveValue('TEST Alpha')
  await expect(page.getByRole('button', { name: /TEST Alpha.*BnF/ })).toBeVisible()
})

test('compléter en ligne un livre sans code-barres : celui du livre le retrouve et se garde', async ({ page }) => {
  await mockBooks(page)
  await fill(page, [item('a', 'TEST Mal écrit', { media: 'livre', artist: 'Auteur inconnu', status: 'manuel' })])
  await page.goto('/#/cd/a')
  await page.getByRole('button', { name: 'Compléter en ligne' }).click()
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible({ timeout: 15_000 })
  await page.getByLabel('Code-barres', { exact: true }).fill('9782070360024')
  await page.getByLabel('Code-barres', { exact: true }).press('Enter')
  // Le titre trouvé n'est pas celui de la fiche : l'appli demande avant d'écrire le code.
  await expect(page.getByText('Ce code correspond à :')).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Garder ce code' }).click()
  await page.getByRole('button', { name: 'Compléter la fiche' }).click()
  await expect(page.getByText('9782070360024')).toBeVisible()
})

test('acheter une envie : choisir une édition ouvre les boutiques sur son code-barres, et le choix reste', async ({ page }) => {
  await page.route('https://catalogue.bnf.fr/api/SRU**', (route) =>
    route.fulfill({
      headers: cors,
      contentType: 'text/xml',
      body: book('TEST Alpha').replace(
        field('200', 'a', 'TEST Alpha'),
        field('010', 'a', '978-2-07-036002-4') + field('200', 'a', 'TEST Alpha'),
      ),
    }),
  )
  const wish = { id: 'w1', media: 'livre', title: 'TEST Alpha', addedAt: 1, updatedAt: 1 }
  await setSetting(page, 'country', 'FR')
  await setSetting(page, 'wishlist', [wish])
  await openWishes(page)
  await page.getByRole('button', { name: 'Acheter TEST Alpha' }).click()
  const sheet = page.getByRole('dialog', { name: 'Acheter' })
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=TEST%20Alpha$/)
  await sheet.getByRole('button', { name: /Toutes les éditions/ }).click()
  await sheet.getByRole('radio', { name: /TEST Alpha/ }).click()
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=9782070360024$/)
  await expect(sheet.getByRole('link', { name: /Place des Libraires/ })).toHaveAttribute('href', /9782070360024/)
  await sheet.getByRole('button', { name: 'Fermer' }).click()
  await page.getByRole('button', { name: 'Acheter TEST Alpha' }).click()
  await expect(sheet.getByRole('link', { name: /Fnac/ })).toHaveAttribute('href', /Search=9782070360024$/)
})
