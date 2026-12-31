# Untracked News

A personal, privacy-first news reader. No account, ads, analytics, cookies, third-party scripts, remote fonts, or hotlinked images. Every visitor receives the same static feed snapshot; preferences, explicit bookmarks and dismissals live only in their browser. No click or reading-time monitoring.

- Browse chronological **Latest** news, topic tabs, keyword matches and saved stories. No personalized news ranking.
- **Research** searches a local, daily-refreshed scholarly index of open-access PMC articles across several scientific fields, including a deeper neuroscience collection. Create up to ten research topics in Settings with your own keywords and synonyms, choose any topic or their intersection, or search titles, authors, journals and abstract terms; sort by relevance, date, or citation count. The collection uses fixed Europe PMC queries; interactive searches never leave your browser. It is a bounded index, not a complete scholarly search engine.
- Choose visible topic tabs, drag topic handles or the main navigation tabs to reorder, use × to hide tabs (Latest always remains available), add keyword filters and excluded keywords (matching stories appear in My keywords), customize research interests, and disable publishers under Settings. All changes stay on the current browser/device.
- Only curated public, generally free-to-read RSS/Atom feeds are ingested. The collector stores titles, short publisher-provided descriptions, links, and dates; it does not scrape article bodies or bypass paywalls.
- Links must belong to the allowlisted publisher domain; known tracking query parameters are stripped and links open without a referrer. The host and publisher may still log their own traffic. A publisher can change its access policy; remove such a source in Settings.
- Sources and collection can be audited in `sources.json` and `scripts/update_feed.py`. Source errors are visible in the app. A last-good cache retains recent stories during outages.
- GitHub Pages is public by design. No personal preferences or reading history are committed into this repository.

## Install on a phone

Choose **Install shortcut** at the top of Settings, or open https://lexkravitz.github.io/UntrackedNews/?install=1 for installation instructions. Compatible browsers show their own native install prompt. Firefox on Android uses its Install or Add to Home screen menu; iOS browsers use the Share menu if installation is supported. Users remain in their current browser. The manifest and original app icons provide a standalone web app. A scoped service worker caches only public app assets and previously downloaded feed snapshots for offline access; no personal preferences are uploaded. Opening publisher articles still requires a connection.

## Deploy

In the repository settings, choose **Pages → Build and deployment → Source → GitHub Actions**. Then run the **Refresh and publish Untracked News** workflow (or push to main). It updates at roughly hourly intervals, subject to GitHub Actions scheduling and inactivity policies.

## Run locally

```sh
python3 -m unittest discover -s tests -v
python3 scripts/update_feed.py
python3 scripts/update_research.py
python3 -m http.server --directory site 8080
```

Open http://localhost:8080. The collector uses only Python's standard library.

## Content

Articles belong to their publishers. Untracked News is a personal link-and-headline reader, not a mirror of article bodies. A source-specific terms or access change should result in removal from the allowlist, not an attempt to circumvent it.
