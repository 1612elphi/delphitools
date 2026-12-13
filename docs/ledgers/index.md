# Property and invariant ledgers

Records from the `delusion/100x` branch. Paths under `wheelybin/` are untracked scratch.

## Fixes as properties

`fix-props0.md` to `fix-props8.md` cover the 250 commits whose message mentions a fix. `changelog-fixes.md` covers the `fixes` entries of `app/lib/changelog.ts` and the two release squash commits.

| Verdict       | Rows |
| ------------- | ---: |
| property      |  102 |
| existing-test |   36 |
| not-logic     |  147 |
| code-gone     |   27 |
| covered       |   28 |

## Invariants

`inv-*.md`, one per area. Evidence labels:

- `exhaustive(domain, count)`: the real code ran on every element of a finite domain. Only this label is a proof, and only for the stated domain.
- `property(runs)`: fast-check passed with a fixed seed; tested, not proved.
- `counterexample`: a shrunk failing input, either fixed or kept as `test.todo`.

## Running

- `bun run test`: the QUnit suite, including `tests/unit/properties/`.
- `node scripts/verify/qunit.mjs "<filter>" [seconds]`: the same suite on the running dev server.
- `bun scripts/verify/proofs/<area>.mjs`: exhaustive proofs; prints `ALL PASS` or `FAILURES`.
