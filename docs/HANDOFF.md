# Handoff: continuing this project

## State
The app is live and complete. The redesign is live; see [DESIGN_BRIEF.md](DESIGN_BRIEF.md).

| Step | State |
|---|---|
| 1. Archive screen in several directions | done: A. Полка (bookshelf), B. Кинозал (cinema at night), C. Карточки (collector's cards) |
| 2. Owner picks a direction | done: keep the current look (Unbounded + Onest, dark purple, one accent per catalog) and fix its usability. Canvas page "3. Current design, improved" |
| 3. All screens in that direction | done for desktop: archive, book, scores, «Для тебя», «Мой год», «Люди», settings |
| 4. Code rewritten to match | done and live (live), phone layout included. Lists, taste and quotes pages follow the same style; they are not on the canvas. `npm run deploy` stamps the build (`scripts/stamp.mjs`), so devices drop their saved copy of the old version |

**Design canvas** (company accounts with access): https://claude.ai/artifact/8grWiDhoc2wF1wz1UWicQ2. The three versions share one `Cover` component; phone frames show the same file at 390 px. Books, scores and covers on it are samples.

The owner chose a fresh start: no existing design system. The picked version becomes the design system for all screens.

Usability rules for the improved design:
- Nothing sits on top of a cover. Score, status and series go under it.
- Status is shown only when it isn't "finished".
- One score per card; the category average lives in the detail view.
- Navigation and tools have text labels, not icons alone.
- In the editor the overall score comes first; book data is behind one button.

Not chosen, kept for reference: version D uses the "Warm Concrete" palette from [media.io](https://www.media.io/color-palette/neutral-color-palette.html): `#F4F4F2 #D6D6D2 #B0B0AA #7C7C74 #3D3D38`, plus `#55554E` for small text (the palette's mid-grey is too faint for it). Font: Geologica.

Update this table when a step is done, and link the chosen design here.

## Run it
You don't need access to the live project. Create your own free Firebase project with the steps in the [README](../README.md), then:

```sh
npm install
npm test              # unit tests
npm run test:rules    # database rules, needs Java
npm run serve         # http://localhost:5000
```

## Work on it
- Fork, or ask the owner for write access. Work on a branch and open a pull request; don't push to `main`.
- Never commit `public/firebase-config.js`, `.firebaserc`, backups (`*.bak`) or real archive data. `sheets/` is sample data only.
- Every interface string is written in Russian in the code and translated in `public/js/i18n.js`. A test fails if a translation is missing.
- Raise `<meta name="build">` in `public/index.html` with every deploy, otherwise browsers keep the old security headers.
- Data sent to the AI never includes notes, dates or quotes. Keep it that way.
- `firestore.rules` is the whole security boundary. Any change there needs a test in `tests/rules.test.js`.

## Deploying to the live site
Only people the owner has added to the Firebase project can deploy. The only address is https://feltarchive.web.app; `authDomain` in `firebase-config.js` is the same, so sign-in runs there too.
