"""Rebuild core Excalidraw boards and PNGs (Python 3, Pillow, POSIX sh).

Run: python tools/design/generate_wireframes.py
Generated sources remain individually editable. Port GUI edits here before
regeneration; regeneration replaces both source and PNG for each board.
"""

import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import textwrap

HERE = Path(__file__).resolve().parent
OUT = HERE.parents[1] / 'docs' / 'design' / 'wireframes'
INK = '#23272f'
MUTED = '#717680'
EDGE = '#dfe2e7'
SOFT = '#f5f6f8'
WHITE = '#ffffff'
SCREENS = []


def shell_command():
    shell = shutil.which('sh')
    if shell:
        return shell
    # Git for Windows supplies POSIX sh; avoid the Windows WSL bash launcher.
    git = shutil.which('git')
    if os.name == 'nt' and git:
        candidate = Path(git).resolve().parents[1] / 'bin' / 'sh.exe'
        if candidate.is_file():
            return str(candidate)
    raise RuntimeError('POSIX sh is required. On Windows, install Git for Windows.')


class Board:
    def __init__(self, slug, title, subtitle):
        self.slug, self.elements = slug, []
        self.text(40, 24, 'AI CONNECT', 14, w=180)
        self.text(222, 24, 'PRODUCT DESIGN  /  CORE SCREENS', 12, MUTED, w=420)
        self.text(40, 55, title, 30, w=1060)
        self.text(40, 104, subtitle, 14, MUTED, w=1080)
        self.pill(1408, 63, 'REVIEW DRAFT', 152)
        self.line(40, 134, 1560, 134)
        self.text(40, 1054, 'WBS-3.1  /  Core journey  /  02 Nov 2026', 12, MUTED, w=700)
        self.text(1200, 1054, 'LOW-FIDELITY  /  v2', 12, MUTED, w=360, align='right')

    def element(self, kind, x, y, w, h, **kwargs):
        n = len(self.elements) + 1
        e = dict(id=f'{self.slug}-{n}', type=kind, x=x, y=y, width=w, height=h,
                 angle=0, strokeColor=INK, backgroundColor='transparent', fillStyle='solid',
                 strokeWidth=1, strokeStyle='solid', roughness=0, opacity=100,
                 groupIds=[], frameId=None, roundness=None, seed=n, version=1,
                 versionNonce=n, isDeleted=False, boundElements=None,
                 updated=1, link=None, locked=False)
        e.update(kwargs)
        self.elements.append(e)
        return e

    def text(self, x, y, value, size=16, color=INK, w=None, align='left'):
        lines = value.split('\n')
        width = w if w is not None else max(len(s) for s in lines) * size * .61
        return self.element('text', x, y, width, len(lines)*size*1.25,
                            text=value, originalText=value, fontSize=size, fontFamily=2,
                            textAlign=align, verticalAlign='top', containerId=None,
                            autoResize=False, lineHeight=1.25, strokeColor=color)

    def paragraph(self, x, y, value, w=308, size=14, color=MUTED):
        lines = textwrap.wrap(value, width=int(w/(size*.53)), break_long_words=False)
        self.text(x, y, '\n'.join(lines), size, color, w=w)
        return len(lines)*size*1.25

    def box(self, x, y, w, h, fill=WHITE, color=EDGE, radius=True):
        return self.element('rectangle', x, y, w, h, backgroundColor=fill,
                            strokeColor=color, roundness={'type': 3} if radius else None)

    def line(self, x, y, x2, y2, arrow=False, color=EDGE):
        return self.element('arrow' if arrow else 'line', x, y, abs(x2-x), abs(y2-y),
                            points=[[0, 0], [x2-x, y2-y]], startBinding=None, endBinding=None,
                            startArrowhead=None, endArrowhead='arrow' if arrow else None,
                            strokeColor=color)

    def button(self, x, y, label, w=None, primary=False, h=40, quiet=False):
        w = w or max(84, len(label)*7.6+32)
        if not quiet:
            self.box(x, y, w, h, INK if primary else WHITE, INK if primary else EDGE)
        self.text(x+8, y+(h-17.5)/2, label, 14, WHITE if primary else INK,
                  w=w-16, align='center')
        return w

    def pill(self, x, y, label, w=None):
        w = w or len(label)*6.7+24
        self.box(x, y, w, 28, SOFT, SOFT)
        self.text(x+4, y+6, label, 12, MUTED, w=w-8, align='center')
        return w

    def avatar(self, x, y, size=40, own=True):
        self.element('ellipse', x, y, size, size, backgroundColor='#e9ebef', strokeColor='#e9ebef')
        s = 14 if size < 60 else 24
        self.text(x, y+(size-s*1.25)/2, 'AK' if own else 'MC', s, MUTED, w=size, align='center')

    def field(self, x, y, label, value, w=360, password=False, h=40):
        self.text(x, y, label, 13, w=w)
        self.box(x, y+24, w, h)
        self.text(x+12, y+24+(12 if h > 40 else (h-17.5)/2), value, 14, MUTED,
                  w=w-24-(64 if password else 0))
        if password:
            # A separate end control with a 56 x 40 hit area, never spaced text.
            self.line(x+w-60, y+32, x+w-60, y+56)
            self.text(x+w-56, y+35, 'Show', 13, w=48, align='center')

    def shell(self, active='Home'):
        self.box(40, 158, 1112, 866, SOFT)
        self.box(40, 158, 1112, 64, WHITE, EDGE, radius=False)
        self.box(64, 178, 24, 24, INK, INK)
        self.text(99, 179, 'AI Connect', 17, w=140)
        self.text(288, 182, 'Home', 14, INK if active=='Home' else MUTED, w=80)
        self.text(382, 182, 'My profile', 14, INK if active=='Profile' else MUTED, w=110)
        self.text(928, 182, 'Log out', 13, MUTED, w=90)
        self.avatar(1080, 173, 34)
        if active in ('Home', 'Profile'):
            x = 288 if active=='Home' else 382
            self.line(x, 220, x+(40 if active=='Home' else 64), 220, color=INK)

    def notes(self, empty, loading, error, behavior, components):
        self.text(1184, 168, 'SCREEN NOTES', 12, MUTED, w=348)
        self.text(1184, 193, 'States & behavior', 22, w=348)
        y = 244
        for number, heading, content in [('01', 'EMPTY', empty), ('02', 'LOADING', loading),
                                         ('03', 'ERROR', error), ('04', 'INTERACTION / MOBILE', behavior),
                                         ('05', 'BOOTSTRAP MAPPING', components)]:
            self.pill(1184, y, number, 32)
            self.text(1228, y+7, heading, 12, w=318)
            y += 41
            y += self.paragraph(1184, y, content, w=354)
            y += 20
            self.line(1184, y, 1556, y)
            y += 20
        assert y < 1040, (self.slug, 'notes overflow', y)

    def post(self, x, y, w=660, own=False, media=False, detail=False):
        h = 298 if media else 202
        self.box(x, y, w, h)
        self.avatar(x+24, y+22, own=own)
        self.text(x+76, y+23, 'Alperen KARA' if own else 'Mira Chen', 16, w=w-240)
        self.text(x+76, y+47, '@alperen  ·  5 min ago' if own else '@mira  ·  12 min ago', 12, MUTED, w=w-200)
        if own:
            self.text(x+w-126, y+25, 'Edit   ·   Delete', 12, MUTED, w=104, align='right')
        self.text(x+24, y+88, 'A small experiment with open models.', 18, w=w-48)
        self.text(x+24, y+118, 'Sharing what I learned about evaluation and real-world use.', 14, MUTED, w=w-48)
        if media:
            self.media(x+24, y+154, w-48, 78)
        fy = y+h-48
        self.line(x+24, fy-12, x+w-24, fy-12)
        self.text(x+24, fy+4, 'Like  12', 13, MUTED, w=90)
        self.text(x+128, fy+4, 'Comments  3', 13, MUTED, w=120)
        if not detail:
            self.text(x+w-120, fy+4, 'View post →', 13, w=96, align='right')
        return h

    def media(self, x, y, w, h):
        self.box(x, y, w, h, SOFT, SOFT)
        self.box(x+16, y+14, 48, h-28, '#e4e7ec', '#e4e7ec')
        self.line(x+26, y+h-25, x+40, y+24, color='#adb3bd')
        self.line(x+40, y+24, x+54, y+h-25, color='#adb3bd')
        self.text(x+80, y+20, 'experiment.png', 14, w=w-180)
        self.text(x+80, y+44, 'Image attached  ·  Upload complete', 12, MUTED, w=w-120)

    def save(self):
        OUT.mkdir(parents=True, exist_ok=True)
        payload = dict(type='excalidraw', version=2, source='AI Connect repository',
                       elements=self.elements, appState=dict(viewBackgroundColor=WHITE, gridSize=None), files={})
        (OUT/f'{self.slug}.excalidraw').write_text(json.dumps(payload, indent=2)+'\n', encoding='utf-8')
        with tempfile.TemporaryDirectory(prefix='aiconnect-wireframes-') as tmp:
            scene = Path(tmp)/'scene.json'
            scene.write_text(json.dumps(dict(width=1600, height=1100, elements=self.elements)), encoding='utf-8')
            env = dict(os.environ, PYTHON=Path(sys.executable).as_posix())
            result = subprocess.run([shell_command(), str(HERE/'render_wireframes.sh'),
                                     str(scene), str(OUT/f'{self.slug}.png')],
                                    env=env, capture_output=True, text=True, encoding='utf-8')
            if result.returncode:
                raise RuntimeError(result.stderr)
        print(f'Exported {self.slug} ({len(self.elements)} elements)')
        SCREENS.append(self)


def auth(signup):
    b = Board('01-sign-up' if signup else '02-log-in', '01 / Sign up' if signup else '02 / Log in',
              'ACCOUNT  /  SPRINT 2     ·     A clear first step into the community')
    b.box(40, 158, 1112, 866, SOFT)
    # A deliberately compact, fixed-width form rather than a stretched page.
    b.box(96, 234, 1000, 714, WHITE)
    b.box(96, 234, 384, 714, '#eceef1', '#eceef1')
    b.box(128, 270, 28, 28, INK, INK)
    b.text(168, 273, 'AI Connect', 19, w=200)
    b.text(128, 384, 'A place for\ncurious minds.', 34, w=318)
    b.text(128, 496, 'Share ideas. Learn in public.\nBuild your AI community.', 16, MUTED, w=308)
    b.line(128, 597, 444, 597, color='#d4d8de')
    for i, label in enumerate(['Thoughtful conversations', 'People who share your interests', 'AI assistance, on your terms']):
        b.pill(128, 628+i*44, str(i+1), 28)
        b.text(168, 635+i*44, label, 13, MUTED, w=278)
    b.text(128, 892, 'Your next idea starts here.', 13, MUTED, w=308)
    x, w = 596, 384
    if signup:
        b.text(x, 276, 'Create your account', 27, w=w)
        b.text(x, 318, 'Join the conversation about AI.', 14, MUTED, w=w)
        b.field(x, 366, 'Username', 'alperen', w)
        b.field(x, 446, 'E-mail', 'alperen@example.com', w)
        b.field(x, 526, 'Password', '••••••••••••', w, password=True)
        b.field(x, 606, 'Confirm password', '••••••••••••', w, password=True)
        b.text(x, 683, 'Your username is also your initial display name.', 12, MUTED, w=w)
        b.button(x, 716, 'Create account', w, True)
        b.text(x, 770, 'Already a member?', 13, MUTED, w=146)
        b.text(x+146, 770, 'Log in →', 13, w=90)
        b.notes('Blank form with persistent labels. Validate on submit and focus the first invalid field.',
                'Show Creating account… and prevent another submit. Keep entered values.',
                'Show field-level validation or account conflicts. Service failure clears passwords and keeps username/e-mail.',
                'Success → sign-in [02]. Show toggles only its adjacent password field. Mobile: hide side panel, keep one form column.',
                'Card · Form · InputGroup · Button · Spinner · inline feedback')
    else:
        b.box(x, 308, w, 62, SOFT, EDGE)
        b.text(x+14, 325, 'Account created successfully. Please sign in.', 14, w=w-28)
        b.text(x, 398, 'Welcome back', 27, w=w)
        b.text(x, 440, 'Log in to your AI Connect account.', 14, MUTED, w=w)
        b.field(x, 496, 'Username or e-mail', 'alperen', w)
        b.field(x, 584, 'Password', '••••••••••••', w, password=True)
        b.button(x, 688, 'Log in', w, True)
        b.text(x, 752, 'New to AI Connect?', 13, MUTED, w=152)
        b.text(x+152, 752, 'Sign up →', 13, w=100)
        b.notes('Labeled blank credentials. After registration show success and prefill the username.',
                'Show Signing in… and prevent another submit. Keep the identifier; mask the password.',
                'Generic invalid-credentials alert. Rate limit shows retry wait; service failure offers Retry.',
                'Success → feed [06] or requested route. Sign up → [01]. Show is a separate end control. Mobile: form fills available width.',
                'Card · Form · InputGroup · Alert · Button · Spinner')
    b.save()


def profile(own):
    b = Board('03-own-profile' if own else '04-other-profile',
              '03 / Own profile' if own else "04 / Other user's profile",
              'ACCOUNT  /  SPRINT 2     ·     Identity, interests and public posts')
    b.shell('Profile')
    x, w = 196, 800
    b.text(x, 260, 'Your profile' if own else 'Community profile', 13, MUTED, w=w)
    b.box(x, 302, w, 338)
    b.box(x+1, 303, w-2, 82, '#eceef1', '#eceef1')
    b.avatar(x+28, 350, 80, own)
    b.button(x+w-158, 407, 'Edit profile' if own else '+ Follow', 130, not own)
    b.text(x+28, 450, 'Alperen KARA' if own else 'Mira Chen', 26, w=540)
    b.text(x+28, 490, '@alperen' if own else '@mira', 14, MUTED, w=540)
    b.text(x+28, 530, 'Exploring open models, thoughtful software and practical AI.', 15, w=w-56)
    b.pill(x+28, 568, 'Open models', 112)
    b.pill(x+150, 568, 'Computer vision', 138)
    b.text(x+w-240, 575, '18 following   ·   42 followers', 13, MUTED, w=212, align='right')
    b.text(x, 680, 'Posts', 20, w=140)
    b.text(x+w-140, 686, 'Newest first', 13, MUTED, w=140, align='right')
    b.post(x, 726, w, own=own)
    b.notes('Use initials when no avatar exists. Missing bio/tags get a hint. No posts shows an invitation to create.' if own else
            'Use initials and optional-field fallbacks. No posts shows a message; Follow remains available.',
            'Skeleton identity and post cards; keep layout stable.' if own else
            'Skeleton identity and posts. Pending Follow disables repeat taps.',
            'Profile failed: Retry. Retry a failed post list independently.' if own else
            'Missing user: Profile unavailable. Failed Follow restores the prior label/count and offers Retry.',
            'Edit profile → [05]. Post → [08]. Log out → [02]. Mobile: stack identity and action; wrap tags and counts.' if own else
            'Follow → Following; tap again to unfollow. Own route uses [03], with no Follow. Mobile: stack action under identity.',
            'Navbar · Card · Badge · Button · Placeholder · Alert · avatar fallback')
    b.save()


def edit():
    b = Board('05-edit-profile', '05 / Edit profile', 'ACCOUNT  /  SPRINT 2     ·     A focused form for public identity')
    b.shell('Profile')
    x, w = 256, 680
    b.text(x, 258, '← Back to profile', 13, MUTED, w=240)
    b.text(x, 296, 'Edit profile', 27, w=w)
    b.text(x, 338, 'Choose how you appear to the community.', 14, MUTED, w=w)
    b.box(x, 382, w, 570)
    b.avatar(x+28, 410, 64)
    b.button(x+112, 418, 'Change photo', 134)
    b.text(x+264, 431, 'Remove', 13, MUTED, w=90)
    b.text(x+112, 468, 'Choose an image for your profile.', 12, MUTED, w=400)
    b.line(x+28, 510, x+w-28, 510)
    b.field(x+28, 536, 'Display name', 'Alperen KARA', 416)
    b.field(x+28, 622, 'Bio', 'Exploring open models and practical AI.', w-56, h=80)
    b.text(x+28, 750, 'Interests', 13, w=300)
    b.box(x+28, 776, w-56, 48)
    b.pill(x+38, 786, 'Open models ×', 128)
    b.pill(x+176, 786, 'Computer vision ×', 152)
    b.text(x+348, 793, '+ Add tag', 13, MUTED, w=140)
    b.line(x+28, 850, x+w-28, 850)
    b.button(x+w-256, 878, 'Cancel', 80)
    b.button(x+w-164, 878, 'Save changes', 136, True)
    b.notes('Optional bio/tags may be blank. Missing avatar uses initials.',
            'Load values before editing. Avatar upload shows progress/cancel. Saving prevents duplicate submits.',
            'Show field feedback. Invalid image keeps the old avatar. Failed save preserves edits with Retry.',
            'Save → [03] with success feedback. Cancel → [03]; a dirty form asks Discard / Keep editing. Mobile: full-width fields, wrapped actions.',
            'Form · Badge · Button · ProgressBar · Alert · discard Modal')
    b.save()


def feed():
    b = Board('06-home-feed', '06 / Home feed', 'FEED  /  SPRINT 3     ·     A calm reading surface with clear actions')
    b.shell('Home')
    sx, x, w = 72, 368, 744
    b.avatar(sx+12, 266, 42)
    b.text(sx+68, 268, 'Alperen KARA', 15, w=196)
    b.text(sx+68, 292, '@alperen', 12, MUTED, w=196)
    b.box(sx, 350, 248, 44, '#e8eaee', '#e8eaee')
    b.text(sx+18, 363, 'Home feed', 14, w=208)
    b.text(sx+18, 421, 'My profile', 14, MUTED, w=208)
    b.line(sx, 474, sx+248, 474)
    b.text(sx+4, 504, 'HAVE A PROFILE LINK?', 11, MUTED, w=240)
    b.text(sx+4, 532, 'Visit someone you know.', 13, MUTED, w=240)
    b.box(sx+4, 568, 240, 40)
    b.text(sx+16, 580, '/u/mira', 13, MUTED, w=212)
    b.button(sx+4, 620, 'Open profile', 124)
    b.text(x, 258, 'Home feed', 27, w=420)
    b.text(x, 301, 'The latest from your community, newest first.', 14, MUTED, w=w)
    b.box(x, 346, w, 98)
    b.avatar(x+20, 373, 40)
    b.text(x+76, 385, 'What are you working on?', 14, MUTED, w=390)
    b.button(x+w-144, 375, '+ Create post', 124, True)
    b.post(x, 468, w, own=True)
    b.post(x, 690, w)
    b.button(x+(w-124)/2, 918, 'Load more', 124)
    b.notes('Welcome message with Create your first post. Explain following; keep the profile-link entry usable.',
            'First load uses skeleton cards. Pagination spinner stays below existing posts.',
            'Retry feed or pagination independently. A failed Like restores its previous state/count.',
            'Create → [07]. Author/profile link → [03]/[04]. Post/comments → [08]. Mobile: collapse sidebar into navigation; keep direct profile entry accessible.',
            'Navbar · Card · Button · Placeholder · Alert · pagination action')
    b.save()


def composer():
    b = Board('07-post-composer', '07 / Post composer', 'FEED  /  SPRINT 3     ·     One draft, optional media, explicit publication')
    b.shell()
    x, w = 216, 760
    b.text(x, 254, '← Back to feed', 13, MUTED, w=240)
    b.text(x, 292, 'Create a post', 27, w=w)
    b.text(x, 335, 'Share an idea with your community.', 14, MUTED, w=w)
    b.box(x, 378, w, 606)
    b.avatar(x+28, 406, 40)
    b.text(x+84, 408, 'Alperen KARA', 16, w=480)
    b.text(x+84, 432, '@alperen', 12, MUTED, w=480)
    b.text(x+28, 480, 'Post text', 13, w=300)
    b.box(x+28, 506, w-56, 126)
    b.text(x+44, 523, 'A small experiment with open models.\nHere is what I learned about evaluation.', 16, w=w-88)
    b.button(x+28, 650, '+ Add image / video', 168)
    b.text(x+w-236, 663, 'Images and videos supported', 12, MUTED, w=208, align='right')
    b.media(x+28, 708, w-56, 78)
    b.text(x+w-94, 733, 'Remove', 12, MUTED, w=62, align='right')
    b.box(x+28, 810, w-56, 76, SOFT, SOFT)
    b.text(x+44, 825, 'Want a second perspective?', 14, w=400)
    b.text(x+44, 850, 'Uses your draft/media. You review every suggestion.', 12, MUTED, w=450)
    b.button(x+w-180, 828, 'AI suggestions', 136)
    b.line(x+28, 910, x+w-28, 910)
    b.text(x+28, 944, 'Only you can publish this post.', 12, MUTED, w=370)
    b.button(x+w-224, 930, 'Cancel', 80)
    b.button(x+w-132, 930, 'Publish', 104, True)
    b.notes('Blank text and no media: Publish off. Enable for valid text or a completed, valid upload.',
            'Upload progress offers Cancel. Disable Publish during uploads and prevent duplicate publishing.',
            'Invalid media shows type/size feedback. Retry / Remove failed uploads. Preserve draft if publish fails.',
            'Publish → detail [08]. Dirty Cancel asks to discard. AI → WBS-3.4 review; failure leaves manual posting usable. Mobile: stack media and AI actions.',
            'Card · textarea · Button · ProgressBar · Alert · discard Modal')
    b.save()


def detail():
    b = Board('08-post-detail', '08 / Post detail & comments', 'FEED  /  SPRINT 3     ·     Read the post, then join the conversation')
    b.shell()
    x, w = 216, 760
    b.text(x, 256, '← Back to feed', 13, MUTED, w=240)
    b.post(x, 300, w, own=True, media=True, detail=True)
    b.text(x, 634, 'Comments', 21, w=220)
    b.pill(x+126, 634, '3', 32)
    b.box(x, 680, w, 154)
    b.avatar(x+24, 704, 34, False)
    b.text(x+72, 705, 'Mira Chen', 14, w=200)
    b.text(x+w-142, 707, 'Just now', 12, MUTED, w=118, align='right')
    b.text(x+72, 738, 'Would love to see the evaluation setup!', 14, w=w-96)
    b.text(x+24, 795, 'Load more comments', 13, MUTED, w=w-48, align='center')
    b.box(x, 854, w, 128)
    b.avatar(x+24, 878, 34)
    b.field(x+76, 876, 'Add a comment', 'Write a thoughtful reply…', w-224)
    b.button(x+w-124, 900, 'Comment', 100, True)
    b.notes('No comments invites the first reply. Blank reply disables Comment; text-only posts hide media.',
            'Skeleton post/comments. Sending keeps the typed reply and prevents duplicate submissions.',
            'Missing post offers Back to feed. Retry comments independently; failed sends keep text. Like failures roll back.',
            'Author → profile. Edit own post reuses [07]; Delete asks confirmation. Comment success updates count. Mobile: stack reply field and button.',
            'Card · ListGroup · Form · Button · Alert · Placeholder · delete Modal')
    b.save()


def flow():
    b = Board('09-user-flow', '09 / From visitor to first follow',
              'CUSTOMER WALKTHROUGH     ·     Six steps, with clear recovery paths')
    b.text(64, 176, 'THE CORE JOURNEY', 12, MUTED, w=500)
    cards = [(64, 236, '01', 'Register', 'Visitor · screen 01', 'Choose username, e-mail and password.\nConfirm password and create account.'),
             (616, 236, '02', 'Sign in', 'Log in · screen 02', 'Account created. Enter your password.\nExisting members start here.'),
             (1168, 236, '03', 'Read the feed', 'Home · screen 06', 'See welcome or latest posts.\nChoose Create post.'),
             (1168, 582, '04', 'Create a post', 'Composer · screen 07', 'Write text and attach media.\nPublish → post detail [08].'),
             (616, 582, '05', 'View a profile', 'Profile · screen 04', 'Return to feed after publishing.\nOpen a known profile link.'),
             (64, 582, '06', 'Follow', 'Profile · screen 04', 'Follow changes to Following.\nFuture posts join your feed.')]
    for x, y, n, title, screen, content in cards:
        b.box(x, y, 368, 218)
        b.pill(x+24, y+24, n, 36)
        b.text(x+24, y+76, title, 25, w=320)
        b.text(x+24, y+116, screen, 12, MUTED, w=320)
        b.text(x+24, y+152, content, 14, MUTED, w=320)
    for a, z in [((432, 344), (616, 344)), ((984, 344), (1168, 344)),
                 ((1352, 454), (1352, 582)), ((1168, 690), (984, 690)), ((616, 690), (432, 690))]:
        b.line(*a, *z, arrow=True, color='#9198a3')
    b.text(456, 314, 'Account created', 12, MUTED, w=132, align='center')
    b.text(1008, 314, 'Authenticated', 12, MUTED, w=132, align='center')
    b.text(1374, 508, 'Compose', 12, MUTED, w=116)
    b.text(1008, 660, 'Publish & return', 12, MUTED, w=132, align='center')
    b.text(456, 660, 'Follow', 12, MUTED, w=132, align='center')
    b.box(64, 856, 1472, 146, SOFT, SOFT)
    b.text(88, 878, 'RECOVERY & REVIEW', 12, MUTED, w=380)
    b.text(88, 912, 'Registration fails → correct fields or Retry.    Publish fails → keep the draft.    Follow fails → restore state and offer Retry.', 14, w=1424)
    b.text(88, 950, 'Expired session → Log in [02]. AI suggestions stay in draft until accepted; only an explicit Publish action creates a post.', 14, MUTED, w=1424)
    b.save()


if __name__ == '__main__':
    auth(True)
    auth(False)
    profile(True)
    profile(False)
    edit()
    feed()
    composer()
    detail()
    flow()
    print(f'Complete: {len(SCREENS)} editable sources and {len(SCREENS)} PNGs.')
