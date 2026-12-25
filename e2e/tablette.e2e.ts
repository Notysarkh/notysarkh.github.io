import type { Page } from '@playwright/test'
import { expect, fill, item, setSetting, test } from './app.ts'

// Tablette (iPad) et grand écran : l'accueil et la fiche prennent la place, un téléphone garde les siens.
// Le vrai système d'Apple est essayé à part (ios/essais/simulateur.sh ipad).

/** Nombre d'éléments sur la première ligne. */
const perRow = (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((els) => {
    const tops = els.map((e) => Math.round(e.getBoundingClientRect().top))
    return tops.filter((top) => top === tops[0]).length
  })
const sideways = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

const PHONES = [
  { width: 440, height: 956 },
  { width: 956, height: 440 },
  { width: 951, height: 669 },
]
const TABLETS = [
  { width: 1032, height: 1376 },
  { width: 1376, height: 1032 },
  { width: 1133, height: 744 },
]

test('accueil : 5 univers sur une ligne sur un iPad, 2 sur un téléphone', async ({ page }) => {
  for (const size of [...PHONES, ...TABLETS]) {
    await page.setViewportSize(size)
    const large = TABLETS.includes(size)
    expect(await perRow(page, '.tiles .tile')).toBe(large ? 5 : 2)
    expect(await perRow(page, '.shortcuts .entry')).toBe(large ? 4 : 2)
    expect(await sideways(page)).toBe(0)
  }
})

test('fiche : grande pochette entière sur un iPad, petite sur un téléphone', async ({ page }) => {
  const cover = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="300"><rect width="200" height="300" fill="teal"/></svg>')}`
  await fill(page, [item('tab1', 'Livre TEST', { media: 'livre', coverPhoto: cover })])
  await setSetting(page, 'lastMedia', 'livre')
  await page.goto('/#/cd/tab1')
  const box = async () => (await page.locator('.cover-col .cover').boundingBox())!
  await page.setViewportSize({ width: 440, height: 956 })
  await expect.poll(async () => Math.round((await box()).width)).toBe(120)
  expect(Math.round((await box()).height)).toBe(120)
  await page.setViewportSize({ width: 820, height: 1180 })
  await expect.poll(async () => Math.round((await box()).width)).toBe(220)
  expect(Math.round((await box()).height)).toBe(330)
  expect(await sideways(page)).toBe(0)
})
