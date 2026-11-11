"""Privacy-preserving prompt templates for external model inference (NFR-28).

Only prompt text, source text, and attached media metadata/bytes are included.
No user IDs, email addresses, IP addresses, database keys, or unrelated state
are sent to external model providers.
"""

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.modules.ai_assistant.providers.base import ProviderRequest

MEDIA_INFERENCE_SYSTEM = (
    "You are a technical AI assistant analyzing an image or media asset for an AI engineering "
    "platform. Based strictly on the provided media and the user's prompt, provide a precise, "
    "technical description or answer. Do not include extraneous conversational filler."
)

POST_DRAFT_SYSTEM = (
    "You are a technical AI assistant drafting a technical post for AI Connect. Based strictly "
    "on the user's prompt, draft a concise, engaging, and technically sound social post. "
    "Do not include preamble or meta-commentary."
)

POST_EDIT_SYSTEM = (
    "You are a technical AI assistant editing a technical post for AI Connect. Improve the source "
    "text strictly following the user's editing instructions. Maintain technical correctness and "
    "preserve the author's original intent without hallucinating new claims."
)


def render_prompt(request: "ProviderRequest") -> str:
    """Render a privacy-preserving prompt string for the requested task (NFR-28)."""
    kind = str(request.kind).lower()

    if "media_inference" in kind:
        if request.source_text:
            return (
                f"{MEDIA_INFERENCE_SYSTEM}\n\n"
                f"Context:\n{request.source_text}\n\n"
                f"User Request: {request.prompt}"
            )
        return f"{MEDIA_INFERENCE_SYSTEM}\n\nUser Request: {request.prompt}"

    if "post_draft" in kind:
        if request.source_text:
            return (
                f"{POST_DRAFT_SYSTEM}\n\n"
                f"Context / Reference Notes:\n{request.source_text}\n\n"
                f"Drafting Instructions: {request.prompt}"
            )
        return f"{POST_DRAFT_SYSTEM}\n\nDrafting Instructions: {request.prompt}"

    if "post_edit" in kind:
        source = request.source_text or ""
        return (
            f"{POST_EDIT_SYSTEM}\n\n"
            f"Source Text:\n{source}\n\n"
            f"Editing Instructions:\n{request.prompt}"
        )

    # Fallback for generic or custom kinds
    if request.source_text:
        return f"Context:\n{request.source_text}\n\nPrompt:\n{request.prompt}"
    return request.prompt
