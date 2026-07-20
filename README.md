<div align="center">

# ARCHIVE

![Status](https://img.shields.io/badge/STATUS-FUNCTIONAL-FFFF00?style=for-the-badge&labelColor=131313&color=FFFF00)
![Auth](https://img.shields.io/badge/AUTH-EMAIL%20%2B%20PASSWORD-00FFFF?style=for-the-badge&labelColor=131313)
![Backend](https://img.shields.io/badge/BACKEND-SUPABASE-FF00FF?style=for-the-badge&labelColor=131313)
![AI](https://img.shields.io/badge/METADATA-GEMINI%203.5%20FLASH-ffffff?style=for-the-badge&labelColor=131313)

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

1. Supabase SQL editor → run `supabase/schema.sql` if you haven't already
   (unchanged from last version — `items` + `item_logs`, RLS by `auth.uid()`).
2. **Supabase → Storage → New bucket → name it `posters` → make it Public.**
   This is new and needed for the upload fallback to persist properly
   (without it, uploaded images still work but are embedded as base64 —
   fine for testing, bloats the database for real use).
3. `assets/js/config.js` already has your project's URL and anon key
   filled in, and `USE_MOCK_DATA: false`.
4. Supabase → Authentication → Providers → Email → on. Turn off "Confirm
   email" if you want signup to log you in immediately, no email step.
5. Vercel → project → Environment Variables → set `SUPABASE_URL`,
   `SUPABASE_ANON_KEY`, `GEMINI_API_KEY`, `SEARCH_API_BASE`,
   `SEARCH_API_KEY` (server-side only, for `/api/*`).
6. Push. `vercel.json`'s catch-all handles the rest automatically.

## File map

```
index.html      Feed — chronological stream
library.html      Library — grid/room/item, all three, one router
profile.html       Profile
login.html          Email + password

assets/js/
  config.js          rooms, groups, archetypes — edit this one
  auth.js             email+password + session gate
  api.js                all reads/writes + poster upload
  components.js         header, search overlay, add modal, log-add
  feed.js  library.js  profile.js

assets/css/brutalist.css   curved cards, folder grid, grouped colors, animations

api/
  fetch-metadata.js   real per-category metadata APIs (TMDB/Jikan/Open Library/oEmbed/iTunes) + Gemini fallback
  curate-feed.js        (currently unused — Feed is plain chronological now;
                          left in place if you want AI ranking back later)

supabase/schema.sql   items + item_logs, RLS, slugs
vercel.json             single catch-all for /library/*
```
