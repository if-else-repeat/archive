<div align="center">

# ARCHIVE

![Status](https://img.shields.io/badge/STATUS-FUNCTIONAL-FFFF00?style=for-the-badge&labelColor=131313&color=FFFF00)
![Auth](https://img.shields.io/badge/AUTH-FIREBASE%20GOOGLE-00FFFF?style=for-the-badge&labelColor=131313)
![Storage](https://img.shields.io/badge/STORAGE-LOCAL%20%2F%20DRIVE%20READY-FF00FF?style=for-the-badge&labelColor=131313)
![Metadata](https://img.shields.io/badge/METADATA-MULTI--PROVIDER-ffffff?style=for-the-badge&labelColor=131313)

</div>

---

## The 404 bug, fixed properly

`/library/movies` and `/library/movies/interstellar` were 404ing because
the previous `vercel.json` had two separate specific rewrite rules
(`/library/:category` and `/library/:category/:item`) pointing at two
separate files. That's fragile — if Vercel's route matcher doesn't
disambiguate them exactly right, one of the two silently loses.

**Fixed by collapsing all three Library views (grid / room / item) into
one file — `library.html` + `assets/js/library.js` — with one catch-all
rewrite:**
```json
{ "source": "/library/:path*", "destination": "/library.html" }
```
The JS router inside just looks at how many path segments follow
`/library/` (0 = grid, 1 = room, 2 = item) and renders accordingly. One
file, one rule, nothing to disagree with itself.

## This pass's redesign

**Header** — slim, rounded bottom corners. Logo is a folder icon (no more
letter mark). The dead filter button is gone. Nav moved out of a bottom
bar entirely and now lives as three circular buttons in the header:
search (opens a full-screen overlay), Library, Profile.

**Curved, except where it shouldn't be** — every card, button, and modal
across Feed/Library-room/Item/Profile is now rounded (`curved-card`,
`rounded-2xl` buttons). The **one deliberate exception**: the Library grid
folder tiles keep their sharp brutalist folder-tab shape — that contrast
is the point.

**Feed is now a plain chronological stream** — no "Today / Needs
Revisiting / Popular" sections, no page title, no instructional copy.
Just your archive, newest first, like a personal social feed. Each post
card shows the poster/thumbnail, a color-coded category chip, the title,
and your note if you left one.

**Library is grouped and color-coded from the ground up.** Instead of 18
tiles cycling through 4 arbitrary colors, every room now belongs to one
of six groups, and every room in a group is the *same* color — so the
grid visually clusters instead of reading as noise:

| Group | Rooms | Color |
|---|---|---|
| Watch | Movies, TV Shows, Anime, YouTube | 🔴 |
| Read | Books, Manga, Articles, Research Papers, Magazines | 🔵 |
| Play | Games | 🟢 |
| Listen | Music, Podcasts | 🟣 |
| Write | Journal, Quotes, Ideas | 🟡 |
| Life | People, Projects, Collections | 🟢 (teal) |

Edit the `group` field on any room in `assets/js/config.js` to move it;
edit `ARCHIVE_GROUPS` to change a whole group's color.

Mobile Library grid is 2 columns (was 1), and folder tiles are wide/short
like an actual folder, not a tall poster.

**Room detail grids match content type:**
- Movies/TV/Anime/Books/Manga/Games/Music/Podcasts/Research/Magazines/Articles → 3-per-row vertical poster cards
- YouTube → 2-per-row horizontal thumbnail cards
- People/Quotes/Journal/Ideas/Projects/Collections → simple info-row cards

Empty room = just **"FOLDER EMPTY"**, nothing more.

**Posters are manual-upload only, deliberately.** Typing a title shows a
live dropdown of matching results (title + year only) from real
category-specific APIs — pick one to fill in year/description/details.
Posters are never auto-applied from that search; add one yourself by
hovering the poster on an item's page and tapping the pencil that
appears top-right, or via the item's Edit button for everything else.

**Profile is stripped down** — avatar initial, email, two stats that
actually matter (Total Kept, Rooms Active), and a sign-out row. No
per-room count grid here anymore — that lives in the Library itself.

## Setup

1. Create a Firebase project and enable **Google** under **Authentication → Sign-in method**.
2. Copy your Web app config into `FIREBASE_CONFIG` in `assets/js/config.js`, and set `ALLOWED_OWNER_EMAIL` to your Google email address.
3. Optional metadata keys (`TMDB_API_KEY`, `IGDB_CLIENT_ID`, `IGDB_CLIENT_SECRET`, `HARDCOVER_API_KEY`, `COMICVINE_API_KEY`, `BGG_API_TOKEN`) go into Vercel Environment Variables or `.env` — see `.env.example` and `SETUP.md`.
4. AniList, MangaUpdates, and Open Library work out of the box with zero keys.
5. Push. `vercel.json`'s catch-all handles the rest automatically.

## File map

```
index.html      Feed — chronological stream
library.html    Library — grid/room/item, all three, one router
profile.html    Profile
login.html      Google Sign-In (Firebase Modular SDK v13.5.1)

assets/js/
  config.js          Firebase config, owner lock, rooms, groups, archetypes
  firebase-client.js Firebase app/auth init + GoogleAuthProvider (drive.file scope)
  auth.js            Google Sign-In, owner lock, Drive OAuth token capture
  drive-sync.js      Google Drive Archive_Data/ vault engine + WebP cache
  api.js             Local-first IndexedDB + Drive sync engine & Yamtrack model
  file-parsers.js    Pure browser RFC-4180 CSV & Trakt ZIP parsers
  importer.js        Smart merge engine, batch resolver & Simkl sync
  exporter.js        Archive JSON backup & Yamtrack CSV exporters
  components.js      header, search overlay, add/edit modal, toast
  feed.js  library.js  profile.js

assets/css/brutalist.css   curved cards, folder grid, grouped colors, animations

api/
  fetch-metadata.js  modular multi-provider router (search, details, season)
  proxy-image.js     allowlisted HTTPS image proxy for Drive WebP archiving
  simkl-auth.js      Simkl OAuth2 PKCE login & callback
  simkl-sync.js      Simkl two-way pull & push sync bridge
  import-source.js   AniList, MAL, Kitsu, Trakt & Steam online importers
  resolve-batch.js   batched exact-ID & search metadata resolver
  _lib/normalize.js  shared normalization schema helpers
  _lib/providers/    tmdb, anilist, mangaupdates, openlibrary, hardcover, igdb, comicvine, bgg
  curate-feed.js     placeholder

vercel.json          single catch-all for /library/*
```
