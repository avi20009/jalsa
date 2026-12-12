# JALSA · जलसा

**The party plays itself.** A free auto-DJ for desi parties. Pick the languages
and the vibe, and JALSA plays the best part of every song, mixed on the beat.

### ▶ Try it now: **[dj.jalsa.workers.dev](https://dj.jalsa.workers.dev)**

![JALSA home screen](docs/screenshots/1-home.png)

- 🎤 Every song starts at the good part
- 🎧 Mixes on the beat, no gaps
- 📈 5 vibes: Slow → Hype, Hype → Slow, Only bangers, Only slow songs, Party waves
- 🌍 About 150 songs in Bollywood, Punjabi, English, Tamil/Telugu, Haryanvi and Garba. Add any YouTube song too.

## Run it on your computer

1. Install [Node.js](https://nodejs.org) (the **LTS** version).
2. Click the green **Code** button above → **Download ZIP**, and unzip it.
3. Open a terminal in the folder and run:

   ```bash
   npm install
   npm run dev
   ```

4. Open **http://localhost:3000** in Chrome. 🎉

Press **Ctrl + C** to stop. Next time, just run `npm run dev`.

## How to use

**1. Pick languages, a vibe, and how long**

| Languages | Vibe | Settings |
| --- | --- | --- |
| ![Pick languages](docs/screenshots/2-languages.png) | ![Pick the vibe](docs/screenshots/3-vibe.png) | ![Settings](docs/screenshots/4-settings.png) |

**2. Check the set.** Move, remove or add songs, then press **Start the party**.

![Tonight's set](docs/screenshots/5-set.png)

**3. Party!** 🪩

![The party screen](docs/screenshots/6-party.png)

<img src="docs/screenshots/8-phone.png" alt="JALSA on a phone" width="260">

| Key | What it does |
| --- | --- |
| Space | Pause / play |
| → | Skip to the next song |
| E | Play 30 seconds more |
| F | Play the full song |
| S / D | Fix where this song starts / ends (JALSA remembers) |
| / | Add a song |
| P | Full screen |

## Tips

- Use a laptop with a speaker. On iPhone, songs cut instead of blending.
- YouTube Premium removes ads between songs.
- No sound? Click **Tap to start the music**.

## Search any song (optional)

1. Get a free **YouTube Data API v3** key at [console.cloud.google.com](https://console.cloud.google.com).
2. Copy `.env.example` to `.env.local` and paste your key after `YOUTUBE_API_KEY=`.
3. Restart `npm run dev`.

Keep your key private. `.env.local` never gets uploaded.

## How it works

- **Best part:** finds the chorus from the song's lyric timings (only timings are saved, never lyrics).
- **Mixing:** two hidden YouTube players, like a DJ's two decks, beat-matched using each song's BPM.
- **Vibe:** every song gets an energy score, so the set rises or falls step by step.

**Developers:** built with Next.js. Songs are in `src/data/catalog.ts`, and the mixer is in
`src/lib/engine.ts`. Every push to `main` goes live on Cloudflare by itself. Pull requests welcome!

---

JALSA doesn't download or store music. Songs play through YouTube's player. It's a
fun fan project, not connected to YouTube or any label. [MIT License](LICENSE).
