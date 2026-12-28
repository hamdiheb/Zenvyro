# 0008. Lint keeps the folders apart, and topics move into modules one at a time

**Status:** accepted. The lint and the first module are built (#185).

## Context

The backend is one application, split by technical layer. Nothing stopped a repository from calling a service, and services and job handlers imported each other. The same value (`HUMAN_MODE`, a queue name, "Conversation not found.") was written down in several files.

## Decision

- `eslint.config.js` lists, for each folder, the folders it may import from. Everything else is an error in `npm run lint`, so also in CI. It uses ESLint's own `no-restricted-imports`, without a plugin.
- A topic can become a module: `src/modules/<name>/`, with all its layers in one folder. Other code imports only `index.js`; `app.js` takes the routers from `routes.js`. `businessConfig` (AI settings, rules, versions) is the first.
- Services ask for background work through `jobs/jobRequests.js` or `jobs/jobQueue.js`, never through a job handler.
- One place for each kind of fixed value: `utils/*Values.js`, `jobs/queueNames.js`, `shared/messages.js`, `authorization/policies.js`, `ai/promptRegistry.js`. A unit test fails when a named text value is defined twice.

## Consequences

- A new folder needs an entry in the list, or a unit test fails.
- For some time there are two layouts side by side. Move the next topic when it is changed anyway, not for its own sake. Conversations is the largest and touches the most, so it goes last.
- Many role checks still sit on the routes (`requireRoleMiddleware`). That is fine while the role alone decides.
