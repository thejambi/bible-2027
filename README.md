# Bible in a Year · 2027 tracker

A static web app for following Joel's reading plan through 2027. The plan reads a different section of scripture each weekday:

| Day | Section | Books |
|---|---|---|
| Sunday | Law | Genesis – Deuteronomy |
| Monday & Tuesday | Prophets | Joshua – Kings, Isaiah – Malachi |
| Wednesday & Thursday | Writings | Psalms, Proverbs, Job, Song, Ruth, Lamentations, Ecclesiastes, Esther, Daniel, Ezra, Nehemiah, Chronicles |
| Friday & Saturday | New Testament | Each Gospel, then the letters tied to it: Matthew, Hebrews, James, Jude; Mark, 1–2 Peter; Luke, Acts, Paul's letters; John, 1–3 John, Revelation |

There are 51 weeks, from Sunday Jan 3 to Saturday Dec 25, 2027. Jan 1–2 and Dec 26–31 are left open for warm-up and catch-up.

The app uses a smoothed version of Joel's spreadsheet. It keeps the same books, order and weekdays, and stays close to the original: on average within about 4 chapters of Joel's position, and never more than 10. It smooths out the original's extremes, such as Leviticus 9–16 (about 40 minutes) and "Psalm 150" (74 words). Chapters are weighted by length, but not purely by length, so short psalms group together only 5–7 at a time. It eases off to roughly ¾ load in November and ½ load by Christmas week, and the last day of the Prophets and the New Testament matches the original: Malachi 3–4, and Revelation 21–22 on Christmas Day.

Joel's original readings are not shown in the app. The build script still reads them, with three typos fixed (`Ezekiel 47-44` → 41–44, `Psalm 60-64` → 61–64, `Psalm 106-112` → 109–112), and uses them to keep the smoothed plan close. [BALANCE.md](BALANCE.md) has the per-day review and lists both plans side by side.

## Reader

Each day's passage opens in a built-in reader using the **Berean Standard Bible**. The BSB is public domain (BSB Publishing, [berean.bible](https://berean.bible)), and the app loads it from [fetch.bible](https://fetch.bible) at `https://v1.fetch.bible/bibles/eng_bsb/html/{book}.json`, with no client library. Each book is saved with the Cache API the first time it is opened, so passages read once also work offline. The reader has adjustable text size, an optional view of the BSB translators' footnotes, next/previous reading buttons, and mark-as-read. The HTML from fetch.bible goes through an allow-list of tags and attributes before it is shown. This follows the same approach as the Gospel Harmony app.

## What's here

```
docs/                 the website (GitHub Pages serves this folder)
  index.html app.js app.css
  plan-2027.js        generated plan data
  sw.js manifest…     offline support / add-to-home-screen
tools/
  build_plan.py       spreadsheet → docs/plan-2027.js + BALANCE.md
  chapter_counts.json verses and KJV word counts per chapter
  make_chapter_counts.py
BALANCE.md            balance review (generated)
```

Progress is stored in the browser's localStorage. Use Settings → Export backup to move it to another device.

## Deploy to GitHub Pages

```bash
cd BibleInAYearPlan
git init && git checkout -b main && git add . && git commit -m "Bible in a Year 2027 tracker"
gh repo create bible-2027 --public --source . --push
```

Then on GitHub, go to **Settings → Pages → Build and deployment**, choose **Deploy from a branch**, and pick `main` with the `/docs` folder. The site will be at `https://<you>.github.io/bible-2027/`.

## Local preview

```bash
python3 -m http.server 8801 --directory docs
```

Add `?today=2027-03-10` to the URL to see the app as it will look on a given date.

## Rebuilding the plan

```bash
pip install openpyxl
python tools/build_plan.py
```

The taper and week count are constants at the top of `tools/build_plan.py`. If you change the deployed files, bump `CACHE` in `docs/sw.js`.
