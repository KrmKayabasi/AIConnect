# AI Connect user guide

Open [AI Connect](http://localhost:3000). For a populated workspace, follow the
[demo setup](../README.md#quick-start). The screenshots show the local demo dataset.

## Sign up and sign in

Choose **Sign up**. Enter a unique username (3–30 letters, digits or underscores),
an email and a password of 8–128 characters. Choose a password different from
your username and email. After registration, sign in with either identifier.
Open **My profile** and edit your display name, bio, avatar and interests.

To explore existing data, sign in as `demo_orbit` using the demo password set
by the person who started the stack. Use `demo_drift` to explore a new member’s
experience before following anyone.

## Post and follow

Select **Create**, write an update and choose **Post**. You can attach up to
four files: images and at most one video. Drop them on the composer or paste a
picture with Ctrl+V (Cmd+V on a Mac). Open a post to read comments, reply or like it.
Select the author’s name to open their profile, then choose **Follow**.
Return to **Home**: **Following** shows recent posts from you, the people you
follow and the communities you joined, and **Latest** shows the latest posts
from everyone. Latest also works without signing in. You can unfollow someone
from their profile.

![Prism Finch's demo profile with posts and follower lists](images/user-guide/demo_prism.png)

## Articles

Choose **Articles**. Try **Computer Vision** as the topic and **image segmentation**
as the tag. Results must match both. Open a title to read the article, or use
**Load more** for older results.

![Article directory with topic and tag selectors and published demo articles](images/user-guide/articles.png)

Select **Write article**. Enter a title, write the body in Markdown, and check
the preview. Pick one topic and one to five tags. Publishing makes the article
visible immediately. Open your own article to edit it or confirm deletion.

## Issues

Open **Issues** and filter by tag or status. Choose **Open issue** to describe a
problem. Include the steps you tried, the expected result and what happened.
Drop or paste a screenshot into the description to upload it.
Add tags so other members can find it.

![Demo issues with status badges, tags and discussion counts](images/user-guide/issues.png)

Use replies for questions and a proposed solution for a complete answer.
If you opened the issue, choose **Accept** on the best solution to pin it.
Close the issue when the discussion is finished. Reopen it to continue the
discussion or change the accepted solution.

## Communities

Select **Communities** and open **Pixel Orchard**. You can read posts before
joining. Choose **Join**, then **Create post** to publish to the community.
Community posts appear in that community’s feed, in **Latest** and in the
**Following** feed of its members.

![Approved communities alongside the request form and request history](images/user-guide/communities.png)

To start a community, enter its name and description and select **Submit request**.
Check **My requests** for approval or a rejection reason. Approval makes you a
community admin. Open the member count to manage roles. If you are the last
admin, promote another member before leaving.

Platform admins can open **Community review queue**, review the oldest pending
requests first, approve a request or give a reason for rejection. Archive an
approved community to hide it. Deletion permanently removes its posts and memberships.

## Try the API features

This build exposes search, recommendations and AI suggestions through
[Swagger UI](http://localhost:8000/docs). Their browser controls are still in development.
In Swagger, expand **POST /api/v1/auth/login**, select **Try it out**, enter your
`identifier` and `password`, and choose **Execute**. Copy only the returned
`access_token` value into **Authorize**. Repeat when the token expires.
The paths below omit the common `/api/v1` prefix.

## Search

Run **GET /search** with `q` set to `thin leaf boundaries`. Leave `type` blank
to search posts, articles, issues, communities and users together. Choose
`article` or `issue` to narrow the results and optionally supply a `tag_id`
from **GET /tags**. Increase `page` for more results. If search returns 503,
check [Elasticsearch health](setup-guide.md#elasticsearch-health).

## Recommendations

Run **GET /recommendations/content** for suggested articles and issues and
**GET /recommendations/users** for people to follow. Sign in and authorize
again as each demo member to compare results.

- `demo_prism` has an interest in image segmentation. Look for matching tags.
- `demo_orbit` follows people. Look for people those contacts follow.
- `demo_drift` has neither signal. Expect recent content and popular members.

## AI suggestions

Start the full stack with `make up-all`. The default mock provider returns
sample responses. First read **GET /users/me/ai-notice**. If you agree, send
`{"acknowledged": true}` to **PUT /users/me/ai-notice**. Review what you share
before submitting text or media to a configured provider.

1. Send `{"kind":"post_draft","prompt":"Write a short invitation to our reading group."}`
   to **POST /ai/requests**. For an edit, use `post_edit` and include your
   original `source_text` so you can compare the proposed changes.
2. Check **GET /ai/requests/{request_id}** using the returned ID. When the
   request completes, call **GET /ai/suggestions** with that `request_id`.
3. Read the suggestion and use **PATCH /ai/suggestions/{suggestion_id}**.
   **Accept** sends `{"status":"accepted"}`. **Edit** sends
   `{"status":"edited","content":"Your revised text"}`. **Reject** sends
   `{"status":"rejected"}` and discards the suggestion.
4. To publish a draft you accepted or edited, send its final text as `body`
   and its ID as `ai_suggestion_id` to **POST /posts**. Review alone keeps
   the text private. The published post carries the **AI-assisted** label.
   Each suggestion can be used once.
