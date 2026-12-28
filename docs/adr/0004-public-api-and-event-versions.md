# 0004. The public API is versioned in the path, the widget API and events only grow

**Status:** accepted, built (#240).

## Context

Three kinds of clients use the server: our own staff app, the chat widget on other people's websites, and the programs of customers. We deploy the first one ourselves. The other two we cannot update.

## Decision

- **Customer programs** use `/api/v1` with an API key. Inside v1 we only add fields and endpoints. Removing or changing one needs `/api/v2`, with v1 running next to it.
- **The widget** uses `/api/widget`, without a version. The script on the customer's website only opens an iframe that we serve, so the chat itself is always our newest page. A page that is already open can be older for a few hours, so a change must work with the version before it.
- **Realtime events** go only to our own app and widget, and follow the same rule as the widget. They carry no version field.
- **Webhooks** carry ids and states, not whole objects, so there is little to change. New fields may appear, and receivers should ignore what they do not know.

## Consequences

- No version checks in the staff app and the widget.
- The attributes of the embed script (`data-widget-key`, `data-language`) and `window.ZenvyroWidget` are a public contract: old snippets must keep working.
- If realtime events are ever offered to customers, they need a version first.
