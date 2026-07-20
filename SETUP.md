# SETUP — from zero to a live, working Archive

This assumes you've never used Supabase or Vercel before. Follow in order.
Don't skip the "Storage bucket" or "Root Directory" steps — those two are
the ones people miss.

---

## 1. Push the code to GitHub

If you haven't already:
```bash
cd archive
git init
git add -A
git commit -m "Archive"
git branch -M main
git remote add origin https://github.com/if-else-repeat/archive.git
git push -u origin main
```
If the repo already exists and has history, just:
```bash
git add -A
git commit -m "Update"
git push
```

**Important:** push the *contents* of the `archive/` folder as the repo
root — `index.html`, `library.html`, `vercel.json`, etc. should sit
directly at the top level of the repo, not nested inside another
`archive/` folder. If you're not sure, run `ls` right after `git clone`
in a fresh folder — you should see `index.html` immediately, not
`archive/index.html`.

---

## 2. Supabase — database

1. supabase.com → open your project (you said it's already created).
2. Left sidebar → **SQL Editor** → **New query**.
3. Open `supabase/schema.sql` from the code, select all its text, copy it,
   paste it into the SQL Editor (paste the *contents*, not the file path).
4. Click **Run**. You should see "Success. No rows returned."

## 3. Supabase — storage (for uploaded posters)

1. Left sidebar → **Storage** → **New bucket**.
2. Name it exactly `posters`.
3. Toggle **Public bucket** ON → Create.
4. **This step is the one that actually makes uploads work** — "Public"
   only controls who can *view* files, not who can *upload* them. Go back
   to **SQL Editor** → paste in the "Storage policies for the posters
   bucket" section from `supabase/schema.sql` (the bottom ~25 lines) →
   Run. If you ran `schema.sql` in full in step 2 already, this is
   already done — just double check by going to **Storage → posters →
   Policies** and confirming 4 policies exist (insert/select/update/delete).

## 4. Supabase — auth

1. Left sidebar → **Authentication** → **Providers**.
2. Confirm **Email** is enabled (it usually is by default).
3. Still in Authentication → **Sign In / Providers** settings, find
   **"Confirm email"** and turn it **OFF** if you want creating an account
   to log you in immediately with no email step. Leave it ON if you'd
   rather confirm via a link once.

## 5. Supabase — get your keys

1. Left sidebar → **Settings** (gear icon) → **API**.
2. Copy **Project URL** and the **anon / public** key (NOT `service_role`).
3. These should already be filled into `assets/js/config.js` in the code
   you have — double check they match what you see here. If you ever
   rotate keys, this is where you'd get the new ones.

---

## 6. Vercel — import the project

1. vercel.com → **Add New** → **Project** → pick your GitHub repo.
2. **Framework Preset: Other.** (There's no build step — plain HTML/JS.)
3. **Root Directory: leave as `./`** — do not point it at a subfolder,
   unless your repo genuinely has the code nested one level down, in
   which case set it to match. This setting is the #1 cause of
   `vercel.json` being silently ignored, which causes exactly the 404s
   you were seeing.
4. Before deploying, expand **Environment Variables** and add:

| Key | Value |
|---|---|
| `SUPABASE_URL` | same Project URL from step 5 |
| `SUPABASE_ANON_KEY` | same anon key from step 5 |
| `GEMINI_API_KEY` | your Gemini key |
| `TMDB_API_KEY` | see below — powers Movies/TV metadata |

**Getting a free TMDB key** (Movies & TV Shows metadata): go to
themoviedb.org → create a free account → **Settings → API** → request an
API key (instant, "Developer" type is fine for personal use) → copy the
**API Read Access Token** (the long one, not the short v3 key) → that's
your `TMDB_API_KEY`.

Anime/Manga, Books, YouTube, and Music/Podcasts metadata use free APIs
that need **no key at all** — nothing to configure for those, they just
work once deployed.

5. Click **Deploy**.

## 7. Vercel — connect your domain

1. Project → **Settings** → **Domains** → **Add** → `archive.oldmill.in`.
2. Vercel shows you a DNS record (usually a CNAME) to add.
3. Go to wherever `oldmill.in`'s DNS is managed (Cloudflare, per your
   earlier setup) and add that record.
4. Wait for the domain to show a green checkmark in Vercel (can take a
   few minutes).

---

## 8. Verify it's actually live and correct

1. Open the **Deployments** tab in Vercel → click your latest deployment
   → click **Source** (file browser). Confirm `vercel.json` is listed at
   the top level, next to `index.html`. If it's missing or nested inside
   an extra folder, that's the bug — fix the repo structure (step 1) and
   push again.
2. Visit `https://archive.oldmill.in/` in an **incognito/private window**
   (this avoids cached old JS/CSS lying to you).
3. You should land on the sign-in screen. Create an account.
4. Tap the Library icon (top right) → tap any room folder → this is the
   exact path that was 404ing before. It should now load the room's grid.
5. Tap into an item → back out → try the search icon → try the + button
   inside a room to add something.

If step 4 still 404s after all of this, it means Vercel's Root Directory
setting doesn't match where the code actually sits in your repo — that's
the only remaining explanation once `vercel.json` is confirmed present in
the deployed Source browser.

---

## Day-to-day: making changes

Any time you edit the code:
```bash
git add -A
git commit -m "describe the change"
git push
```
Vercel redeploys automatically within a minute or two. No manual rebuild
step — it's plain static files.
