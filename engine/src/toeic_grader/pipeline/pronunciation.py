"""Pronunciation evidence (PLAN_PHASE_2 §2.6). Indirect indicators only: no phoneme scoring."""

from __future__ import annotations

from typing import Any

from toeic_grader.pipeline.align import align, error_counts
from toeic_grader.pipeline.fluency import place_pauses
from toeic_grader.pipeline.words import RefWord, Token

_CLAUSE_PUNCT = (",", ".", ";", ":", "?", "!")


def low_confidence_words(raw_words: list[dict[str, Any]], threshold: float) -> list[dict[str, Any]]:
    return [
        {"w": str(w["w"]).strip(), "start": w["start"], "p": w["p"]}
        for w in raw_words
        if float(w["p"]) < threshold
    ]


def _hint(ref: str, heard: str) -> str | None:
    if heard == ref:
        return None
    if (ref.endswith("es") and heard == ref[:-2]) or (ref.endswith("s") and heard == ref[:-1]):
        return "missing_final_s"
    if ref.endswith("ed") and heard in (ref[:-2], ref[:-1]):
        return "missing_ed"
    if ref.startswith("th") and heard[:1] in ("t", "d", "f", "s") and heard[1:] == ref[2:]:
        return "th_substitution"
    if len(ref) > 2 and heard == ref[:-1] and ref[-1] not in "aeiouy":
        return "final_consonant_dropped"
    if ref.startswith(("sh", "ch")) and heard.startswith("s") and heard[1:] == ref[2:]:
        return "sh_substitution"
    return None


def read_aloud_alignment(
    ref_words: list[RefWord],
    content: list[Token],
    silences: list[dict[str, float]],
    break_s: float,
) -> dict[str, Any]:
    ref_tokens: list[tuple[str, int]] = [
        (tok, wi) for wi, rw in enumerate(ref_words) for tok in rw.tokens
    ]
    steps = align([t for t, _ in ref_tokens], [t.text for t in content])
    per_word: list[dict[str, Any]] = [
        {"ref": rw.raw, "index": rw.index, "ops": [], "heard": [], "start": None, "end": None}
        for rw in ref_words
    ]
    inserted: list[dict[str, Any]] = []
    last_hyp_for_word: dict[int, int] = {}
    for s in steps:
        if s.ref_index is None:
            h = content[s.hyp_index]  # type: ignore[index]
            inserted.append({"w": h.text, "start": h.start})
            continue
        wi = ref_tokens[s.ref_index][1]
        entry = per_word[wi]
        entry["ops"].append(s.op)
        if s.hyp_index is not None:
            h = content[s.hyp_index]
            entry["heard"].append(h.text)
            entry["start"] = h.start if entry["start"] is None else entry["start"]
            entry["end"] = h.end
            last_hyp_for_word[wi] = s.hyp_index

    words_out = []
    hints = []
    for wi, e in enumerate(per_word):
        ops = e["ops"]
        if ops and all(o == "correct" for o in ops):
            status = "correct"
        elif ops and all(o == "deleted" for o in ops):
            status = "deleted"
        else:
            status = "substituted"
        item = {
            "ref": e["ref"],
            "index": e["index"],
            "status": status,
            "start": e["start"],
            "end": e["end"],
        }
        if status == "substituted":
            item["heard"] = " ".join(e["heard"])
            ref_norm = " ".join(ref_words[wi].tokens)
            kind = _hint(ref_norm, item["heard"])
            if kind:
                hints.append(
                    {
                        "type": kind,
                        "ref": ref_norm,
                        "heard": item["heard"],
                        "start": e["start"],
                        "certainty": "possible (may be an ASR error)",
                    }
                )
        words_out.append(item)

    counts = error_counts(steps)
    n_ref = len(ref_tokens)
    correct_words = sum(1 for w in words_out if w["status"] == "correct")

    # Observed breaks: a pause >= break_s right after the last heard token of a reference word.
    pauses = place_pauses(content, silences, break_s)
    pause_after = {p["after_token"] for p in pauses}
    observed = sorted(
        ref_words[wi].index for wi, hj in last_hyp_for_word.items() if hj in pause_after
    )
    punct = [rw.index for rw in ref_words[:-1] if rw.raw.endswith(_CLAUSE_PUNCT)]
    return {
        "match_rate": round(correct_words / len(ref_words), 3) if ref_words else None,
        "token_error_counts": counts,
        "reference_token_count": n_ref,
        "words": words_out,
        "inserted": inserted,
        "possible_l1_patterns": hints,
        "_observed_breaks": observed,
        "_punct_breaks": punct,
    }


def list_item_end_times(
    list_items: list[str], words: list[dict[str, Any]]
) -> list[tuple[str, float | None]]:
    """End time of each annotated list item's last word, found in the aligned reference words."""
    from toeic_grader.pipeline.text import normalize

    norm = [normalize(w["ref"]) for w in words]
    out: list[tuple[str, float | None]] = []
    search_from = 0
    for item in list_items:
        target = normalize(item).split()
        found: float | None = None
        for i in range(search_from, len(norm) - len(target) + 1):
            if [norm[i + k] for k in range(len(target))] == target:
                last = words[i + len(target) - 1]
                found = last["end"] if last["status"] != "deleted" else None
                search_from = i + len(target)
                break
        out.append((item, found))
    return out
