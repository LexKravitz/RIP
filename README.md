# NewsReader

A personal, privacy-first news reader. No account, ads, analytics, cookies, third-party scripts, remote fonts, or hotlinked images. Every visitor receives the same static feed snapshot; ranking, preferences, explicit bookmarks and dismissals live only in their browser. No click or reading-time monitoring.

- Browse a ranked **For you** feed, a chronological **Latest** feed, and topics.
- Tune interests, add preferred/ignored keywords, and disable publishers under Settings.
- Only curated public, generally free-to-read RSS/Atom feeds are ingested. The collector stores titles, short publisher-provided descriptions, links, and dates; it does not scrape article bodies or bypass paywalls.
- Links must belong to the allowlisted publisher domain; known tracking query parameters are stripped and links open without a referrer. The host and publisher may still log their own traffic. A publisher can change its access policy; remove such a source in Settings.
- Sources and collection can be audited in `sources.json` and `scripts/update_feed.py`. Source errors are visible in the app. A last-good cache retains recent stories during outages.
- GitHub Pages is public by design. No personal preferences or reading history are committed into this repository.

## Deploy

In the repository settings, choose **Pages → Build and deployment → Source → GitHub Actions**. Then run the **Refresh and publish NewsReader** workflow (or push to main). It updates at roughly hourly intervals, subject to GitHub Actions scheduling and inactivity policies.

## Run locally

```sh
python3 -m unittest discover -s tests -v
python3 scripts/update_feed.py
python3 -m http.server --directory site 8080
```

Open http://localhost:8080. The collector uses only Python's standard library.

## Content

Articles belong to their publishers. NewsReader is a personal link-and-headline reader, not a mirror of article bodies. A source-specific terms or access change should result in removal from the allowlist, not an attempt to circumvent it.
