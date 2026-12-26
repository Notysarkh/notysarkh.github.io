import type { Page } from '@playwright/test'
import { expect, setSetting, test } from './app.ts'

// La file d'attente du scanner : la vider, et lire la couverture d'un code inconnu (photo prise dans l'appli, ou image choisie).

// Une fausse caméra.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

/** Un livre au code inconnu des catalogues (réponses simulées), dans la file. */
async function unknownBook(page: Page) {
  const headers = { 'access-control-allow-origin': '*' }
  await page.route('https://catalogue.bnf.fr/**', (r) =>
    r.fulfill({ body: '<srw:numberOfRecords>0</srw:numberOfRecords>', contentType: 'text/xml', headers }),
  )
  await page.route(/openlibrary\.org|googleapis\.com/, (r) => r.fulfill({ json: {}, headers }))
  await setSetting(page, 'lastMedia', 'livre')
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await page.goto('/#/scan')
  await page.getByPlaceholder('Code-barres').fill('9782070360024')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByText('Introuvable', { exact: true })).toBeVisible()
}

/** Claude simulé : renvoie le nombre de photos reçues. */
async function fakeClaude(page: Page) {
  const seen = { photos: 0 }
  await page.route('https://api.anthropic.com/**', (r) => {
    seen.photos++
    const items = [{ title: 'TEST Titre lu', creator: 'Auteur TEST', format: '', volume: '', confidence: 'haute' }]
    return r.fulfill({
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
      json: {
        id: 'msg_test',
        type: 'message',
        role: 'assistant',
        model: 'claude-haiku-5-5',
        content: [{ type: 'text', text: JSON.stringify({ items }) }],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    })
  })
  return seen
}

test('vider la file : tout part, et « Annuler » la ramène', async ({ page }) => {
  await unknownBook(page)
  const empty = page.getByRole('button', { name: 'Vider la file de scan' })
  await empty.click()
  await expect(page.getByText('File vide.')).toBeVisible()
  await page.getByRole('button', { name: 'Annuler' }).click()
  await expect(page.getByRole('heading', { name: 'File d’attente (1)' })).toBeVisible()
  await empty.click()
  await expect(page.getByText('File vide.')).toBeVisible()
  // Bien effacée, pas seulement cachée.
  await page.reload()
  await expect(page.getByText('File vide.')).toBeVisible()
})

test('code inconnu : la couverture se prend en photo dans l’appli, et le scanner rend la caméra', async ({ page }) => {
  await unknownBook(page)
  const claude = await fakeClaude(page)
  await page.getByRole('button', { name: 'Scanner un code-barres' }).click()
  await expect(page.getByRole('button', { name: 'Arrêter le scan' })).toBeVisible()
  await page.getByRole('button', { name: 'Lire la couverture (photo)' }).click()
  await expect(page.getByRole('button', { name: 'Scanner un code-barres' })).toBeVisible()
  await expect.poll(() => page.locator('.item video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBeGreaterThan(0)
  // Sous le doigt : rien ne couvre le bouton (la barre « Ajouter » passait par-dessus).
  const shoot = page.getByRole('button', { name: 'Prendre la photo' })
  const reachable = () =>
    shoot.evaluate((el) => {
      const r = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
  await expect.poll(reachable).toBe(true)
  await shoot.click()
  await expect(page.getByPlaceholder('Titre du livre')).toHaveValue('TEST Titre lu')
  expect(claude.photos).toBe(1)
})

test('code inconnu : une image de la galerie marche toujours', async ({ page }) => {
  await unknownBook(page)
  const claude = await fakeClaude(page)
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Choisir une image' }).click()
  await (await chooser).setFiles({ name: 'test.png', mimeType: 'image/png', buffer: PIXEL })
  await expect(page.getByPlaceholder('Titre du livre')).toHaveValue('TEST Titre lu')
  expect(claude.photos).toBe(1)
})
