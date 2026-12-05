"""Build pipeline/resources/cmudict_syllables.tsv.gz from the raw CMU Pronouncing Dictionary.

Source: https://github.com/cmusphinx/cmudict (cmudict.dict, BSD-2-Clause, see
pipeline/resources/CMUDICT_LICENSE). Only the syllable count of each word's first pronunciation is
kept (number of phones carrying a stress digit). Usage:

    uv run python scripts/build_cmu_syllables.py path/to/cmudict.dict
"""

from __future__ import annotations

import gzip
import sys
from pathlib import Path

OUT = (
    Path(__file__).resolve().parents[1]
    / "src/toeic_grader/pipeline/resources/cmudict_syllables.tsv.gz"
)


def main(src: str) -> None:
    counts: dict[str, int] = {}
    for line in Path(src).read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        word, *phones = line.split()
        if "(" in word:  # alternative pronunciation "word(2)"
            continue
        counts[word.lower()] = sum(1 for p in phones if p[-1].isdigit())
    body = "".join(f"{w}\t{n}\n" for w, n in sorted(counts.items()))
    with gzip.open(OUT, "wt", encoding="utf-8", compresslevel=9) as fh:
        fh.write(body)
    print(f"{len(counts)} words -> {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main(sys.argv[1])
