# Handoff: continuing this project

## State
The app is live and complete. A redesign is starting; see [DESIGN_BRIEF.md](DESIGN_BRIEF.md).

| Step | State |
|---|---|
| 1. Archive screen in several directions | next |
| 2. Owner picks a direction | |
| 3. All screens in that direction | |
| 4. Code rewritten to match | |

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
Only people the owner has added to the Firebase project can deploy.
