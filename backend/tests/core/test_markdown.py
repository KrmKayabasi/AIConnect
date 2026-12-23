import uuid

import pytest

from app.core.config import get_settings
from app.core.markdown import first_image_url, markdown_to_text, media_image_ids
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


A, B = uuid.uuid4(), uuid.uuid4()


@pytest.mark.parametrize(
    ("source", "expected"),
    [
        (f"![a](media:{A}) text ![b](media:{B})\n\n![again](media:{A})", [A, B]),
        (f"[![a](media:{str(A).upper()})](https://x.test)", [A]),
        (f"[not an image](media:{A}) `![code](media:{A})`", []),
        (f"![a](media:{A}/../x) ![b](media:nope) ![c](https://x.test/media:{A})", []),
    ],
)
def test_uploaded_images_are_found_by_reference(source, expected):
    assert media_image_ids(source) == expected


def test_cover_is_the_first_image_that_can_be_shown():
    source = f"![gone](media:{A}) ![mine](media:{B}) ![web](https://x.test/a.png)"
    assert first_image_url(source, {B: "https://signed.test/b"}) == "https://signed.test/b"
    assert first_image_url(source) == "https://x.test/a.png"
