"""Unit tests for plain-text XSS and HTML sanitization (NFR-04)."""

import pytest

from app.core.sanitize import clean_plain_text, sanitize_plain_text


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("<script>alert(1)</script>", ""),
        ("Hello <script>alert('xss')</script>World", "Hello World"),
        ("<SCRIPT SRC='https://evil.test/x.js'></SCRIPT>Hi", "Hi"),
        ("<scr<script>ipt>alert(1)</script>", ""),
        ("<scr<script>ipt>alert(1)</scr</script>ipt>", ""),
        ("&lt;script&gt;alert(1)&lt;/script&gt;", ""),
        ("<img src=x onerror=alert(1)>Alice", "Alice"),
        ("<img src=x onerror=alert(1)", ""),
        ("<svg/onload=alert(1)>", ""),
        ("<style>body{display:none}</style>Bio", "Bio"),
        ("<!-- <script>alert(1)</script> -->Clean", "Clean"),
        ("<!-- comment --!><script>alert(1)</script>Clean", "Clean"),
        ("<!-- unclosed comment <script>alert(1)</script>", ""),
        ('<a href="javascript:alert(1)">click</a>', "click"),
        ("Check javascript:alert(1)", "Check alert(1)"),
        ("Check java\tscript:alert(1)", "Check alert(1)"),
        ("java&#x09;script:alert(1)", "alert(1)"),
        ("java&#127;script:alert(1)", "alert(1)"),
        ("Alice&#x0c;Bob&#127;", "AliceBob"),
        ("Check vbscript:msgbox(1)", "Check msgbox(1)"),
        ("data:text/html,<script>alert(1)</script>", ""),
        ("data&#58;text/html,<script>alert(1)</script>", ""),
        ("data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==", ""),
        ("data:text/javascript,alert(1)", ""),
        ("data:text/ecmascript,alert(1)", ""),
        ("data:application/ecmascript,alert(1)", ""),
        ("<scr<scr<scr<scr<scr<script>ipt>ipt>ipt>ipt>ipt>alert(1)</script>", ""),
        ("I like C++ & Python, 2 < 3 and 5 > 1", "I like C++ & Python, 2 < 3 and 5 > 1"),
        ("  <b>Alice</b>\r\nBio line 2\x00  ", "Alice\nBio line 2"),
        ("Tensor<float> shape", "Tensor<float> shape"),
        ("if a<b and c>d", "if a<b and c>d"),
        ("use x<y", "use x<y"),
        ("Learn JavaScript: modern AI", "Learn JavaScript: modern AI"),
        ("Hello<img src=x onerror=alert(1)>", "Hello"),
        ("Hello<svg onload=alert(1)>", "Hello"),
        ('Click<a href="https://evil.test" onclick="alert(1)">here</a>', "Clickhere"),
        ("<marquee onstart=alert(1)>x</marquee>", "x"),
        ("Hello<<b>img src=x onerror=alert(1)>", "Hello"),
        ("<<a>script>alert(1)<</a>/script>", ""),
        ("use x<b\nonclick=alert(1)>", "use x"),
        ("Hello <details open> and", "Hello  and"),
        ('javascript:top.location="https://evil.test"', 'top.location="https://evil.test"'),
        ("javascript:self.alert(1)", "self.alert(1)"),
        ("if (a)<b and c>d", "if (a)<b and c>d"),
        ("if a[0]<b and c>d", "if a[0]<b and c>d"),
        ("if a <b and c> d", "if a <b and c> d"),
        ("vector<vector<int>>", "vector<vector<int>>"),
        ("Map<str, vector<int>>", "Map<str, vector<int>>"),
        ("Pair<Pair<int, str>, vector<float>>", "Pair<Pair<int, str>, vector<float>>"),
    ],
)
def test_sanitize_plain_text_strips_xss_and_preserves_safe_text(raw: str, expected: str) -> None:
    assert sanitize_plain_text(raw) == expected
    assert clean_plain_text(raw) == expected


def test_sanitize_plain_text_single_line_flattens_newlines_and_tabs() -> None:
    assert sanitize_plain_text("  <b>Alice</b>\n\tSmith  ", allow_newlines=False) == "Alice  Smith"
    assert sanitize_plain_text("  Alice\r\nSmith  ", allow_newlines=False) == "Alice Smith"
    assert sanitize_plain_text("Alice&#10;Smith&#x09;Jr", allow_newlines=False) == "Alice Smith Jr"
