# Архив впечатлений

A personal log of films, books, series and games, and how each one felt. It's a static web app on Firebase (Hosting, Auth, Firestore, AI Logic) and runs on the free Spark plan. There's no server of your own, and it syncs between phone and laptop. It also works offline.

CSV import/export uses the same columns as the Google Sheet. `sheets/` holds made-up sample rows in that format.

**Continuing this work?** Start with [docs/HANDOFF.md](docs/HANDOFF.md). The redesign brief is in [docs/DESIGN_BRIEF.md](docs/DESIGN_BRIEF.md).

## Setup (once)

1. Create a project at https://console.firebase.google.com. You don't need Analytics.
2. **Authentication**: Sign-in method, then enable **Google**.
3. **Firestore Database**: create it in production mode and pick a region near you.
4. **AI Logic**: Get started, then choose the **Gemini Developer API**, which is free on Spark.
5. **Project settings**, then Your apps, then add a **Web app**. Copy the config into `public/firebase-config.js`:
   ```sh
   cp public/firebase-config.example.js public/firebase-config.js   # then paste values
   ```
6. Deploy:
   ```sh
   npm install
   npx firebase login
   npx firebase use --add          # pick your project
   npm run deploy                  # hosting + Firestore rules
   ```
7. Open `https://<project>.web.app`, sign in, and on each tab use **CSV**, then **Загрузить CSV**, with `sheets/films.csv` and `sheets/books.csv`.

### Recommended once it's live: App Check

Your web config is public by design. Without App Check, someone could reuse it to spend your **free Gemini quota**. Your data is still protected by the rules. To turn it on:

1. Create a reCAPTCHA v3 key for your `*.web.app` domain.
2. Add it in Firebase console under App Check, then Apps, then register.
3. Put the site key in `appCheckSiteKey` in `firebase-config.js`.
4. Enforce App Check for **AI Logic** in the console.

### Optional: lock the app to only you

By default anyone can sign in, but each person only sees their own archive. To block everyone else, add your email check in `firestore.rules`. There's a comment showing where.

## Local development

```sh
npm install
npx firebase emulators:start --only hosting   # http://localhost:5000, uses your real project
npm test                                       # unit tests (catalogs, CSV, AI parsing)
npm run test:rules                             # Firestore rules tests, needs Java for the emulator
```

## Layout

| File | What |
|---|---|
| `public/js/catalogs.js` | Columns of the 4 catalogs (labels match the sheet), validation, average formula |
| `public/js/csv.js` | CSV parse/import/export |
| `public/js/ai.js` | AI prompt, answer parsing, Wikipedia grounding |
| `public/js/firebase.js` | Auth, Firestore access, AI Logic model, App Check |
| `public/js/app.js` | UI |
| `firestore.rules` | Who can read and write what |

Data lives at `users/{uid}/catalogs/{films|books|series|games}/entries/{id}` as `{ values, createdAt, updatedAt }`.

## Behaviour notes

- **AI fills only objective fields**: year, genre, author, series, developer, total seasons. It fills only empty fields and highlights them until you edit or save. Only the title and those fields are sent to Gemini and Wikipedia. Scores, notes, status and dates never are.
- **Average** = mean of all filled 1–10 scores, the overall score included. That's the sheet's films formula.
- **Backup**: the CSV button on each tab. Firestore itself is managed by Google.
- **Firebase SDK version**: pinned to `13.4.0` in `public/js/firebase.js`. Bump it there and in `package.json` together.

## «Для тебя»: AI recommendations

Each catalog has a «Для тебя» tab. Gemini (the same free AI Logic model) gets titles, years,
creators, genres, statuses and scores from that catalog. Notes and dates are never sent.
It returns 8 picks with a reason each; posters come from Wikipedia, TVmaze or Open Library.
«В планы» saves a pick with status «в планах»; «Не то» is remembered on this device
and excluded from future picks. The last set of picks is cached in localStorage per catalog.
