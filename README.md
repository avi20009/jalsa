# JALSA · जलसा

**The party plays itself.**

JALSA is a free auto-DJ for desi parties. You pick the languages and the vibe,
and it plays the best part of every song and mixes it into the next one on the
beat, all night. No DJ needed, and no more fighting over the aux.

![JALSA home screen](docs/screenshots/1-home.png)

## What it does

- 🎤 **Jumps straight to the good part.** Every song starts near its chorus, not a long intro.
- 🎧 **Mixes on the beat.** The next song comes in on the beat, with no silence in between.
- 📈 **Follows your vibe.** Slow to hype, hype to slow, only bangers, only slow songs, or waves.
- 🌍 **6 music styles, about 150 songs ready.** Bollywood, Punjabi, English, Tamil/Telugu,
  Haryanvi/Bhojpuri and Garba/Gujarati. You can add any song from YouTube too.
- 🆓 **Free, no sign-up.** It runs in your web browser.

---

## Start it on your computer

It takes about 5 minutes the first time.

### What you need

- A laptop or desktop (Mac, Windows or Linux)
- **Node.js** version 22 or newer. Download it from [nodejs.org](https://nodejs.org)
  (pick the **LTS** button) and install it like any app.
- Google Chrome (other browsers work too, but Chrome works best)

### Step 1: Download JALSA

**Easy way:** click the green **Code** button at the top of this page, then
**Download ZIP**. Unzip the file.

**With Git:**

```bash
git clone https://github.com/avi20009/jalsa.git
```

### Step 2: Open a terminal in the JALSA folder

- **Mac:** open the **Terminal** app, type `cd ` (with a space after it), drag the
  JALSA folder into the window, and press Enter.
- **Windows:** open the JALSA folder, click the address bar at the top, type `cmd`,
  and press Enter.

### Step 3: Install (first time only)

```bash
npm install
```

This downloads what JALSA needs. It takes a minute or two.

### Step 4: Start the party

```bash
npm run dev
```

Now open **http://localhost:3000** in Chrome. That's it! 🎉

> To stop JALSA, go back to the terminal and press **Ctrl + C**.
> Next time, you only need Step 4.

---

## How to use it

### 1. Pick your languages, your vibe, and a few settings

| Pick the languages | Pick the vibe | Last thing |
| --- | --- | --- |
| ![Pick languages](docs/screenshots/2-languages.png) | ![Pick the vibe](docs/screenshots/3-vibe.png) | ![Settings](docs/screenshots/4-settings.png) |

- **Languages:** pick as many as you want. Tap the small mood tags (like *Party*
  or *Chill*) to narrow it down.
- **Vibe:** this decides how the energy changes over the night:

  | Vibe | What you get |
  | --- | --- |
  | **Slow → Hype** | Starts chill. Every song is a little bigger than the last. Great for the start of a party. |
  | **Hype → Slow** | Starts big, then calms down step by step. Great for the end of the night. |
  | **Only bangers** | High energy from the first song to the last. |
  | **Only slow songs** | Romantic and chill all the way through. |
  | **Party waves** | Big songs that rise and dip, so people dance, catch their breath, and dance again. |

- **How many people:** a small group gets music you can talk over; a big crowd gets a full dance floor.
- **How long:** 30 minutes, 1 hour, 2 hours, or all night.
- **Mixing style:**
  - **Club:** quick mixes, right on the beat
  - **Hype cuts:** hard drops straight into the hook
  - **Smooth:** long, soft blends when the songs have a similar speed

### 2. Check tonight's set

![Tonight's set](docs/screenshots/5-set.png)

You'll see every song in order and a line showing how the energy will change.
You can move songs up or down, remove songs, add a song, or hit **Reshuffle**
for a new list. When it looks good, press **Start the party ▶**.

### 3. Party! 🪩

![The party screen](docs/screenshots/6-party.png)

The big title is the song playing now. The bar under it shows the whole song:
the pink box is the part JALSA will play, and **MIX** is where the next song
comes in. On the right you see what's up next and the rest of the queue.

| Button | Keyboard key | What it does |
| --- | --- | --- |
| ❚❚ | Space | Pause or play |
| **Skip** | → | Mix into the next song now |
| **+30s** | E | Keep this song going 30 seconds longer |
| **Full song** | F | Play this whole song without cutting |
| **Good part starts here** | S | Press it when the best part starts. JALSA remembers for next time. |
| **Mix out here** | D | Press it where this song should end next time |
| **+ Song** | / | Search for a song and add it |
| **Vibe** | | Change the vibe in the middle of the party |
| **Full screen** | P | Big-screen party mode |
| **Save** | | Save tonight's set to play it again later |

In the queue, **⤒** plays a song next and **✕** removes it.

It works on phones too:

<img src="docs/screenshots/8-phone.png" alt="JALSA on a phone" width="300">

---

## Tips for the best party

- **Use a laptop connected to a speaker or TV.** On iPhone and iPad, YouTube doesn't
  let websites change the volume, so songs cut from one to the next instead of blending.
- **YouTube Premium removes the ads.** Without it, YouTube might play an ad between songs.
- **Keep the JALSA tab open.** It keeps your screen awake while the party is on.
- **A song starts at a weird spot?** Press **Good part starts here** at the right
  moment. JALSA remembers it on your computer.
- **Skip a song early and JALSA learns.** Songs you skip come up less often.

---

## Optional: search for any song (YouTube key)

JALSA works without this. You get about 150 songs, and you can paste any YouTube
link with **+ Song**.

If you want to **search for any song** by name, you need a free YouTube key:

1. Go to [console.cloud.google.com](https://console.cloud.google.com) and create a project.
2. Search for **YouTube Data API v3** and click **Enable**.
3. Go to **Credentials → Create credentials → API key**, and copy the key.
4. In the JALSA folder, make a copy of the file `.env.example` and name it `.env.local`.
5. Open `.env.local` and paste your key after the `=`:

   ```
   YOUTUBE_API_KEY=paste-your-key-here
   ```

6. Stop JALSA (Ctrl + C) and run `npm run dev` again.

> 🔒 Keep your key private. Don't post it online or share it. The `.env.local`
> file is never uploaded to GitHub.

The key is free and gives about 100 song searches a day.

---

## Something not working?

| Problem | Fix |
| --- | --- |
| `npm: command not found` | Node.js isn't installed yet. Install it from [nodejs.org](https://nodejs.org), then close and reopen the terminal. |
| No sound | If you see **Tap to start the music**, click it (browsers wait for a click before playing music). Check the **VOL** slider and your speaker. |
| A song gets skipped | Some music videos can't play outside YouTube. JALSA skips them by itself and moves on. |
| "Port 3000 is in use" | Run `npm run dev -- --port 3001` and open http://localhost:3001 instead. |

---

## Put it online (optional)

Want a link your friends can open? You can host JALSA for free on
[Vercel](https://vercel.com/new): sign in with GitHub, import your copy of this
project, and click **Deploy**. If you use a YouTube key, add it under
**Environment Variables** as `YOUTUBE_API_KEY`. Everyone who uses your site
shares that key's daily limit.

---

## How it works (for the curious)

- **Finding the best part:** JALSA uses the timing of each song's lyrics (from
  [LRCLIB](https://lrclib.net)) to find where the chorus repeats. It plays that part
  with a short build-up before it, and always cuts at the end of a sung line.
  Only the timings are saved, never the lyrics.
- **Mixing on the beat:** every song's speed (BPM) was measured from its 30-second
  preview. JALSA runs two hidden YouTube players, like a DJ's two decks. The next
  song starts silently a few seconds early, then fades in so its chorus lands right
  where the current song's next line would start. When two songs have a similar
  speed, JALSA speeds one up or slows it down by 5% so the beats line up.
- **Following the vibe:** each song gets an energy score from its energy, speed and
  mood. JALSA puts songs in order so the energy follows the vibe one small step at
  a time, with no sudden jumps. It also tries not to play the same artist twice in a row.

## For developers

Built with [Next.js](https://nextjs.org), React and Tailwind CSS. Everything you save
(sets, song fixes) stays in the browser.

| File | What it does |
| --- | --- |
| `src/lib/engine.ts` | The two-deck mixer (timing, fades, beat matching) |
| `src/lib/setBuilder.ts` | Picks and orders the songs for each vibe |
| `src/lib/peak.ts` | Finds the best part of each song |
| `src/data/catalog.ts` | The song list (title, artist, language, mood, energy 1–5) |
| `src/data/resolved.json` | The YouTube video for each song |

**Add a song:** add a line to `src/data/catalog.ts`. With a YouTube key, the app finds
the video by itself, or run `npm run resolve` to save it.

| Command | What it does |
| --- | --- |
| `npm run dev` | Start JALSA |
| `npm run build` | Check that everything builds |
| `npm run lint` | Check the code |
| `npm run resolve` | Save YouTube videos for every song (needs a key) |
| `npm run enrich -- --retry-heuristic --budget 5500` | Find the chorus of more songs (needs a key) |
| `npm run tempo` | Measure song speeds (needs [ffmpeg](https://ffmpeg.org)) |
| `npm run audit` | Check every song points to the right official video |

Ideas, bug reports and new songs are welcome. Open an issue or a pull request!

## Notes

- JALSA doesn't download, store or share any music. Songs play through YouTube's
  own embedded player.
- JALSA is a fun, non-commercial fan project. It isn't connected to YouTube or any
  music label. All songs belong to their artists and labels.

## License

[MIT](LICENSE): free to use, change and share.
