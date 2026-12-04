---
paths:
  - "**/*.test.ts"
  - "**/*.spec.ts"
  - "tests/**"
---

# Testing rules

- Name tests after the behavior they protect: `it('a new shot never copies the score')`.
- Prefer real objects over mocks; for the database use a temporary SQLite file.
- When fixing a bug, first write a test that fails because of it.
- Never weaken, skip or delete a test to make CI pass. If a test seems wrong, explain why and ask.
- End-to-end tests run at the reference viewport (412 × 915) and use only seeded data.
- Each seeded end-to-end file has its own installation (server and database) in `tests/e2e/installations.ts`, except the chain of files that build on the shots `shot-form.test.ts` saves: they share one database and run in order. A new file goes in one of the two lists. The chain's files leave the demo data as they found it (archive what they add, set values back).
- End-to-end tests run on the tests' clock (`tests/e2e/clock.ts`, a Wednesday 10:00 in Copenhagen): open pages with `openPage` or `fixClock`, and use `testNow()`, never `Date.now()`, for times written to the database.
