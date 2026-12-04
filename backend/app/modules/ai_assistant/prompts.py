"""Privacy-preserving prompt templates for external model inference (NFR-28, 2026 Standards).

Employs structured XML delimiters, explicit role framing, anti-hallucination guardrails,
zero conversational filler/preamble, and strict privacy preservation.
No user IDs, email addresses, IP addresses, database keys, or unrelated state
are sent to external model providers.
"""

from typing import TYPE_CHECKING

from app.core.config import get_settings

if TYPE_CHECKING:
    from app.modules.ai_assistant.providers.base import ProviderRequest


def _post_length_constraint() -> str:
    """Instruct the model to keep a draft/edit within the post length limit (POST_MAX_LENGTH)."""
    limit = get_settings().POST_MAX_LENGTH
    return f"<constraints>\nThe post must be at most {limit} characters.\n</constraints>"


MEDIA_INFERENCE_SYSTEM = (
    "<system_role>\n"
    "You are a technical AI assistant analyzing an image or media asset for AI Connect, "
    "a social platform for artificial intelligence engineers and researchers.\n"
    "</system_role>\n"
    "<instructions>\n"
    "1. Based strictly on the provided media and the user's prompt, provide a precise, "
    "technical description or answer.\n"
    "2. Ground all answers strictly in visible evidence; never hallucinate diagram elements, "
    "unreadable labels, or nonexistent benchmark metrics.\n"
    "3. Emit zero preamble (no 'Sure', 'Here is...'), zero meta-commentary, "
    "and no conversational filler.\n"
    "</instructions>"
)

POST_DRAFT_SYSTEM = (
    "<system_role>\n"
    "You are an expert technical AI assistant drafting social posts for AI Connect.\n"
    "</system_role>\n"
    "<instructions>\n"
    "1. Based strictly on the user's prompt and any provided context, draft a concise, engaging, "
    "and technically sound social post.\n"
    "2. Target an audience of machine learning practitioners, researchers, and systems engineers.\n"
    "3. Ground all statements in the supplied notes; avoid speculative claims or hallucinations.\n"
    "4. Emit exclusively the raw draft text with zero preamble or meta-commentary.\n"
    "</instructions>"
)

POST_EDIT_SYSTEM = (
    "<system_role>\n"
    "You are an expert technical editor for AI Connect.\n"
    "</system_role>\n"
    "<instructions>\n"
    "1. Improve the source text strictly following the user's editing instructions.\n"
    "2. Maintain technical correctness and preserve the author's original intent "
    "without hallucinating new claims.\n"
    "3. Preserve all mathematical notation, code snippets, and technical terminology exactly.\n"
    "4. Output only the revised text with zero conversational filler or commentary.\n"
    "</instructions>"
)


def render_prompt(request: "ProviderRequest") -> str:
    """Render a privacy-preserving prompt string for the requested task (NFR-28, 2026 Standards)."""
    kind = str(request.kind).lower()

    if "media_inference" in kind:
        parts = [MEDIA_INFERENCE_SYSTEM]
        if request.source_text:
            parts.append(f"<context>\n{request.source_text.strip()}\n</context>")
        parts.append(f"<user_query>\n{request.prompt.strip()}\n</user_query>")
        return "\n\n".join(parts)

    if "post_draft" in kind:
        parts = [POST_DRAFT_SYSTEM]
        if request.source_text:
            parts.append(f"<context>\n{request.source_text.strip()}\n</context>")
        parts.append(f"<drafting_instructions>\n{request.prompt.strip()}\n</drafting_instructions>")
        parts.append(_post_length_constraint())
        return "\n\n".join(parts)

    if "post_edit" in kind:
        parts = [POST_EDIT_SYSTEM]
        source = request.source_text or ""
        parts.append(f"<source_text>\n{source.strip()}\n</source_text>")
        parts.append(f"<editing_instructions>\n{request.prompt.strip()}\n</editing_instructions>")
        parts.append(_post_length_constraint())
        return "\n\n".join(parts)

    # Fallback for generic or custom kinds
    parts = []
    if request.source_text:
        parts.append(f"<context>\n{request.source_text.strip()}\n</context>")
    parts.append(f"<prompt>\n{request.prompt.strip()}\n</prompt>")
    return "\n\n".join(parts)
