<!-- markdownlint-disable MD024 MD033 MD041 -->

# Example report: express 4.21.1 to 4.21.2 (with transitive path-to-regexp)

A temporary repository bumped express from 4.21.1 to 4.21.2 in `package.json` and regenerated the lockfile with `npm install --package-lock-only`, the shape of a typical Dependabot pull request; path-to-regexp inside express moves from 0.1.10 to 0.1.12 with it. bumplens queried the real npm registry, OSV and GitHub, and used `claude -p --tools "" --strict-mcp-config` as the LLM.

```ts
// src/server.ts
import express, {Router} from 'express'

const app = express()
const users = Router()

users.get('/:id', (req, res) => {
  res.json({id: req.params.id})
})

app.use('/users', users)
app.listen(3000)

// src/routes.ts
import {Router} from 'express'

export const health = Router()
health.get('/health', (_req, res) => {
  res.send('ok')
})
```

Our code does not use a transitive package directly, so instead of usage sites the report shows the dependency path from the lockfile, as text and as a diagram. express does not ship its own types, so its API is not compared.

The rest of this page is the pull request comment bumplens posts, unchanged.

---

<!-- bumplens -->
## bumplens dependency change analysis

> [!WARNING]
> **Some changes have items a person should review.** Analyzed 2: 🟡 review 1, ✅ safe 1. Vulnerabilities overall: 1 resolved, 0 introduced, 1 remaining.
>
> - `path-to-regexp` 0.1.10 → 0.1.12, 🟡 review: still affected by GHSA-37ch-88jc-xwx2 (deterministic rule). Security change: 1 resolved, 0 introduced, 1 remaining. Lowest later version with no OSV match: `0.1.13` (7 of 7 later stable versions looked up, compatibility not checked).
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Verdict | Reason | Evidence |
|---|---|---|---|---|---|
| `path-to-regexp` | 0.1.10 → 0.1.12 | transitive, patch | 🟡 review | 1 remaining vulnerabilities | all collected |
| `express` | 4.21.1 → 4.21.2 | direct, patch | ✅ safe | - | all collected |

<details><summary><b>path-to-regexp</b> 0.1.10 → 0.1.12: 🟡 review, 1 remaining vulnerabilities</summary>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 2 files changed (0 added, 0 removed), no type declarations, so the API was not compared, diff excerpts 1,022 chars (1 file, 1 given to the LLM) |
| 🛡️ Known issues | 🟡 1 remaining vulnerabilities | 2 OSV ids (2 with details), 1 resolved, 7 of 7 later versions looked up, lowest without a match `0.1.13`, 0 upstream issue candidates (unconfirmed), 2 release notes in range, not deprecated |
| 🎯 Our code | transitive, so usage is not scanned | shortest dependency path: root (.) → `express@4.21.2` → `path-to-regexp@0.1.12` |

### What to check

- 1 vulnerabilities (HIGH 1) remain in this version; this change does not resolve them.
- Of the 7 later stable versions looked up, the lowest with no OSV match is `0.1.13`. Compatibility was not checked; retarget to it and analyze again.

### Dependency paths (from the lockfile)

```mermaid
flowchart LR
  n1["root (.)"]:::importer
  n2["express@4.21.2"]
  n3["path-to-regexp 0.1.10 → 0.1.12"]:::target
  n1 --> n2
  n2 --> n3
  classDef importer fill:#f6f8fa,stroke:#57606a,color:#24292f
  classDef target fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef removed fill:#ffebe9,stroke:#cf222e,color:#82071e
  classDef changed fill:#fff8c5,stroke:#9a6700,color:#4d2d00
  classDef via fill:#ddf4ff,stroke:#0969da,color:#0a3069
```

- root (.) → `express@4.21.2` → `path-to-regexp@0.1.12`

### Verdict floor

- still affected by GHSA-37ch-88jc-xwx2

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage off, vulnerabilities collected, registry collected, releases collected, issues collected

- **Depended on by**: `express@4.21.2`
- **Vulnerability severity**

  | Group | CRITICAL | HIGH | MODERATE | LOW | Unknown |
  |---|---|---|---|---|---|
  | remaining | 0 | 1 | 0 | 0 | 0 |
  | resolved | 0 | 1 | 0 | 0 | 0 |

- **Vulnerabilities still present**
  - [GHSA-37ch-88jc-xwx2](https://osv.dev/vulnerability/GHSA-37ch-88jc-xwx2) (HIGH): path-to-regexp vulnerable to Regular Expression Denial of Service via multiple route parameters
- **Vulnerabilities this change moves out of**
  - [GHSA-rhx6-c78j-4q9w](https://osv.dev/vulnerability/GHSA-rhx6-c78j-4q9w) (HIGH): path-to-regexp contains a ReDoS
- Target version published 721 days ago
- **Later versions**: `0.1.13`, `0.2.0`, `0.2.1`, `0.2.2`, `0.2.3`, `0.2.4`, `0.2.5`
- **OSV matches per later version**: `0.1.13` 0, `0.2.0` 1, `0.2.1` 1, `0.2.2` 1, `0.2.3` 1, `0.2.4` 1, `0.2.5` 1
- **Release notes in range**: [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11), [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12)
- diff excerpts 1,022 chars collected, 0 files omitted, 1 file given to the LLM (prompt budget)

### LLM interpretation

**In one line**: Patch bump of transitive path-to-regexp (via express@4.21.2) fixes one HIGH ReDoS but leaves another HIGH ReDoS unresolved and intentionally rejects some previously valid route paths; usage scanning was disabled, so our routes were not checked.

#### Changes

- 0.1.11 adds a TypeError when the path is not a string, an array of strings, or a RegExp (v0.1.11).
- 0.1.12 changes how index.js accumulates the backtrack string and tracks position, to improve backtracking protection; the release notes say this will break some previously valid paths (v0.1.12).
- Resolves the HIGH ReDoS advisory CVE-2024-52798 (GHSA-rhx6-c78j-4q9w).
- No public API changes detected and no manifest changes recorded.

#### Known issues

- [GHSA-37ch-88jc-xwx2](https://osv.dev/vulnerability/GHSA-37ch-88jc-xwx2): HIGH ReDoS via multiple route parameters (GHSA-37ch-88jc-xwx2, aliases CVE-2024-45296 and CVE-2026-4867) still matches 0.1.12, so this upgrade does not fully remove ReDoS exposure in express routing.
- [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12): The stricter backtracking protection is documented as breaking some previously valid paths, so express route patterns that compiled under 0.1.10 may now behave differently or fail to match.
- [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11): Passing a non-string, non-array, non-RegExp path now throws a TypeError instead of being coerced, which can surface as a startup crash if any route is registered with an unexpected value.

#### Recommendation

Take the upgrade, since it closes GHSA-rhx6-c78j-4q9w and is no worse than 0.1.10 on GHSA-37ch-88jc-xwx2, but have someone run the app's route and integration tests first. Specifically, check route patterns that use several parameters, optional segments, or custom capture groups against v0.1.12, and confirm no route is registered with a non-string value (v0.1.11). Because usage analysis was disabled, these checks are not covered by the evidence. Separately, evaluate retargeting to 0.1.13, the lowest later version with zero OSV matches; t…

</details>

<details><summary><b>express</b> 4.21.1 → 4.21.2: ✅ safe</summary>

| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 2 files changed (0 added, 0 removed), no type declarations, so the API was not compared, 1 package.json change, diff excerpts 312 chars (1 file, 1 given to the LLM) |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), 1 release note in range, not deprecated |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### What to check

The deterministic rules found nothing to check.

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

- **package.json changes**
  - `dependencies.path-to-regexp`: `"0.1.10"` → `"0.1.12"`
- **2 references**
  - `src/routes.ts:1` `express`
  - `src/server.ts:1` `express`
- Target version published 721 days ago
- **Later versions**: `4.22.0`, `4.22.1`, `4.22.2`, `4.22.3`
- **Release notes in range**: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)
- **Related issue candidates**
  - [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490) (closed)
  - [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977) (closed)
  - [#6816 Different route param parsing behavior between POST and GET requests](https://github.com/expressjs/express/issues/6816) (closed)
  - [#6222  CVE-2024-10491](https://github.com/expressjs/express/issues/6222) (closed)
  - [#6432 Express 5.1: req.body is \`undefined\` when using express.json() for requests that do not have a request body](https://github.com/expressjs/express/issues/6432) (closed)
  - [#6428 TypeError: Missing parameter name at 2: https:​//git.new/pathToRegexpError](https://github.com/expressjs/express/issues/6428) (closed)
  - [#18 Quick response callbacks](https://github.com/expressjs/express/issues/18) (closed)
  - [#6381 Cannot get route-params from nested router](https://github.com/expressjs/express/issues/6381) (closed)
  - [#6517 Form data is returned in as strings, not in correct TS types](https://github.com/expressjs/express/issues/6517) (closed)
  - [#6275 Express.js 4.21.2 application runs twice on localhost](https://github.com/expressjs/express/issues/6275) (closed)
- diff excerpts 312 chars collected, 0 files omitted, 1 file given to the LLM (prompt budget)

### LLM interpretation

**In one line**: This patch release only bumps path-to-regexp from 0.1.10 to 0.1.12 and adds a funding field, with no public API changes, and the simple routes in our code are not affected.

#### Changes

- path-to-regexp dependency bumped from 0.1.10 to 0.1.12 (4.21.2, History.md excerpt): fixes backtracking protection and now throws an error on invalid path values.
- Funding field added to package.json (4.21.2).
- No exported API changes detected for the express specifier.
- No OSV vulnerabilities resolved, remaining or introduced by this change according to the evidence.

#### Known issues

- [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977): Reports that the qs version used by express@4.21.2 is affected by CVE-2025-15284 (arrayLimit bypass that can cause DoS through memory exhaustion). This upgrade does not change qs, so the exposure would be the same on 4.21.1 and 4.21.2. The evidence's OSV data lists no remaining vulnerability, so treat this as unconfirmed. v4.22.2 shows that 4.22.2 moves to qs@\~6.15.1.
- [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490): Prototype corruption when an express() sub-app is mounted with router.use(). Our snippets do not show a sub-app mounted on a router, and the issue is closed as a duplicate, so it is unlikely to apply.

#### Impact on our code

- `src/routes.ts:1`: Defines a static '/health' route on a Router. This is a valid path, so the new path-to-regexp validation that throws on invalid paths should not trigger here.
- `src/server.ts:1`: Defines '/:id' on a Router. This is a standard named parameter, which stays valid under path-to-regexp 0.1.12, and the backtracking fix does not change matching for a single parameter.

#### Recommendation

Merge the upgrade to 4.21.2. As a separate follow-up, consider retargeting to a later 4.22.x release such as 4.22.2 (v4.22.2), which updates qs to address the concern in #6977. Skip 4.22.0 because it included an erroneous breaking change to the extended query parser that was reverted in 4.22.1 (v4.22.1). Later versions are retarget candidates only and have not been verified as compatible here.

</details>

<details><summary>How to read this report</summary>

- **Verdict**: ✅ safe means no risk signal was found in the collected evidence; it is not a guarantee. 🟡 review means there are items a person should check, 🔴 risky means there is evidence the upgrade will cause problems as is, and ⚪ unknown means there was nothing to base a verdict on.
- **Rules**: deterministic rules (a used export removed or redeclared, the type entry of a used path gone, new or remaining vulnerabilities, deprecation) set a floor. The final verdict is never below that floor. Without a floor the LLM verdict is used, and with neither the verdict is unknown. If the tarball, file diff, API, usage or vulnerability lookup fails, the verdict cannot be safe.
- **Evidence collection**: collected means the lookup succeeded, not that nothing is wrong. Partial means some results are missing.
- **References**: the number of `import`, `export from`, `require()` and `import()` statements that point at this package in git-tracked JS and TS files. They do not mean the code runs or that a vulnerability is reachable.
- **Vulnerabilities**: counted by OSV id. Resolved ones affect only the old version, remaining ones affect both, and introduced ones affect only the target version.
- **Issue candidates**: upstream issues that mention the target version. They are not confirmed defects of that version, and closed does not mean fixed.
- **LLM interpretation**: the LLM reading of the collected evidence, which includes guesses. Links and code locations are built by bumplens from evidence ids.

</details>

<sub>bumplens, model: claude, package-lock.json, 97ea855..34a6630, analyzed 2026-11-26 23:31 UTC</sub>
