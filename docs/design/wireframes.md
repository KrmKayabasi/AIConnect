# Core-screen wireframes

AI Connect · WBS-3.1 core screens · Review draft v2 · 2 November 2026

This pack supports the Sprint 2 account UI and Sprint 3 feed UI. It makes the core journey reviewable before implementation and supports customer feedback for [R-04 in the Project Plan](../project_plan_v1.1.md#6-risks). It follows the React + Bootstrap constraint in both project-plan versions. All sample names and content are illustrative.

**Status:** artifacts prepared for frontend and customer review; no frontend-lead or Product Owner approval has been recorded. Approval must be given by the reviewers in the PR. This pack does not establish customer agreement by itself.

## Screen index

Every PNG is a 1600 × 1100 grayscale board: desktop layout on the left, empty/loading/error behavior, responsive notes and component mapping on the right. The primary sample member is **Alperen KARA** (`@alperen`, avatar initials `AK`); Mira Chen represents another member. The numbers refer to the same screens throughout the pack. Open a PNG for presentation; open or import its `.excalidraw` source in Excalidraw to edit individual shapes and text. No paid tool or hosted source file is required.

The v2 layouts use compact 40px controls, 384px-wide authentication fields, aligned card padding and a restrained type hierarchy. Buttons have centered labels and widths appropriate to their actions; pagination uses a compact centered action. Each password field has a separate right-hand Show control with its own 56 × 40px area. Profile, composer and detail content use centered reading widths rather than stretching across the page. These measurements guide the wireframes; they remain provisional until WBS-3.1a review.

| ID | Screen / PNG export | Editable source | Main elements |
|---|---|---|---|
| 01 | [Sign up](wireframes/01-sign-up.png) | [Excalidraw](wireframes/01-sign-up.excalidraw) | Display name, username, email, password with visibility toggle, confirmation, Create account, Log in link. |
| 02 | [Log in](wireframes/02-log-in.png) | [Excalidraw](wireframes/02-log-in.excalidraw) | Email, password with visibility toggle, Log in, Sign up link, credential/service feedback. |
| 03 | [Own profile](wireframes/03-own-profile.png) | [Excalidraw](wireframes/03-own-profile.excalidraw) | Avatar/initials, display name, handle, bio, interest tags, following/follower counts, Edit profile, own posts with Edit/Delete, Log out. |
| 04 | [Other user's profile](wireframes/04-other-profile.png) | [Excalidraw](wireframes/04-other-profile.excalidraw) | Public identity, bio, interest tags, counts, Follow/Following toggle, posts. |
| 05 | [Edit profile](wireframes/05-edit-profile.png) | [Excalidraw](wireframes/05-edit-profile.excalidraw) | Avatar upload/preview/removal, display name, bio, interest tags, Save changes, Cancel and discard confirmation. |
| 06 | [Home feed](wireframes/06-home-feed.png) | [Excalidraw](wireframes/06-home-feed.excalidraw) | Navigation, direct profile-link entry, composer entry, newest-first posts, author links, Like, Comments, View post, own post actions, Load more. |
| 07 | [Post composer](wireframes/07-post-composer.png) | [Excalidraw](wireframes/07-post-composer.excalidraw) | Textarea, image/video picker, media preview/removal, upload progress/cancel, AI suggestions entry, Publish, Cancel. |
| 08 | [Post detail with comments](wireframes/08-post-detail.png) | [Excalidraw](wireframes/08-post-detail.excalidraw) | Back to feed, author, timestamp, body, optional media, Like, comment list/count, Load more comments, reply field, Comment, own post Edit/Delete. |
| 09 | [User flow](wireframes/09-user-flow.png) | [Excalidraw](wireframes/09-user-flow.excalidraw) | Visitor → register → feed → create post → view a profile → follow; publication/detail bridge and recovery notes. |

## State and interaction contract

These notes are also embedded in the screen boards. “Empty” is the initial blank form or an existing screen with no content. Loading states keep layout stable; failed writes preserve user input and offer a recovery action.

| Screen | Empty | Loading | Error / recovery |
|---|---|---|---|
| 01 Sign up | Labeled blank form; Create account disabled until required fields pass validation. | Creating account; prevent duplicate submit, preserve values and mask passwords. | Invalid input beside the field; duplicate username/email asks for correction; service failure keeps input and offers Retry. |
| 02 Log in | Blank credentials; disabled submit until filled. | Signing in; prevent duplicate submit and keep email. | Generic invalid-credentials alert; retry-wait message for rate limit; service failure offers Retry. |
| 03 Own profile | Initials if no avatar; missing optional fields get a hint; no posts shows Create post. | Skeleton identity and post cards. | Retry profile load; a post-list failure retries only that section. |
| 04 Other profile | Initials and optional-field fallback; no posts message with Follow still available. | Skeleton identity/posts; pending Follow disables repeat actions. | Missing user shows Profile unavailable; failed Follow/Unfollow restores the previous state/count and offers Retry. |
| 05 Edit profile | Optional bio/tags may be blank; initials if no avatar. | Load saved values before enabling edits; show upload progress with cancellation; disable duplicate Save. | Field feedback; invalid avatar type/size preserves the previous avatar; failed save retains edits and offers Retry. |
| 06 Feed | Welcome message and Create your first post; explain that following people adds their posts. | Initial skeleton cards; pagination spinner retains existing cards. | Retry initial load or Load more independently; failed Like restores its previous state/count. |
| 07 Composer | No text/media: Publish disabled; enable when text is valid or media is uploaded and valid. | Upload progress with Cancel; Publish disabled while uploads are pending; Publishing prevents duplicate submit. | Invalid file explains type/size problem; Retry/Remove failed upload; publication failure preserves draft/media; unavailable AI leaves manual posting usable. |
| 08 Post detail | No comments invites the first reply; blank reply disables Comment; no media hides that region. | Skeleton post/comments; pending comment keeps text and prevents duplicate submit. | Missing/deleted post offers Back to feed; comments retry independently; failed comment retains text; failed Like restores its state/count. |

### Navigation and write actions

- Successful registration establishes the session and opens feed **06**. Successful login also opens **06**, or the originally requested protected screen after session expiry. If the eventual API requires login after registration, update **01** and **09** together before implementation.
- Own avatar/name opens **03**; another author's identity opens **04**. **03** links to **05**; Save returns to **03** with a success alert. Cancel returns unchanged, with Discard changes / Keep editing if dirty.
- Feed → Create post **07** → Publish → detail **08**. Returning to feed shows the new post first (proposed inclusion of the member's own posts, to confirm against the feed API contract). For the first-follow walkthrough, return to feed and enter a known profile link such as `/u/mira`, then Open profile → **04**. This direct navigation also works when the new member has no followed users; it does not depend on search, recommendations or a populated feed. Validate that the link is a local profile route; missing users get the **04** not-found state. The example handle must exist in meeting demo data. Existing members can also select a feed author. A user cannot follow their own account.
- **04** changes Follow to Following on success; tapping Following unfollows. Update the follower count consistently. Follow/Unfollow failures roll back both the label and count.
- Post/Comments opens **08**. Like toggles from both feed and detail. Comment success adds the reply, updates the count and clears the field. Load more retains earlier content; reaching the end hides the action.
- Edit on an owned post reuses **07**, prefilled, with Save changes in place of Publish and a return to **08**. Delete opens a confirmation modal; success returns to feed, failure keeps the post with Retry. Only the owner sees these controls in this core journey; backend authorization remains required.
- Leaving a dirty composer asks Discard changes / Keep editing. Logout returns to **02** and clears the session. Protected routes require login; preserve a draft during a recoverable expired-session flow where possible, without sending it automatically.

### Media and AI boundary

Image and video uploads share a picker, preview, progress, cancel, retry and remove pattern; videos have a play control. Unsupported type/size errors appear beside the picker. Exact allowed formats, size limits, password policy, text/tag limits and pagination parameters are **not agreed by these wireframes**; align their displayed hints with WBS-3.3 and the relevant backend contracts before coding.

AI suggestions is an explicit optional entry in **07**. Explain that the current text/media is sent for suggestions before the user invokes it. The full labeled suggestion review with accept/edit/reject belongs to **WBS-3.4** and WBS-10.4. Preserve the current draft across that handoff; returning from review only changes the draft after user acceptance. AI must never publish automatically. If AI is unavailable, retain the draft and allow ordinary posting.

## Component reuse and responsive handoff

No WBS-3.1a component library, Bootstrap theme, token file or frontend implementation exists in this checkout at preparation time (`frontend/` contains only `.gitkeep`). These are **proposed Bootstrap mappings**, not claims of reuse of an existing component implementation. The frontend lead should replace provisional mappings with the actual WBS-3.1a component names during review; keep the layouts if those components support them.

| Shared pattern | Proposed Bootstrap / reusable component | Screens |
|---|---|---|
| App shell and navigation | Navbar; collapsed navigation on small viewports | 03–08 |
| Auth and editable fields | Card, Form.Label, Form.Control, InputGroup with password toggle, invalid-feedback | 01, 02, 05, 07, 08 |
| Actions and requests | Button, disabled state, Spinner | All |
| Identity and interests | Shared avatar with initials fallback, Badge | 03–08 |
| Post and comment content | Shared PostCard, Card, ListGroup, media preview | 03, 04, 06, 08 |
| Empty/loading/error feedback | Shared empty-state block, Placeholder, Alert with Retry | All |
| File transfer | Form.Control file input, ProgressBar, preview/removal actions | 05, 07 |
| Destructive/dirty navigation | Modal with explicit confirm/cancel actions | 05, 07, 08 |

Desktop boards show a two-column feed and a full-width top navigation. At small widths, hide the authentication side panel, collapse navigation, move the feed sidebar destinations and direct profile-link entry into accessible collapsed navigation, stack identity/actions, use full-width form controls and wrap button groups. The right-hand annotation rail is design documentation and is never part of the product UI. Implement with the agreed Bootstrap breakpoints; verify at 375px and 1440px in the frontend work. These boards are not evidence of implemented responsive behavior.

Use persistent field labels, visible keyboard focus and text alongside status indicators. Associate feedback with its input, announce loading/errors/success, keep a sensible tab order and give uploads meaningful labels. Modal confirmations must manage focus and return it to their trigger.

## Customer meeting walkthrough and PR review

Start with [09 User flow](wireframes/09-user-flow.png), then present **01 → 06 → 07 → 08 → 06 → 04**, using the known profile link in **06** and ending on Following. Show **02**, **03** and **05** for the returning-member and profile-edit paths. Use the state notes to discuss an empty feed, failed upload and failed follow. Record requested changes as `customer-requests` issues within 48 hours, per R-04; update affected sources and PNGs together.

The following are intentionally pending human review:

- [ ] **Frontend lead — Oğuzhan Gündoğdu:** confirm in the PR that all eight screens and their states can be built with the WBS-3.1a design system; record component substitutions or missing components.
- [ ] **Product Owner — Alperen Kara:** approve the core journey and screen scope; record customer feedback and any resulting issues.
- [ ] Confirm registration/session behavior, own-post feed inclusion, direct profile navigation and backend-owned validation limits before frontend implementation.

Suggested frontend review statement: “I reviewed screens 01–08 and flow 09 against WBS-3.1a. These screens and states can be implemented with the design system; required component changes are listed in this review.” This is a prompt for the reviewer, not an approval already given.

Articles, issues, communities, search, recommendations, full AI suggestion review and optional notifications remain in **WBS-3.4**. They are not introduced into the core navigation here.

## Re-export and verification

The checked-in PNGs are ready to open locally for a meeting. Each board has a standalone editable `.excalidraw` source. Re-export requires Python 3.10+, Pillow, POSIX `sh` and a TrueType sans-serif font. On Debian/Ubuntu, install Python venv support and Liberation Sans if they are missing:

```sh
sudo apt-get install python3-venv fonts-liberation
```

From the repository root on Linux:

```sh
python3 -m venv .venv
. .venv/bin/activate
python -m pip install -r tools/design/requirements.txt
python tools/design/generate_wireframes.py
```

To render a single existing board without regenerating its editable source:

```sh
sh tools/design/render_wireframes.sh \
  docs/design/wireframes/07-post-composer.excalidraw \
  /tmp/post-composer.png
```

[generate_wireframes.py](../../tools/design/generate_wireframes.py) defines the board geometry/text and creates both file formats. [render_wireframes.sh](../../tools/design/render_wireframes.sh) runs an embedded Python/Pillow renderer and rejects text that would overflow its assigned width. It supports the element types used by these boards, rather than being a general Excalidraw renderer. Text alignment is explicit; Show controls are separate elements rather than spaces inside placeholder text. Rendering uses 3× supersampling. On Linux it prefers Liberation Sans; on Windows it uses Arial. Set `WIREFRAME_FONT` to a `.ttf` path to choose a specific font and `PYTHON` to select the shell renderer's interpreter. The generator automatically uses its own Python interpreter. Font metrics can vary slightly between installations and Excalidraw.

Windows remains supported through Git for Windows (which provides `sh`), Python and Pillow; run the generator with the Python interpreter where Pillow is installed. PowerShell and .NET are no longer rendering dependencies. Shell scripts are invoked with `sh`, so they do not require an executable file mode.

If you edit a board in Excalidraw, export its PNG there as well; port edits back to the generator before rerunning it, because regeneration overwrites the generated boards. Keep each source/export pair in the same PR.

Keep both scripts and `requirements.txt` in version control under `tools/design/`; they allow the team to reproduce and revise the whole pack. The deliverable folder contains only the nine `.excalidraw` sources and nine PNGs. The scripts are not needed to open or present the boards.

Delivery checks: nine source/export pairs (eight screens plus one flow), readable state notes on all eight screen boards, valid Excalidraw scene data and PNG dimensions, and visual inspection of the exported boards. Frontend and Product Owner approval remain separate PR review steps above.
