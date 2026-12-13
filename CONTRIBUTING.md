# Contributing

Thanks for taking a look. This is a small extension, so the rules are short.

## Bugs

Open an issue with:

- extension version (`chrome://extensions` shows it)
- Chrome version
- what you expected, what happened
- steps to reproduce
- console errors from the service worker (`chrome://extensions` → **service worker**)
  or from the page

## Pull requests

1. Fork, then create a branch: `fix/kisa-aciklama` or `feat/kisa-aciklama`.
2. Keep the change focused. One topic per PR.
3. Keep the Turkish UI language. New strings are Turkish.
4. Bump `version` in `manifest.json` and add a matching entry at the top of
   `CHANGELOG.md` (or say in the PR that the maintainer should bump it).
5. Test manually before opening the PR:
   - `chrome://extensions` → **Reload**
   - no red errors in the service worker console
   - the store page bar still renders and sorts
   - dashboard tabs still open
6. Describe what changed and how you verified it in the PR body.

## Code style

- Plain ES2020+, no bundler, no dependencies.
- 2-space indentation, double quotes in JS (matches the existing files).
- Comments in Turkish, matching the surrounding code.
- Do not add tracking, remote code loading, or new host permissions without
  explaining why in the PR. `manifest.json` changes are reviewed closely.

## Secrets

`keys.js` is git-ignored. Never commit real API keys, tokens or personal paths.
If you need a key that is not in `keys.example.js`, add it there as a placeholder
and describe the source in the PR.
