# OmniLocal AI — Static Website

Zero-backend, zero-tracker, zero-CDN static landing page ready for **GitHub Pages** or **Cloudflare Pages**.

## Structure

- `index.html` — Semantic HTML5 landing page (EN default with instant EN/IT toggle)
- `styles.css` — Responsive dark theme inspired by OmniLocal's `Cosmos` and `Dark Forest` palettes
- `app.js` — Client-side EN/IT localization, screenshot showcase tabs, keyboard navigation, lightbox, copy button, and mobile menu
- `assets/` — Optimized WebP screenshots from `omnilocal.ai/docs/screenshots/` and app icon assets
- `.nojekyll` — Disables Jekyll processing on GitHub Pages
- `_headers` — Security & caching headers for Cloudflare Pages

## Deploy

### GitHub Pages
Publish the `website/` folder (directly via GitHub Actions `actions/upload-pages-artifact` with `path: website`, or copy its contents to your `gh-pages` branch).

### Cloudflare Pages
Create a Pages project connected to your repo with:
- **Build command:** *(empty — pure static site)*
- **Build output directory:** `website`

## Local Preview

```bash
python -m http.server 4173 --directory website
```

Then open `http://127.0.0.1:4173`.
