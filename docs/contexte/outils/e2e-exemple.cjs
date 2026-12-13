// Exemple de test à l'écran (Playwright, Chromium) : jeu au code inconnu, puis « Lire la boîte ».
// Lancer depuis la racine du dépôt, serveur de dev démarré, seed-play.html copié dans public/maquettes/ :
//   node docs/contexte/outils/e2e-exemple.cjs <dossier-des-captures>
// Claude est simulé (page.route) : aucun appel réel, aucune vraie clé.
const pw = require('C:/Users/flori/.claude/skills/gstack/node_modules/playwright')
const B = 'http://localhost:5173', OUT = process.argv[2]
;(async () => {
  const b = await pw.chromium.launch({ args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] })
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, permissions: ['camera'] })
  const p = await ctx.newPage()
  const errs = []; p.on('pageerror', (e) => errs.push(String(e))); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()))
  let calls = 0, lastImg = 0
  await p.route('https://api.anthropic.com/**', (r) => { calls++; lastImg = (r.request().postData() || '').length; r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({
    id: 'msg_test', type: 'message', role: 'assistant', model: 'test', stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 },
    content: [{ type: 'text', text: JSON.stringify({ items: [{ title: 'Mario Kart 8 Deluxe', creator: 'Nintendo', format: 'Nintendo Switch', volume: '', confidence: 'haute' }] }) }] }) }) })
  await p.goto(`${B}/maquettes/seed-play.html?lang=fr&media=jeu&view=liste`)
  await p.waitForFunction(() => document.getElementById('s').textContent.startsWith('ok'), null, { timeout: 60000 })
  await p.evaluate(async () => { const s = await import('/src/services/settings.ts'); await s.saveSetting('anthropicKey', 'local-test-placeholder'); await s.saveSetting('lastMedia', 'jeu') })
  await p.goto(`${B}/#/scan`); await p.reload(); await p.waitForTimeout(1500)
  await p.getByRole('button', { name: /Démarrer la caméra/ }).click(); await p.waitForTimeout(2500)
  await p.getByLabel('Code-barres').fill('4006381333931'); await p.getByRole('button', { name: 'Ajouter', exact: true }).click()
  await p.waitForFunction(() => /Jeu inconnu \(code/.test(document.querySelector('main').innerText), null, { timeout: 120000 })
  console.log('avis:', (await p.locator('main').innerText()).split('\n').find((l) => /Jeu inconnu/.test(l)))
  await p.screenshot({ path: `${OUT}/boite-avant.png` })
  await p.getByRole('button', { name: 'Lire la boîte' }).click()
  await p.waitForFunction(() => /lu sur la boîte|introuvable dans les bases|Rien de lu/.test(document.querySelector('main').innerText), null, { timeout: 120000 })
  console.log('appels Claude:', calls, 'taille requête:', lastImg)
  console.log('message:', (await p.locator('[role=status]').allInnerTexts()).join(' / '))
  await p.waitForTimeout(800)
  console.log('file:', (await p.locator('li.item').first().innerText()).replace(/\n/g, ' | '))
  await p.screenshot({ path: `${OUT}/boite-apres.png`, fullPage: true })
  // Sans jeu en attente : l'image part sur « Par photo »
  await p.getByRole('button', { name: 'Lire la boîte' }).click()
  await p.waitForURL(/#\/photo/, { timeout: 10000 })
  await p.waitForSelector('.summary', { timeout: 30000 })
  await p.waitForFunction(() => !/recherche en cours/.test(document.querySelector('.summary').innerText), null, { timeout: 90000 })
  console.log('par photo:', await p.locator('.summary').innerText(), '| appels Claude:', calls)
  console.log('ERREURS', errs.filter((e) => !/Failed to load resource|favicon/.test(e)))
  await b.close()
})()
