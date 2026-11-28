# Shared user-text fixtures

Read `xss_payloads.txt` as UTF-8, one input per line. WBS-5.5b checks that posts and comments display these strings as React text. WBS-6.2 and WBS-7.2 use the same inputs for article and issue previews and published views, checking that raw HTML is skipped and that links and images accept only the documented schemes. The API round-trip tests compare the original strings before rendering.
