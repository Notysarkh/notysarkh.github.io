import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// Téléphone pliant : l'écran change de taille sous l'appli. Tailles et marges de l'iPhone Duo, imitées dans Chromium ;
// le vrai système d'Apple est essayé à part (ios/essais/pliant.sh).

// Une fausse caméra, pour le scan.
test.use({ launchOptions: { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] } })

interface Pose {
  width: number
  height: number
  right?: number
  left?: number
  top?: number
}
const CLOSED: Pose = { width: 466, height: 678, right: 84 }
const OPEN: Pose = { width: 951, height: 669, right: 84 }
const OPEN_TALL: Pose = { width: 669, height: 951, top: 50 }

async function pose(page: Page, { width, height, right = 0, left = 0, top = 0 }: Pose) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, right, bottom: 21, left } })
  await page.setViewportSize({ width, height })
  await page.waitForTimeout(600)
}
const nav = (page: Page) => page.locator('.tabbar')
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

const books = Array.from({ length: 60 }, (_, i) =>
  item(`t${i}`, `Livre TEST ${i}`, { media: 'livre', artistSort: `Auteur ${String(i).padStart(2, '0')}` }),
)

test('la barre d’onglets se range sur le côté, et revient en bas', async ({ page }) => {
  await pose(page, CLOSED)
  let box = (await nav(page).boundingBox())!
  expect(box.x).toBeGreaterThanOrEqual(466 - 84)
  expect(box.height).toBeGreaterThan(200)
  expect(await sideways(page)).toBe(0)

  // Demi-tour : la bande passe de l'autre côté, sans changement de taille.
  await pose(page, { ...CLOSED, right: 0, left: 84 })
  box = (await nav(page).boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(84)

  await pose(page, OPEN_TALL)
  box = (await nav(page).boundingBox())!
  expect(box.width).toBe(669)
})

test('plier et déplier garde la recherche et la même ligne de la liste', async ({ page }) => {
  await fill(page, books)
  await setSetting(page, 'lastMedia', 'livre')
  await setSetting(page, 'collectionView', 'pochettes')
  await pose(page, OPEN)
  await page.goto('/#/collection')
  const search = page.getByRole('searchbox', { name: 'Rechercher' })
  await search.fill('Livre TEST')
  await expect(page.locator('.cover-grid li')).toHaveCount(60)
  await page.evaluate(() => (document.body.dataset.session = 'la même'))
  // La première pochette d'une rangée du milieu de la liste.
  const first = page.locator('.cover-grid li').nth(20)
  // La liste se pose après la recherche : on descend jusqu'à y être vraiment.
  const top = () => first.evaluate((el) => Math.round(el.getBoundingClientRect().top))
  await expect
    .poll(async () => {
      await page.evaluate((dy) => window.scrollBy(0, dy), (await top()) - 60)
      await page.waitForTimeout(200)
      return top()
    })
    .toBe(60)
  const title = await first.locator('.title').innerText()
  await page.waitForTimeout(400)
  for (const p of [CLOSED, OPEN, OPEN_TALL, CLOSED]) {
    await pose(page, p)
    // Le téléphone recale parfois la page de lui-même, un peu après : ce n'est pas un geste, la ligne retenue reste la même.
    await page.evaluate(() => window.scrollBy(0, -12))
    await page.waitForTimeout(250)
    await expect(page.locator('.cover-grid .title', { hasText: new RegExp(`^${title}$`) })).toBeInViewport()
  }
  await expect(search).toHaveValue('Livre TEST')
  expect(await page.evaluate(() => document.body.dataset.session)).toBe('la même')
})

test('un téléphone ordinaire garde sa barre en bas, même en largeur avec une encoche', async ({ page }) => {
  await pose(page, { width: 874, height: 402, left: 62, right: 62 })
  const box = (await nav(page).boundingBox())!
  expect(box.width).toBe(874)
  expect(box.y).toBeGreaterThan(300)
})

test('la caméra coupée par le pliage se rallume, et le scan continue', async ({ page }) => {
  await pose(page, CLOSED)
  await page.goto('/#/scan')
  await page.getByRole('button', { name: 'Scanner un code-barres' }).click()
  await expect(page.getByRole('button', { name: 'Arrêter le scan' })).toBeVisible()
  const live = () =>
    page.evaluate(() => (document.querySelector('video')?.srcObject as MediaStream | null)?.getVideoTracks()[0]?.readyState === 'live')
  expect(await live()).toBe(true)
  // Le téléphone coupe la caméra en changeant d'écran.
  await page.evaluate(() => (document.querySelector('video')!.srcObject as MediaStream).getTracks().forEach((t) => t.stop()))
  expect(await live()).toBe(false)
  await pose(page, OPEN)
  await expect.poll(live).toBe(true)
  await expect(page.getByRole('button', { name: 'Arrêter le scan' })).toBeVisible()
})
