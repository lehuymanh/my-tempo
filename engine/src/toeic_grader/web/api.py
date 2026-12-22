"""REST API facade re-exporting domain routers from `toeic_grader.web.routes`."""

from __future__ import annotations

from toeic_grader.exams.timing import validate_timing_data
from toeic_grader.web.routes import router
from toeic_grader.web.routes.common import (
    MAX_DRAFT_BYTES,
    MAX_JSON_BYTES,
    MAX_UPLOAD_BYTES,
    SelfCheckBody,
    _CleanJsonRequest,
    _CleanJsonRoute,
    _read_body,
    _read_json,
    _scrub,
    _too_big,
)
from toeic_grader.web.routes.dictation import DictationYoutubeBody
from toeic_grader.web.routes.exams import (
    RenameBody,
    RestoreBody,
    SplitBody,
    TranscribeBody,
    YoutubeImportBody,
)
from toeic_grader.web.routes.grading import (
    ApiGradeBody,
    ApiKeyBody,
    CodeGradeBody,
)
from toeic_grader.web.routes.health import OpenFolderBody, health
from toeic_grader.web.routes.pronunciation import (
    PhoneFeedbackBody,
    TtsDownloadBody,
    TtsSpeakBody,
    TtsWarmupBody,
)
from toeic_grader.web.routes.writing import WritingAnswer, WritingStart

__all__ = [
    "MAX_DRAFT_BYTES",
    "MAX_JSON_BYTES",
    "MAX_UPLOAD_BYTES",
    "ApiGradeBody",
    "ApiKeyBody",
    "CodeGradeBody",
    "DictationYoutubeBody",
    "OpenFolderBody",
    "PhoneFeedbackBody",
    "RenameBody",
    "RestoreBody",
    "SelfCheckBody",
    "SplitBody",
    "TranscribeBody",
    "TtsDownloadBody",
    "TtsSpeakBody",
    "TtsWarmupBody",
    "WritingAnswer",
    "WritingStart",
    "YoutubeImportBody",
    "_CleanJsonRequest",
    "_CleanJsonRoute",
    "_read_body",
    "_read_json",
    "_scrub",
    "_too_big",
    "health",
    "router",
    "validate_timing_data",
]
