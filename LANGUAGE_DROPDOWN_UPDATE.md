# Heraclaus Studio — Dropdown & Language Synchronization Update

## Included
- A shared premium dropdown style (`site-ui.css`) applied to native select controls across all HTML pages.
- Consistent dropdown dimensions, arrow, border, surface, hover/focus/disabled states, and mobile sizing.
- Shared language state retained in `heraclaus_lang`, with non-destructive body class handling.
- Cross-tab and browser back/forward cache language reconciliation.
- Dynamic select options with `data-en` / `data-id` are synchronized automatically, including options inserted later.
- All pages share one `heraclaus_lang` preference; cross-tab changes and browser back/forward restoration are reconciled.
- Explicitly bilingual values remain independent: an empty selected-language field is not replaced with text from the other language.
- Added bilingual labels for the catalog category filter, server link type, release addon selector placeholder, and checkout currency selector.
- Completed Minecraft Bedrock category localization on the changelog filter.
- Fixed legacy bilingual text parsing so an explicitly blank translation does not borrow the other language.
- Fixed changelog title selection so newly bilingual rows do not fall back to another language when that side is intentionally blank.

## Database
No database schema change. No SQL migration required.

## Deployment
Replace the website files with this archive. Deploy the API only if your current deployment process requires it for unrelated pending changes; this update contains no API or database changes.
