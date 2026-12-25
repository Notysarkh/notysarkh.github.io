import { db } from '../../src/db/database'
import { fill, until, wait } from './fictive'

// Essai sur l'iPhone Duo (l'iPhone pliant) : pliant.sh plie, déplie et tourne le téléphone ; ce script, glissé dans une
// copie de l'appli, ouvre les écrans demandés et dit ce que voit la page. Les ordres arrivent par le fichier ordre.json,
// que pliant.sh écrit dans l'appli installée ; les réponses sortent dans le journal (« PLIANT … »).

const FILLED = 'mediamwa-pliant'
/** Change si la page a été rechargée : plier le téléphone ne doit jamais relancer l'appli. */
const session = Math.random().toString(36).slice(2, 8)
const probe = document.createElement('div')
probe.style.cssText =
  'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'

/** Titres des objets à l'écran, du haut vers le bas. */
function visible(): string[] {
  const bar = document.querySelector('.universe-bar')?.getBoundingClientRect().bottom ?? 0
  return [...document.querySelectorAll('main .cover-card, main .cd-list > li')]
    .filter((e) => {
      const { top, bottom } = e.getBoundingClientRect()
      return bottom > bar + 20 && top < innerHeight - 40
    })
    .map((e) => e.querySelector('.title')?.textContent?.trim() ?? '')
}
function measures() {
  const s = getComputedStyle(probe)
  const insets = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map((v) => parseFloat(v)).join('/')
  const root = document.documentElement
  const tabs = document.querySelector('.tabbar')?.getBoundingClientRect()
  return [
    `session=${session}`,
    `ecran=${location.hash}`,
    `page=${innerWidth}x${innerHeight}`,
    `marges=${insets}`,
    `cote=${root.dataset.rail ?? '-'}`,
    `deborde=${Math.max(0, root.scrollWidth - innerWidth)}`,
    `onglets=${tabs ? [tabs.left, tabs.top, tabs.width, tabs.height].map(Math.round).join(',') : '-'}`,
    `defilement=${Math.round(scrollY)}`,
    `premier=${visible()[0] ?? '-'}`,
    `visibles=;${visible().join(';')};`,
    `recherche=${document.querySelector<HTMLInputElement>('main input[type=search], main input')?.value ?? '-'}`,
  ].join(' | ')
}

/** Les mêmes mesures, lisibles par les tests joués au doigt (IpadTests, dans ParcoursTests.swift), qui ne voient pas le journal. */
function showMeasures() {
  const sign = document.createElement('div')
  sign.setAttribute('role', 'img')
  sign.style.cssText = 'position:fixed;left:0;bottom:0;width:4px;height:4px;pointer-events:none;z-index:200'
  document.body.append(sign)
  setInterval(() => sign.setAttribute('aria-label', `MESURES ${measures()}`), 400)
}

const openers: Record<string, () => Promise<unknown>> = {
  fiche: async () => {
    const cd = (await db.cds.toArray()).find((c) => c.title === 'Blue Corners')!
    location.hash = `#/cd/${cd.id}`
  },
}

interface Order {
  n: number
  ecran?: string
  univers?: string
  defiler?: number
  chercher?: string
}
async function obey(o: Order) {
  if (o.univers) await (await import('../../src/services/settings')).saveSetting('lastMedia', o.univers as never)
  if (o.ecran) {
    if (openers[o.ecran]) await openers[o.ecran]()
    else location.hash = `#${o.ecran}`
    await wait(1200)
  }
  if (o.chercher !== undefined) {
    const input = await until(() => document.querySelector<HTMLInputElement>('main input'))
    input.value = o.chercher
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await wait(800)
  }
  if (o.defiler !== undefined) window.scrollTo(0, o.defiler)
  await wait(500)
}

async function main() {
  document.body.append(probe)
  await wait(1500)
  if (!localStorage.getItem(FILLED)) {
    await fill()
    await db.settings.put({ key: 'lastMedia', value: 'livre' })
    await db.settings.put({ key: 'collectionView', value: 'pochettes' })
    localStorage.setItem(FILLED, '1')
    location.reload()
    return
  }
  showMeasures()
  let resizes = 0
  window.addEventListener('resize', () => resizes++)
  console.log(`PLIANT PRET ${measures()}`)
  let done = 0
  for (;;) {
    await wait(300)
    const o = (await fetch(`/ordre.json?${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null)) as Order | null
    if (!o || o.n === done) continue
    done = o.n
    await obey(o).catch((e: unknown) => console.log(`PLIANT ERREUR ${String(e)}`))
    console.log(`PLIANT FAIT ${o.n} | tailles changees=${resizes} | ${measures()}`)
  }
}

void main().catch((e: unknown) => console.log(`PLIANT ERREUR ${e instanceof Error ? e.stack : String(e)}`))
