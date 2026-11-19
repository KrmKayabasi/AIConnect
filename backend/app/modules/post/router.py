"""HTTP routes for the post module (D-06).

WBS-5.1b (media upload/delete) and WBS-5.2 (follow relations) are wired here.

TODO(WBS-5.1a): the post, like, comment and feed endpoints attach to this same
`router`. Add them on their own APIRouter and `router.include_router(...)` it below, or
declare them directly on `router`, so the post module keeps exactly one router object
(the module registry imports `app.modules.post.router.router`).
"""

from fastapi import APIRouter

from .follows import follow_router
from .media import media_router

router = APIRouter()
router.include_router(media_router)
router.include_router(follow_router)
