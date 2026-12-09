"""Build docs/plan-2027.js from "Joel's Reading Plan.xlsx".

The spreadsheet assigns a section of scripture to each weekday:
    Sun          Law (Genesis-Deuteronomy)
    Mon + Tue    Prophets (Joshua-Kings, Isaiah-Malachi)
    Wed + Thu    Writings (Psalms, Proverbs, Job ... Chronicles)
    Fri + Sat    New Testament

The app ships one plan for 2027, "balanced"; the spreadsheet's own readings
("original", moved week for week onto 2027 with three typos fixed) are used to
anchor it and are compared side by side in BALANCE.md.
  * "balanced": the same books, in the same order, on the same weekdays, but
                re-chunked to smooth out the original's very long and very short
                days while staying close to it:
                  - a chapter's weight is words ** CHAPTER_WEIGHT, so length counts
                    but so does being a chapter (short psalms group, but only 5-7);
                  - each day may sit up to DRIFT_TOLERANCE chapters ahead of or
                    behind the original's position for free, and is pulled back
                    beyond that;
                  - the load tapers to about half by Christmas week;
                  - the last Prophets and NT days are pinned to the original's.

Usage:
    pip install openpyxl
    python tools/build_plan.py           # writes docs/plan-2027.js and BALANCE.md
"""
import datetime as dt
import json
import math
import re
import statistics as st
from collections import defaultdict
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parent.parent
XLSX = ROOT / "Joel's Reading Plan.xlsx"
COUNTS = json.loads((ROOT / "tools" / "chapter_counts.json").read_text())
OUT_JS = ROOT / "docs" / "plan-2027.js"
OUT_MD = ROOT / "BALANCE.md"

YEAR = 2027
ORIG_START = dt.date(2025, 1, 5)        # first Sunday of the spreadsheet plan
NEW_START = dt.date(YEAR, 1, 3)         # first Sunday of 2027
WEEKS = 51                              # Jan 3 - Dec 25, 2027
TAPER_FROM_WEEK = 44                    # load starts dropping in week 44 (Oct 31)
TAPER_START = 0.75                      # Nov drops to ~3/4 load (like the original) ...
TAPER_END = 0.5                         # ... and Christmas week reads at half-load
WPM = 200
CHAPTER_WEIGHT = 0.75                   # 1.0 = pure word count, 0 = pure chapter count
DRIFT_TOLERANCE = 8                     # chapters ahead/behind the original allowed for free
DRIFT_PULL = 1.0                        # strength of the pull back beyond the tolerance
PIN_LAST_DAY = ("prophets", "nt")  # Malachi 3-4, Revelation 21-22

TRACKS = {  # weekday (Mon=0) -> track
    6: "law", 0: "prophets", 1: "prophets", 2: "writings", 3: "writings", 4: "nt", 5: "nt",
}
TRACK_META = {
    "law": {"name": "Law", "days": "Sunday", "desc": "Genesis – Deuteronomy",
            "note": "The five books of Moses, one portion each Sunday, close to the pace of the weekly Torah reading in synagogues."},
    "prophets": {"name": "Prophets", "days": "Monday & Tuesday", "desc": "Joshua – Kings, Isaiah – Malachi",
                 "note": "The Former Prophets (Joshua – Kings) tell Israel's history; the Latter Prophets (Isaiah – Malachi) are the prophetic books."},
    "writings": {"name": "Writings", "days": "Wednesday & Thursday",
                 "desc": "Psalms, Proverbs, Job; Song of Solomon, Ruth, Lamentations, Ecclesiastes, Esther; Daniel, Ezra, Nehemiah, Chronicles",
                 "note": "Poetry and wisdom first, then the five short scrolls read at Jewish festivals, then Daniel and the histories that close with the return from exile."},
    "nt": {"name": "New Testament", "days": "Friday & Saturday",
           "desc": "Matthew, Hebrews, James, Jude; Mark, 1 – 2 Peter; Luke, Acts, Paul's letters; John, 1 – 3 John, Revelation",
           "note": "Each Gospel is followed by the letters tied to it: Matthew by letters to Jewish believers, Mark by Peter's letters "
                   "(tradition says Mark wrote down Peter's account), Luke by Acts and the letters of Paul, his traveling companion, "
                   "and John by his own letters and Revelation."},
}

DISPLAY = {"Song of Songs": "Song of Solomon"}
BOOKS = [DISPLAY.get(b["name"], b["name"]) for b in COUNTS]
BOOK_IDX = {n.lower(): i for i, n in enumerate(BOOKS)}
ALIAS = {"psalm": "psalms", "song": "song of solomon", "obediah": "obadiah",
         "malachai": "malachi", "nehemaiah": "nehemiah"}
FIXES = {  # typos in the spreadsheet
    "Ezekiel 47-44": "Ezekiel 41-44",
    "Psalm 60-64": "Psalm 61-64",     # 60 was already read the day before
    "Psalm 106-112": "Psalm 109-112",  # 105-108 was the day before
}


# ---------------------------------------------------------------- parsing ---
def book_index(s):
    s = s.strip().lower()
    s = re.sub(r"^iii ", "3 ", s)
    s = re.sub(r"^ii ", "2 ", s)
    s = re.sub(r"^i ", "1 ", s)
    return BOOK_IDX[ALIAS.get(s, s)]


def parse(text):
    """'I Samuel 29-31,  II Samuel 1' -> list of units (book, ch, vstart, vend)."""
    text = FIXES.get(text, text)
    units = []
    for part in re.split(r",\s*|\s{3,}", text):
        part = part.strip()
        if not part:
            continue
        book, a, va, b = re.match(r"^(.*?)\s*(\d+)?(?::(\d+))?(?:-(\d+))?$", part).groups()
        bi = book_index(book)
        nch = len(COUNTS[bi]["verses"])
        if a is None:
            units += [unit(bi, c) for c in range(1, nch + 1)]
        elif va:
            units.append(unit(bi, int(a), int(va), int(b)))
        else:
            units += [unit(bi, c) for c in range(int(a), int(b or a) + 1)]
    return units


def unit(b, ch, vs=None, ve=None):
    nv = COUNTS[b]["verses"][ch - 1]
    words = COUNTS[b]["words"][ch - 1]
    if vs is None:
        return (b, ch, 1, nv, words)
    return (b, ch, vs, ve, round(words * (ve - vs + 1) / nv))


def is_whole(u):
    return u[2] == 1 and u[3] == COUNTS[u[0]]["verses"][u[1] - 1]


def read_spreadsheet():
    wb = openpyxl.load_workbook(XLSX, data_only=True)
    found = {}
    for ws in wb.worksheets[1:]:
        for row in ws.iter_rows(max_row=24):
            for c in row:
                if not isinstance(c.value, str) or c.value.strip() in ("Notes", "."):
                    continue
                for k in range(1, 4):  # the date sits 1-2 rows above the reading
                    v = ws.cell(row=c.row - k, column=c.column).value
                    if isinstance(v, dt.datetime):
                        found[v.date()] = c.value.strip()
                        break
    return sorted(found.items())


# --------------------------------------------------------------- labelling ---
def label(units, for_link=False):
    """Human label like 'Genesis 1–4' or '1 Samuel 29–31; 2 Samuel 1'."""
    groups = []
    for u in units:
        if groups and groups[-1][0] == u[0]:
            groups[-1][1].append(u)
        else:
            groups.append((u[0], [u]))
    dash = "-" if for_link else "–"
    parts = []
    for b, us in groups:
        nch = len(COUNTS[b]["verses"])
        name = BOOKS[b]
        if nch == 1:
            parts.append(name)
            continue
        pieces, run = [], []
        for u in us:
            if is_whole(u) and run and is_whole(run[-1]) and run[-1][1] == u[1] - 1:
                run.append(u)
                continue
            if run:
                pieces.append(run)
            run = [u]
        pieces.append(run)
        strs = []
        for p in pieces:
            if len(p) == 1 and not is_whole(p[0]):
                strs.append(f"{p[0][1]}:{p[0][2]}{dash}{p[0][3]}")
            elif len(p) == 1:
                strs.append(f"{p[0][1]}")
            else:
                strs.append(f"{p[0][1]}{dash}{p[-1][1]}")
        single = len(strs) == 1 and dash not in strs[0] and ":" not in strs[0]
        if name == "Psalms" and (single or ":" in strs[0] and len(strs) == 1):
            name = "Psalm"
        if for_link:
            parts += [f"{name} {s}" for s in strs]
        else:
            parts.append(f"{name} {', '.join(strs)}")
    return "; ".join(parts)


# ------------------------------------------------------------- balancing ---
def week_factor(week):  # week is 1-based
    if week < TAPER_FROM_WEEK:
        return 1.0
    span = WEEKS - TAPER_FROM_WEEK
    return TAPER_START - (TAPER_START - TAPER_END) * (week - TAPER_FROM_WEEK) / span


def chunk_penalty(units, i, j):
    """Discourage chunks that split two books across a day boundary."""
    books = []
    for u in units[i:j]:
        if not books or books[-1] != u[0]:
            books.append(u[0])
    if len(books) == 1:
        return 0.0
    pen = 0.06 * (len(books) - 1)
    first, last = units[i], units[j - 1]
    if not (first[1] == 1 and first[2] == 1):
        pen += 0.35  # starts mid-book and runs into the next one
    if not (last[1] == len(COUNTS[last[0]]["verses"]) and is_whole(last)):
        pen += 0.35  # ends partway into a new book
    return pen


def balance(units, slot_weeks, orig_counts):
    """Split units into len(slot_weeks) chunks. orig_counts[k] is how many units the
    original plan read in slot k; it anchors where each chunk may end."""
    weights = [u[4] ** CHAPTER_WEIGHT for u in units]
    total = sum(weights)
    f = [week_factor(w) for w in slot_weeks]
    targets = [total * x / sum(f) for x in f]
    n, S = len(units), len(slot_weeks)
    orig_end = [0]
    for c in orig_counts:
        orig_end.append(orig_end[-1] + c)
    pre = [0]
    for w in weights:
        pre.append(pre[-1] + w)
    MAXLEN = 24
    INF = float("inf")
    dp = [[INF] * (n + 1) for _ in range(S + 1)]
    back = [[0] * (n + 1) for _ in range(S + 1)]
    dp[0][0] = 0.0
    for s in range(1, S + 1):
        t = targets[s - 1]
        for j in range(s, n + 1):
            over = max(0, abs(j - orig_end[s]) - DRIFT_TOLERANCE)
            drift = DRIFT_PULL * (over / 4) ** 2
            best, arg = INF, -1
            for i in range(max(s - 1, j - MAXLEN), j):
                if dp[s - 1][i] == INF:
                    continue
                w = pre[j] - pre[i]
                c = dp[s - 1][i] + math.log(w / t) ** 2 + chunk_penalty(units, i, j)
                if c < best:
                    best, arg = c, i
            dp[s][j], back[s][j] = best + drift, arg
    chunks, j = [], n
    for s in range(S, 0, -1):
        i = back[s][j]
        chunks.append(units[i:j])
        j = i
    return chunks[::-1]


# ------------------------------------------------------------------ main ---
def day_record(date, track, units):
    words = sum(u[4] for u in units)
    return {
        "d": date.isoformat(),
        "t": track,
        "r": label(units),
        "q": label(units, for_link=True),
        "s": [[u[0], u[1], u[2], u[3]] for u in units],
        "w": words,
    }


def stats(days):
    by_dow = defaultdict(list)
    by_month = defaultdict(list)
    for d in days:
        date = dt.date.fromisoformat(d["d"])
        by_dow[date.strftime("%a")].append(d["w"])
        by_month[date.strftime("%b")].append(d["w"])
    return by_dow, by_month


def main():
    rows = read_spreadsheet()
    original = []
    track_units = defaultdict(list)
    orig_counts = defaultdict(list)  # units per original day, per track
    for date, text in rows:
        units = parse(text)
        offset = (date - ORIG_START).days
        new_date = NEW_START + dt.timedelta(days=offset)
        track = TRACKS[date.weekday()]
        original.append(day_record(new_date, track, units))
        track_units[track] += units
        orig_counts[track].append(len(units))

    # every chapter exactly once?
    seen = defaultdict(int)
    for us in track_units.values():
        for u in us:
            seen[(u[0], u[1])] += u[3] - u[2] + 1
    for b, bk in enumerate(COUNTS):
        for c, nv in enumerate(bk["verses"], 1):
            assert seen[(b, c)] == nv, (BOOKS[b], c, seen[(b, c)], nv)

    # slots per track, in date order
    slots = defaultdict(list)
    for k in range(WEEKS * 7):
        date = NEW_START + dt.timedelta(days=k)
        slots[TRACKS[date.weekday()]].append(date)

    balanced = []
    for track, dates in slots.items():
        weeks = [(d - NEW_START).days // 7 + 1 for d in dates]
        units, counts = track_units[track], orig_counts[track]
        assert len(counts) == len(dates), (track, len(counts), len(dates))
        if track in PIN_LAST_DAY:  # keep the original's final reading on the final day
            k = counts[-1]
            chunks = balance(units[:-k], weeks[:-1], counts[:-1]) + [units[-k:]]
        else:
            chunks = balance(units, weeks, counts)
        for date, chunk in zip(dates, chunks):
            balanced.append(day_record(date, track, chunk))
    balanced.sort(key=lambda d: d["d"])
    original.sort(key=lambda d: d["d"])

    data = {
        "year": YEAR,
        "start": NEW_START.isoformat(),
        "end": (NEW_START + dt.timedelta(days=WEEKS * 7 - 1)).isoformat(),
        "wpm": WPM,
        "books": [{"name": n, "verses": COUNTS[i]["verses"]} for i, n in enumerate(BOOKS)],
        "tracks": TRACK_META,
        "plans": {
            "balanced": {"name": "Balanced", "desc": "Smooths the longest and shortest days, stays within about two readings of the original, lighter through Nov–Dec", "days": balanced},
        },
    }
    OUT_JS.write_text("// Generated by tools/build_plan.py — do not edit by hand.\nwindow.PLAN_DATA = "
                      + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")
    write_report(original, balanced)
    print(f"wrote {OUT_JS.relative_to(ROOT)} ({OUT_JS.stat().st_size // 1024} KB) and {OUT_MD.name}")


def chapters(day):
    return sum((ve - vs + 1) / COUNTS[b]["verses"][c - 1] for b, c, vs, ve in day["s"])


def write_report(original, balanced):
    L = ["# Reading plan balance review", "",
         "Word counts are KJV words per day (a stand-in for reading time; ~200 words ≈ 1 minute).", ""]
    L += ["## Per weekday", "",
          "| Day | Section | Original avg | Original min–max | Balanced avg | Balanced min–max |",
          "|---|---|---:|---:|---:|---:|"]
    o_dow, o_mon = stats(original)
    b_dow, b_mon = stats(balanced)
    names = {"Sun": "Law", "Mon": "Prophets", "Tue": "Prophets", "Wed": "Writings",
             "Thu": "Writings", "Fri": "New Testament", "Sat": "New Testament"}
    for d in ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]:
        o, b = o_dow[d], b_dow[d]
        L.append(f"| {d} | {names[d]} | {st.mean(o):,.0f} | {min(o):,}–{max(o):,} | "
                 f"{st.mean(b):,.0f} | {min(b):,}–{max(b):,} |")
    L += ["", "## Per month (average words/day)", "", "| Month | Original | Balanced |", "|---|---:|---:|"]
    for m in ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]:
        L.append(f"| {m} | {st.mean(o_mon[m]):,.0f} | {st.mean(b_mon[m]):,.0f} |")
    for title, days in (("Original", original), ("Balanced", balanced)):
        L += ["", f"## {title}: heaviest and lightest days", ""]
        srt = sorted(days, key=lambda d: d["w"])
        L.append("Heaviest: " + "; ".join(f"{d['r']} ({d['w']:,})" for d in srt[::-1][:8]))
        L.append("")
        L.append("Lightest: " + "; ".join(f"{d['r']} ({d['w']:,})" for d in srt[:8]))
    # how far the balanced plan sits from the original, in chapters, per section
    cum = defaultdict(float)
    drift = []
    by_date = {d["d"]: d for d in original}
    for d in balanced:
        o = by_date[d["d"]]
        cum[d["t"]] += chapters(d) - chapters(o)
        drift.append(abs(cum[d["t"]]))
    same = sum(1 for d in balanced if d["r"] == by_date[d["d"]]["r"])
    L += ["", "## Distance from the original", "",
          f"On average the balanced plan is {st.mean(drift):.1f} chapters ahead of or behind the original "
          f"(at most {max(drift):.0f}). {same} of {len(balanced)} days have exactly the same reading; "
          "most others differ by a chapter or two at the start or end."]
    L += ["", "## Full balanced plan", "", "| Date | Day | Balanced | Words | Original | Words |", "|---|---|---|---:|---|---:|"]
    for d in balanced:
        date = dt.date.fromisoformat(d["d"])
        o = by_date[d["d"]]
        L.append(f"| {date:%b %-d} | {date:%a} | {d['r']} | {d['w']:,} | {o['r']} | {o['w']:,} |")
    OUT_MD.write_text("\n".join(L) + "\n")


if __name__ == "__main__":
    main()
