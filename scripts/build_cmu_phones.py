"""Build pipeline/resources/cmudict_phones.tsv.gz from the raw CMU Pronouncing Dictionary.

Source: https://github.com/cmusphinx/cmudict, file `cmudict.dict` at commit
74790861f652b15e4ac49015a90074ad62a27690 (BSD-2-Clause, see pipeline/resources/CMUDICT_LICENSE).
Every pronunciation of a word is kept, ARPAbet with stress digits, in dictionary order:

    word<TAB>R EH1 D|R IY1 D

Usage:
    uv run python scripts/build_cmu_phones.py path/to/cmudict.dict
"""

from __future__ import annotations

import gzip
import sys
from pathlib import Path

OUT = (
    Path(__file__).resolve().parents[1]
    / "src/toeic_grader/pipeline/resources/cmudict_phones.tsv.gz"
)


def main(src: str) -> None:
    prons: dict[str, list[str]] = {}
    for line in Path(src).read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line:
            continue
        word, *phones = line.split()
        word = word.split("(", 1)[0].lower()  # "read(2)" is the second pronunciation of "read"
        pron = " ".join(phones)
        variants = prons.setdefault(word, [])
        if pron not in variants:
            variants.append(pron)
    body = "".join(f"{w}\t{'|'.join(v)}\n" for w, v in sorted(prons.items()))
    with gzip.open(OUT, "wt", encoding="utf-8", compresslevel=9) as fh:
        fh.write(body)
    n_prons = sum(len(v) for v in prons.values())
    print(f"{len(prons)} words, {n_prons} pronunciations -> {OUT} ({OUT.stat().st_size} bytes)")


if __name__ == "__main__":
    main(sys.argv[1])
