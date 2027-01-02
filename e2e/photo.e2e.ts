import { expect, fakeClaude, setSetting, test } from './app.ts'

// « Lire une photo » : une série côte à côte, et la liste lue qui ne se perd pas.

test('trois tomes sur la photo : les trois à ajouter, et la liste reste si on change d’écran', async ({ page }) => {
  await setSetting(page, 'lastMedia', 'livre')
  await fakeClaude(
    page,
    ['1', '2', '3'].map((volume) => ({ title: 'TEST Saga', volume })),
  )
  await page.goto('/#/photo')
  await page.locator('input[type=file]').setInputFiles('public/pwa-192x192.png')
  const ticked = page.locator('li.item input[type=checkbox]:checked')
  await expect(ticked).toHaveCount(3)
  await page.getByRole('link', { name: 'Collection' }).click()
  await page.getByRole('link', { name: 'Scanner', exact: true }).click()
  await page.getByRole('link', { name: 'Lire une photo' }).click()
  await expect(ticked).toHaveCount(3)
  await page.getByRole('button', { name: 'Vider la liste' }).click()
  await expect(ticked).toHaveCount(0)
  await page.getByRole('button', { name: 'Annuler' }).click()
  await page.getByRole('button', { name: '✓ Ajouter 3 livres' }).click()
  await expect(page.getByText('3 livres ajoutés à ta collection.')).toBeVisible()
})

// L'appli reste debout sur un téléphone : une rangée photographiée téléphone couché arriverait de côté chez le lecteur.
test('photo prise téléphone couché : elle part droite', async ({ page }) => {
  // Fausse caméra : image en hauteur, bande rouge à droite, là où se trouve le vrai haut (téléphone couché, haut à gauche).
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => {
      const c = document.createElement('canvas')
      ;[c.width, c.height] = [1080, 1920]
      const g = c.getContext('2d')!
      const draw = () => {
        g.fillStyle = 'blue'
        g.fillRect(0, 0, 1080, 1920)
        g.fillStyle = 'red'
        g.fillRect(880, 0, 200, 1920)
      }
      draw()
      setInterval(draw, 50)
      return Promise.resolve(c.captureStream())
    }
  })
  await setSetting(page, 'lastMedia', 'livre')
  await fakeClaude(page, ['TEST Titre'])
  await page.goto('/#/photo')
  await page.getByRole('button', { name: 'Prendre la photo' }).click()
  await expect.poll(() => page.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(1080)
  await page.evaluate(() =>
    window.dispatchEvent(new DeviceMotionEvent('devicemotion', { accelerationIncludingGravity: { x: 9.8, y: 0.3, z: 1 } })),
  )
  const sent = page.waitForRequest((r) => r.url().startsWith('https://api.anthropic.com/') && r.method() === 'POST')
  await page.getByRole('button', { name: 'Prendre la photo' }).click()
  const photo = (await sent).postData()!.match(/\/9j\/[A-Za-z0-9+/=]+/)![0]
  const seen = await page.evaluate(async (data) => {
    const img = new Image()
    img.src = `data:image/jpeg;base64,${data}`
    await img.decode()
    const c = document.createElement('canvas')
    ;[c.width, c.height] = [img.width, img.height]
    const g = c.getContext('2d')!
    g.drawImage(img, 0, 0)
    const red = (x: number, y: number) => g.getImageData(x, y, 1, 1).data[0] > 200
    return { wide: img.width > img.height, top: red(img.width / 2, 20), bottom: red(img.width / 2, img.height - 20) }
  }, photo)
  expect(seen).toEqual({ wide: true, top: true, bottom: false })
})
