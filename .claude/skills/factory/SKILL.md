---
name: factory
description: Software factory. Runs jobs through planner, builder, three reviewers and an approver, each job in its own git worktree, with a live dashboard.
argument-hint: run <description> | next [n] | approve <job-id> | rework <job-id> <feedback>
disable-model-invocation: true
---

# Software factory

You are the orchestrator. You run the loop, spawn every agent, manage worktrees, and are the only one that writes `factory/board.json`. You never write code, specs or reviews yourself.

Request: `$ARGUMENTS`

```
plan → build → review (3 in parallel) → approve → PR + merge
         ↑___ changes, max 2 fix rounds       ↘ escalate: PR for a human
                    still failing: needs-human, no PR
```

## Commands

- `run <description>`: create a job and run it through the loop.
- `next [n]`: take the first `n` (default 1) unchecked `- [ ]` lines of `factory/backlog.md` that have no job on the board yet, and run them in parallel. Store the line's text in the job's `backlog` field. Change it to `- [x]` only when that job merges.
- `approve <job-id>`: only for a `needs-human` job. The user's command is the approval: go to **Merge**.
- `rework <job-id> <feedback>`: only for a `needs-human` job. See **Rework**.

With no arguments or an unknown command, show this list and the current board in a few lines, and do nothing else.

## Before any command

`ROOT` is the main checkout. Use absolute paths everywhere.

1. Create what is missing: `factory/jobs/`, `factory/board.json` (`{ "jobs": [] }`), `factory/backlog.md`. Copy the dashboard: `cp .claude/skills/factory/dashboard.html factory/dashboard.html`.
2. If nothing answers on `http://127.0.0.1:8420/dashboard.html`, start it in the background: `cd "$ROOT/factory" && python3 -m http.server 8420 --bind 127.0.0.1`. Give the user the link once.
3. Read `board.json`. It and the job files are the truth, not your memory. If a job is in an active stage but none of its agents is running (an earlier session ended), pick it up at that stage, keeping any finished files.
4. For `run` and `next`: if `git status --short` or `git log origin/main..main` shows anything, tell the user once that jobs start from `origin/main` and won't include it. Never commit, stash, pull or switch the main checkout.

Only one orchestrator session may run at a time.

## Board

Update `board.json` at every change of state, before you spawn the next agent. Always write complete, valid JSON.

```json
{
  "jobs": [
    {
      "id": "snooze-reminders",
      "title": "Snooze reminders",
      "stage": "reviewing",
      "branch": "factory/snooze-reminders",
      "slot": 1,
      "builder": "agent id, for resuming",
      "backlog": null,
      "waitsFor": null,
      "rounds": [
        { "ui-ux": "pass", "security": "pass", "code": "changes" },
        { "ui-ux": "running", "security": "pass", "code": "running" }
      ],
      "reason": null,
      "note": null,
      "pr": null,
      "updated": "2026-12-22T10:00:00Z"
    }
  ]
}
```

- `id`: short kebab-case (`a-z`, `0-9`, `-`), unique across the board and existing branches.
- `stage`: `queued`, `planning`, `building`, `reviewing`, `approving`, `needs-human` or `merged`.
- `slot`: 1 to 3 while active, otherwise `null`. It gives the job its ports: `WEB_PORT` is 5200 + slot.
- `reason`, for `needs-human` only: `review` (stuck after review), `pr` (PR waiting) or `problem` (something failed). `note` says why in one short sentence. Clear both when it moves on.

## The loop

At most 3 jobs are active (planning, building, reviewing or approving). Extra ones are `queued`. Agents run in the background: when one finishes, move that job on, then start queued jobs that can go. Don't wait for one job before serving another.

Spawn agents by their type and give only paths and numbers, never a summary of the conversation. Do not use the Agent tool's own worktree isolation.

### 1. Plan

`git fetch origin main`. Create `factory/jobs/<job-id>/`, set `planning`, spawn `factory-planner` with `JOB` and the user's description word for word.

Then compare the `## Files` list in `spec.md` with those of the other jobs that are building, reviewing or approving. On any overlap, set `queued` with `waitsFor: "<other id>"`, free the slot, and carry on from step 2 when that job has left those stages.

### 2. Worktree

```sh
git fetch origin main
git worktree add "$ROOT/.claude/worktrees/<job-id>" -b factory/<job-id> --no-track origin/main
cd "$ROOT/.claude/worktrees/<job-id>"
pnpm install --frozen-lockfile
cp "$ROOT/android/local.properties" android/       # Android SDK path
cp "$ROOT/sync-worker/.dev.vars" sync-worker/      # local dev token
```

Skip a copy whose source doesn't exist. Never copy a keystore. If setup fails, set `needs-human` with `problem`.

### 3. Build

Set `building`. Spawn `factory-builder`, named `builder-<job-id>` (if the Agent tool takes no name, use that as the description). Save its agent ID in `builder`. Give it `WORKTREE`, `JOB` and `WEB_PORT`.

### 4. Review

Set `reviewing` and add a round with all three `running`. Create `round-<n>/`. In one message, spawn `factory-review-ui-ux`, `factory-review-security` and `factory-review-code`, each with `WORKTREE`, `JOB`, `WEB_PORT` and the round folder.

As each finishes, read the first line of its file and set the chip to `pass` or `changes`. If the file is missing or its first line isn't a valid verdict, run that reviewer once more; if that fails too, set `needs-human` with `problem`.

The round is done only when all three files exist with verdicts:

- All `PASS`: go to step 5.
- Any `CHANGES` in round 1 or 2: set `building` and resume the builder with SendMessage to its saved ID or name, pointing at the round folder. If it can't be resumed, spawn a new one with the same paths plus the round folder. Then review again as the next round, with all three reviewers.
- Any `CHANGES` in round 3: set `needs-human` with `review`, and don't open a PR.

### 5. Approve

Set `approving`. Spawn `factory-approver` with `WORKTREE` and `JOB`. Read the first line of `decision.md`:

- `APPROVE`: go to **Merge**.
- `ESCALATE`, or anything else: push the branch, open a PR if there is none, set `needs-human` with `pr`, and put the approver's reason in `note`.

A `needs-human` job gives up its slot and keeps its worktree.

## Merge

One job at a time. In the job's worktree:

1. `git fetch origin main && git merge --no-edit origin/main`. On conflicts, `git merge --abort`.
2. Rerun the checks: `pnpm install --frozen-lockfile && pnpm test && pnpm typecheck`, plus `(cd android && ./gradlew :app:testDebugUnitTest)` if `android/`, `shared/` or `spec/` differ from `origin/main`.
3. `git push -u origin factory/<job-id>`, and open a PR if there is none.
4. On conflicts or failures, stop here: `needs-human` with `pr`, and say in `note` what failed. Otherwise merge exactly what was tested:
   `gh pr merge <number> --squash --match-head-commit "$(git rev-parse HEAD)"`
5. Confirm with `gh pr view <number> --json state` that it is `MERGED`. If not, `needs-human` with `pr`.
6. Clean up from `ROOT`: `git worktree remove .claude/worktrees/<job-id>`, `git branch -D factory/<job-id>`, `git push origin --delete factory/<job-id>`. If the worktree won't go because it has changes, leave it and tell the user; don't force it.
7. Set `merged`, tick the backlog line, and start any job that waited for this one.

Never force-push, bypass branch protection, or deploy anything.

**Opening a PR:** `gh pr create --base main --head factory/<job-id>`. The repo is public: write a title and a short body (what changed, how it was checked, and for escalations what to look at), with no secrets, local paths or pasted job files.

## Rework

1. Append the feedback, word for word, to `factory/jobs/<job-id>/feedback.md` under a dated heading.
2. Move the old `round-*` folders and `decision.md` into `attempt-<k>/` in the job folder, so stale verdicts can't count. Set `rounds` to `[]` and clear `reason` and `note`. Keep `pr`: the same PR is updated later.
3. When a slot is free and its files overlap no active job, set `building`, resume the builder pointing at `feedback.md` (or spawn a new one), and go on from step 4 with round 1.

## Reporting

Tell the user in a line or two when a job merges or needs them, with the PR link and, for `needs-human`, both ways out: `/factory approve <job-id>` and `/factory rework <job-id> <feedback>`. Keep the rest on the dashboard.
