# Basketball Practice Planner

A mobile-first basketball practice planner built with static HTML, CSS, and JavaScript. The web app is served as a static site; Firebase Authentication and Cloud Firestore provide account-based sync, while local storage keeps a copy on the current device.

**Live app:** https://mattswymer.github.io/basketball-practice-planner/

## Practice plans
- Create plans for multiple teams and set practice dates and time windows.
- Add, edit, remove, and reorder drills.
- Fit the schedule to the available practice window.
- Duplicate plans and export printable PDFs.

## Station rotations
A rotation contains multiple stations. Groups begin at different stations and move to the next station together at each whistle. A complete rotation has one round per station, so every group visits every station once. Each station can contain an ordered sequence of activities; the round lasts long enough for the longest station sequence to finish. All stations operate concurrently during each round. Total rotation time is the round duration multiplied by the number of stations.

## Drill library and teams
- Maintain a reusable drill bank with skills, equipment, notes, and instructions.
- Manage teams and player rosters.
- Assign players to drill groups, swap players, or randomize groups.
- Import and export drill libraries.

## Live practice and stats
- Highlight the current drill or station round and expand its instructions.
- Navigate manually; there is no automatic timer or completion tracking.
- Review planned time by skill and filter practice history by date.
- A drill's full duration counts toward every skill tag. A five-minute drill tagged Shooting and Dribbling contributes five minutes to each skill.

## Accounts and data
- Sign in with Google or email/password to use the Firebase-backed account.
- Signed-in planner state is stored in Cloud Firestore under the user's account and synchronized through the app.
- The app also keeps local browser data and can be opened offline on the current device. Local-only data does not automatically move between devices; use a JSON backup to transfer it.

## Equipment, PDF, and backups
- Equipment totals account for per-player quantities and simultaneous station activities.
- PDF exports include schedule timing, skills, equipment, notes, and instructions.
- JSON backups include teams, players, plans, drills, skills, colors, and group assignments.
- Keep a downloaded JSON backup before restoring or moving data.

## Project structure
| Path | Purpose |
| --- | --- |
| `index.html` | App shell and dialogs |
| `css/app.css` | Responsive styling |
| `js/app.js` | UI events and workflows |
| `js/core/store.js` | Data model, migration, persistence, and undo |
| `js/ui/render.js` | Screen rendering |
| `js/features/practice.js` | Scheduling and live practice |
| `js/features/groups.js` | Player grouping |
| `js/features/teams.js` | Team and roster operations |
| `js/features/skills.js` | Skill management |
| `js/services/export.js` | PDF and JSON backup/import |
| `js/data/drills.js` | Built-in drills and skill colors |
| `vendor/` | Bundled PDF library |
| `.github/workflows/android-apk.yml` | Android APK build and signing verification |
| `.github/scripts/generate-android-icons.py` | Generate Android launcher icon resources |
| `.github/assets/app-icon.webp.b64` | Source artwork for Android launcher icons |
| `manifest.webmanifest`, `service-worker.js`, `icons/` | PWA and offline support |

## Deployment
Deploy the repository root from the `main` branch using GitHub Pages. Open the published HTTPS site once while online so the service worker can cache the app shell. Increment the service-worker cache version whenever app assets change.

## Data migration
Saved data is normalized on startup. Legacy station data is migrated into the current station/activity model where possible. A pre-migration snapshot is retained in local storage; a downloaded JSON backup is still the recommended recovery copy.


## Android APK

The **Build Android APK** GitHub Actions workflow creates a sideloadable debug APK when changes are pushed to `main`, `android-apk`, or `android-google-auth`, or when run manually. Download the `basketball-practice-planner-android` artifact from the completed workflow run and extract the APK.

The workflow requires two repository Actions secrets:

- `FIREBASE_ANDROID_GOOGLE_SERVICES_JSON`: Base64-encoded Firebase `google-services.json` for the registered Android package.
- `ANDROID_DEBUG_KEYSTORE_BASE64`: Base64-encoded persistent Android debug keystore.

The keystore must remain stable. Its SHA-1 fingerprint must be registered on the Android app in Firebase Project settings, and the downloaded `google-services.json` must contain the matching Android OAuth client and web OAuth client. The workflow verifies the configuration before building and checks the **finished APK's** signing certificate after Gradle completes.

This workflow produces a debug APK for testing and sideloading; it is not a Play Store release build.
