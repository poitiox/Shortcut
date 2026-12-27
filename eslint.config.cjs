const js = require('@eslint/js')
const globals = require('globals')

module.exports = [
  { ignores: ['dist/**', 'data/**', 'coverage/**', '.build/**', '.test-results/**'] },
  js.configs.recommended,
  {
    files: ['src/**/*.js'],
    languageOptions: {
      sourceType: 'script',
      globals: { ...globals.browser, atlas: 'readonly' },
    },
    rules: {
      // Classic scripts expose top-level declarations to the other scripts on the page.
      'no-unused-vars': ['error', { vars: 'local' }],
    },
  },
  {
    files: ['*.cjs', 'tools/**/*.cjs', 'tests/**/*.{js,cjs}'],
    languageOptions: { sourceType: 'commonjs', globals: globals.node },
  },
  {
    files: ['tests/viewport.cjs'],
    languageOptions: { globals: globals.browser },
  },
]
