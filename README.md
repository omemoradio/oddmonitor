# ODDMONITOR — International Oddities Wire Service

A live monitor for the world's strangest news. Static site (GitHub Pages) + a GitHub Action that pulls odd-news RSS feeds every 20 minutes into `data/news.json`.

- `index.html`, `style.css`, `app.js` — the site (no build step)
- `scripts/fetch_news.py` — fetches the feeds, tags category / place / weird score, keeps an archive of 200 stories
- `.github/workflows/update-news.yml` — runs the fetcher on a schedule and commits changes

Headlines link back to the original publishers. Daily games belong to their creators and open on their own sites unless the creator has allowed embedding (`embed` in `app.js`). Player counts in the games list are demo numbers.

Run locally: `python3 -m http.server` in this folder, then open http://localhost:8000.
