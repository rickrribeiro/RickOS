// Lint direcionado (Fase 5, Onda 6): só o que o typecheck não pega e já causou bug aqui, promessas sem tratamento
// (um throw que escapa de um timer ou de um handler sem await derruba ou some calado). Com tipos (project service).
// Não é um guia de estilo: regra nova só com motivo concreto.
import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist/**', 'dist-server/**', 'dist-electron/**', 'release/**', 'node_modules/**', 'experiments/**', 'masterclass_games/**', '**/*.js', '**/*.mjs', '**/*.cjs'] },
  {
    files: ['server/**/*.ts', 'shared/**/*.ts', 'electron/**/*.ts', 'src/**/*.{ts,tsx}', 'scripts/**/*.ts'],
    languageOptions: { parser: tseslint.parser, parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname } },
    // react-hooks não está instalado, mas o código já tem diretivas para ele: regra vazia só para resolvê-las
    plugins: { '@typescript-eslint': tseslint.plugin, 'react-hooks': { rules: { 'exhaustive-deps': { create: () => ({}) } } } },
    // diretivas antigas de outras regras (de quando havia outro lint) ficam: não são assunto deste lint
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      '@typescript-eslint/no-floating-promises': [
        'error',
        // describe/it/test do node:test devolvem promessa que o próprio runner acompanha
        { allowForKnownSafeCalls: [{ from: 'package', package: 'node:test', name: ['describe', 'it', 'test', 'suite', 'before', 'after', 'beforeEach', 'afterEach'] }] }
      ]
    }
  },
  // Front: 202 promessas soltas antigas (cargas de store em useEffect, sobretudo). Aviso + teto em `npm run lint`
  // (--max-warnings): o número só desce. Servidor, shared, electron e scripts: erro, zero.
  { files: ['src/**/*.{ts,tsx}'], rules: { '@typescript-eslint/no-floating-promises': 'warn' } }
)
