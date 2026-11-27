import pytest

from app.core.sanitize import clean_plain_text


@pytest.mark.parametrize(
    "value", ["<script>", "Box<dyn Error>", "a<b and c>d", "javascript:", "List<img>", "&lt;T&gt;"]
)
def test_preserves_literal_text(value):
    assert clean_plain_text(value) == value


def test_normalizes_controls_without_collapsing_internal_whitespace():
    value = " \r\nA\x00  B\rC\tD\r\nE\x7f\x85F  "
    assert clean_plain_text(value) == "A  B\nC\tD\nEF"
    assert clean_plain_text(value, allow_newlines=False) == "A  B C D EF"
