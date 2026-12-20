# Adding New Addon Documentation

1. Create a new file `docs-data/<addon-slug>.js` that pushes an addon object into `window.HERA_DOCS_ADDONS` using the same structure as `docs-data/admin-suite.js`.
2. Add `<script src="docs-data/<addon-slug>.js"></script>` inside `docs.html` before the main inline script.
3. Reload `docs.html` — the new addon automatically appears in the Addon Switcher dropdown, live search, sidebar navigation, TOC, and `#<addon-slug>/<page-id>` deep links.
