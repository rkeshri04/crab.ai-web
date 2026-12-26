# Catch me up evaluation

How long "Catch me up" takes and what it says, with the real model. It cuts the last
minutes out of the [routing evaluation](../routing-eval/README.md)'s lectures
(`tests/routing-eval/cases/library/`) and sends them to the deployed worker the app is
set to (`CRAB_AI_WORKER_URL` and `CRAB_AI_WORKER_SECRET` in `.env`), as the route does.
It uses your account's Workers AI allocation.

```bash
pnpm eval:catch-up                      # 4 calls: thinking off against on
CATCH_UP_EVAL=full pnpm eval:catch-up   # 26 calls
```

A run prints the time to the first words and to the end, and what of the format is off
(the Now line, 2 to 4 bullets, 100 words, no heading). Read
`cases/report-quick.md` or `report-full.md` (ignored by git) for the rest: whether "Now"
matches the end of the text, whether anything is invented, and whether a lost student
could follow.
