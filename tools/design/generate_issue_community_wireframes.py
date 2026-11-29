"""Generate WBS-3.4b boards using the shared Excalidraw primitives and PNG renderer."""

from generate_wireframes import Board, EDGE, INK, MUTED, SOFT


def screen(slug, title, subtitle, nav):
    b = Board(slug, title, subtitle)
    for e in b.elements:
        old = e.get('text', '')
        if old.startswith('PRODUCT DESIGN') or old.startswith('WBS-3.1'):
            value = ('PRODUCT DESIGN  /  ISSUES & COMMUNITIES' if old.startswith('PRODUCT')
                     else 'WBS-3.4b  /  29 Nov 2026')
            e.update(text=value, originalText=value)
    b.shell(active=nav)
    b.text(522, 182, nav, 14, w=160)
    b.line(522, 220, 522 + len(nav)*7, 220, color=INK)
    return b


def heading(b, title, meta):
    b.text(80, 250, title, 30, w=740)
    b.text(80, 300, meta, 15, MUTED, w=1000)


def panel(b, x, y, w, h, title):
    b.box(x, y, w, h)
    b.text(x+20, y+18, title, 20, w=w-40)


def finish(b, empty, loading, error, responsive, components):
    b.notes(empty, loading, error, responsive, components)
    b.save()


def issues():
    b = screen('14-issue-list', '14 / Issue list', 'UI-12  /  FR-30, FR-40', 'Issues')
    heading(b, 'Issues', 'Questions and proposed solutions from members')
    b.button(972, 248, 'Open issue', 140, primary=True)
    b.box(80, 350, 1032, 108)
    b.field(100, 365, 'Tag', 'Evaluation', 300)
    b.field(420, 365, 'Status', 'All statuses', 252)
    for x in (375, 647):
        b.line(x, 408, x+5, 413, color=MUTED)
        b.line(x+5, 413, x+10, 408, color=MUTED)
    b.button(696, 389, 'Clear filters', 130, quiet=True)
    b.text(80, 489, 'NEWEST FIRST', 12, MUTED, w=300)
    for y, status, title, meta in [
        (520, 'Open', 'Why does recall drop on longer queries?', 'Alperen KARA   ·   29 Nov   ·   4 replies   ·   2 solutions'),
        (686, 'Closed', 'How should we split near-duplicate prompts?', 'Mira Chen   ·   27 Nov   ·   7 replies   ·   1 solution')]:
        b.box(80, y, 1032, 146)
        b.pill(100, y+16, status, 80)
        b.text(200, y+23, 'Evaluation', 13, MUTED, w=220)
        b.text(100, y+58, title, 23, w=940)
        b.text(100, y+106, meta, 14, MUTED, w=900)
    b.button(506, 867, 'Load more', 164)
    finish(b, 'No matches: clear filters. No issues yet: Open issue.',
           'Keep current cards while fetching the next cursor.',
           '503 service_unavailable: retry the failed page with filters intact.',
           '375: stack filters. 768: pair them. 1280: full-width cards. Open issue uses editor [12] with title, Markdown and tags; omit topic.',
           'Button, FormField selects, status badges and EmptyState.')


def issue():
    b = screen('15-issue-detail', '15 / Issue detail', 'UI-13  /  FR-30–39', 'Issues')
    heading(b, 'Why does recall drop on longer queries?', 'Alperen KARA   ·   29 Nov   ·   Evaluation')
    b.pill(1020, 252, 'Open', 92)
    b.box(80, 347, 1032, 156)
    b.text(100, 366, 'Observed behavior', 21, w=650)
    b.text(100, 405, 'Recall falls when a query spans two paragraphs. Short queries are stable.', 16, w=920)
    for x, label, w in [(100, 'Edit', 84), (196, 'Delete', 90), (298, 'Close issue', 124)]:
        b.button(x, 446, label, w, h=36)
    panel(b, 80, 523, 612, 450, 'Solutions')
    b.box(100, 580, 572, 95, SOFT, EDGE)
    b.text(116, 593, 'ACCEPTED SOLUTION   ·   MIRA CHEN', 12, w=530)
    b.text(116, 630, 'Check the tokenizer’s truncation limit first.', 17, w=524)
    b.text(100, 704, 'Compare recall by token count.', 17, w=385)
    b.button(568, 692, 'Accept', 104)
    b.line(100, 756, 672, 756)
    b.field(100, 778, 'Propose a solution · Markdown', 'Describe your approach…', 572)
    b.button(100, 877, 'Submit solution', 172, primary=True)
    panel(b, 712, 523, 400, 450, 'Replies')
    b.text(732, 586, '[deleted]', 15, MUTED, w=320)
    b.line(744, 621, 744, 690)
    b.text(764, 631, 'Mira Chen', 15, w=292)
    b.text(764, 661, 'What is the token limit?', 15, w=306)
    b.line(732, 737, 1092, 737)
    b.text(732, 769, 'CLOSED STATE', 12, MUTED, w=340)
    b.text(732, 808, 'Discussion is read-only. The issue\nauthor can reopen it or delete it.', 16, w=360)
    b.button(732, 879, 'Reopen issue', 150)
    finish(b, 'No solutions yet: show the proposal form. No replies: invite a first reply.',
           'Load description, solutions and replies independently. Pin accepted ID only once.',
           '409 conflict: issue closed during a write. Refresh status and keep unsent text.',
           '375: stack solutions and thread. 768: shallow reply indents. 1280: two columns. Only issue author accepts or closes. Own deletion remains available when closed.',
           'Badge, Button, FormField, ConfirmModal and Markdown reader.')


def directory():
    b = screen('16-community-directory', '16 / Community directory & requests', 'UI-14, UI-15  /  FR-41, FR-42, FR-45', 'Communities')
    heading(b, 'Communities', 'Find an approved community or request a new one.')
    panel(b, 80, 351, 564, 580, 'Directory')
    for y, name, count, desc in [(430, 'Retrieval Lab', 24, 'Compare retrieval experiments and evaluation sets.'),
                                 (606, 'Vision Circle', 18, 'Discuss image models and training datasets.')]:
        b.text(100, y, name, 22, w=420)
        b.text(100, y+42, desc, 15, w=520)
        b.text(100, y+84, f'{count} members', 14, MUTED, w=170)
        b.button(466, y+69, 'View community', 158)
        b.line(100, y+133, 624, y+133)
    b.button(100, 823, 'Load more', 124)
    panel(b, 664, 351, 448, 322, 'Request a community')
    b.field(684, 417, 'Name', 'Speech Workshop', 408)
    b.field(684, 505, 'Description', 'Share multilingual speech experiments.', 408)
    b.button(684, 610, 'Submit request', 160, primary=True)
    panel(b, 664, 697, 448, 234, 'My requests')
    b.text(684, 757, 'Speech Workshop', 16, w=260)
    b.pill(980, 749, 'Pending', 112)
    b.line(684, 799, 1092, 799)
    b.text(684, 827, 'Benchmark Club', 16, w=260)
    b.pill(980, 818, 'Rejected', 112)
    b.text(684, 875, 'Reason: overlaps with Retrieval Lab.', 14, MUTED, w=395)
    finish(b, 'Empty directory: offer a request. No personal requests: show the blank form.',
           'Directory and personal history load separately. Keep form values while submitting.',
           '409 conflict: name reserved. 422 validation_error: show field feedback.',
           '375: directory, form, history stack. 768: full-width form. 1280: directory alongside request tools. History is private to its requester.',
           'Button, FormField, badges and ErrorAlert.')


def community():
    b = screen('17-community-feed', '17 / Community page & feed', 'UI-16  /  FR-46–49, FR-85–86', 'Communities')
    heading(b, 'Retrieval Lab', '24 members   ·   Compare retrieval experiments and evaluation sets.')
    b.button(808, 249, 'Edit community', 156)
    b.button(976, 249, 'Leave', 136)
    panel(b, 80, 352, 676, 210, 'Community post')
    b.field(100, 414, 'Message', 'Share an experiment with the lab…', 454)
    b.button(573, 438, 'Post', 162, primary=True)
    b.text(80, 597, 'COMMUNITY FEED   /   NEWEST FIRST', 12, MUTED, w=590)
    b.post(80, 634, w=676)
    b.button(634, 646, 'Delete', 100)
    b.button(80, 868, 'Load more', 134)
    panel(b, 776, 352, 336, 421, 'Membership states')
    b.text(796, 420, 'Before joining', 16, w=294)
    b.text(796, 458, 'Read the feed. Join to post.', 15, MUTED, w=292)
    b.button(796, 498, 'Join', 104)
    b.line(796, 568, 1092, 568)
    b.text(796, 601, 'Leave refused · 409 conflict', 16, w=296)
    b.text(796, 650, 'The last community admin cannot\nleave. Promote another member first.', 15, w=296)
    b.button(796, 710, 'Manage members', 170)
    finish(b, 'Empty feed: members see the composer; non-members see Join.',
           'Keep posts during pagination. Wait for membership before showing write controls.',
           '404 not_found: unavailable community. 409 conflict: last admin stays joined.',
           '375: wrap header actions. 768: stacked composer/feed. 1280: wide feed. Community admins may delete community posts. Community and platform admins may edit details.',
           'Avatar, Button, FormField, ConfirmModal. Right panel illustrates alternative states.')


def members():
    b = screen('18-member-management', '18 / Member management', 'UI-17  /  FR-83, FR-84, FR-86', 'Communities')
    heading(b, 'Retrieval Lab members', '24 members   ·   Most recently joined first')
    panel(b, 80, 351, 1032, 398, 'Members')
    for i, (name, role, action) in enumerate([('Mira Chen', 'Member', 'Promote'), ('Ece Kaya', 'Member', 'Promote'), ('Alperen KARA', 'Admin', 'Demote')]):
        y = 426 + i*78
        b.text(100, y+8, name, 18, w=310)
        b.pill(514, y, role, 104)
        b.button(820, y-3, action, 120)
        if role == 'Member':
            b.button(952, y-3, 'Remove', 140)
        b.line(100, y+54, 1092, y+54)
    b.button(100, 684, 'Load more', 144)
    panel(b, 80, 774, 1032, 164, 'Role change refused')
    b.text(100, 838, '409 conflict   ·   The last community admin cannot be demoted. Promote another member first.', 16, w=976)
    b.text(100, 883, '409 conflict   ·   Demote a community admin before removing them.', 16, w=976)
    finish(b, 'Empty member page: show an empty list and no management controls.',
           'Append the next cursor page; disable only the row being changed.',
           '409 conflict: keep existing role/membership. 403 forbidden: refresh permissions.',
           '375: stacked member cards. 768: role below name. 1280: aligned role/action columns. Only this community’s admins manage roles or remove members.',
           'Role badges, Button, ConfirmModal and ErrorAlert.')


def queue():
    b = screen('19-admin-review-queue', '19 / Admin review queue', 'UI-20  /  FR-43, FR-44, FR-50, FR-87', 'Review queue')
    heading(b, 'Community requests', 'Platform administrator   ·   Oldest request first')
    panel(b, 80, 350, 552, 362, 'Pending requests')
    for y, name, meta in [(429, 'Speech Workshop', 'Alperen KARA   ·   26 Nov'), (530, 'Inference Club', 'Mira Chen   ·   28 Nov')]:
        b.text(100, y, name, 20, w=470)
        b.text(100, y+38, meta, 14, MUTED, w=490)
        b.line(100, y+75, 612, y+75)
    b.text(100, 658, 'Page 1 of 2', 14, MUTED, w=180)
    b.button(488, 642, 'Next page', 124)
    panel(b, 652, 350, 460, 362, 'Speech Workshop')
    b.text(672, 419, 'Share multilingual speech experiments.', 16, w=414)
    b.field(672, 479, 'Rejection reason · required to reject', 'Please narrow the scope to speech evaluation.', 420)
    b.button(672, 607, 'Approve', 126, primary=True)
    b.button(815, 607, 'Reject', 106)
    panel(b, 80, 737, 552, 229, 'Approved community')
    b.text(100, 806, 'Retrieval Lab', 19, w=468)
    b.button(100, 860, 'Archive', 124)
    b.button(238, 860, 'Delete…', 122)
    panel(b, 652, 737, 460, 229, 'Delete Retrieval Lab?')
    b.text(672, 805, 'Members lose access. Community posts and\nassociated media are permanently deleted.', 15, w=416)
    b.button(672, 880, 'Cancel', 100)
    b.button(786, 880, 'Confirm deletion', 178)
    finish(b, 'No pending requests: queue is clear. Switch status to manage reviewed communities.',
           'Disable decision controls while saving. Update the queue after success.',
           '422 validation_error: rejection reason required. 409 conflict: request already reviewed. Reload the queue.',
           '375: list then decision; full-width dialog. 768: stacked detail. 1280: list beside decision. Archive approved communities; confirm deletion for any status.',
           'FormField, Button, offset pagination and ConfirmModal. Lower panels show lifecycle actions and confirmation.')


if __name__ == '__main__':
    for draw in (issues, issue, directory, community, members, queue):
        draw()
