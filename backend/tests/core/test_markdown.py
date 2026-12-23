import pytest

from app.core.config import get_settings
from app.core.markdown import first_image_url, markdown_to_text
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


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        ("Text\n\n![a](https://x.test/1.png) ![b](https://x.test/2.png)", "https://x.test/1.png"),
        ("[![a](http://x.test/1.png)](https://x.test)", "http://x.test/1.png"),
        ("![a][ref]\n\n[ref]: https://x.test/ref.png", "https://x.test/ref.png"),
        ("![a](data:image/png;base64,AA) ![b](https://x.test/2.png)", "https://x.test/2.png"),
        ("![a](javascript:alert) ![b](/local.png) ![c](//x.test/3.png)", None),
        ("![a](https://)", None),
        ('<img src="https://x.test/raw.png">', None),
        ("`![a](https://x.test/code.png)`\n\n```\n![a](https://x.test/code.png)\n```", None),
        ("No image, only [a link](https://x.test/1.png).", None),
    ],
)
def test_first_image_url(source, expected):
    assert first_image_url(source) == expected
