# RIP — Read in Peace

Formerly Untracked News. If you installed the old home-screen shortcut, open the new address and install it again. Browser-local settings use the same storage keys.

**[Launch RIP →](https://lexkravitz.github.io/RIP/)**

A free, simple news reader for people who want to read the news without being tracked, nudged by an algorithm, or sent to paywalled articles.

No account. No ads. No personalized news ranking.

[About RIP](https://lexkravitz.github.io/RIP/?about=1).

## How to use it

- Open **Latest** for a single timeline of news from your enabled topics and My keywords tab, plus papers matching your research interests when Research is enabled. Everything is sorted by publication date, newest first, with duplicates removed. News opens from the last cached snapshot while refreshing in the background. Saved is a separate reading list.
- Tap a headline to read the available text-only article, without common caption, newsletter, topic-tag and related-story clutter. Open the original article on its original website whenever you want.
- Use **Research** to discover and search scientific papers. Open-access papers can have full-text previews and eligible figures; non-open-access papers are labeled and show the public bibliographic abstract with a link to the original paper. The shared research index is cached on your device; use its refresh arrow (or the Latest refresh arrow) to download the latest snapshot. Tap **Show figures** in a research preview to request original numbered images and captions from the licensed NLM PMC Article Datasets archive. Some figures may be unavailable; images are not preloaded. Tap an image to enlarge it.
- Save interesting stories for later. Swipe left or tap × to permanently dismiss a story or paper on this device; Undo reverses an accidental dismissal.
- Drag tabs to rearrange them, or tap × to hide them.
- Open **Settings** to choose topics, create named keyword tabs, customize research interests, and switch publishers on or off. New readers get a short, skippable setup with general news categories and unlimited custom news and research tags. All preferences are stored locally in the browser, without an account or cloud sync. About RIP and the light/dark toggle sit at the top of Settings. The local-data summary shows what is saved; Clear everything removes RIP's saved data and returns to first-time setup.
- Add public HTTPS RSS or Atom feeds you know are free to read. Your browser fetches them directly (no cookies/referrer), so publishers must allow browser access. Personal feeds are cached locally and use RSS excerpts, not the preview Worker.
- Export or import a local JSON settings file to move preferences, custom feeds, bookmarks and dismissals between devices.

## Put it on your phone

Open the app in your usual browser, go to Settings, and select **Install shortcut**. Follow the instructions to add the icon to your home screen. It works as a web app; no app store or account is needed.

## How private is it?

Your settings, keyword searches, custom feeds, saved stories, dismissals, and last reading position in each tab stay on your device. Everyone gets the same public list of headlines. There are no analytics scripts, tracking cookies, remotely loaded ads, or personalized recommendations.

By default, the text-preview service sends the selected article URL to a Cloudflare Worker only when you open a preview. Optionally enable **Preload visible headlines** in Settings to fetch up to 30 visible headlines per day on this browser ahead of time and keep the results briefly in browser memory. A count and UTC date are stored on this browser to limit speculative requests, without storing any article URLs in that count. This sends those article URLs before you tap; disable preloading to return to click-only requests. Non-open-access research previews use only the abstract from the shared index, with no Worker request. Text previews are enabled by default, but preloading is off by default. Disable text previews in Settings to use only local RSS excerpts. It does not keep a chronological reading history or send your browser cookies to the publisher. Show figures sends the selected research paper’s PMC ID to the Worker only when requested, and the images are released when the reader closes. Cloudflare and other hosting infrastructure may still process network metadata. The original publisher's privacy policies apply when you visit its page.

The app collects up to 4,500 recent headlines from a curated list of generally free-to-read publishers, with coverage reserved for smaller specialty feeds. An obscure custom tag may still have no matches. It does not bypass paywalls. If a preview isn't available, you'll see the publisher-provided excerpt and can decide whether to open the original. Research uses a limited, regularly refreshed index of open-access papers and public abstracts, not the entire scholarly literature.

## For developers

The app runs on GitHub Pages. Scheduled GitHub Actions collect public RSS/Atom feeds, open-access research metadata and public bibliographic abstracts. Search and filtering run in the browser. Custom news tabs match the curated headline index (including publisher categories and specialist feeds), not the entire web. The preview Worker v5 supports all curated publisher domains and selected exact article subdomains. Whether a full preview is available depends on the publisher's access rules and page structure; RIP falls back to the publisher-supplied excerpt. Worker v5 also retrieves eligible licensed research figures from the official PMC Cloud Service, not publisher webpages. Deploy the updated Worker from worker/preview.mjs. All devices download the same bounded public index; adding custom tags never requests their keywords from a remote service.

- [Source list](sources.json)
- [Optional text-preview Worker: setup instructions](worker/README.md)
- [News collection script](scripts/update_feed.py)
- [Research collection script](scripts/update_research.py)

To run locally from a clone of this repository:

```sh
python3 -m unittest discover -s tests -v
node --test tests/*.js
python3 scripts/update_feed.py
python3 scripts/update_research.py
python3 -m http.server --directory site 8080
```

Visit [http://localhost:8080](http://localhost:8080). The collectors use Python's standard library. To publish a fork, enable GitHub Pages with GitHub Actions as its source and run **Refresh and publish RIP**.

Article text belongs to its publishers. The app is a link and preview reader, not an article mirror; publisher access restrictions and content-use policies take precedence.


