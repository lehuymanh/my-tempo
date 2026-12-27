import pytest

from toeic_grader.config import FluencyConfig
from toeic_grader.pipeline.align import align, error_counts, wer
from toeic_grader.pipeline.content import check_facts, content_evidence, false_premise_cues
from toeic_grader.pipeline.fluency import fluency_evidence
from toeic_grader.pipeline.pronunciation import list_item_end_times, read_aloud_alignment
from toeic_grader.pipeline.syllables import count_syllables, heuristic_syllables, syllables
from toeic_grader.pipeline.text import expand_numbers, normalize, number_words, ordinal_words
from toeic_grader.pipeline.words import content_tokens, reference_words, to_tokens


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("The meeting is at 9:30 a.m.", "the meeting is at nine thirty a m"),
        ("It costs $40.", "it costs forty dollars"),
        ("3:00 p.m.", "three o'clock p m"),
        ("3pm", "three p m"),
        ("I am fine", "i am fine"),
        ("at 9:05", "at nine oh five"),
        ("March 14th, 2026", "march fourteenth twenty twenty six"),
        ("in 1998", "in nineteen ninety eight"),
        ("50% off", "fifty percent off"),
        ("children's area", "children's area"),
        ("Well-known", "well known"),
        ("1,250 people", "one thousand two hundred fifty people"),
    ],
)
def test_normalize(raw: str, expected: str) -> None:
    assert normalize(raw) == expected


def test_number_and_ordinal_words() -> None:
    assert number_words(0) == "zero"
    assert number_words(115) == "one hundred fifteen"
    assert ordinal_words(1) == "first"
    assert ordinal_words(22) == "twenty second"
    assert ordinal_words(40) == "fortieth"
    assert expand_numbers("$1,500") == "one thousand five hundred dollars"
    assert expand_numbers("$1,250.50") == "one thousand two hundred fifty dollars fifty cents"


def test_syllables() -> None:
    assert syllables("library") == (3, True)
    assert syllables("community") == (4, True)
    n, found = syllables("blorptionize")
    assert not found and n >= 3
    assert heuristic_syllables("make") == 1
    assert count_syllables(["the", "library"]) == (4, 1.0)


def test_align_and_wer() -> None:
    ref = ["the", "cat", "sat", "on", "the", "mat"]
    hyp = ["the", "cat", "sit", "on", "mat", "today"]
    c = error_counts(align(ref, hyp))
    assert c["substituted"] + c["deleted"] + c["inserted"] == 3
    assert wer(ref, hyp) == pytest.approx(3 / 6)
    c = error_counts(align(["a", "b", "c", "d"], ["a", "x", "c", "d", "e"]))
    assert c == {"correct": 3, "substituted": 1, "deleted": 0, "inserted": 1}
    c = error_counts(align(["a", "b", "c", "d"], ["a", "c", "d"]))
    assert c == {"correct": 3, "substituted": 0, "deleted": 1, "inserted": 0}
    assert wer([], []) == 0.0


def w(word: str, start: float, end: float, p: float = 0.9) -> dict:
    return {"w": word, "start": start, "end": end, "p": p}


def test_tokens_expand_numbers_keep_timing() -> None:
    toks = to_tokens([w("At", 0.0, 0.2), w("9:30.", 0.3, 0.9), w("um", 1.0, 1.2)])
    assert [t.text for t in toks] == ["at", "nine", "thirty", "um"]
    assert toks[2].start == 0.3 and toks[3].is_filler
    assert len(content_tokens(toks)) == 3


def test_fluency_metrics() -> None:
    words = [
        w("I", 0.5, 0.6),
        w("think", 0.6, 0.9),
        w("the", 0.9, 1.0),
        w("um", 1.0, 1.3),
        w("the", 2.0, 2.1),
        w("library", 2.1, 2.6),
        w("is", 2.6, 2.8),
        w("great.", 2.8, 3.2),
        w("I", 3.3, 3.4),
        w("mean", 3.4, 3.6),
        w("really", 3.6, 4.0),
        w("great.", 4.0, 4.5),
    ]
    silences = [{"start": 1.3, "end": 2.0, "dur": 0.7}]
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig())
    assert ev["word_count"] == 11
    assert ev["filled_pause_count_lower_bound"] == 1
    assert ev["pause_count"] == 1 and ev["long_pause_count"] == 0
    assert ev["speech_rate_wpm"] == pytest.approx(11 / 4.0 * 60, rel=0.01)
    # pause after "um" which follows "the" (no punctuation) -> before "the" (not a clause starter)
    assert len(ev["mid_clause_pauses"]) == 1
    assert ev["repetitions"] == [{"phrase": "the", "start": 0.9}]
    assert any(c["text"] == "i mean" for c in ev["self_corrections_lower_bound"])
    assert ev["mean_length_of_run_words"] == pytest.approx(5.5)


def test_fluency_no_words() -> None:
    ev = fluency_evidence([], [], [], FluencyConfig())
    assert ev["word_count"] == 0 and ev["speech_rate_wpm"] is None


def test_read_aloud_alignment_and_hints() -> None:
    ref = reference_words("Please return the books, then visit the third floor.")
    words = [
        w("Please", 0.0, 0.3),
        w("return", 0.3, 0.7),
        w("the", 0.7, 0.8),
        w("book,", 0.8, 1.2),
        w("then", 1.6, 1.8),
        w("visit", 1.8, 2.2),
        w("the", 2.2, 2.3),
        w("turd", 2.3, 2.6),
        w("floor.", 2.6, 3.0),
    ]
    silences = [{"start": 1.2, "end": 1.6, "dur": 0.4}]
    out = read_aloud_alignment(ref, content_tokens(to_tokens(words)), silences, 0.15)
    statuses = {x["ref"]: x["status"] for x in out["words"]}
    assert statuses["books,"] == "substituted" and statuses["Please"] == "correct"
    assert out["match_rate"] == pytest.approx(7 / 9, abs=0.01)
    kinds = {h["type"] for h in out["possible_l1_patterns"]}
    assert "missing_final_s" in kinds
    assert out["_observed_breaks"] == [4]  # pause after word 4 ("books,")
    assert out["_punct_breaks"] == [4]
    ends = list_item_end_times(["the books", "the third floor"], out["words"])
    assert ends[0] == ("the books", 1.2) and ends[1] == ("the third floor", 3.0)


def test_facts_found_missing_wrong() -> None:
    facts = [
        {"label": "location", "values": ["Harbor Hotel", "Conference Room B"]},
        {"label": "start time", "values": ["9:00", "9 a.m."]},
        {"label": "speaker", "values": ["Laura Chen"]},
    ]
    out = check_facts("It's at the Harbor Hotel and it starts at nine in the morning.", facts)
    assert [f["status"] for f in out] == ["found", "found", "missing"]
    out = check_facts("It's at the Harbor Hotel, starting at ten a.m.", facts)
    assert out[1]["status"] == "possibly_wrong" and out[1]["heard_times"] == ["ten a m"]


def test_false_premise_cues() -> None:
    cues = false_premise_cues("Actually, lunch is included in the forty dollar fee.")
    assert "actually" in cues and "included" in cues
    ev = content_evidence(
        {"task": "respond_info", "false_premise": True, "expected_facts": []},
        "Actually no.",
        "pack",
    )
    assert ev["false_premise"] is True and "actually" in ev["correction_cues_heard"]


def test_video_without_text_is_weak() -> None:
    ev = content_evidence({"task": "express_opinion"}, "I think so", "video")
    assert ev["content_evidence"] == "weak"


def test_video_text_is_merged_into_item() -> None:
    """C4-01: with a video exam the prompt text sits in item["text"]; the checks must see it."""
    from toeic_grader.pipeline.content import prompt_item

    opinion = {"task": "express_opinion", "text": {"question_text": "Do you like trains?"}}
    ev = content_evidence(prompt_item(opinion, "video"), "I think so", "video")
    assert "content_evidence" not in ev
    facts = {
        "task": "respond_info",
        "text": {
            "expected_facts": [{"label": "time", "values": ["9 a.m."]}],
            "false_premise": True,
        },
    }
    ev = content_evidence(prompt_item(facts, "video"), "Actually it opens at 9 a.m.", "video")
    assert ev["facts_total"] == 1 and ev["false_premise"] is True
    read = {"task": "read_aloud", "text": {"reference_text": "Hello there."}}
    assert prompt_item(read, "video")["reference_text"] == "Hello there."
    # a pack item is left alone, and a field already at the top level wins
    pack = {"task": "read_aloud", "reference_text": "A", "text": {"reference_text": "B"}}
    assert prompt_item(pack, "pack") is pack
    assert prompt_item(pack, "video")["reference_text"] == "A"


def test_pause_goes_to_nearest_word_boundary() -> None:
    from toeic_grader.pipeline.fluency import place_pauses

    # Whisper stretched "borrow" back into the pause after "study,": the boundary
    # study|borrow (1.25) is still the closest one to the silence 1.0-1.4.
    words = [w("to", 0.5, 0.7), w("study,", 0.7, 1.0), w("borrow", 1.1, 1.6), w("books", 1.6, 2.0)]
    pauses = place_pauses(to_tokens(words), [{"start": 1.0, "end": 1.4, "dur": 0.4}], 0.15)
    assert [p["after_token"] for p in pauses] == [1]


def test_uk_spelling_normalised() -> None:
    assert normalize("the Harbour Hotel centre") == "the harbor hotel center"


def test_two_silences_at_one_boundary_are_one_pause_with_both_durations() -> None:
    """P6.4: a breath splits one pause into two VAD silences at the same word boundary; the
    second used to be dropped, so pause time and pause_ratio came out too low."""
    from toeic_grader.pipeline.fluency import place_pauses

    words = [w("I", 0.0, 0.2), w("think", 0.2, 0.6), w("so", 2.0, 2.3), w("too.", 2.3, 2.7)]
    silences = [{"start": 0.6, "end": 1.1, "dur": 0.5}, {"start": 1.3, "end": 2.0, "dur": 0.7}]
    pauses = place_pauses(to_tokens(words), silences, 0.25)
    assert len(pauses) == 1
    assert pauses[0]["after_token"] == 1
    assert pauses[0]["dur"] == pytest.approx(1.2)
    assert (pauses[0]["start"], pauses[0]["end"]) == (0.6, 2.0)
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig())
    assert ev["pause_ratio"] == pytest.approx(1.2 / 2.7, abs=0.001)
    assert ev["long_pause_count"] == 1


def test_fluency_rates_per_100_words_and_per_minute() -> None:
    """P6.4: the rates that research ties to fluency (pauses per 100 words and per minute,
    fillers per minute, phonation time ratio, pauses at clause ends vs. mid-clause)."""
    words = [
        w("I", 0.0, 0.2),
        w("like", 0.2, 0.5),
        w("tea.", 0.5, 0.9),
        w("It", 1.5, 1.7),
        w("is", 1.7, 1.9),
        w("um", 1.9, 2.2),
        w("the", 2.8, 3.0),
        w("best", 3.0, 3.4),
        w("drink", 3.4, 3.8),
        w("ever.", 3.8, 4.2),
        w("Really.", 4.2, 6.0),
    ]
    silences = [{"start": 0.9, "end": 1.5, "dur": 0.6}, {"start": 2.2, "end": 2.8, "dur": 0.6}]
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig())
    assert ev["word_count"] == 10 and ev["pause_count"] == 2
    assert ev["pauses_per_100_words"] == pytest.approx(20.0)
    assert ev["pauses_per_minute"] == pytest.approx(20.0)
    assert ev["filled_pauses_per_minute"] == pytest.approx(10.0)
    assert ev["phonation_time_ratio"] == pytest.approx(0.8)
    assert ev["clause_end_pause_count"] == 1  # after "tea."
    assert len(ev["mid_clause_pauses"]) == 1  # after "um" before "the"
    assert ev["longest_run_words"] == 5


def test_fluency_reference_levels_are_documented() -> None:
    """P6.4: speech rate and pause rate carry research reference levels (not ETS cut-offs)."""
    from toeic_grader.pipeline.evidence import METRIC_DEFINITIONS

    for key in ("speech_rate_wpm", "pauses_per_100_words"):
        ref = METRIC_DEFINITIONS[key]["reference"]
        assert "B2" in ref and "C1" in ref and "not an ETS" in ref
    for key in (
        "pauses_per_minute",
        "filled_pauses_per_minute",
        "phonation_time_ratio",
        "clause_end_pause_count",
        "longest_run_words",
    ):
        assert key in METRIC_DEFINITIONS


def test_hallucinated_word_in_the_final_silence_is_left_out_of_fluency() -> None:
    """P6 lỗi 16 (found grading a real answer): Whisper wrote "You" in the silent end of a
    60-second answer; the speaking span ran to 59 s and the speech rate halved."""
    text = "I like small companies a lot because I learn many things there."
    words = [w(t, 1.2 + 0.4 * i, 1.5 + 0.4 * i) for i, t in enumerate(text.split())]
    words.append(w("You", 58.0, 58.3))
    silences = [{"start": 6.5, "end": 60.0, "dur": 53.5}]
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig())
    assert ev["word_count"] == 12
    assert ev["speaking_span_s"] == pytest.approx(1.2 + 0.4 * 11 + 0.3 - 1.2, abs=0.01)
    assert ev["speech_rate_wpm"] > 140
    assert ev["stray_words_excluded"] == [{"w": "You", "start": 58.0}]
    assert ev["pause_count"] == 0
    # The real evidence lists only silences inside the speech; the trailing one is known from
    # the last VAD speech frame (speech_end_s).
    ev = fluency_evidence(to_tokens(words), words, [], FluencyConfig(), (1.1, 6.0))
    assert ev["word_count"] == 12 and ev["stray_words_excluded"] == [{"w": "You", "start": 58.0}]
    assert ev["speech_rate_wpm"] > 140


def test_a_real_late_sentence_is_not_dropped() -> None:
    """A learner who pauses and then adds a sentence keeps it: only short stray bits that sit
    inside a VAD silence are left out."""
    words = [w("I", 1.0, 1.2), w("agree.", 1.2, 1.6)]
    late = ["It", "saves", "time", "for", "everyone"]
    words += [w(t, 6.0 + 0.4 * i, 6.3 + 0.4 * i) for i, t in enumerate(late)]
    silences = [{"start": 1.7, "end": 5.9, "dur": 4.2}]
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig(), (0.9, 8.0))
    assert ev["word_count"] == 7 and ev.get("stray_words_excluded", []) == []
    assert ev["long_pause_count"] == 1


def test_silence_outside_the_speech_does_not_inflate_articulation_rate() -> None:
    """C4-03 (bug 17): long silence before the first and after the last word is not a pause, so
    the phonation time never collapses and articulation_rate_sps stays a human rate."""
    words = [w("I", 3.0, 3.2), w("like", 3.2, 3.5), w("trains", 3.5, 4.1), w("very", 4.2, 4.5)]
    silences = [
        {"start": 0.0, "end": 3.0, "dur": 3.0},  # before the first word
        {"start": 4.5, "end": 12.0, "dur": 7.5},  # after the last word
    ]
    ev = fluency_evidence(to_tokens(words), words, silences, FluencyConfig())
    assert ev["pause_count"] == 0 and ev["pause_ratio"] == 0
    assert ev["phonation_time_ratio"] == 1.0
    assert 0 < ev["articulation_rate_sps"] < 10
