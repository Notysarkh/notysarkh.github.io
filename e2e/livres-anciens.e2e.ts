import { expect, setSetting, test } from './app.ts'

// Livre ancien photographié : l'année et l'éditeur lus choisissent l'édition ; une autre édition est signalée.
// Notices et lecture de Claude simulées.

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
const sub = (code: string, text: string) => `<mxc:subfield code="${code}">${text}</mxc:subfield>`
const field = (tag: string, ...subs: string[]) => `<mxc:datafield tag="${tag}" ind1=" " ind2=" ">${subs.join('')}</mxc:datafield>`
const notice = (ark: string, title: string, year: number, publisher: string) =>
  `<srw:record>ark:/12148/${ark}<mxc:leader>00000nam a2200000   450 </mxc:leader>${field('100', sub('a', `19800101d${year}    m  y0frey50      ba`))}${field('200', sub('a', title))}${field('210', sub('c', publisher))}${field('700', sub('a', 'Auteur'), sub('b', 'Ancien'))}</srw:record>`

test('photo d’une page de titre : la bonne édition, sinon « Édition à vérifier »', async ({ page }) => {
  await page.route('https://catalogue.bnf.fr/api/SRU**', (route) => {
    const query = new URL(route.request().url()).searchParams.get('query') ?? ''
    const found = query.includes('Alpha')
      ? [notice('cba1', 'TEST Alpha', 1772, 'Autre libraire'), notice('cba2', 'TEST Alpha. [Par un auteur ancien.]', 1769, 'Durand')]
      : [notice('cbb1', 'TEST Bravo', 1847, 'Migne')]
    const kept = query.includes('publicationdate') ? found.filter((n) => n.includes('d1769')) : found
    return route.fulfill({
      headers: cors,
      contentType: 'text/xml',
      body: `<srw:numberOfRecords>${kept.length}</srw:numberOfRecords>${kept.join('')}`,
    })
  })
  await page.route('https://api.anthropic.com/**', (route) => {
    const read = (title: string, format: string, volume = '') => ({ title, creator: '', format, volume, confidence: 'haute' })
    const items = [read('TEST Alpha', 'annee=1769 ; editeur=Durand'), read('TEST Bravo', 'annee=1741 ; editeur=Langlois', '2')]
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
  await setSetting(page, 'anthropicKey', 'local-test-placeholder')
  await setSetting(page, 'lastMedia', 'livre')
  await page.goto('/#/photo')
  await page.locator('input[type=file]').first().setInputFiles('public/pwa-192x192.png')
  const rows = page.locator('li.item')
  await expect(rows).toHaveCount(2)
  await expect(rows.nth(0)).toContainText('Lu : « TEST Alpha » · Durand · 1769', { timeout: 15_000 })
  await expect(rows.nth(0).locator('select')).toHaveValue(/cba2/, { timeout: 15_000 })
  await expect(rows.nth(0)).not.toContainText('Par un auteur ancien')
  await expect(rows.nth(0)).not.toContainText('Édition à vérifier')
  await expect(rows.nth(1)).toContainText('Édition à vérifier', { timeout: 15_000 })
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT, fullPage: true })
})
