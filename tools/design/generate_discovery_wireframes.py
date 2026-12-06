"""Build boards 20–22 and refresh the three authentication journey boards."""

from generate_wireframes import Board, EDGE, INK, MUTED, SOFT, auth, flow
from generate_issue_community_wireframes import panel, heading


def screen(slug, title, subtitle, section):
    b = Board(slug, title, subtitle)
    for e in b.elements:
        old = e.get('text', '')
        if old.startswith('PRODUCT DESIGN') or old.startswith('WBS-3.1'):
            label = ('PRODUCT DESIGN  /  DISCOVERY & AI' if old.startswith('PRODUCT')
                     else 'WBS-3.4c  /  06 Dec 2026')
            e.update(text=label, originalText=label)
    b.shell(active=section)
    if section != 'Home':
        b.text(520, 182, section, 14, w=150)
        b.line(520, 220, 520+len(section)*7, 220, color=INK)
    return b


def search():
    b = screen('20-search-results', '20 / Search results', 'FR-51–52  /  NFR-22', 'Search')
    heading(b, 'Search', 'Find posts, reading material, communities and people.')
    b.field(80, 348, 'Keywords', 'retrieval', 794)
    b.button(896, 372, 'Search', 216, primary=True)
    for i, name in enumerate(('All', 'Posts', 'Articles', 'Issues', 'Communities', 'Users')):
        b.button(80+i*142, 449, name, 130, primary=name=='Articles')
    b.field(80, 518, 'Filter articles by tag', 'Evaluation', 290)
    b.text(815, 558, 'Sorted by relevance', 14, MUTED, w=294, align='right')
    for y, title, tail, author in [(620, 'A guide to', 'evaluation', 'Alperen KARA'),
                                   (762, 'Measuring', 'quality', 'Mira Chen')]:
        b.box(80, y, 1032, 124)
        b.text(100, y+16, 'ARTICLE   /   EVALUATION', 12, MUTED, w=380)
        b.text(100, y+50, title, 21, w=112)
        b.box(218, y+45, 94, 32, '#e3e6eb', '#e3e6eb')
        b.text(226, y+50, 'retrieval', 21, w=84)
        b.text(320, y+50, tail, 21, w=540)
        b.text(100, y+91, author, 14, MUTED, w=440)
    b.button(80, 920, 'Load more', 144)
    for x, title, action in [(258, 'No matching articles', 'Clear tag'), (694, 'Search unavailable', 'Retry')]:
        b.box(x, 906, 418, 76)
        b.text(x+14, 915, 'ALTERNATIVE STATE', 10, MUTED, w=210)
        b.text(x+14, 939, title, 15, w=240)
        b.button(x+291, 929, action, 112, h=32)
    b.notes('No results: try another keyword or clear the tag. Blank query: invite a search.',
            'Append the next numbered page; keep earlier matches visible.',
            'Search unavailable (503). Retry the same query or return to feed.',
            '375: scroll tabs horizontally. 768: pair search and submit. 1280: wide result rows. Reset page on query/filter changes. Clear tag on Posts, Communities or Users.',
            'FormField, Button, tabs, EmptyState and ErrorAlert. Highlight matches as safe text.')
    b.save()


def recommendations():
    b = screen('21-home-recommendations', '21 / Home with recommendations', 'FR-54–56  /  Feed and discovery', 'Home')
    heading(b, 'Home', 'Latest posts from your network')
    b.button(594, 250, 'Create post', 140, primary=True)
    b.post(80, 350, w=654, own=True)
    b.post(80, 574, w=654)
    for e in b.elements:
        if e['y'] >= 574 and e.get('text') == 'A small experiment with open models.':
            e.update(text='Which retrieval metric do you use?', originalText='Which retrieval metric do you use?')
        if e['y'] >= 574 and e.get('text', '').startswith('Sharing what I learned'):
            label = 'We compared recall at five and ten results on the same query set.'
            e.update(text=label, originalText=label)
    b.button(80, 808, 'Load more', 130)
    panel(b, 758, 350, 354, 254, 'Suggested for you')
    for y, kind, title in [(421,'ARTICLE','Evaluating retrieval quality'), (512,'ISSUE','Why does recall drop?')]:
        b.text(778, y, kind, 12, MUTED, w=302)
        b.text(778, y+27, title, 17, w=314)
    panel(b, 758, 625, 354, 255, 'Who to follow')
    for y, name, handle in [(699,'Deniz Aksoy','@deniz'),(784,'Ece Kaya','@ece')]:
        b.text(778, y, name, 17, w=180)
        b.text(778, y+30, handle, 13, MUTED, w=184)
        b.button(1000, y, 'Follow', 92)
    b.notes('No matching interests: show eligible fallback suggestions. Hide an empty widget.',
            'Load widgets independently. The feed stays usable while either panel loads.',
            'Retry a failed widget locally. Failed Follow restores its button. Success removes the person from suggestions.',
            '375: place both widgets after the first feed card, before remaining posts. 768: two widgets in a row below that card. 1280: right sidebar.',
            'Post card, Button and ErrorAlert. Suggest eligible articles/issues; exclude self and already-followed people.')
    b.save()


def review():
    b = screen('22-ai-suggestion-review', '22 / AI suggestion review', 'FR-57–69  /  Composer states', 'Composer')
    heading(b, 'Review an AI suggestion', 'Alperen KARA   /   Post composer')
    panel(b, 80, 347, 1032, 140, 'Before your first AI request')
    b.text(100, 404, 'Your prompt and selected content go to an AI provider. Check the result before sharing.', 16, w=766)
    b.button(893, 397, 'Acknowledge', 198)
    panel(b, 80, 507, 375, 355, 'Your requests')
    for i, (kind, state) in enumerate([('Post edit','Running'),('Image','Pending'),('Post edit','Completed'),('Draft','Failed'),('Draft','Cancelled')]):
        y = 576+i*51
        b.text(100, y, kind, 15, w=95)
        b.text(200, y, state, 14, MUTED, w=111)
        if i<2:
            b.button(334, y-7, 'Cancel', 99, h=32)
    panel(b, 475, 507, 637, 355, 'Edit suggestion')
    b.pill(929, 526, 'AI-generated', 159)
    b.text(495, 577, 'WORD CHANGES', 12, MUTED, w=490)
    b.text(495, 607, '− The model did better.', 16, w=568)
    b.text(495, 637, '+ Recall improved on longer queries.', 16, w=568)
    b.line(495, 682, 1092, 682)
    b.text(495, 705, 'Use this version, edit its text, or discard the suggestion.', 15, w=592)
    for x, name, width in [(495,'Accept',120),(627,'Edit',96),(735,'Reject',106)]:
        b.button(x, 772, name, width, primary=name=='Accept')
    b.box(80, 890, 1032, 90, SOFT, EDGE)
    b.text(100, 907, 'PUBLISHED POST   /   AFTER EXPLICIT PUBLISH', 12, MUTED, w=654)
    b.text(100, 940, 'Alperen KARA   ·   Recall improved on longer queries.', 17, w=790)
    b.pill(929, 923, 'AI-assisted', 159)
    b.notes('No requests yet: acknowledge the notice, then request a draft or edit.',
            'Pending/running requests can be cancelled. Keep the composer editable.',
            '503: AI unavailable; preserve draft. 429: wait before retry. 409: reload a decided or used suggestion.',
            '375: notice, requests, review stack. 768: stack with inline actions. 1280: history beside diff. Accept/Edit returns text to composer; Reject keeps original. Publish is separate.',
            'Button, badges, ErrorAlert and a text diff. First use and published result illustrate separate moments.')
    b.save()


if __name__ == '__main__':
    auth(True)
    auth(False)
    flow()
    search()
    recommendations()
    review()
