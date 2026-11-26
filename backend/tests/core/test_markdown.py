import pytest

from app.core.config import get_settings
from app.core.markdown import markdown_to_text
from app.modules.article.articles import _excerpt


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("# A\n\n- one\n- **two**", "A one two"),
        ("left <em>label</em> right", "left label right"),
        ("<script>marker</script>\n\nvisible", "visible"),
        ("<!-- hidden -->", ""),
        ("<scr<script>ipt>", ""),
        ('Before <svg/onload=""> after', "Before after"),
        ("&lt;tag&gt;", "<tag>"),
        ("[link](javascript:) ![alt](data:,marker)", "link alt"),
        ("~~~rust\nBox<dyn Error>\n~~~", "Box<dyn Error>"),
        ("Use `a<b` here", "Use a<b here"),
    ],
)
def test_extracts_visible_text_and_code(source, expected):
    assert markdown_to_text(source) == expected


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("eight ch words", "eight ch"),
        ("one longer word", "one"),
        ("enormousword", ""),
        ("short", "short"),
    ],
)
def test_word_boundary(source, expected, monkeypatch):
    monkeypatch.setattr(get_settings(), "ARTICLE_EXCERPT_LENGTH", 8)
    assert _excerpt(source) == expected
