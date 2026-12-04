# 7UP BET

Static sportsbook preview (GlobalBet-style clone) wired to the futballBackend API.

## Run locally

```bash
python3 serve.py
```

Serves `dist/` on http://localhost:8099 and proxies `/api/*` to the canonical
backend (`futballbackend-production-15ee.up.railway.app`) same-origin.

## Layout

- `dist/` — the built site (index.html, css, js, img). Team crests live in
  `dist/img/logos/` (100 transparent WebP badges for the admin/random games).
- `src/` — the original page sources the build was assembled from.
- `serve.py` — single-file preview server + API proxy.

Admin-created games get generated lineups/stats/H2H in the match-details page,
and the signup flow mirrors the main repos' two-step AccountAuth.
