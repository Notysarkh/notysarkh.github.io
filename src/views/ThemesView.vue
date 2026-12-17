<script setup lang="ts">
import Icon from '../components/Icon.vue'
import { computed, reactive, ref, watch } from 'vue'
import { buildPlan } from '../classification/engine'
import {
  THEME_COLORS,
  mergeThemeInto,
  themeIdFromName,
  type ClassificationRules,
  type ThemeDef,
  type ThemeSort,
} from '../classification/themes'
import { useLiveQuery } from '../composables/useLiveQuery'
import { db } from '../db/database'
import { mediaInfo, mediaOf } from '../lib/media'
import { PLATFORMS } from '../lib/platforms'
import type { ArtistInfo, Cd } from '../db/types'
import { normalizeText } from '../lib/text'
import { moveCdThemeChoices, resetRules, saveRules } from '../services/classification'
import { currentMedia, rulesFor } from '../services/settings'
import { t } from '../i18n'

// Écran « Thèmes et règles » : renommer, réordonner, fusionner, scinder les thèmes,
// régler les regroupements automatiques et gérer les artistes forcés.
// Chaque modification est enregistrée immédiatement et le plan se met à jour.

// Les règles de l'univers en cours (CD ou livres).
const media = currentMedia()
const info = mediaInfo(media)
const isCd = media === 'cd'
/** Jeux : les thèmes « console » (et « Autres consoles ») se rangent et se retirent dans « Mes consoles » seulement. */
const consoleTheme = (id: string) => media === 'jeu' && (id === 'autres' || PLATFORMS.some((p) => p.id === id))

/** Copie de travail des règles. */
const rules = reactive<ClassificationRules>(JSON.parse(JSON.stringify(rulesFor(media))))
watch(
  () => rulesFor(media),
  (r) => Object.assign(rules, JSON.parse(JSON.stringify(r))),
)
function commit() {
  return saveRules(JSON.parse(JSON.stringify(rules)), media)
}

// Le plan actuel sert à afficher le nombre de CD par thème et les styles présents (pour scinder).
const all = useLiveQuery(() => db.cds.toArray(), [] as Cd[])
const cds = computed(() => all.value.filter((c) => mediaOf(c) === media))
const artistInfos = useLiveQuery(
  async () => new Map((await db.artists.toArray()).map((a) => [a.mbArtistId, a])),
  new Map<string, ArtistInfo>(),
)
const plan = computed(() => buildPlan(cds.value, rulesFor(media), isCd ? artistInfos.value : new Map()))
const countByTheme = computed(() => new Map(plan.value.themes.map((t) => [t.theme.id, t.cds.length])))
const artistNames = computed(() => {
  const m = new Map<string, string>()
  for (const t of plan.value.themes) for (const a of t.artists) m.set(a.key, a.name)
  return m
})

const open = ref<string | null>(null)
const nameOf = (id: string | undefined) => rules.themes.find((t) => t.id === id)?.name ?? '—'

// --- Ordre ---
function move(index: number, delta: number) {
  const j = index + delta
  if (j < 0 || j >= rules.themes.length) return
  const [t] = rules.themes.splice(index, 1)
  rules.themes.splice(j, 0, t)
  void commit()
}

// --- Mots-clés ---
const newKeyword = ref('')
function addKeyword(t: ThemeDef) {
  const k = normalizeText(newKeyword.value)
  if (k && !t.keywords.includes(k)) {
    t.keywords.push(k)
    void commit()
  }
  newKeyword.value = ''
}
function removeKeyword(t: ThemeDef, k: string) {
  t.keywords = t.keywords.filter((x) => x !== k)
  void commit()
}

// --- Fusion : le thème disparaît, ses mots-clés et ses artistes forcés passent dans la cible ---
const mergeTarget = ref('')
function merge(source: ThemeDef) {
  const target = rules.themes.find((t) => t.id === mergeTarget.value)
  if (!target || target.id === source.id) return
  if (!window.confirm(t('Fusionner « {from} » dans « {to} » ?', { from: source.name, to: target.name }))) return
  mergeThemeInto(rules, source.id, target.id)
  void moveCdThemeChoices(source.id, target.id)
  open.value = target.id
  mergeTarget.value = ''
  void commit()
}

// --- Scinder : un nouveau thème reprend certains styles du thème actuel ---
const splitName = ref('')
const splitTags = ref<string[]>([])
/** Les genres/styles présents dans les CD de ce thème, du plus fréquent au moins fréquent. */
function tagsOf(themeId: string): { tag: string; count: number }[] {
  const pt = plan.value.themes.find((x) => x.theme.id === themeId)
  const counts = new Map<string, number>()
  for (const cd of pt?.cds ?? []) {
    for (const tag of new Set([...cd.genres, ...cd.styles].map(normalizeText))) {
      if (tag) counts.set(tag, (counts.get(tag) ?? 0) + 1)
    }
  }
  return [...counts.entries()].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count)
}

/** Refuse un nom déjà utilisé par un autre thème. */
function nameTaken(name: string): boolean {
  const taken = rules.themes.some((th) => normalizeText(th.name) === normalizeText(name))
  if (taken) window.alert(t('Un thème « {name} » existe déjà.', { name }))
  return taken
}

function split(source: ThemeDef, index: number) {
  const name = splitName.value.trim()
  if (!name || !splitTags.value.length || nameTaken(name)) return
  const theme: ThemeDef = {
    id: themeIdFromName(
      name,
      rules.themes.map((t) => t.id),
    ),
    name,
    color: THEME_COLORS[rules.themes.length % THEME_COLORS.length],
    keywords: [...splitTags.value],
    sortBy: 'artiste',
    // Pas de thème parent : tu viens de le créer, il ne doit pas disparaître dans un regroupement automatique.
  }
  source.keywords = source.keywords.filter((k) => !splitTags.value.includes(k))
  rules.themes.splice(index + 1, 0, theme)
  splitName.value = ''
  splitTags.value = []
  open.value = theme.id
  void commit()
}

// --- Ajouter / supprimer ---
const newThemeName = ref('')
function addTheme() {
  const name = newThemeName.value.trim()
  if (!name || nameTaken(name)) return
  rules.themes.push({
    id: themeIdFromName(
      name,
      rules.themes.map((t) => t.id),
    ),
    name,
    color: THEME_COLORS[rules.themes.length % THEME_COLORS.length],
    keywords: [],
    sortBy: 'artiste',
  })
  newThemeName.value = ''
  void commit()
}
function remove(th: ThemeDef) {
  if (
    !window.confirm(
      t('Supprimer le thème « {name} » ? Ses {many} seront reclassés ailleurs (ou « À classer »).', { name: th.name, many: info.many }),
    )
  )
    return
  rules.themes = rules.themes.filter((x) => x.id !== th.id)
  for (const map of [rules.artistOverrides, rules.cdOverrides]) {
    for (const k of Object.keys(map)) if (map[k] === th.id) delete map[k]
  }
  for (const x of rules.themes) if (x.mergeInto === th.id) x.mergeInto = undefined
  void commit()
}

/** Thème parent (regroupement automatique si le thème est trop petit) ; vide = jamais regroupé. */
function setParent(th: ThemeDef, id: string) {
  th.mergeInto = id || undefined
  void commit()
}

// --- Artistes forcés ---
const overrides = computed(() => [
  ...Object.entries(rules.artistOverrides).map(([key, themeId]) => ({ key, themeId, cd: false })),
  ...Object.entries(rules.cdOverrides).map(([key, themeId]) => ({ key, themeId, cd: true })),
])
function removeOverride(o: { key: string; cd: boolean }) {
  delete (o.cd ? rules.cdOverrides : rules.artistOverrides)[o.key]
  void commit()
}

async function reset() {
  if (
    window.confirm(
      t('Revenir aux thèmes et règles par défaut ? Les choix forcés ({creators}) seront oubliés.', { creators: info.creators }),
    )
  ) {
    await resetRules(media)
  }
}

// Libellés en français, traduits à l'affichage.
const SORTS: Record<ThemeSort, string> =
  media === 'jeu'
    ? {
        artiste: 'Éditeur (A → Z), puis date',
        titre: 'Titre (A → Z)',
        compositeur: 'Compositeur (A → Z), puis date',
        serie: 'Titre (A → Z)',
      }
    : media === 'video'
      ? {
          artiste: 'Réalisateur (A → Z), puis date',
          titre: 'Titre (A → Z)',
          compositeur: 'Compositeur (A → Z), puis date',
          serie: 'Titre (A → Z) ; les saisons d’une série ensemble',
        }
      : isCd
        ? {
            artiste: 'Artiste (A → Z), puis albums par date',
            titre: 'Titre de l’album (A → Z)',
            compositeur: 'Compositeur (A → Z), puis date',
            serie: 'Série (A → Z), puis numéro',
          }
        : {
            artiste: 'Auteur (nom de famille, A → Z), puis date',
            titre: 'Titre (A → Z)',
            compositeur: 'Compositeur (A → Z), puis date',
            serie: 'Série (A → Z), puis tome ; albums isolés au nom de l’auteur',
          }
</script>

<template>
  <main class="page stack">
    <RouterLink to="/classement" class="small">{{ t('← Retour au classement') }}</RouterLink>
    <h1>
      {{ t('Thèmes et règles') }} <span class="muted small">· <Icon :name="info.icon" /> {{ info.label }}</span>
    </h1>
    <p v-if="media === 'jeu'" class="notice small row">
      <span class="grow">{{ t('Les consoles et leur ordre se règlent dans « Mes consoles ».') }}</span>
      <RouterLink class="btn btn-small" to="/consoles"><Icon name="game" /> {{ t('Mes consoles') }}</RouterLink>
    </p>

    <!-- Réglage rare : replié, la liste des thèmes passe en premier (revue du 17/12/2026). -->
    <details class="card group">
      <summary>
        {{ t('Regroupements automatiques') }}
        <span class="muted small"
          >({{ t('{n} thèmes max', { n: rules.maxThemes }) }} · {{ t('au moins {n} par thème', { n: rules.minCdsPerTheme }) }})</span
        >
      </summary>
      <div class="stack group-body">
        <div class="form-grid">
          <label class="field">
            {{ t('Nombre maximum de thèmes') }}
            <input v-model.number="rules.maxThemes" type="number" min="3" max="30" @change="commit" />
          </label>
          <label class="field">
            {{ t('Minimum de {many} par thème', { many: info.many }) }}
            <input v-model.number="rules.minCdsPerTheme" type="number" min="0" max="100" @change="commit" />
          </label>
        </div>
        <p class="small muted">
          {{
            t('Un thème trop petit est regroupé dans son « thème parent » (choisi dans sa fiche ci-dessous). Sans parent, jamais regroupé.')
          }}
        </p>
        <label v-if="isCd" class="row small">
          <input v-model="rules.frenchTheme" type="checkbox" @change="commit" />
          {{
            t(
              'Thème « Musique française » : les artistes qui chantent en français, quel que soit leur genre (sauf classique, BO, enfants, compilations)',
            )
          }}
        </label>
      </div>
    </details>

    <h2>{{ t('Thèmes, dans l’ordre de rangement') }}</h2>
    <p class="small muted">
      {{ t('Cet ordre est celui des meubles. Les « mots-clés » sont les genres et styles qui mènent à un thème.') }}
    </p>

    <ul class="themes">
      <li v-for="(th, i) in rules.themes" :key="th.id" class="card theme" :style="{ borderLeftColor: th.color }">
        <div class="row head">
          <input v-model="th.color" type="color" class="color" :aria-label="t('Couleur de {name}', { name: th.name })" @change="commit" />
          <input v-model="th.name" class="grow name" :aria-label="t('Nom du thème {name}', { name: th.name })" @change="commit" />
          <span class="muted small count">{{ countByTheme.get(th.id) ?? 0 }} {{ info.many }}</span>
          <template v-if="!consoleTheme(th.id)">
            <button class="btn btn-small" :disabled="i === 0" :aria-label="t('Monter')" @click="move(i, -1)">↑</button>
            <button class="btn btn-small" :disabled="i === rules.themes.length - 1" :aria-label="t('Descendre')" @click="move(i, 1)">
              ↓
            </button>
          </template>
          <button class="btn btn-small" :aria-expanded="open === th.id" @click="open = open === th.id ? null : th.id">
            {{ open === th.id ? t('Fermer') : t('Modifier') }}
          </button>
        </div>

        <div v-if="open === th.id" class="stack body">
          <div class="form-grid">
            <label class="field">
              {{ t('Ordre des {many} dans ce thème', { many: info.many }) }}
              <select v-model="th.sortBy" @change="commit">
                <option v-for="(label, key) in SORTS" :key="key" :value="key">{{ t(label) }}</option>
              </select>
            </label>
            <label class="field">
              {{ t('Thème parent (si trop petit)') }}
              <select :value="th.mergeInto ?? ''" @change="setParent(th, ($event.target as HTMLSelectElement).value)">
                <option value="">{{ t('Jamais regroupé') }}</option>
                <option v-for="o in rules.themes.filter((x) => x.id !== th.id)" :key="o.id" :value="o.id">{{ o.name }}</option>
              </select>
            </label>
          </div>

          <div>
            <p class="small muted label">{{ t('Mots-clés ({n})', { n: th.keywords.length }) }}</p>
            <p v-if="th.special === 'compilations'" class="small muted">
              {{ t('Ce thème reçoit automatiquement les compilations multi-artistes.') }}
            </p>
            <div class="chips-wrap">
              <span v-for="k in th.keywords" :key="k" class="kw">
                {{ k }}
                <button :aria-label="t('Retirer {title}', { title: k })" @click="removeKeyword(th, k)">×</button>
              </span>
            </div>
            <form class="row add" @submit.prevent="addKeyword(th)">
              <input v-model="newKeyword" class="grow" :placeholder="t('Ajouter un genre ou style (ex. shoegaze)')" />
              <button class="btn btn-small" type="submit">{{ t('Ajouter') }}</button>
            </form>
          </div>

          <details>
            <summary class="small">
              <strong>{{ t('Scinder ce thème') }}</strong>
            </summary>
            <p class="small muted">
              {{
                t('Coche les styles à sortir de « {name} » et nomme le nouveau thème : les artistes de ces styles y passeront.', {
                  name: th.name,
                })
              }}
            </p>
            <div class="chips-wrap">
              <label v-for="x in tagsOf(th.id)" :key="x.tag" class="kw pick">
                <input v-model="splitTags" type="checkbox" :value="x.tag" />
                {{ x.tag }} <span class="muted">({{ x.count }})</span>
              </label>
              <span v-if="!tagsOf(th.id).length" class="small muted">{{
                t('Aucun {one} dans ce thème pour l’instant.', { one: info.one })
              }}</span>
            </div>
            <form class="row add" @submit.prevent="split(th, i)">
              <input v-model="splitName" class="grow" :placeholder="t('Nom du nouveau thème (ex. Punk)')" />
              <button class="btn btn-small" type="submit" :disabled="!splitName.trim() || !splitTags.length">
                {{ t('Créer ce thème') }}
              </button>
            </form>
          </details>

          <div v-if="!consoleTheme(th.id)" class="row">
            <select v-model="mergeTarget" class="grow" :aria-label="t('Fusionner {name} dans…', { name: th.name })">
              <option value="">{{ t('Fusionner dans…') }}</option>
              <option v-for="o in rules.themes.filter((x) => x.id !== th.id)" :key="o.id" :value="o.id">{{ o.name }}</option>
            </select>
            <button class="btn btn-small" :disabled="!mergeTarget" @click="merge(th)">{{ t('Fusionner') }}</button>
            <button class="btn btn-small btn-danger" @click="remove(th)">{{ t('Supprimer') }}</button>
          </div>
        </div>
      </li>
    </ul>

    <form class="row" @submit.prevent="addTheme">
      <input v-model="newThemeName" class="grow" :placeholder="t('Nom d’un nouveau thème')" />
      <button class="btn" type="submit">{{ t('+ Ajouter un thème') }}</button>
    </form>

    <section class="card stack">
      <h2>{{ t('Choix forcés : {creators} ({n})', { creators: info.creators, n: overrides.length }) }}</h2>
      <p v-if="!overrides.length" class="small muted">
        {{
          isCd
            ? t('Aucun. Pour forcer un artiste, choisis son thème dans l’écran Classement.')
            : t('Aucun. Pour forcer un auteur ou une série, choisis son thème dans l’écran Classement.')
        }}
      </p>
      <ul class="plain">
        <li v-for="o in overrides" :key="o.key" class="row small">
          <span class="grow">
            <strong>{{ artistNames.get(o.cd ? `cd:${o.key}` : o.key) ?? o.key }}</strong> → {{ nameOf(o.themeId) }}
          </span>
          <button class="btn btn-small" @click="removeOverride(o)">{{ t('Annuler') }}</button>
        </li>
      </ul>
    </section>

    <button class="btn btn-danger" @click="reset">{{ t('Revenir aux réglages par défaut') }}</button>
  </main>
</template>

<style scoped>
.themes {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.theme {
  border-left: 6px solid;
  padding: 10px;
}
.head {
  flex-wrap: nowrap;
}
.color {
  width: 46px;
  min-height: 46px;
  padding: 2px;
  flex: none;
}
.name {
  min-width: 0;
  font-weight: 600;
}
.count {
  white-space: nowrap;
}
.body {
  margin-top: 12px;
}
.label {
  margin: 0 0 6px;
}
.chips-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.kw {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 4px 2px 10px;
  border-radius: 999px;
  background: var(--surface-2);
  font-size: 0.8rem;
}
.kw button {
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 1rem;
  cursor: pointer;
  padding: 0 6px;
}
.kw.pick {
  padding-right: 10px;
  cursor: pointer;
}
.kw.pick input {
  width: 16px;
  height: 16px;
}
.add {
  margin-top: 8px;
}
.plain {
  list-style: none;
  padding: 0;
  margin: 0;
}
@media (max-width: 480px) {
  .head {
    flex-wrap: wrap;
  }
  .name {
    flex: 1 1 60%;
  }
}
</style>
