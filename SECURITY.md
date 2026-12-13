# Security Policy

## Supported versions

Only the latest release gets fixes. The version lives in `manifest.json`.

## Reporting a vulnerability

Do **not** open a public issue for security problems.

Use GitHub's private reporting: **Security → Report a vulnerability** on the
repository, or contact the maintainer through their GitHub profile.

Please include:

- affected version
- a short description and impact
- reproduction steps or a proof of concept
- any suggested fix

You can expect an initial reply within a few days. Once a fix is out, credits go
to the reporter unless they prefer otherwise.

## Scope notes

This extension:

- runs only on the hosts listed in `manifest.json`
- has no backend and sends no telemetry
- keeps data in `chrome.storage.local`

Relevant classes of issue: XSS through scraped page content (game titles,
review text, Steam/PureXbox markup), permission escalation via
`declarativeNetRequest` rules, and anything that would leak browsing data to a
third party.

## Secrets

`keys.js` is git-ignored and must never be committed. If a key leaks, rotate it
and open a private report so the affected code paths can be reviewed.
