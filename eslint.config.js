import react from 'eslint-plugin-react'
import globals from 'globals'

// Los comentarios `eslint-disable react-hooks/...` del código necesitan que la regla exista; aquí es un vacío.
const noop = { meta: { schema: [] }, create: () => ({}) }
const reactHooks = { rules: { 'exhaustive-deps': noop, 'rules-of-hooks': noop } }

// Revisión mínima y deliberada: solo atrapa nombres sin definir (el tipo de error que compila bien
// pero rompe una sección entera al abrirla). No impone estilo. Se corre con `npm run check`.
export default [
  { linterOptions: { reportUnusedDisableDirectives: 'off' } },
  {
    files: ['src/**/*.{js,jsx}'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      parserOptions: { ecmaFeatures: { jsx: true } },
      globals: { ...globals.browser, __BUILD_ID__: 'readonly' },
    },
    plugins: { react, 'react-hooks': reactHooks },
    rules: { 'no-undef': 'error', 'react/jsx-uses-vars': 'error', 'react/jsx-no-undef': 'error' },
  },
]
