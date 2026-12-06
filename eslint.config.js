// Vérificateur de code (ESLint) : erreurs probables, code mort, bonnes pratiques Vue et TypeScript.
// La mise en forme (espaces, guillemets, longueur des lignes) est laissée à Prettier.
import js from '@eslint/js'
import prettier from 'eslint-config-prettier'
import vue from 'eslint-plugin-vue'
import globals from 'globals'
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', 'node_modules/**', 'dev-dist/**', 'public/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/recommended'],
  {
    files: ['**/*.vue'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
  },
  {
    languageOptions: { globals: { ...globals.browser, ...globals.node, __APP_VERSION__: 'readonly' } },
    rules: {
      // Variables inutilisées : erreur, sauf celles qui commencent par « _ » (paramètres imposés).
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrors: 'none' }],
      // Composants d'un seul mot (App, T) : voulus.
      'vue/multi-word-component-names': 'off',
      // TypeScript vérifie déjà les noms inconnus (et connaît les types du navigateur, que ESLint ignore).
      'no-undef': 'off',
      // Propriétés facultatives de TypeScript : « absente » est une valeur voulue.
      'vue/require-default-prop': 'off',
      // Le texte français est la clé de traduction : t('…') dans les gabarits est normal.
      'vue/no-v-html': 'error',
    },
  },
  prettier,
)
