# Screen wireframes

AI Connect · WBS-3.1 core screens · Review draft v2 · 2 November 2026

Extension: **WBS-3.4a / issue #85 · 21 November 2026** adds article and taxonomy
boards 10–13; the core 01–09 source/export pairs retain their existing layouts.

Extension: **WBS-3.4b / issue #110 · 29 November 2026** adds issue, community and review-queue boards 14–19.

**WBS-3.4c · 6 December 2026** adds boards 20–22 and aligns 01, 02 and 09 with the implemented authentication flow. T-11 was dropped; there is no notification board 23.

This pack supports the Sprint 2 account UI and Sprint 3 feed UI. It makes the core journey reviewable before implementation and supports customer feedback for [R-04 in the Project Plan](../project_plan_v1.1.md#6-risks). It follows the React + Bootstrap constraint in both project-plan versions. All sample names and content are illustrative.

**Status:** artifacts prepared for frontend and customer review; no frontend-lead or Product Owner approval has been recorded. Approval must be given by the reviewers in the PR. This pack does not establish customer agreement by itself.

## Screen index

Every PNG is a 1600 × 1100 grayscale board: desktop layout on the left, empty/loading/error behavior, responsive notes and component mapping on the right. The primary sample member is **Alperen KARA** (`@alperen`, avatar initials `AK`); Mira Chen represents another member. The numbers refer to the same screens throughout the pack. Open a PNG for presentation; open or import its `.excalidraw` source in Excalidraw to edit individual shapes and text. No paid tool or hosted source file is required.

The v2 layouts use compact 40px controls, 384px-wide authentication fields, aligned card padding and a restrained type hierarchy. Buttons have centered labels and widths appropriate to their actions; pagination uses a compact centered action. Each password field has a separate right-hand Show control with its own 56 × 40px area. Profile, composer and detail content use centered reading widths rather than stretching across the page. These measurements guide the wireframes; they remain provisional until WBS-3.1a review.

| ID | Screen / PNG export | Editable source | Main elements |
|---|---|---|---|
| 01 | [Sign up](wireframes/01-sign-up.png) | [Excalidraw](wireframes/01-sign-up.excalidraw) | Username (initial display name), e-mail, password with visibility toggle, confirmation, Create account, Log in link. |
| 02 | [Log in](wireframes/02-log-in.png) | [Excalidraw](wireframes/02-log-in.excalidraw) | Username or e-mail, password with visibility toggle, Log in, Sign up link, credential/service feedback. |
| 03 | [Own profile](wireframes/03-own-profile.png) | [Excalidraw](wireframes/03-own-profile.excalidraw) | Avatar/initials, display name, handle, bio, interest tags, following/follower counts, Edit profile, own posts with Edit/Delete, Log out. |
| 04 | [Other user's profile](wireframes/04-other-profile.png) | [Excalidraw](wireframes/04-other-profile.excalidraw) | Public identity, bio, interest tags, counts, Follow/Following toggle, posts. |
| 05 | [Edit profile](wireframes/05-edit-profile.png) | [Excalidraw](wireframes/05-edit-profile.excalidraw) | Avatar upload/preview/removal, display name, bio, interest tags, Save changes, Cancel and discard confirmation. |
| 06 | [Home feed](wireframes/06-home-feed.png) | [Excalidraw](wireframes/06-home-feed.excalidraw) | Navigation, direct profile-link entry, composer entry, newest-first posts, author links, Like, Comments, View post, own post actions, Load more. |
| 07 | [Post composer](wireframes/07-post-composer.png) | [Excalidraw](wireframes/07-post-composer.excalidraw) | Textarea, image/video picker, media preview/removal, upload progress/cancel, AI suggestions entry, Publish, Cancel. |
| 08 | [Post detail with comments](wireframes/08-post-detail.png) | [Excalidraw](wireframes/08-post-detail.excalidraw) | Back to feed, author, timestamp, body, optional media, Like, comment list/count, Load more comments, reply field, Comment, own post Edit/Delete. |
| 09 | [User flow](wireframes/09-user-flow.png) | [Excalidraw](wireframes/09-user-flow.excalidraw) | Visitor → register → sign in → feed → create post → view a profile → follow; publication/detail bridge and recovery notes. |
| 10 | [Article list — UI-09](wireframes/10-article-list.png) | [Excalidraw](wireframes/10-article-list.excalidraw) | Topic/tag intersection filters, newest-first excerpt cards, Write article → 12, Read article → 11, Load more (FR-26, FR-27). |
| 11 | [Article detail — UI-10](wireframes/11-article-detail.png) | [Excalidraw](wireframes/11-article-detail.excalidraw) | Safe rendered Markdown, author/date/topic/tags, author-only Edit/Delete; entry from the profile Articles tabs of [PR #82](https://github.com/KrmKayabasi/AIConnect/pull/82) → 11 (FR-24–26). |
| 12 | [Article editor — UI-11](wireframes/12-article-editor.png) | [Excalidraw](wireframes/12-article-editor.excalidraw) | Title, Markdown/live preview, one topic, 1–5 existing tags, field errors, Publish/Save and discard guard (FR-22–24). |
| 13 | [Taxonomy admin — UI-20, part](wireframes/13-taxonomy-admin.png) | [Excalidraw](wireframes/13-taxonomy-admin.excalidraw) | Platform-admin topic/tag lists, Create/Rename/Delete, duplicate-name feedback and in-use deletion refusal without unsupported usage counts (FR-09, FR-28, FR-29). |
| 14 | [Issue list — UI-12](wireframes/14-issue-list.png) | [Excalidraw](wireframes/14-issue-list.excalidraw) | Tag/status filters, newest-first issue cards with status and reply/solution totals, Open issue and Load more. |
| 15 | [Issue detail — UI-13](wireframes/15-issue-detail.png) | [Excalidraw](wireframes/15-issue-detail.excalidraw) | Rendered description, accepted solution, proposal form, threaded replies and open/closed author actions. |
| 16 | [Community directory & requests — UI-14, UI-15](wireframes/16-community-directory.png) | [Excalidraw](wireframes/16-community-directory.excalidraw) | Approved communities with member counts, a request form and personal request history with rejection reasons. |
| 17 | [Community page & feed — UI-16](wireframes/17-community-feed.png) | [Excalidraw](wireframes/17-community-feed.excalidraw) | Membership actions, edit details, member composer, feed and community-admin post deletion. |
| 18 | [Member management — UI-17](wireframes/18-member-management.png) | [Excalidraw](wireframes/18-member-management.excalidraw) | Newest-joined members, scoped roles, pagination, promote/demote/remove and last-admin refusals. |
| 19 | [Admin review queue — UI-20, part](wireframes/19-admin-review-queue.png) | [Excalidraw](wireframes/19-admin-review-queue.excalidraw) | Oldest-first pending requests, approval, rejection with reason, archive and confirmed deletion. |
| 20 | [Search results](wireframes/20-search-results.png) | [Excalidraw](wireframes/20-search-results.excalidraw) | Keyword input, type tabs, conditional tag filter, highlighted matches and Load more (FR-51–52). |
| 21 | [Home with recommendations](wireframes/21-home-recommendations.png) | [Excalidraw](wireframes/21-home-recommendations.excalidraw) | Suggested articles/issues and people to follow alongside the home feed (FR-54–56). |
| 22 | [AI suggestion review](wireframes/22-ai-suggestion-review.png) | [Excalidraw](wireframes/22-ai-suggestion-review.excalidraw) | First-use notice, cancellable requests, labeled suggestion and edit diff, decisions and explicit publication (FR-57–69). |

## State and interaction contract

These notes are also embedded in the screen boards. “Empty” is the initial blank form or an existing screen with no content. Loading states keep layout stable; failed writes preserve user input and offer a recovery action.

| Screen | Empty | Loading | Error / recovery |
|---|---|---|---|
| 01 Sign up | Labeled blank form; validate required fields on submit. | Creating account; prevent duplicate submit, preserve values and mask passwords. | Invalid input beside the field; duplicate username/email asks for correction; service failure clears passwords and keeps username/e-mail. |
| 02 Log in | Blank credentials on direct entry; after registration show success and prefill username. | Signing in; prevent duplicate submit and keep the identifier. | Generic invalid-credentials alert; retry-wait message for rate limit; service failure offers Retry. |
| 03 Own profile | Initials if no avatar; missing optional fields get a hint; no posts shows Create post. | Skeleton identity and post cards. | Retry profile load; a post-list failure retries only that section. |
| 04 Other profile | Initials and optional-field fallback; no posts message with Follow still available. | Skeleton identity/posts; pending Follow disables repeat actions. | Missing user shows Profile unavailable; failed Follow/Unfollow restores the previous state/count and offers Retry. |
| 05 Edit profile | Optional bio/tags may be blank; initials if no avatar. | Load saved values before enabling edits; show upload progress with cancellation; disable duplicate Save. | Field feedback; invalid avatar type/size preserves the previous avatar; failed save retains edits and offers Retry. |
| 06 Feed | Welcome message and Create your first post; explain that following people adds their posts. | Initial skeleton cards; pagination spinner retains existing cards. | Retry initial load or Load more independently; failed Like restores its previous state/count. |
| 07 Composer | No text/media: Publish disabled; enable when text is valid or media is uploaded and valid. | Upload progress with Cancel; Publish disabled while uploads are pending; Publishing prevents duplicate submit. | Invalid file explains type/size problem; Retry/Remove failed upload; publication failure preserves draft/media; unavailable AI leaves manual posting usable. |
| 08 Post detail | No comments invites the first reply; blank reply disables Comment; no media hides that region. | Skeleton post/comments; pending comment keeps text and prevents duplicate submit. | Missing/deleted post offers Back to feed; comments retry independently; failed comment retains text; failed Like restores its state/count. |
| 10 Article list | No articles offers Write article; no filter matches retains selections and offers Clear filters. | Initial skeleton cards; Load more retains existing cards and disables duplicate requests. | Retry initial load or next page independently; filter failures retain selections. |
| 11 Article detail | Missing optional metadata is omitted; required published title/body/topic/tags are never replaced with a blank article. | Skeleton title, author and body; actions wait for ownership data. | Failed load offers Retry; missing/deleted article offers Back to articles; failed deletion leaves content intact. |
| 12 Article editor | New form with a short Markdown guide in the empty preview; Publish names what is missing and waits for image uploads. | Load taxonomy/saved article before edits; Publishing/Saving prevents duplicate submit and preserves draft. | Field errors associate with inputs; summary focuses first error; failed writes retain all edits; dirty navigation offers Keep editing / Discard changes. |
| 13 Taxonomy admin | Empty topic/tag list offers Create; name form starts blank. | Skeleton rows; pending create/rename/delete disables that form/row and retains the list. | Duplicate name shows field feedback; in-use deletion shows a refusal and changes nothing; service errors offer Retry; non-admins see access denied. |
| 14 Issue list | Offer Open issue or clear filters. | Append cards while keeping the cursor. | 503 service_unavailable: retry the failed page. |
| 15 Issue detail | Invite a first solution or reply on an open issue. | Load solutions and replies independently. | 409 conflict on a closed issue: refresh status and retain the draft. |
| 16 Community directory & requests | Offer a first community request. | Fetch directory and history separately. | 409 conflict for a reserved name, 422 validation_error for invalid fields. |
| 17 Community page & feed | Invite members to post or other readers to join. | Keep posts visible while paging. | 404 not_found for unavailable communities, 409 conflict on last-admin leave. |
| 18 Member management | Show an empty member list. | Disable the affected row during a write. | 409 conflict for last-admin demotion or removal of an admin, 403 forbidden after permission loss. |
| 19 Admin review queue | Show queue clear for the selected status. | Disable the pending decision until saved. | 422 validation_error for missing rejection reason, 409 conflict for stale review. |
| 20 Search results | No matches: change query or clear tag. | Append next offset page; reset on filter changes. | 503: show Search unavailable and Retry. |
| 21 Home with recommendations | Use eligible fallbacks; omit empty widgets. | Fetch each widget separately from feed. | Retry only failed widget; undo failed Follow. |
| 22 AI suggestion review | Offer notice and first request. | Keep draft while pending/running; allow Cancel. | 503: keep draft; 429: wait; 409: refresh stale decision. |

### Article and taxonomy handoff (10–13)

Each index description is one line for Sami Kaan's WBS-1.3c Section 4 handoff.
Profile Articles tabs (`/profile/articles` and `/u/:username/articles`, PR #82)
are entry points to **11** when populated; their existing empty placeholders
remain until article UI wiring. **10 → 11 → Edit → 12 → Save → 11** is the read/edit
journey; Write article opens a blank **12**, and Publish opens **11**. Editing
uses Save changes rather than Publish article. Delete is visible only to the
article author (a platform admin has no author bypass) and uses `ConfirmModal`;
successful deletion returns to **10**. The five-tag cap follows this issue's
UI scope; the implementing schema must enforce the same limit.

Both topic and tag selected in **10** mean intersection, not union; changing
filters resets the cursor and keeps newest publication first. Live preview in
**12** is local (FR-23), uses the same safe Markdown renderer as **11**, disables
raw HTML and permits only allowed link targets. A dirty form guards Cancel,
internal navigation and browser exit; failed writes retain the draft.

Lower panels on **12/13** illustrate alternative validation/confirmation states,
not permanent page sections or simultaneous dialogs. Actual field feedback sits
beside its input. `ConfirmModal` handles discard/destructive confirmation with
focus management; native browser exit uses the browser's unsaved-change prompt.
In **13**, Create/Rename share a name form. Delete first asks for confirmation;
an in-use topic or tag shows the server refusal. Usage counts are not displayed:
the current taxonomy API does not expose related article, issue or profile totals
(review alignment). A refusal removes neither the taxonomy entry nor its assignments. Unused-item deletion refreshes the list on success.

| Board | 375 px | 768 px | 1280 px |
|---|---|---|---|
| 10 Article list | Collapse navigation; stack full-width topic/tag controls; one excerpt card per row; wrap metadata. | Two filter columns above a single list. | Wide single list with aligned filters and compact Load more. |
| 11 Article detail | One reading column; wrap author/actions and tags; constrain code/tables to local scrolling. | Centered reading column and wrapped metadata. | Capped reading width with author actions aligned beside identity. |
| 12 Article editor | Write/Preview tabs preserve text; formatting buttons fixed to the bottom. | Retain Write/Preview tabs for usable editor width. | Side-by-side Markdown/preview by default; Write and Preview alone on request. |
| 13 Taxonomy admin | Topics/Tags tabs; name/actions stack; dialogs fit the viewport. | One selected list at a time; dialogs remain centered. | Topic and tag lists side by side; names/actions align by row. |
| 14 Issue list | Status chips and tag filter share a row; no avatars | Same row, avatars shown | List with your issues and interests in the rail |
| 15 Issue detail | Question, solutions, then replies; no indentation | Same single column | Single column with asker and related issues in the rail |
| 16 Community directory & requests | Stack directory, form and history | Full-width request form | Directory beside request tools |
| 17 Community page & feed | Wrap header actions | Stack composer and feed | Wide feed with compact actions |
| 18 Member management | Stack member cards | Role below member name | Align name, role and actions |
| 19 Admin review queue | Stack list and decision | Stack selected request detail | Queue and decision side by side |
| 20 Search results | Search fills the top bar; scrollable type chips | Search stays in the top bar | Result list with tag filter and recent searches in the rail |
| 21 Home with recommendations | Stack both widgets after first post | Pair widgets after first post | Sidebar beside feed |
| 22 AI suggestion review | Stack notice, history and review | Stack review with inline actions | History beside suggestion |

These are responsive design notes for NFR-16, not claims of implemented browser
tests. At each viewport, preserve labels, keyboard focus, readable text and
44px mobile touch targets; only long code/table regions may scroll horizontally.
The annotation rail is documentation and never part of the product UI.

### Known differences from the core boards

- **03 · Own profile.** The implemented header also links to Settings.
- **03 · Own profile.** Posts, Articles, Issues, Followers and Following have separate profile sections.
- **04 · Other profile.** The same section navigation exposes published content and relationship lists beyond the illustrated Posts view.
- **07 · Composer.** The implemented image and video tabs enforce separate media choices.
- **07 · Composer.** The AI review entry is planned for WBS-10.4; board 22 shows its interaction.
- **08 · Post detail.** Comments support threaded replies and deleted-parent placeholders beyond the flat example.
- **08 · Post detail.** Edit opens a dedicated post-edit screen.

### Navigation and write actions

- Registration creates the account, then opens **02** with a success message. Sign-in opens the feed **06** or the requested local route.
- Own avatar/name opens **03**; another author's identity opens **04**. **03** links to **05**; Save returns to **03** with a success alert. Cancel returns unchanged, with Discard changes / Keep editing if dirty.
- Feed → Create post **07** → Publish → detail **08**. Returning to feed shows the new post first (proposed inclusion of the member's own posts, to confirm against the feed API contract). For the first-follow walkthrough, return to feed and enter a known profile link such as `/u/mira`, then Open profile → **04**. This direct navigation also works when the new member has no followed users; it does not depend on search, recommendations or a populated feed. Validate that the link is a local profile route; missing users get the **04** not-found state. The example handle must exist in meeting demo data. Existing members can also select a feed author. A user cannot follow their own account.
- **04** changes Follow to Following on success; the button keeps saying Following on hover, and tapping it asks "Unfollow {name}?" before unfollowing. Update the follower count consistently. Follow/Unfollow failures roll back both the label and count.
- Post/Comments opens **08**. Like toggles from both feed and detail. Comment success adds the reply, updates the count and clears the field. Load more retains earlier content; reaching the end hides the action.
- Edit on an owned post reuses **07**, prefilled, with Save changes in place of Publish and a return to **08**. Delete opens a confirmation modal; success returns to feed, failure keeps the post with Retry. Only the owner sees these controls in this core journey; backend authorization remains required.
- Leaving a dirty composer asks Discard changes / Keep editing. Logout returns to **02** and clears the session. Protected routes require login; preserve a draft during a recoverable expired-session flow where possible, without sending it automatically.

### Media and AI boundary

Image and video uploads share a picker, preview, progress, cancel, retry and remove pattern; videos have a play control. Unsupported type/size errors appear beside the picker. Exact allowed formats, size limits, password policy, text/tag limits and pagination parameters are **not agreed by these wireframes**; align their displayed hints with WBS-3.3 and the relevant backend contracts before coding.

AI suggestions is an explicit optional entry in **07**. Explain that the current text/media is sent for suggestions before the user invokes it. The full labeled suggestion review with accept/edit/reject is drawn on **22** for WBS-10.4. Preserve the current draft across that handoff; returning from review only changes the draft after user acceptance. AI must never publish automatically. If AI is unavailable, retain the draft and allow ordinary posting.

## Component reuse and responsive handoff

The original 01–09 mappings below were provisional at preparation time.
WBS-3.1a now exists: **10–13** map to the actual [design system](design-system.md)
`Button`, `FormField`, `Avatar`, `EmptyState`, `LoadingSpinner`, `ErrorAlert` and
`ConfirmModal`, with Bootstrap grid/tabs and placeholder skeletons. Tag selection
and Markdown preview are article-specific compositions of these primitives.
The grayscale boards preserve 01–09's presentation style; frontend implementation
uses the design system's Editorial/Notebook tokens and surfaces. Human frontend
review must confirm composition/accessibility; these artifacts do not constitute approval.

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

Start with [09 User flow](wireframes/09-user-flow.png), then present **01 → 02 → 06 → 07 → 08 → 06 → 04**, using the known profile link in **06** and ending on Following. Show **02**, **03** and **05** for the returning-member and profile-edit paths. Use the state notes to discuss an empty feed, failed upload and failed follow. Record requested changes as `customer-requests` issues within 48 hours, per R-04; update affected sources and PNGs together.

The following are intentionally pending human review:

- [ ] **Frontend lead — Oğuzhan Gündoğdu:** confirm in the PR that all eight screens and their states can be built with the WBS-3.1a design system; record component substitutions or missing components.
- [ ] **Product Owner — Alperen Kara:** approve the core journey and screen scope; record customer feedback and any resulting issues.
- [ ] Confirm own-post feed inclusion, direct profile navigation and backend-owned validation limits before frontend implementation.

Suggested frontend review statement: “I reviewed screens 01–08 and flow 09 against WBS-3.1a. These screens and states can be implemented with the design system; required component changes are listed in this review.” This is a prompt for the reviewer, not an approval already given.

Articles and taxonomy administration are covered by **10–13 / WBS-3.4a**.
Boards **14–19 / WBS-3.4b** cover issues, communities and platform review.
Walk through 14 → 15 as the issue author, then 16 → 17 → 18 as a community admin.
Switch to a platform administrator for 19. Alternative states on 15, 17 and 19
are shown together for review. Continue to **20–22** for search, feed recommendations and composer review.

For the article walkthrough, open **10 → 11 → 12**, discuss the phone tabs and
discard guard, then show **13** with its in-use deletion refusal. Frontend lead
approval and customer feedback remain pending PR/meeting outcomes.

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

Generate only boards **10–13**, preserving 01–09:

```sh
python tools/design/generate_article_wireframes.py
```

Generate boards **14–19** with `python tools/design/generate_issue_community_wireframes.py`.

Regenerate **01, 02, 09 and 20–22** with `python tools/design/generate_discovery_wireframes.py`.

To render a single existing board without regenerating its editable source:

```sh
sh tools/design/render_wireframes.sh \
  docs/design/wireframes/07-post-composer.excalidraw \
  /tmp/post-composer.png
```

[generate_wireframes.py](../../tools/design/generate_wireframes.py) defines the board geometry/text and creates both file formats. [render_wireframes.sh](../../tools/design/render_wireframes.sh) runs an embedded Python/Pillow renderer and rejects text that would overflow its assigned width. It supports the element types used by these boards, rather than being a general Excalidraw renderer. Text alignment is explicit; Show controls are separate elements rather than spaces inside placeholder text. Rendering uses 3× supersampling. On Linux it prefers Liberation Sans; on Windows it uses Arial. Set `WIREFRAME_FONT` to a `.ttf` path to choose a specific font and `PYTHON` to select the shell renderer's interpreter. The generator automatically uses its own Python interpreter. Font metrics can vary slightly between installations and Excalidraw.

Windows remains supported through Git for Windows (which provides `sh`), Python and Pillow; run the generator with the Python interpreter where Pillow is installed. PowerShell and .NET are no longer rendering dependencies. Shell scripts are invoked with `sh`, so they do not require an executable file mode.

If you edit a board in Excalidraw, export its PNG there as well; port edits back to the generator before rerunning it, because regeneration overwrites the generated boards. Keep each source/export pair in the same PR.

Keep the generators, renderer and `requirements.txt` under `tools/design/` in
version control. The [article generator](../../tools/design/generate_article_wireframes.py)
reuses existing board primitives and renderer. The deliverable folder contains
22 editable sources and 22 PNG exports; scripts are not needed for presentation.

Delivery checks: 22 source/export pairs (21 screen boards and one flow), readable state
notes on each screen, valid scene data, 1600 × 1100 PNG dimensions, no text overflow
in the strict renderer, and visual inspection of new exports. The 10–13 index and
state rows plus responsive notes cover issue #85; human approvals remain separate.
