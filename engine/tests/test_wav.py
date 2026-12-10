from __future__ import annotations

import pytest

from helpers import wav_bytes
from toeic_grader.audio.wav import WavError, estimate_overrun_s, read_wav


def test_reads_16k_mono():
    info, samples = read_wav(wav_bytes(1.5))
    assert info.duration_s == pytest.approx(1.5)
    assert len(samples) == 24000


@pytest.mark.parametrize(
    "kwargs",
    [{"rate": 44100}, {"channels": 2}],
)
def test_rejects_wrong_format(kwargs):
    with pytest.raises(WavError, match="16 kHz mono"):
        read_wav(wav_bytes(0.5, **kwargs))


def test_rejects_garbage():
    with pytest.raises(WavError):
        read_wav(b"RIFF....not a wav")


def test_truncated_odd_length_data_is_a_wav_error():
    """A data chunk cut mid-sample must map to 400 (WavError), not a bare ValueError (500)."""
    with pytest.raises(WavError):
        read_wav(wav_bytes(0.5)[:-1])


def _samples(**kwargs):
    return read_wav(wav_bytes(**kwargs))[1]


def test_silent_tail_is_not_overrun():
    main = _samples(seconds=3, noise=0.002)
    tail = _samples(seconds=2, freq=None, noise=0.002)
    assert estimate_overrun_s(main, tail, 0.3) == 0.0


def test_voice_in_tail_is_overrun():
    main = _samples(seconds=3, noise=0.002)
    tail = _samples(seconds=2, tone_from=0, tone_to=1.2, noise=0.002)
    assert estimate_overrun_s(main, tail, 0.3) == pytest.approx(1.2, abs=0.05)


def test_short_blip_below_minimum_ignored():
    main = _samples(seconds=3, noise=0.002)
    tail = _samples(seconds=2, tone_from=0, tone_to=0.1, noise=0.002)
    assert estimate_overrun_s(main, tail, 0.3) == 0.0


def test_noisy_room_raises_threshold():
    # Uniform noise of 0.02 is about -39 dBFS: above the -45 floor, below the -30 ceiling.
    noisy_main = _samples(seconds=3, freq=None, noise=0.02)
    noisy_tail = _samples(seconds=2, freq=None, noise=0.02)
    assert estimate_overrun_s(noisy_main, noisy_tail, 0.3) == 0.0


def test_speaker_who_never_pauses_still_flagged():
    loud_main = _samples(seconds=3, amplitude=0.5)
    tail = _samples(seconds=2, tone_from=0, tone_to=0.8, amplitude=0.3)
    assert estimate_overrun_s(loud_main, tail, 0.3) == pytest.approx(0.8, abs=0.05)
