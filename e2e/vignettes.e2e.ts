import { expect, fill, item, test } from './app.ts'

// Vignettes gardées sur l'appareil : affichées sans internet (coupé dans tous ces tests), dès l'ouverture de la liste.

const SIZE = 60

test('les pochettes gardées s’affichent sans réseau, même quand la première adresse n’existe pas', async ({ page }) => {
  const good = (i: number) => `https://covers.test/${i}.jpg`
  await page.evaluate(
    async ({ urls, size }) => {
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = size
      canvas.getContext('2d')!.fillRect(0, 0, size, size)
      const blob = await new Promise<Blob>((r) => canvas.toBlob((b) => r(b!), 'image/jpeg'))
      const base = await new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('mediamwa-pochettes')
        open.onsuccess = () => resolve(open.result)
        open.onerror = () => reject(open.error)
      })
      const tx = base.transaction(['thumbs', 'failures'], 'readwrite')
      for (const url of urls) tx.objectStore('thumbs').put({ url, blob, at: Date.now() })
      tx.objectStore('failures').put({ url: 'https://covers.test/absente.jpg', at: Date.now(), bad: true })
      await new Promise((r) => (tx.oncomplete = r))
      base.close()
    },
    { urls: Array.from({ length: 40 }, (_, i) => good(i)), size: SIZE },
  )
  const items = Array.from({ length: 40 }, (_, i) =>
    item(`v${i}`, `TEST ${String(i).padStart(2, '0')}`, {
      artistSort: `A${String(i).padStart(2, '0')}`,
      coverUrls: i === 1 ? ['https://covers.test/absente.jpg', good(i)] : [good(i)],
    }),
  )
  const asked: string[] = []
  page.on('request', (r) => r.url().includes('covers.test') && asked.push(r.url()))
  await fill(page, items)
  await page.getByRole('link', { name: /^Collection/ }).click()
  await expect(page.locator('.cd-row')).toHaveCount(40)
  const loaded = (n: number) =>
    page
      .locator('.cd-row img')
      .nth(n)
      .evaluate((i: HTMLImageElement) => i.src.startsWith('blob:') && i.naturalWidth > 0)
  for (const n of [0, 1, 5]) await expect.poll(() => loaded(n)).toBe(true)
  // Plus bas dans la liste : prête à l'arrivée.
  await page.locator('.cd-row').nth(39).scrollIntoViewIfNeeded()
  await expect.poll(() => page.locator('.cd-row').nth(39).locator('img').count()).toBe(1)
  expect(asked).toEqual([])
})
