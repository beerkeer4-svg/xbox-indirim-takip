# Xbox İndirim Takip (Xbox Deals Tracker)

![License: MIT](https://img.shields.io/badge/license-MIT-blue)
![Manifest V3](https://img.shields.io/badge/manifest-v3-green)
![No dependencies](https://img.shields.io/badge/dependencies-0-brightgreen)

A Chrome extension that turns the Turkish Xbox store into a proper deal tracker:
multi-criteria sorting right on the store page, critic scores, playtime data,
price history, and notifications when a watched game drops.

No account, no backend, no analytics. Everything runs locally in your browser.

> The UI is in Turkish because it was built for the `tr-TR` Xbox store.
> The code and docs are in English.

## Features

- **Sort on the real store page.** Adds a control bar to `xbox.com/tr-TR/games/*`
  so you can sort by discount, price, Metacritic/OpenCritic score, Xbox star
  rating, release date, playtime and more - without leaving the page.
- **Load everything at once.** One click expands every lazy-loaded result
  instead of scrolling forever.
- **Review scores.** Metacritic, OpenCritic, plus IGN and Eurogamer scores pulled
  from OpenCritic's outlet list.
- **Playtime.** HowLongToBeat main-story / completionist hours.
- **Steam cross-check.** Detects games that ship with Turkish support on Steam
  but are not listed as Turkish on the Xbox page ("Gizli TR" tab).
- **Game Pass badge.** Marks titles included in a subscription tier.
- **Deal dashboard.** Tabs for current deals, upcoming estimated sales, hidden
  Turkish support, watchlist, everything and hidden items.
- **Price history.** Step chart per game, all-time low badge (gold), current
  price, normal price and the recorded low with its date.
- **Cart budget.** Put games in a separate cart, total them up against a budget
  and get suggestions for what fits.
- **Sale end countdown** and estimated future sale dates based on past patterns.
- **Watchlist and notifications.** Get a Chrome notification when a tracked game
  drops below your threshold.
- **Keyboard + mouse (KBM) badge.** Games confirmed to support mouse and keyboard
  on Xbox, sourced from the PureXbox compatibility guide.
- Dark mode that follows the store theme.

## Install

### From the Chrome Web Store

Not published yet. Until the listing is live, install from source below.

### From source (unpacked)

1. Clone the repository.
2. Copy `keys.example.js` to `keys.js` and fill in your own read keys for
   Metacritic and OpenCritic (see [Development](#development)). The extension
   works without them - review scores are just skipped.
3. Open `chrome://extensions`, enable **Developer mode**.
4. Click **Load unpacked** and select the repository folder.
5. Open <https://www.xbox.com/tr-TR/games/all-games> and the toolbar appears.

## Development

There is no build step. The extension is plain MV3 JavaScript, CSS and HTML -
edit a file, hit **Reload** on `chrome://extensions`, done.

```
manifest.json      MV3 manifest (v1.15.x)
background.js      service worker: catalog sync, price history, review/playtime cache
content.js         in-page bar on xbox.com game listings
content.css        styles for the injected UI
deals.html/.js     dashboard: deals, upcoming, secret TR, watchlist, cart
popup.html/.js     toolbar popup
options.html/.js   settings
shared.js          helpers shared by the service worker and content scripts
purexbox.js        parses the KBM compatibility guide
mnk.json           cached KBM game list
sales-calendar.json, passes.json   seasonal sale dates and subscription tiers
CHANGELOG.md       release notes, one entry per version
```

### Keys

`keys.js` holds two third-party read keys and is **git-ignored**:

| Key | Used for |
| --- | --- |
| `metacritic` | Metacritic search API |
| `opencritic` | OpenCritic game API (Bearer token) |

Copy `keys.example.js` to `keys.js` and fill them in. Missing keys are handled
gracefully: the review columns stay empty.

### Data sources

`emerald.xboxservices.com` (Xbox storefront API), `metacritic.com`,
`api.opencritic.com`, `howlongtobeat.com`, `store.steampowered.com`,
`purexbox.com`.

### Releasing

Bump `version` in `manifest.json`, add an entry at the top of `CHANGELOG.md`,
then zip the runtime files into `dist/`.

## Privacy

- No servers, no accounts, no telemetry.
- Price history, watchlist, cart and settings live in `chrome.storage.local`.
- Network requests go only to the hosts listed in `manifest.json`.

## Contributing

Bug reports and pull requests are welcome - see [CONTRIBUTING.md](CONTRIBUTING.md)
and [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE)
