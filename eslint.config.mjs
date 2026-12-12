import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const js = require('@eslint/js');
const tsPlugin = require('@typescript-eslint/eslint-plugin');

// Every git process sfdx-hardis starts goes through createSimpleGit: it keeps the inherited
// GIT_* environment that simple-git v4 removes by default. Listed again in the startup block
// below, because a later no-restricted-imports entry replaces this one instead of merging.
const simpleGitFactoryRestriction = {
  name: 'simple-git',
  importNames: ['simpleGit'],
  message:
    'Use createSimpleGit() from src/common/utils/simpleGitInstance.ts (or git() from common/utils): a bare simpleGit() drops the inherited GIT_* environment.',
};

// js-yaml 5 reads and writes some YAML differently from js-yaml 4: loadYaml() and dumpYaml() in
// src/common/utils/yamlUtils.ts keep the js-yaml 4 results (test/common/utils/yamlCompat.test.ts).
const jsYamlRestriction = {
  name: 'js-yaml',
  message:
    'Use loadYaml() / dumpYaml() / dumpRepositoryYaml() from src/common/utils/yamlUtils.ts: they keep the js-yaml 4 values and output that existing projects rely on.',
};
const yamlModules = ['src/common/utils/yamlUtils.ts', 'src/common/utils/yamlCompatV4.ts'];

const mochaGlobals = {
  describe: 'readonly',
  it: 'readonly',
  before: 'readonly',
  after: 'readonly',
  beforeEach: 'readonly',
  afterEach: 'readonly',
  context: 'readonly',
  specify: 'readonly',
};

export default [
  {
    ignores: [
      '**/*.cjs/',
      // Custom function fixtures: payloads a deployment action runs in a separate node,
      // python or bash process, not sources of this project. Linting them as project code
      // reports node globals as undefined.
      'test/fixtures/**/scripts/functions/**',
    ],
  },
  js.configs.recommended,
  ...tsPlugin.configs['flat/recommended'],
  {
    linterOptions: {
      reportUnusedDisableDirectives: 'off',
    },
    rules: {
      '@typescript-eslint/explicit-module-boundary-types': 'off',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      'no-useless-assignment': 'off',
      'preserve-caught-error': 'off',
    },
  },
  {
    files: ['src/**/*.ts'],
    ignores: ['src/common/utils/simpleGitInstance.ts', ...yamlModules],
    rules: {
      'no-restricted-imports': ['error', { paths: [simpleGitFactoryRestriction, jsYamlRestriction] }],
    },
  },
  {
    files: ['src/common/utils/simpleGitInstance.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: [jsYamlRestriction] }],
    },
  },
  {
    files: yamlModules,
    rules: {
      'no-restricted-imports': ['error', { paths: [simpleGitFactoryRestriction] }],
    },
  },
  {
    // PERF guard: these modules run before every sf hardis command boots.
    // They must never statically import the heavy common/utils barrel or
    // config/index (1000+ transitive modules: langchain, puppeteer, jira...):
    // that would silently revert the fast WebSocket connection to the VS Code
    // extension. Deferred needs must use dynamic import().
    files: [
      'src/common/websocketClient.ts',
      'src/common/utils/envUtils.ts',
      'src/common/utils/i18n.ts',
      'src/config/constants.ts',
      'src/hooks/init/*.ts',
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [simpleGitFactoryRestriction, jsYamlRestriction],
          patterns: [
            {
              group: ['**/utils/index.js', '**/common/utils/index.js'],
              message:
                'Startup-critical module: do not statically import the heavy utils barrel (use a dynamic import() in the code path that needs it).',
            },
            {
              group: ['**/config/index.js'],
              message:
                'Startup-critical module: import from config/constants.js instead of the heavy config/index.js.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['test/**/*.{ts,cjs,js}'],
    languageOptions: {
      globals: mochaGlobals,
    },
    rules: {
      'no-unused-expressions': 'off',
      '@typescript-eslint/no-unused-expressions': 'off',
      '@typescript-eslint/explicit-function-return-type': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      '@typescript-eslint/require-await': 'off',
      header: 'off',
    },
  },
];
