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

/** Lampe et caméra 4K simulées ; note la taille demandée à chaque ouverture. */
async function fakePhoneCamera(page: Page) {
  await page.addInitScript(() => {
    const asked: number[] = []
    Object.assign(window, { asked })
    const open = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    navigator.mediaDevices.getUserMedia = async (c) => {
      const width = (c?.video as MediaTrackConstraints).width as ConstrainULongRange
      asked.push(width.ideal!)
      const s = await open({ video: true })
      const track = s.getVideoTracks()[0]
      track.getCapabilities = () => ({ torch: true, width: { max: 4000 }, height: { max: 3000 } }) as MediaTrackCapabilities
      track.applyConstraints = async () => {}
      return s
    }
  })
}
const lastAsked = (page: Page) => page.evaluate(() => (window as unknown as { asked: number[] }).asked.at(-1))

test('photo à lire : la lampe s’allume, et 2160p rouvre la caméra en plus grand', async ({ page }) => {
  await fakePhoneCamera(page)
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await page.goto('/#/photo')
  await page.getByRole('button', { name: 'Prendre la photo' }).click()
  const lamp = page.getByRole('button', { name: 'Lampe' })
  await lamp.click()
  await expect(lamp).toHaveAttribute('aria-pressed', 'true')
  expect(await lastAsked(page)).toBe(1920)
  await page.getByRole('radio', { name: '2160p' }).click()
  await expect(page.getByRole('radio', { name: '2160p' })).toBeChecked()
  await expect.poll(() => lastAsked(page)).toBe(3840)
  await expect(lamp).toHaveAttribute('aria-pressed', 'true')
})

test('lecture offerte : 2160p bloqué, même s’il était choisi avant', async ({ page }) => {
  await fakePhoneCamera(page)
  await page.route(/workers\.dev|challenges\.cloudflare\.com/, (r) => r.abort())
  // Accord déjà donné : la fenêtre des lectures offertes ne s'ouvre pas.
  await page.addInitScript(() => localStorage.setItem('mediamwa-demo', JSON.stringify({ consent: true })))
  await setSetting(page, 'photo2160', true)
  await page.goto('/#/photo')
  await page.getByRole('button', { name: 'Prendre la photo' }).click()
  await expect(page.getByRole('radio', { name: '2160p' })).toBeDisabled()
  await expect(page.getByRole('radio', { name: '1080p' })).toBeChecked()
  expect(await lastAsked(page)).toBe(1920)
})

test('code-barres : lampe, rafale et arrêt sur l’image, touchables même en pause, sans couvrir la réponse', async ({ page }) => {
  await fakePhoneCamera(page)
  await setSetting(page, 'burstMode', false)
  await page.goto('/#/scan')
  // Un code tapé avant n'ouvre pas la caméra déjà en pause.
  await page.getByPlaceholder('Code-barres').fill('9782070612758')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(page.getByPlaceholder('Code-barres')).toHaveValue('')
  await expect(page.getByText(/ajouté à la file|ira dans/)).toBeVisible()
  await page.getByRole('button', { name: 'Scanner un code-barres' }).click()
  const view = page.locator('.viewport')
  const lamp = view.getByRole('button', { name: 'Lampe' })
  const stop = view.getByRole('button', { name: 'Arrêter le scan' })
  await expect(stop).toBeVisible()
  await expect(view.getByRole('button', { name: 'Touchez pour scanner le suivant' })).toHaveCount(0)
  await expect(page.getByText('Place le code-barres dans le cadre.')).toHaveCount(0)
  await page.getByPlaceholder('Code-barres').fill('9782070360024')
  await page.getByRole('button', { name: 'Chercher ce code' }).click()
  await expect(view.getByRole('button', { name: 'Touchez pour scanner le suivant' })).toBeVisible()
  const answer = await view.locator('.answer').boundingBox()
  const tools = await view.locator('.cam-tools').boundingBox()
  expect(tools!.y + tools!.height).toBeLessThan(answer!.y)
  await lamp.click()
  await expect(lamp).toHaveAttribute('aria-pressed', 'true')
  // Rafale rallumée pendant la pause : le scan reprend, et le choix est gardé.
  const burst = view.getByRole('button', { name: 'Mode rafale' })
  await burst.click()
  await expect(burst).toHaveAttribute('aria-pressed', 'true')
  await expect(view.getByRole('button', { name: 'Touchez pour scanner le suivant' })).toHaveCount(0)
  await stop.click()
  await expect(view).toBeHidden()
  await expect(page.locator('main').getByText(/rafale/i)).toHaveCount(0)
})
