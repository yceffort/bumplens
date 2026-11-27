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
> - `path-to-regexp` 0.1.10 → 0.1.12, 🟡 review: still affected by GHSA-37ch-88jc-xwx2 (deterministic rule). Security change: 1 resolved, 0 introduced, 1 remaining. Lowest later version with no OSV match: `0.1.13` (7 of 7 later stable versions looked up, compatibility not checked). Main changes: path-to-regexp 0.1.12 tightens backtracking protection, which the release notes say will break some previously valid ro….
>
> How verdicts are made is explained in "How to read this report" at the end.

| Package | Version | Type | Main changes | Verdict | Reason | Evidence |
|---|---|---|---|---|---|---|
| `path-to-regexp` | 0.1.10 → 0.1.12 | transitive, patch | path-to-regexp 0.1.12 tightens backtracking protection, which the release notes say will break some previously valid ro… | 🟡 review | 1 remaining vulnerabilities | all collected |
| `express` | 4.21.1 → 4.21.2 | direct, patch | Express 4.21.2 only moves its route matcher path-to-regexp from 0.1.10 to 0.1.12, which according to the notes makes in… | ✅ safe | - | all collected |

<details><summary><b>path-to-regexp</b> 0.1.10 → 0.1.12: 🟡 review, 1 remaining vulnerabilities</summary>

### What changed (0.1.10 → 0.1.12)

**In one line**: path-to-regexp 0.1.12 tightens backtracking protection, which the release notes say will break some previously valid route paths, and now throws a TypeError when the path is not a string, array or RegExp.

#### ⚠️ May break existing code

- Before: inside the path.replace callback, \`pos\` was set to the end of every match up front, and for matches without a preceding slash or format dot, \`backtrack\` was reset to only the literal text between the previous match and the current one (\`path.slice(pos, offset)\`). Now: escaped characters and '.' advance \`pos\` by 2 and 1 and append to \`backtrack\`, other matches without a slash or format dot append the literal text to \`backtrack\` (\`+=\`) instead of replacing it, and \`pos\` is updated only af… _(behavior change)_ Evidence: `index.js:65-97`, [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12), [GHSA-rhx6-c78j-4q9w](https://osv.dev/vulnerability/GHSA-rhx6-c78j-4q9w)
- Before: a path that was not handled by the earlier branches fell through to \`path.replace(...)\`. Inputs without a \`replace\` method already failed there with a generic error. Now: a non-string path throws \`TypeError('path must be a string, array of strings, or regular expression')\` before replacement. This applies only to bad inputs such as numbers, undefined or plain objects. The only case that changes from working to throwing, inferred from the shown lines, is a non-primitive value that has it… _(behavior change)_ Evidence: `index.js:65-97`, [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11)

<details><summary>Change evidence (changelog, release notes, changed files, package.json)</summary>

- The package ships no changelog.
- **Release notes in range**: [v0.1.11](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.11), [v0.1.12](https://github.com/pillarjs/path-to-regexp/releases/tag/v0.1.12)
- **Changed code files**
  - `index.js` (modified, 12 lines)

</details>
| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 2 files changed (0 added, 0 removed), code 1, no type declarations, so the API was not compared, diff excerpts 1,022 chars collected (1 file), 1 diff excerpt given to the LLM, 2 changes in the LLM summary |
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

#### Recommendation

Take the upgrade because it resolves GHSA-rhx6-c78j-4q9w, but note that usage scanning was disabled, so our route definitions were not checked. path-to-regexp comes in transitively through express@4.21.2, so any Express route string goes through this code. Review route patterns where a \`:param\` follows literal characters in the same segment without a slash or format dot (for example \`/:from-:to\`), since that is the branch whose behavior changed in index.js, and run the routing tests against them. GHSA-37ch-88jc-xwx2 (GHSA-37ch-88jc-x…

</details>

<details><summary><b>express</b> 4.21.1 → 4.21.2: ✅ safe</summary>

### What changed (4.21.1 → 4.21.2)

**In one line**: Express 4.21.2 only moves its route matcher path-to-regexp from 0.1.10 to 0.1.12, which according to the notes makes invalid route path values throw and fixes backtracking protection, and it adds a funding field to the package metadata.

#### ⚠️ May break existing code

- Before, Express used path-to-regexp 0.1.10. Now it uses 0.1.12, and the notes for 0.1.11 state that it throws an error on invalid path values. This applies when a route path is compiled. Code that passes such a value to app or Router methods could now fail where it did not before. The notes do not say which values count as invalid, and no diff excerpt is available to confirm the exact rule. _(behavior change)_ Evidence: History.md 4.21.2, `package.json dependencies.path-to-regexp`, [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

#### bug fix

- Before, path-to-regexp 0.1.10 was used. The notes for 0.1.12 state it fixes backtracking protection. This applies to paths with route parameters. The notes do not say which patterns are affected or whether the generated matching regex changes for common patterns. No diff excerpt is available, so this cannot be checked from the evidence. Evidence: History.md 4.21.2, `package.json dependencies.path-to-regexp`, [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

#### internal change

- The release notes state a funding field was added to package.json. This is package metadata only and does not affect runtime behavior. _(per the release notes)_ Evidence: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)

<details><summary>Change evidence (changelog, release notes, changed files, package.json)</summary>

- **`History.md` entries for 4.21.2**
  - 4.21.2: deps: path-to-regexp@0.1.12; Fix backtracking protection
  - 4.21.2: deps: path-to-regexp@0.1.11; Throws an error on invalid path values
- **Release notes in range**: [4.21.2](https://github.com/expressjs/express/releases/tag/4.21.2)
- **package.json changes**
  - `dependencies.path-to-regexp`: `"0.1.10"` → `"0.1.12"`

</details>
| Area | Verdict signals | What was collected |
|---|---|---|
| 📦 What changed | not used for the verdict directly (see the LLM interpretation) | 2 files changed (0 added, 0 removed), no type declarations, so the API was not compared, 1 package.json change, 3 changes in the LLM summary |
| 🛡️ Known issues | none | 0 OSV ids (0 with details), 0 resolved, 10 upstream issue candidates (unconfirmed), 1 release note in range, not deprecated |
| 🎯 Our code | none | 2 references (2 files), 0 use a changed declaration |

### What to check

The deterministic rules found nothing to check.

### Collected facts

**Evidence collection**: tarball collected, file diff collected, API collected, usage collected, vulnerabilities collected, registry collected, releases collected, issues collected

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
- diff excerpts 0 chars collected, 0 files omitted, 0 files given to the LLM (prompt budget)

### LLM interpretation

#### Known issues

- [#6977 Update transitive dependency qs to &gt;= 6.14.1 to address CVE-2025-15284](https://github.com/expressjs/express/issues/6977): Closed issue saying express@4.21.2 depends on qs below 6.14.1, which it links to CVE-2025-15284 (arrayLimit bypass via bracket notation). The evidence lists no remaining vulnerabilities, so this is unconfirmed. Release note v4.22.2 says 4.22.2 moves to qs@\~6.15.1.
- [#7490 Bug: Minimal reproduction for router.use() sub-app prototype corruption (#7427)](https://github.com/expressjs/express/issues/7490): Closed duplicate report that mounting an express() sub-app via router.use() leaves req/res prototypes swapped after the sub-app calls next(). The excerpt does not say which versions are affected, and the shown usage sites do not mount a sub-app on a Router.
- [#6275 Express.js 4.21.2 application runs twice on localhost](https://github.com/expressjs/express/issues/6275): Closed report labeled bug that an app on 4.21.2 handles requests twice when opened in a browser on localhost. It has only 2 comments and no confirmed cause in the excerpt, so it is a weak candidate.

#### Impact on our code

- `src/routes.ts:1`: Registers the literal path '/health' with no parameters. It is a valid string path, so the invalid path error should not apply, and the backtracking change concerns parameter patterns, which this path has none of.
- `src/server.ts:1`: Registers '/:id', a single parameter in its own segment, on a Router. This is a valid path, so the invalid path error should not apply. The backtracking fix touches parameter matching, so a quick request test that req.params.id is still captured as before is cheap confirmation, since no diff is available.

#### Recommendation

Merge this patch bump. Both usage sites use valid literal route paths, so the one breaking change (invalid paths now throw) should not affect them, and a quick test of the '/:id' route covers the backtracking change. If you want the qs update discussed in #6977, consider targeting 4.22.2 instead, skipping 4.22.0 because v4.22.1 says it shipped an erroneous breaking change to the extended query parser that 4.22.1 reverted. Also check v4.22.2's change to req.query array parsing (indexed notation now allows up…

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

<sub>bumplens, model: claude, package-lock.json, 97ea855..34a6630, analyzed 2026-11-27 02:01 UTC</sub>
