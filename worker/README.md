# Optional text-only previews

The official RIP app uses a free Cloudflare Worker to fetch the available article text (up to 120,000 characters and 750 text blocks, or less if the publisher restricts previews) when you tap a headline (or when optional viewport preloading is enabled). No setup is necessary for readers; the steps below are for operating your own preview service. Photo captions, newsletter prompts, and common promotional elements are filtered out. The extraction is best effort: a page may omit some content or use unsupported markup. It will fall back to the existing publisher-provided summary if it cannot retrieve the preview.

## One-time setup (no coding tools required)

1. Log into the [Cloudflare dashboard](https://dash.cloudflare.com/) and stay on the **Workers Free** plan.
2. Go to **Workers & Pages → Create application → Start with Hello World!**
3. Name the Worker **untracked-preview** and deploy the initial example.
4. Open **Edit code**. Replace the example code with the entire contents of [preview.mjs](preview.mjs) (use the Raw button to copy the file), then click **Deploy**.
5. In the Worker's settings, turn off **Workers Logs**, **invocation logs**, and **traces / observability** if enabled. Do not add paid services.
6. Copy the Worker's address, for example `https://untracked-preview.YOUR-ACCOUNT.workers.dev`. Opening its root should show a small JSON service/version response.
7. In [RIP](https://lexkravitz.github.io/RIP/), open **Settings → Text previews → Advanced: preview service**, paste the address, and select Done.

You can now tap headlines. The preview service uses no account, API key, database, paid model, or browser tracking script. It uses Cloudflare's native streaming HTML parser. Free limits can make some pages unavailable; the app will keep working with the RSS excerpt. Do not upgrade to a paid Workers plan solely to enable this feature.

## Updating an existing Worker

Open **Workers & Pages → untracked-preview → Edit code**, replace the code with the latest [preview.mjs](preview.mjs), and click **Deploy**. Opening the Worker URL should report version 5. Version 5 adds the click-only research figure route and retains the exact-host allowlist for curated news sources in sources.json, with only explicitly approved article-bearing subdomains. The Worker briefly reuses public robots.txt policy files in memory, which can remove one publisher round trip on a warm cache hit. No article text or reader metadata is retained. Personal RSS feeds still use local feed excerpts only.

## Privacy and access

Only the selected article URL is sent via POST to the Worker, after an explicit headline click by default, or for visible headlines when the reader enables optional preloading. The Worker uses fresh outbound requests, does not forward the browser's cookies or referrer, does not store reading histories, does not log them in code, and sets no-store headers. Disable Cloudflare's optional request logging as described above; Cloudflare infrastructure can still process metadata, including network addresses.

The Worker accepts requests from the official GitHub Pages origin, restricts requests to the named publishers, checks robots.txt (reusing successful public policy files for at most five minutes, respecting shorter cache directives), follows only same-publisher redirects, respects snippet restrictions and obvious paywall signals, and limits both page size and preview length. It does not try alternative copies, run site scripts, or circumvent blocks. A missing/blocked/unextractable preview is normal for some publishers. Publisher terms and policies should be respected; remove a source if necessary.

For CLI deployment, the included `wrangler.toml` disables logging and tracing by default. Run `npx wrangler deploy` from this directory after signing into your Cloudflare account. Keep the account on Workers Free. If hosting your own fork, update the allowed origin in the Worker and the frontend endpoint configuration accordingly.


## Research figures (Worker v5)

The Show figures button in a research preview sends only the selected PMCID to the Worker when tapped. The Worker uses the [NLM PMC Article Datasets Cloud Service](https://pmc.ncbi.nlm.nih.gov/tools/pmcaws/) at its fixed public AWS archive, checks version metadata and explicit Creative Commons licenses, and matches numbered JATS figure graphics to that same article version’s media files. It excludes separately credited/restricted figures, non-raster assets, ambiguous published versions, retracted papers, and files without a compatible license. Rights screening is conservative but not a guarantee that every third-party exception is detectable. The reader shows article attribution, archive version and license with links to the original article.

No images are fetched until the reader explicitly taps Show figures. Each request returns at most 10 original JPEG/PNG/WebP images, up to 3 MiB each and 8 MiB in total, with bounded metadata and captions. Images are held in local Blob URLs only while the reader is open. No images, article IDs, or viewer data are logged or stored by the Worker; keep Cloudflare observability disabled. No paid feature or external API key is used. Free-tier CPU, network and size limits may prevent some larger galleries from loading.

RIP is currently free, without ads, and noncommercial. It permits unmodified figures under explicit CC BY, CC BY-SA, CC BY-ND, CC0 and the corresponding noncommercial CC licenses. If operating a commercial fork, disable `ALLOW_NONCOMMERCIAL_FIGURES`, and always honor individual figure licenses and credit lines. Article versions and license restrictions can change; consult the original record.
