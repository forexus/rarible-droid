# Prompt: verify the security fixes

**How to use (for the person running it):**
1. Open the project in your AI coding tool (Grok Build, or Claude Code on this repo).
2. Copy everything inside the box below and paste it as one message.
3. When it finishes, send the reviewer **the final report table** and **the PR link** (or the commit). Don't summarise it yourself.

You don't need to understand the tests. The point is that each fix comes with a test that proves it, so someone else can check it.

---

```text
You are verifying security fixes in this repository. Read docs/security/FINDINGS.md first. It lists findings C1–C6, H1–H4, M1–M5, L1–L5 and P1, and each one has a "Verified fixed when" line. That line is the acceptance test.

RULES (follow all of them):
1. Never send requests to the live site, the Heroku bot, Supabase, Discord, or any wallet or Rarible API. Every check must run offline, with fake or mocked databases and clocks.
2. Never deploy, publish, push to Heroku, or run SQL against a real database.
3. For every finding, write an automated test that does exactly what its "Verified fixed when" line says.
   - Bot (Python) tests go in deploy/bot/test_security_review.py. Use the existing test_*.py files in deploy/bot as examples for faking Supabase, award() and time.
   - Website tests go in scripts/security-review.test.mjs (node --test) or as a .test.ts next to the file, run the same way package.json "test" runs them.
4. Each test must FAIL on the old code and PASS on the fixed code. If git is available, prove this:
   - check out the commit before the fixes (d37b10e) in a separate folder (git worktree add ../old d37b10e);
   - run the new tests there and show they fail;
   - run them on the fixed code and show they pass.
   If git is not available, say so plainly.
5. Never weaken, skip, or delete a test to make it pass. Never mark a finding "fixed" without real test output. If a finding is not fixed yet, report it NOT FIXED. Do not fix it silently in this run unless asked.
6. For C2 (Tic Tac Toe), run a simulation of at least 100,000 hands for each strategy: always bet, always check, always fold, random. Print the average profit per hand for each. Every one must be negative for the player.
7. For M2 (SQL), check the files by reading them: list every "create policy ... to anon" line that remains, and say which tables it exposes.
8. For L5 and P1, which are settings and process, list what you can see in the repo (for example whether public/deploy.json still exists, and whether a CI workflow exists under .github/workflows). Mark anything you cannot see from the repo as NEEDS HUMAN CHECK.
9. Also run the existing checks and report the results: npm run typecheck, npm run build, npm test, and the bot tests (cd deploy/bot && python -m pytest -q, or python -m unittest if pytest is not installed). A failure in any of them must be reported, not hidden.

FINAL REPORT. End with exactly this table and nothing after it except the raw test output:

| ID | Status (FIXED / NOT FIXED / PARTIAL / NEEDS HUMAN CHECK) | Test name | Fails on old code? (yes/no/not checked) | Passes now? | Notes |

Then paste the raw output of the test commands: the last 40 lines of each.
```

---

## Notes for the reviewer
- Don't trust the table alone. Open the PR, read `deploy/bot/test_security_review.py`, and make sure each test actually attempts the exploit described in FINDINGS.md. A common failure is a test that passes because it never triggers the bad path.
- Re-run the tests yourself: `cd deploy/bot && python -m pytest -q test_security_review.py` and `npm test`.
- C2 is checked by statistics: re-run it with a different random seed and confirm every strategy is still negative.
- C6 (state in memory) and H2 (event loop) are design changes. Check the code, not just the tests.
