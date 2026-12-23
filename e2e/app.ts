import { expect, test as base, type Page } from '@playwright/test'

// Outils communs des tests à l'écran.

/** Fiche minimale, marquée TEST. */
export const item = (id: string, title: string, o: Record<string, unknown> = {}) => ({
  id,
  title,
  artist: 'Artiste TEST',
  artistSort: 'Artiste TEST',
  genres: [],
  styles: [],
  format: 'standard',
  discCount: 1,
  thicknessMm: 10,
  coverUrls: [],
  isCompilation: false,
  status: 'identifie',
  confidence: 90,
  confidenceReasons: [],
  source: 'manuel',
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  ...o,
})

/** L'écran d'accueil est affiché (la barre du bas seule arrive avant : l'appli n'écoute pas encore les liens). */
const ready = (page: Page) => expect(page.getByRole('heading', { name: 'Mediamwa' })).toBeVisible()

/** Remplit la collection directement dans la base, puis recharge l'appli. */
export async function fill(page: Page, items: object[]): Promise<void> {
  await page.evaluate(
    (list) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('trieur-cd')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction('cds', 'readwrite')
          for (const x of list) tx.objectStore('cds').put(x)
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    items,
  )
  await page.reload()
  await ready(page)
}

/** Titres affichés dans la Collection, de haut en bas. */
export const titles = (page: Page) => page.locator('.cd-list .title')

/** L'appli ouverte sur une base vide ; internet coupé ; toute erreur de la page fait échouer le test. */
export const test = base.extend({
  page: async ({ page, baseURL }, use) => {
    const errors: string[] = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route(
      (url) => url.origin !== baseURL,
      (route) => route.abort(),
    )
    await page.goto('/')
    await ready(page)
    await use(page)
    expect(errors).toEqual([])
  },
})
export { expect }
