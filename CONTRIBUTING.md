# Contributing

Use Node.js 22 so your local setup matches CI. Clone the repo and run:

```sh
npm ci
npm test
```

The offline test harness is `scripts/selftest.mjs`. The matcher and scanner are in `scripts/`, while `config.json` defines the watchlist. Do not commit personal watchlists, live credentials or state from a local run. Keep parsing tests offline and avoid live requests from CI.

Fork the repo if you do not have write access. Use a short branch off `main` and a commit subject that says what changed. Open a pull request against `main` and attach the test output. If a parser or matcher was wrong, add a small synthetic regression case. The maintainer checks the diff, the test results and whether behavior described in the README matches the workflow. Wait for CI to pass before merging. There is no published review turnaround.

Do not re-enable the schedule or claim a live provider works based on a passing self-test.

`main` is unprotected because the scheduled watch workflow writes its scan state back to the default branch; protection waits until that changes.
