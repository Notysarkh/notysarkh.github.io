import { computed, onScopeDispose, ref, shallowReactive, watch } from 'vue'
import type { MwaFace } from '../components/Mwa.vue'
import { onAddition } from './additions'
import { importRun } from './importRun'
import { screenKey } from './screenState'

// L'humeur de Mwa. Une seule Mwa à l'écran, celle du bandeau (ou de l'accueil), et c'est elle qui réagit à ce qui se
// passe (demande du 30/12/2026). Le texte de l'écran dit toujours tout : son regard est un plus.
// - Un état dure tant qu'il est vrai (`useMood`) : recherche en cours, rien trouvé, écran vide.
// - Une réaction est brève (`react`) : code lu, déjà à toi, code illisible, objet ajouté. Puis elle reprend l'état.
// Pas de réaction à une perte de données, une sauvegarde ratée ou une suppression.

/** Durée d'une réaction ; le message du Scanner reste affiché aussi longtemps. */
export const REACTION_MS = 4000
/** Un état plus court que ça ne se voit pas : liste lue juste après l'affichage, pause entre deux recherches. */
const SETTLE_MS = 150

type Source = () => MwaFace | undefined | false
const sources = shallowReactive<Source[]>([])
const reaction = ref<MwaFace>()
let reactionTimer: ReturnType<typeof setTimeout> | undefined
let settleTimer: ReturnType<typeof setTimeout> | undefined

/** L'état du moment. Le dernier inscrit l'emporte : un panneau sur son écran, un écran sur une recherche en arrière-plan. */
const state = computed<MwaFace>(() => {
  for (let i = sources.length - 1; i >= 0; i--) {
    const face = sources[i]()
    if (face) return face
  }
  return 'calm'
})

/** Le regard à montrer. */
export const mood = ref<MwaFace>('calm')
watch(
  [reaction, state],
  ([now, calmDown], [before]) => {
    clearTimeout(settleTimer)
    // Une réaction se voit tout de suite, et sa fin aussi.
    if (now || before) mood.value = now ?? calmDown
    else settleTimer = setTimeout(() => (mood.value = state.value), SETTLE_MS)
  },
  { flush: 'sync' },
)

/** À appeler dans le `setup` d'un écran ou d'un panneau : le regard qui va avec ce qu'il montre, ou rien. */
export function useMood(source: Source): void {
  sources.push(source)
  onScopeDispose(() => {
    const i = sources.indexOf(source)
    if (i >= 0) sources.splice(i, 1)
  })
}

/** Réaction brève. */
export function react(face: MwaFace): void {
  clearTimeout(reactionTimer)
  reaction.value = face
  reactionTimer = setTimeout(() => (reaction.value = undefined), REACTION_MS)
}

// Tout ajout à la collection, d'où qu'il vienne. Pendant l'import d'une liste, l'écran montre plutôt la recherche.
onAddition(() => {
  if (!importRun.value) react('happy')
})
// « Rien trouvé » ou « déjà à toi » ne suit pas sur l'écran d'après ; un ajout, si (il ouvre souvent la fiche).
watch(screenKey, () => {
  if (reaction.value !== 'happy') reaction.value = undefined
})
