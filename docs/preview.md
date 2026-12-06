# Review preview

The manual `Review preview` workflow (`.github/workflows/preview.yml`) runs rig and
exports `GET /digest/2026-10-28` with curl, not a browser's Save As. It checks for a
complete, self-contained HTML page, no scripts, and the requested lane banner before
uploading a single `index.html` to GitHub Pages. Only checked-in template data is used;
never copy a real lane's logs or `.env` into the checkout.

## Preparation is not publication approval

Issue [#6](https://github.com/lukasznall/mega-s01e04-before-i-looked/issues/6) stays
open until the reviewer receives the public link and this plan's issue links.
Preparing or merging this workflow does not publish anything: it has no push or PR
trigger. **Do not run it until the human separately approves public publication.**
A dispatch both builds and deploys; it is not a dry run. The marker becomes public
page content, even though it originates in a repository secret. Anyone may retain
a copy; replacing the page cannot recall those copies.

Before an approved run:

1. Merge the digest implementation and this workflow into `main`; verify issues
   #1–#5 and their tests. A missing digest route fails the export, never publishes a 404.
2. The coordinator configures this repository's Pages source as **GitHub Actions**
   and adds the repository Actions secret `LANE_MARKER` without printing its value.
   Neither task is performed by the workflow. No custom domain is needed.
3. Check the `github-pages` environment permits deployment from `main`. Review any
   environment approval prompt before allowing publication. Keep only template data
   in the source revision selected for the run.

## Publish after approval

In GitHub → Actions → **Review preview** → **Run workflow**, select `main` and leave
`include_marker` checked for the review copy. Confirm the human has approved the
public marker and template data before dispatching. A missing or blank secret fails
a marked run. Only the render step receives the secret; logs do not print HTML or
the marker. No secret belongs in a workflow input, commit, issue, or attachment.

The build uses Node 24 and pnpm 12.26.0 with the existing frozen lockfile. It starts
the actual service on port 8787, waits for readiness, and requires HTTP 200 for the
digest. The process is stopped after export, including on failure. HTML lives only
at `$RUNNER_TEMP/rig-preview/index.html` before artifact upload, never in the repo.
The `github-pages` artifact expires after one day; that does **not** expire the
deployed public page. Builds have only `contents: read`; only the deploy job has
`pages: write` and `id-token: write`. Actions are pinned to full commit SHAs.

The stable project Pages URL (with no custom domain) is:

<https://lukasznall.github.io/mega-s01e04-before-i-looked/>

This is the intended URL, not evidence of a deployment. After an approved run
succeeds, check the deployment output URL and open it without authentication. Check
that the digest and expected banner are present without copying the marker into
logs, screenshots, or messages. Then send the reviewer that URL and links to this
plan's issues. Record the handoff before closing #6; a successful build alone is
not its Done when.

## Replace the marked copy after review

With approval for the cleanup publication, dispatch the same workflow on `main`
with `include_marker` **unchecked**. The render step explicitly unsets `LANE_MARKER`
and checks that the banner says `no marker set`. This replaces the same Pages URL;
do not make a second site or attach a replacement HTML file to an issue.

Verify the public URL now shows `no marker set` (allow for Pages/CDN propagation).
Then delete the **marked run's `github-pages` artifact** from its Actions run page
(or let its one-day retention expire). Replacing Pages does not remove that old
artifact, and artifact expiration does not replace Pages. Never download or attach
the marked artifact as a cleanup shortcut. Cancel any queued marked runs before
cleanup; the workflow serializes builds and deploys, but a later manual marked run
can still republish a marker. Removing the secret alone does not clean an already
deployed page. Public copies and caches may persist after replacement.

Complete the plan's cleanup issue only after the same public URL is unmarked and
the marked artifact is removed or expired. Moving `plan.md` to `docs/plans/done/`
and closing issues are separate coordinator tasks, not workflow side effects.
