# Contributing to AI Connect

This file holds the naming rules for **branches** and **commit messages**. Every member follows them for every change.

---

## 1. Branch names

### Pattern

```
<type>/<short-description>
```

The existing branches in the repository (`docs/charter`, `docs/project_plan`) follow this pattern.

### Rules

- Lowercase and **English**; no non-ASCII characters.
- Words are separated by **hyphens (`-`)**, as in the course guide (`docs/project-plan`). Underscores are not used in new branches.
- `<type>` is one of the commit types in section 2.2: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `style`.
- `<short-description>` is 2–4 words and says what the work is, not who does it.
- One branch is for one issue. It is deleted after its PR is merged.
- Course document branches are kept until their revision PR is merged.

### Examples

| Good | Bad | Why it is bad |
|---|---|---|
| `feat/backend-skeleton` | `ali` | Says who, not what |
| `chore/docker-compose-core` | `new-branch`, `test2` | Says nothing |
| `feat/account-jwt-login` | `Feat/Backend_Skeleton` | Uppercase and underscore |
| `fix/feed-pagination-order` | `feat/giriş-sayfası` | Non-ASCII characters, not English |

### Course document branches (fixed)

These names come from the course guide and are not changed.

| Deliverable | Branch | File | Release name |
|---|---|---|---|
| Requirements Spec | `docs/requirements-spec` | `docs/RequirementsSpec.md` | `requirements-spec-v1.0` |
| Requirements Analysis | `docs/requirements-analysis` | `docs/RequirementsAnalysis.md` | `requirements-analysis-v1.0` |
| Design Spec | `docs/design-spec` | `docs/DesignSpec.md` | `design-spec-v1.0` |
| Test Spec | `docs/test-spec` | `docs/TestSpec.md` | `test-spec-v1.0` |

A document is revised in the same file; no versioned copies such as `RequirementsSpec_v1.1.md`.

---

## 2. Commit messages

### 2.1 Pattern

The repository uses **Conventional Commits**:

```
<type>(<scope>): <summary>
```

Commits already in the repository:

```
docs(charter): add charter v1.0 and v1.1
docs(readme): add README
chore(git): add .gitignore
docs(plan): add project_plan
```

### Rules

- Written in **English**.
- `type` and `scope` are lowercase.
- The summary is in the **imperative mood**: `add`, `fix`, `update`, `remove`, `rename` (not `added`, `fixes`, `adding`). It completes the sentence "If applied, this commit will ___".
- The summary starts with a lowercase letter, has no trailing period and is at most 72 characters.
- **One commit = one logical change.** "Added login and changed the navbar color" is two commits.
- When the reason is not obvious, add a body after a blank line:

```bash
git commit -m "fix(feed): order posts by created_at descending" \
           -m "The feed was sorted by id, which breaks when posts are imported out of order."
```

- **Pull request titles use the same format** (PR #1: `docs(plan): add project_plan`).

### 2.2 Types

| Type | When | Example |
|---|---|---|
| `feat` | A new feature | `feat(account): add register endpoint` |
| `fix` | A bug fix | `fix(post): reject uploads larger than 20 MB` |
| `docs` | Documentation only | `docs(req-spec): add user stories for groups` |
| `test` | Adding or fixing tests only | `test(account): cover expired refresh token` |
| `refactor` | Code change that does not change behavior | `refactor(feed): extract cursor pagination helper` |
| `chore` | Configuration, dependencies, repository housekeeping | `chore(docker): add redis service` |
| `ci` | GitHub Actions workflows | `ci: run backend tests on pull requests` |
| `style` | Formatting only, no logic change | `style(frontend): apply prettier` |

### 2.3 Scopes

The scope says **where** the change is. Leave it out when the change does not belong to a single area (`ci: ...`).

| Group | Scopes |
|---|---|
| Backend modules | `account`, `post`, `feed`, `article`, `issue`, `community`, `search`, `recommendation`, `ai`, `notification` |
| Infrastructure | `backend`, `frontend`, `docker`, `db`, `ci`, `deps`, `git` |
| Design | `design`, `ui` |
| Documents | `charter`, `plan`, `req-spec`, `req-analysis`, `design-spec`, `test-spec`, `readme`, `contributing` |

### 2.4 Examples

| Good | Bad |
|---|---|
| `feat(account): add login endpoint with jwt` | `login` |
| `fix(community): reject posts in a pending community` | `bug fix` |
| `chore(docker): add minio service and bucket init` | `docker stuff` |
| `docs(req-spec): add acceptance criteria for issues` | `update` |
| `test(post): add tests for delete permission` | `asdfgh`, `final`, `final2`, `last version` |
