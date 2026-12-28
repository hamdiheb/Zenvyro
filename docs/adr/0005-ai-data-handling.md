# 0005. What we send to an AI provider, and how long we keep it

**Status:** accepted, built. The legal texts about it are still open (#204).

## Context

Replies are reviewed and written by a model of another company. Customers' messages can hold personal data.

## Decision

- One place talks to a provider: `src/ai/aiClient.js`, built once by the container (0007). Other code cannot import an adapter (`tests/unit/aiBoundary.test.js`).
- We send what the task needs: the latest messages, the business's rules and settings, and matching articles. For a question about an order of a customer whose identity is proven, also that order's facts.
- Requests ask for providers that do not store inputs or train on them (`data_collection: deny`).
- Prompts and answers are kept in `ai_runs` for 30 days, to look into complaints. After that only the counts, the cost and the version numbers stay.
- They are part of a customer's data export, and are deleted with the customer.
- The chat tells visitors that replies may be written by AI.

## Consequences

- We cannot look at a prompt that is older than 30 days.
- Free text is not masked before it is sent. A customer who types a card number sends it to the provider too. Masking would be a new decision.
- Another provider is one new adapter, but its storage and training terms have to be checked first.
