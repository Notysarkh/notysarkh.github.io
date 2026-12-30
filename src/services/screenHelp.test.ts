import 'fake-indexeddb/auto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { lang, normKey, t } from '../i18n'
import { hasScreenHelp, screenHelp } from './screenHelp'
import { hasScreenTitle } from './screenTitle'

// L'aide « ? » est le seul endroit où l'appli s'explique : un écran sans aide, ou une aide qui cite un bouton renommé, égare.

const names = [...readFileSync('src/router.ts', 'utf8').matchAll(/name: '([\w-]+)', component/g)].map((m) => m[1]).filter(hasScreenTitle)
const withHelp = names.filter(hasScreenHelp)

/** Le code de l'appli, sans l'aide elle-même ni les traductions. */
function source(dir: string): string {
  return readdirSync(dir)
    .map((name) => {
      const p = join(dir, name)
      if (statSync(p).isDirectory()) return name === 'i18n' ? '' : source(p)
      return /\.(ts|vue)$/.test(name) && !/\.test\.ts$|^screenHelp\.ts$|^HelpDialog\.vue$/.test(name) ? readFileSync(p, 'utf8') : ''
    })
    .join('\n')
}

/** Boutons cités en abrégé dans l'aide, et leur libellé complet à l'écran. */
const FULL: Record<string, string> = {
  Ajouter: '✓ Ajouter {n} à ma collection',
  'Valider ce niveau': '✓ Valider ce niveau',
  'C’est bon': '✓ C’est bon',
  'sans code-barres': 'Seulement les {many} sans code-barres',
}
/** Tournures qui réunissent plusieurs boutons. */
const SEVERAL = ['… ce soir', 'Lu / Vu / Écouté / Joué ce soir']

afterEach(() => {
  lang.current = 'fr'
})

describe('aide de chaque écran', () => {
  it('tous les écrans du bandeau en ont une, sauf « Confidentialité »', () => {
    expect(names.filter((n) => !hasScreenHelp(n))).toEqual(['a-propos'])
  })

  it('chaque bouton cité existe dans l’appli, sous le même nom en anglais', () => {
    const code = normKey(source('src'))
    const wrong: string[] = []
    for (const name of withHelp) {
      lang.current = 'fr'
      const fr = screenHelp(name)!.steps
      lang.current = 'en'
      const en = screenHelp(name)!.steps
      fr.forEach((step, i) => {
        for (const [, quoted] of step.text.matchAll(/«\s*(.+?)\s*»/g)) {
          const label = quoted.replace(/\u00a0/g, ' ')
          if (SEVERAL.includes(label)) continue
          const full = FULL[label] ?? label
          if (!code.includes(normKey(full))) wrong.push(`${name} : « ${label} » n’est plus dans l’appli`)
          const english = t(full).replace(/^✓ /, '').split(' {')[0]
          if (!normKey(en[i].text).toLowerCase().includes(normKey(english).toLowerCase()))
            wrong.push(`${name} : « ${label} » se dit « ${english} » en anglais`)
        }
      })
    }
    expect(wrong).toEqual([])
  })
})
