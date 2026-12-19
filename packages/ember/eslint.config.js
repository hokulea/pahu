import ember from '@gossi/config-eslint/ember';
import oxlintMigration from '@gossi/config-eslint/oxlint-migration';
import { defineConfig } from 'eslint/config';

/**
 * Hybrid setup: oxlint + oxfmt cover everything they understand (js, ts, json).
 * ESLint is the fallback for exactly the file types oxlint cannot parse yet:
 * the template-tag files `.gjs` and `.gts`, linting and formatting them.
 *
 * The `files` of these blocks restricts everything the `ember` facade extends
 * (ESLint ANDs the patterns), so its js/ts blocks resolve to nothing and only
 * the gjs/gts parts stay effective. `oxlint-migration` removes the extensions
 * oxlint owns from ESLint's traversal.
 */
export default defineConfig([
  ...oxlintMigration,
  {
    name: 'app/gjs',
    files: ['**/*.gjs'],
    extends: [ember(import.meta.dirname)]
  },
  {
    name: 'app/gts',
    files: ['**/*.gts'],
    extends: [ember(import.meta.dirname)]
  }
]);
