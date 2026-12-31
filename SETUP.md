# SETUP — Firebase Google Sign-In & Metadata Providers

Archive runs as plain static HTML/JS on Vercel with serverless functions under `/api`.
Step 1 uses Firebase Google Sign-In (locked to a single owner email) with a temporary local browser storage adapter (`IndexedDB` / `localStorage`) while preparing Google Drive `Archive_Data/` sync in Step 2.

---

## 1. Firebase Console — Google Sign-In

1. Open [Firebase Console](https://console.firebase.google.com/) and create/select your project.
2. Go to **Authentication → Sign-in method → Google**, enable it, and save.
3. Go to **Authentication → Settings → Authorized domains** and add your Vercel domain (and `localhost` if testing locally).
4. Go to **Project settings → General → Your apps → Web app** and copy the config object.
5. Paste those values into `FIREBASE_CONFIG` in `assets/js/config.js`:
   - `apiKey`
   - `authDomain`
   - `projectId`
   - `storageBucket`
   - `messagingSenderId`
   - `appId`
6. Set `ALLOWED_OWNER_EMAIL` in `assets/js/config.js` to your exact Google account email so no other account can sign in.

## 2. Google Drive API scope (for Step 2 sync)

`assets/js/firebase-client.js` automatically requests the `https://www.googleapis.com/auth/drive.file` scope during Google Sign-In and stores the OAuth access token in `sessionStorage` (`archive_drive_token` + `archive_drive_token_exp`).
In Google Cloud Console for the same Firebase project, make sure the **Google Drive API** is enabled and add the `.../auth/drive.file` scope to the OAuth consent screen before connecting Step 2.

## 3. Metadata API environment variables (Vercel / `.env`)

Copy `.env.example` to `.env` for local testing or configure these in **Vercel → Project → Settings → Environment Variables**:

| Variable | Provider | Required? |
|---|---|---|
| `TMDB_API_KEY` | TMDB (Movies & TV + Seasons) | Optional (shows warning if missing) |
| `IGDB_CLIENT_ID` | IGDB / Twitch (Video Games) | Optional (shows warning if missing) |
| `IGDB_CLIENT_SECRET` | IGDB / Twitch (Video Games) | Optional (shows warning if missing) |
| `HARDCOVER_API_KEY` | Hardcover (Books) | Optional (falls back to Open Library) |
| `COMICVINE_API_KEY` | ComicVine (Comics) | Optional (shows warning if missing) |
| `BGG_API_TOKEN` | BoardGameGeek XML API v2 (Board Games) | Optional (shows warning if missing) |
| `SIMKL_CLIENT_ID` | Simkl Auth v2 PKCE connect & two-way sync | Optional (no secret needed) |
| `SIMKL_CLIENT_SECRET` | Simkl legacy secret (not needed for PKCE) | Optional |
| `SIMKL_REDIRECT_URI` | Defaults to `https://archive.oldmill.in/api/simkl-auth?action=callback` | Optional |
| `MAL_CLIENT_ID` | MyAnimeList online library importer | Optional |
| `TRAKT_CLIENT_ID` | Trakt online library importer | Optional |
| `STEAM_API_KEY` | Steam owned games importer | Optional |

AniList, MangaUpdates, Open Library, Kitsu importer, and all browser file importers (Goodreads, Netflix, IMDb, Letterboxd, HLTB, Yamtrack CSV, Trakt ZIP, Archive JSON) require **zero keys** and work immediately.

## 4. Simkl Redirect URI

In your Simkl developer app settings, register:
`https://archive.oldmill.in/api/simkl-auth?action=callback`

## 5. Deploy on Vercel

1. Framework Preset: **Other** (no build step).
2. Root Directory: `./`.
3. `vercel.json` handles `/`, `/login`, `/profile`, `/library`, and `/library/(.*)` automatically.
