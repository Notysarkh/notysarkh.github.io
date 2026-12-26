import type { ICONS } from './iconPaths'

// Les icônes dessinées de l'appli (Phosphor, licence MIT), par nom.
// Pour en utiliser une nouvelle : l'ajouter dans scripts/build-icons.mjs, puis « npm run icons:ui ».
export type IconName = keyof typeof ICONS
