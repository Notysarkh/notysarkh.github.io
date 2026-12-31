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
const ready = (page: Page) => expect(page.getByRole('heading', { name: 'MediaMwa' })).toBeVisible()

/** Écrit dans la base, puis recharge l'appli. */
async function write(page: Page, table: 'cds' | 'settings', rows: object[]): Promise<void> {
  await page.evaluate(
    ({ table, rows }) =>
      new Promise<void>((resolve, reject) => {
        const open = indexedDB.open('trieur-cd')
        open.onerror = () => reject(open.error)
        open.onsuccess = () => {
          const tx = open.result.transaction(table, 'readwrite')
          for (const x of rows) tx.objectStore(table).put(x)
          tx.oncomplete = () => {
            open.result.close()
            resolve()
          }
          tx.onerror = () => reject(tx.error)
        }
      }),
    { table, rows },
  )
  await page.goto('/#/')
  await page.reload()
  await ready(page)
}

/** Remplit la collection. */
export const fill = (page: Page, items: object[]) => write(page, 'cds', items)
/** Change un réglage (jamais une vraie clé : `local-test-placeholder`). */
export const setSetting = (page: Page, key: string, value: unknown) => write(page, 'settings', [{ key, value }])

/** Attend qu'un réglage soit vraiment enregistré : l'écran change avant l'écriture, et un rechargement immédiat la couperait. */
export const savedSetting = (page: Page, key: string, value: unknown) =>
  expect
    .poll(() =>
      page.evaluate(
        (key) =>
          new Promise((resolve, reject) => {
            const open = indexedDB.open('trieur-cd')
            open.onerror = () => reject(open.error)
            open.onsuccess = () => {
              const read = open.result.transaction('settings').objectStore('settings').get(key)
              read.onsuccess = () => {
                open.result.close()
                resolve(read.result?.value)
              }
              read.onerror = () => reject(read.error)
            }
          }),
        key,
      ),
    )
    .toEqual(value)

/** Claude simulé : les titres lus sur la photo, de gauche à droite. */
export async function fakeClaude(page: Page, titles: (string | { title: string; volume: string })[]) {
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
            text: JSON.stringify({
              items: titles.map((x) => ({
                creator: '',
                format: '',
                volume: '',
                confidence: 'haute',
                ...(typeof x === 'string' ? { title: x } : x),
              })),
            }),
          },
        ],
        stop_reason: 'end_turn',
        usage: { input_tokens: 1, output_tokens: 1 },
      },
    }),
  )
}

/** Titres affichés dans la Collection, de haut en bas. */
export const titles = (page: Page) => page.locator('.cd-list .work')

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

/** Change d'univers avec la pastille : celle du bandeau, ou celle de `where` (formulaire). */
export async function pickUniverse(page: Page, name: string, where: string = '.universe-bar') {
  await page
    .locator(where)
    .getByRole('button', { name: /changer d’univers/ })
    .click()
  await page
    .getByRole('dialog', { name: 'Changer d’univers' })
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click()
}
/** La pastille d'univers du bandeau. */
export const universe = (page: Page, where = '.universe-bar') => page.locator(`${where} .universe`)
