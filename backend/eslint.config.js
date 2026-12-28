// ESLint flat config. Enforces the naming standards in ROADMAP.md section 5b:
// no abbreviations or single-letter names (only `id` is allowed as a short name) and camelCase identifiers.
import eslintJavaScript from '@eslint/js';
import globals from 'globals';

// Who may import what inside src (#185). Each folder lists the other folders it may use; anything else is an error.
// Reading downwards: routes -> controllers -> services -> repositories -> db. Entry points (app.js, server.js,
// worker.js), bootstrap/ and jobs/jobHandlers.js put things together. mcp/ stands on its own.
const PLAIN = ['config', 'data', 'shared', 'utils'];
const PLATFORM = [...PLAIN, 'db', 'observability', 'repositories'];
const ALLOWED_IMPORTS = {
  utils: ['data', 'shared'],
  shared: [],
  data: [],
  config: ['shared', 'utils'],
  observability: ['shared'],
  'db': ['config', 'observability', 'shared'],
  repositories: PLAIN,
  validation: ['shared', 'utils'],
  authorization: ['shared', 'utils'],
  'ai': PLATFORM,
  enforcement: ['ai', 'shared', 'utils'],
  autopilot: [...PLATFORM, 'ai'],
  integrations: ['shared', 'utils'],
  email: [...PLATFORM, 'jobs'],
  rateLimiting: PLATFORM,
  lifecycle: ['observability'],
  services: [...PLATFORM, 'ai', 'authorization', 'email', 'integrations', 'jobs', 'modules', 'rateLimiting'],
  jobs: [...PLATFORM, 'ai', 'authorization', 'autopilot', 'email', 'integrations', 'modules', 'services'],
  realtime: [...PLATFORM, 'services'],
  middleware: [...PLATFORM, 'services', 'validation'],
  controllers: ['config', 'modules', 'services', 'shared', 'utils'],
  routes: ['controllers', 'middleware', 'modules', 'observability', 'rateLimiting', 'services', 'shared', 'utils', 'validation'],
  modules: [...PLATFORM, 'authorization', 'middleware', 'modules', 'services', 'validation'],
};

const ONLY_PUBLIC_MODULE_FILES = {
  regex: String.raw`^(?:\.\./)+modules/[^/]+/(?!index\.js$)`,
  message: 'Import a module through its index.js.',
};
// The *Job.js files use the services, so a service that imported one would close a circle.
const ONLY_JOB_REQUESTS = {
  regex: String.raw`^(?:\.\./)+jobs/(?!(?:jobQueue|jobRequests|queueNames)\.js$)`,
  message: 'Ask for background work through jobs/jobRequests.js or jobs/jobQueue.js.',
};

const boundaryRules = Object.entries(ALLOWED_IMPORTS).map(([folder, allowedFolders]) => {
  const otherFolders = [...Object.keys(ALLOWED_IMPORTS), 'bootstrap', 'mcp'].filter(
    (name) => name !== folder && !allowedFolders.includes(name),
  );
  return {
    files: [`src/${folder}/**/*.js`],
    rules: {
      'no-restricted-imports': ['error', {
        patterns: [
          {
            regex: String.raw`^(?:\.\./)+(?:${otherFolders.join('|')})/`,
            message: `src/${folder} may only import from: ${allowedFolders.join(', ') || 'nothing else'} (eslint.config.js).`,
          },
          { regex: String.raw`^(?:\.\./)+(?:app|server|worker)\.js$`, message: 'Nothing imports an entry point.' },
          ONLY_PUBLIC_MODULE_FILES,
          ...(folder === 'jobs' ? [] : [ONLY_JOB_REQUESTS]),
        ],
      }],
    },
  };
});

export default [
  {
    ignores: ['node_modules/**', 'coverage/**'],
  },
  eslintJavaScript.configs.recommended,
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
        ...globals.jest,
      },
    },
    rules: {
      'id-length': ['error', { min: 3, exceptions: ['id'] }],
      // Database rows use snake_case column names (business_id); property access is exempt.
      camelcase: ['error', { properties: 'never' }],
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'always'],
      'prefer-const': 'error',
    },
  },
  ...boundaryRules,
];
