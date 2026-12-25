// Version de l'appli iPhone, à chaque construction (npm run ios:prepare) : ios/version.xcconfig, hors git.
// Version affichée sur l'App Store : celle de package.json (Apple veut au plus trois nombres, sans zéro devant : la nôtre,
// 2.261224.0917, n'irait pas). Numéro de construction : le même que sur Android, qui augmente à chaque fois.
import { readFileSync, writeFileSync } from 'node:fs'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const { name, code } = JSON.parse(readFileSync('dist/app-version.json', 'utf8'))
writeFileSync('ios/version.xcconfig', `MARKETING_VERSION = ${version}\nCURRENT_PROJECT_VERSION = ${code}\n`)
console.log(`Appli iPhone ${version} (${code}), Mediamwa ${name}`)
