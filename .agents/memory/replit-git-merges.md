---
name: Replit Git merge behavior
description: Non-obvious Git pane merge completion and remote authentication behavior
---

After staging a resolved conflict from the Replit Git pane, recheck the merge state and commit ancestry before trying to commit again. The pane may complete the merge itself. A rename collision can also leave nested conflict markers inside a selected conflict version, so selecting one side does not guarantee a valid source file.

**Why:** An active merge was completed automatically while a manual commit was being prepared, and a selected version still contained inner conflict markers. Separately, the local HTTPS Git transport rejected authentication even though cached remote commits were available for a local merge.

**How to apply:** Resolve and inspect the actual file contents, stage the result, then check for unmerged entries and whether the incoming commit is an ancestor of the final branch. Do not repeatedly merge or force-push just because the Git pane or shell had shown an earlier state. Treat push authentication as a separate issue from conflict resolution.

GitHub connector access may remain valid while shell Git authentication fails. For a small incoming change, the connector's Git database API can supply the missing objects without reading or handling credentials.

**Why:** The configured HTTPS Git transport rejected authentication, while the connected GitHub API successfully read the same repository.

**How to apply:** Prefer ordinary Git fetch first. If using the API as a fallback, reproduce and verify the exact incoming commit, tree, and blob hashes before importing; only fast-forward a clean workspace with the expected parent. Preserve original ancestry rather than copying a repository snapshot or making a replacement commit.