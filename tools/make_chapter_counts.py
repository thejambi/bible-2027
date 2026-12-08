"""Regenerate chapter_counts.json (verses + KJV word counts per chapter).

Only needed if you want to rebuild the counts from scratch:
    pip install pythonbible
    python tools/make_chapter_counts.py
"""
import json
from pathlib import Path

import pythonbible as bible

out = []
for b in bible.Book:
    if b.value > 66:
        continue
    verses, words = [], []
    for c in range(1, bible.get_number_of_chapters(b) + 1):
        n = bible.get_number_of_verses(b, c)
        w = 0
        for v in range(1, n + 1):
            try:
                w += len(bible.get_verse_text(b.value * 1_000_000 + c * 1000 + v).split())
            except Exception:
                pass
        verses.append(n)
        words.append(w)
    out.append({"name": b.title, "verses": verses, "words": words})

Path(__file__).with_name("chapter_counts.json").write_text(json.dumps(out, separators=(",", ":")))
print(f"{len(out)} books, {sum(len(b['verses']) for b in out)} chapters")
