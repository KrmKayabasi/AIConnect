"""Generate only article/taxonomy boards 10-13; preserve the core boards 01-09.

Run: python tools/design/generate_article_wireframes.py
Uses the existing editable Excalidraw primitives and strict PNG renderer.
"""

from generate_wireframes import Board, EDGE, INK, MUTED, SOFT, WHITE


class ArticleBoard(Board):
    def __init__(self, slug, title, subtitle, admin=False):
        super().__init__(slug, title, subtitle)
        replacements = {
            'PRODUCT DESIGN  /  CORE SCREENS': 'PRODUCT DESIGN  /  ARTICLES & TAXONOMY',
            'WBS-3.1  /  Core journey  /  02 Nov 2026': 'WBS-3.4a  /  FR-22–29  /  21 Nov 2026',
        }
        for element in self.elements:
            if element.get('text') in replacements:
                value = replacements[element['text']]
                element.update(text=value, originalText=value)
        self.shell(active='Articles')
        self.text(522, 182, 'Articles', 14, INK, w=80)
        self.line(522, 220, 568, 220, color=INK)
        if admin:
            self.text(632, 182, 'Taxonomy', 14, INK, w=100)
            for e in self.elements:
                if e.get('text') == 'Articles':
                    e['strokeColor'] = MUTED
                if e['type'] == 'line' and e['x'] == 522 and e['y'] == 220:
                    e.update(x=632, width=64, points=[[0, 0], [64, 0]])

    def select_field(self, x, y, label, value, width):
        self.field(x, y, label, value, width)
        self.line(x+width-26, y+42, x+width-21, y+47, color=MUTED)
        self.line(x+width-21, y+47, x+width-16, y+42, color=MUTED)


def article_card(b, y, title, excerpt, topic, tags, own=True):
    b.box(80, y, 1032, 158)
    b.avatar(100, y+19, 32, own=own)
    b.text(146, y+20, 'Alperen KARA' if own else 'Mira Chen', 14, w=260)
    b.text(804, y+22, '21 Nov 2026  ·  09:30 UTC', 12, MUTED, w=280, align='right')
    b.text(100, y+64, title, 23, w=950)
    b.text(100, y+103, excerpt, 14, MUTED, w=950)
    b.text(100, y+131, topic+'  /  '+tags, 12, MUTED, w=720)
    b.text(944, y+131, 'Read article →', 13, w=144, align='right')


def disabled_button(b, x, y, label, width, height=40):
    b.box(x, y, width, height, SOFT, EDGE)
    b.text(x+8, y+(height-17.5)/2, label, 14, MUTED, w=width-16, align='center')


def article_list():
    b = ArticleBoard('10-article-list', '10 / Article list',
                     'UI-09  /  FR-26, FR-27     ·     Find a useful read, then keep exploring')
    b.text(80, 254, 'Articles', 30, w=650)
    b.text(80, 299, 'Tutorials, experiments and ideas from the community.', 15, MUTED, w=760)
    b.button(952, 253, 'Write article', 160, primary=True)
    b.box(80, 344, 1032, 122)
    b.select_field(100, 360, 'Topic', 'Natural language processing', 370)
    b.select_field(490, 360, 'Tag', 'Evaluation', 320)
    b.button(826, 384, 'Clear filters', 128, quiet=True)
    b.text(100, 440, 'Showing articles matching BOTH selected filters.', 12, MUTED, w=720)
    b.text(80, 488, 'LATEST ARTICLES', 12, MUTED, w=500)
    b.text(900, 488, 'Newest published first', 12, MUTED, w=212, align='right')
    article_card(b, 518, 'Evaluating small language models',
                 'A practical checklist for useful benchmarks and reproducible results.',
                 'Natural language processing', 'Evaluation · LLMs')
    article_card(b, 694, 'From benchmark scores to real-world tasks',
                 'What to measure when a model leaves the leaderboard.',
                 'Natural language processing', 'Evaluation · Benchmarks', own=False)
    b.button(508, 886, 'Load more', 176)
    b.text(80, 971, 'Open a card → detail [11]     ·     Write article → editor [12]', 13, MUTED, w=950)
    b.notes('No articles: offer Write article. No filter matches: keep selections and offer Clear filters.',
            'Skeleton cards on first load. Load more keeps existing cards and prevents duplicate requests.',
            'Retry initial load or just the next page. Filter failures keep the selected topic and tag.',
            '375px: stack filters/cards. 768px: two filter columns. 1280px: wide list. Filter changes reset the cursor; both filters mean intersection.',
            'Button, FormField select, EmptyState, LoadingSpinner, ErrorAlert; Bootstrap grid and compact metadata.')
    b.save()


def article_detail():
    b = ArticleBoard('11-article-detail', '11 / Article detail',
                     'UI-10  /  FR-08, FR-24–26     ·     A calm reading view with explicit author actions')
    b.text(164, 252, '← Back to articles', 13, MUTED, w=600)
    b.box(164, 292, 864, 704)
    b.pill(196, 316, 'Natural language processing', 220)
    b.text(196, 364, 'Evaluating small\nlanguage models', 36, w=790)
    b.avatar(196, 470, 40)
    b.text(252, 471, 'Alperen KARA', 16, w=270)
    b.text(252, 498, 'Published 21 Nov 2026, 09:30 UTC', 12, MUTED, w=430)
    b.button(784, 471, 'Edit', 88)
    b.button(884, 471, 'Delete', 112)
    b.line(196, 544, 996, 544)
    b.text(196, 570, 'Start with the question', 25, w=790)
    b.text(196, 616, 'A useful evaluation starts with the task people need to finish.\nKeep the dataset, prompt and scoring rules reproducible.', 17, w=790)
    b.box(196, 686, 800, 66, SOFT, SOFT)
    b.text(216, 705, 'Tip: compare model behavior, not just a single aggregate score.', 15, w=760)
    b.text(196, 781, 'A reproducible baseline', 23, w=790)
    b.text(196, 825, '1. Define the task and a small reference set.\n2. Record the model and prompt version.\n3. Report errors alongside the headline result.', 16, w=790)
    b.pill(196, 927, 'Evaluation', 104)
    b.pill(312, 927, 'LLMs', 76)
    b.text(480, 936, 'Author-only actions shown in this example.', 12, MUTED, w=510, align='right')
    b.notes('No optional metadata: omit it. Published content always has title, body, topic and at least one tag.',
            'Skeleton title, author and body retain the reading width; enable actions after ownership loads.',
            'Retry a failed load. Missing/deleted article: unavailable with Back to articles. Failed deletion keeps the article.',
            '375px: full-width reading, wrap actions. 768px: centered column. 1280px: capped reading width. Only the author sees Edit/Delete; deletion uses ConfirmModal.',
            'Avatar, Button, ConfirmModal, ErrorAlert, LoadingSpinner. Safe Markdown: raw HTML off; allow-listed link targets. Profile Articles tab → this board.')
    b.save()


def article_editor():
    b = ArticleBoard('12-article-editor', '12 / Article editor',
                     'UI-11  /  FR-22–24     ·     Write Markdown and review the result before publishing')
    b.text(80, 254, 'Write an article', 30, w=650)
    b.button(842, 253, 'Cancel', 104)
    b.button(958, 253, 'Publish article', 154, primary=True)
    b.box(80, 320, 1032, 682)
    b.field(104, 340, 'Title *', 'Evaluating small language models', 984)
    b.text(104, 426, 'MARKDOWN *', 12, MUTED, w=450)
    b.text(612, 426, 'LIVE PREVIEW', 12, MUTED, w=450)
    b.box(104, 458, 476, 276)
    b.box(612, 458, 476, 276, SOFT, SOFT)
    b.text(124, 480, '## Start with the question\n\nA useful evaluation starts with\nthe task people need to finish.\n\n- Record the model version\n- Keep scoring reproducible\n\n**Measure the errors too.**', 15, w=432)
    b.text(632, 480, 'Start with the question', 23, w=432)
    b.text(632, 528, 'A useful evaluation starts with\nthe task people need to finish.\n\n• Record the model version\n• Keep scoring reproducible', 16, w=432)
    b.text(632, 663, 'Measure the errors too.', 18, w=432)
    b.select_field(104, 758, 'Topic *', 'Natural language processing', 382)
    b.text(518, 758, 'Tags *', 13, w=562)
    for x, text, width in [(518, 'LLMs ×', 76), (602, 'Evaluation ×', 116),
                            (726, 'NLP ×', 70), (804, 'Open models ×', 124), (936, 'Benchmarks ×', 144)]:
        b.pill(x, 784, text, width)
    disabled_button(b, 518, 820, 'Choose tags', 128, height=32)
    b.text(660, 830, '5 / 5 selected · Remove a tag to add another.', 11, MUTED, w=420)
    b.line(104, 865, 1088, 865)
    b.text(104, 886, 'FIELD ERROR EXAMPLES', 11, MUTED, w=440)
    b.text(104, 912, 'Title is required.  ·  Select a topic.\nChoose 1–5 existing tags; at least one is required.', 13, w=470)
    b.box(612, 885, 476, 92, SOFT, SOFT)
    b.text(628, 897, 'Dirty exit: Discard unsaved changes?', 14, w=440)
    b.button(628, 929, 'Keep editing', 132, h=32)
    b.button(772, 929, 'Discard changes', 164, h=32)
    b.notes('Blank new editor; Publish disabled until title/body, one topic and 1–5 tags are valid. Editing starts with saved content.',
            'Load taxonomy/edit values before enabling controls. Publishing/Saving disables duplicate submit and retains the draft.',
            'Field errors beside inputs, linked to labels; summary focuses the first invalid field. Failed save keeps all text/selections and offers Retry.',
            '375px: Write/Preview tabs. 768px: tabs for usable text width. 1280px: side-by-side preview. Dirty Cancel, links and browser exit trigger a guard; saved edit returns to [11].',
            'FormField, Button, ErrorAlert, ConfirmModal, Bootstrap tabs and grid. Preview is local (FR-23), uses the detail renderer; no preview API.')
    b.save()


def taxonomy():
    b = ArticleBoard('13-taxonomy-admin', '13 / Taxonomy admin',
                     'UI-20 (part)  /  FR-09, FR-28, FR-29     ·     Manage shared topics and tags safely', admin=True)
    b.text(80, 254, 'Topics & tags', 30, w=710)
    b.pill(944, 260, 'PLATFORM ADMIN', 168)
    b.text(80, 300, 'Shared by article editors, issue tags and profile interests.', 15, MUTED, w=1000)
    for x, title, action in [(80, 'Topics', '+ New topic'), (608, 'Tags', '+ New tag')]:
        b.box(x, 346, 504, 338)
        b.text(x+24, 369, title, 23, w=260)
        b.button(x+328, 366, action, 152)
        b.text(x+24, 430, 'NAME / USAGE', 11, MUTED, w=270)
        b.text(x+340, 430, 'ACTIONS', 11, MUTED, w=140, align='right')
    for i, (topic, count, tag, usage) in enumerate([
        ('Computer vision', '4 articles', 'Evaluation', '4 articles · 2 issues · 6 profiles'),
        ('Machine learning', '3 articles', 'LLMs', '8 articles · 3 issues · 12 profiles'),
        ('Robotics', '0 articles', 'Robotics', '0 articles · 0 issues · 0 profiles'),
    ]):
        y = 468+i*68
        for x, name, uses in [(104, topic, count), (632, tag, usage)]:
            b.text(x, y, name, 16, w=292)
            b.text(x, y+27, uses, 12, MUTED, w=308)
            b.text(x+326, y+6, 'Rename · Delete', 12, w=130, align='right')
            if i < 2:
                b.line(x, y+56, x+456, y+56)
    b.box(80, 712, 504, 282)
    b.text(104, 734, 'Rename tag', 22, w=450)
    b.field(104, 778, 'Name *', 'Evaluation', 456)
    b.text(104, 850, 'Name already exists. Choose another.', 13, w=450)
    b.button(308, 922, 'Cancel', 104)
    disabled_button(b, 424, 922, 'Save', 136)
    b.box(608, 712, 504, 282, SOFT, SOFT)
    b.text(632, 734, 'Cannot delete “LLMs”', 22, w=450)
    b.text(632, 782, 'Used by 8 articles, 3 issues and 12 profiles.\nNo tag or assignments have been removed.', 15, w=450)
    b.text(632, 852, 'Review usage before trying again.', 14, MUTED, w=450)
    b.button(944, 922, 'Close', 144)
    b.notes('No topics/tags: show an EmptyState and the relevant Create action. New-name forms start blank.',
            'Skeleton rows while loading. Disable only the pending row/form; retain names and list data during writes.',
            'Duplicate name: inline field error. In-use delete: refuse and show current article/issue/profile counts (FR-29). Retry service errors; keep existing rows.',
            '375px: Topics/Tags tabs; stacked row actions. 768px: one list at a time. 1280px: two lists. Confirm unused-item deletion. Non-admins get an access-denied view.',
            'FormField, Button, EmptyState, LoadingSpinner, ErrorAlert, ConfirmModal; Bootstrap list/grid/tabs. Create and Rename share the labeled name form.')
    b.save()


if __name__ == '__main__':
    article_list()
    article_detail()
    article_editor()
    taxonomy()
