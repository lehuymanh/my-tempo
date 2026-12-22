"""Domain-split API routers mounted under /api."""

from __future__ import annotations

from fastapi import APIRouter

from toeic_grader.web.routes.common import _CleanJsonRoute
from toeic_grader.web.routes.dictation import router as dictation_router
from toeic_grader.web.routes.exams import router as exams_router
from toeic_grader.web.routes.grading import router as grading_router
from toeic_grader.web.routes.health import router as health_router
from toeic_grader.web.routes.pronunciation import router as pronunciation_router
from toeic_grader.web.routes.sessions import router as sessions_router
from toeic_grader.web.routes.writing import router as writing_router

router = APIRouter(prefix="/api", route_class=_CleanJsonRoute)
router.include_router(health_router)
router.include_router(exams_router)
router.include_router(sessions_router)
router.include_router(pronunciation_router)
router.include_router(dictation_router)
router.include_router(writing_router)
router.include_router(grading_router)
