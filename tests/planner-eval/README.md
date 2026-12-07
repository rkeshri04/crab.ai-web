# Planner scan evaluation

Runs the scan prompt and helpers on real lecture transcripts and compares the
result with what you wrote down. It passes when at least 8 of 10 found items are
right, at least 8 of 10 real ones are found and no date is wrong, over at least
10 transcripts in English and Japanese.

## 1. Add transcripts

Put them in `tests/planner-eval/cases/` (ignored by git). Each lecture is two
files with the same name:

- `bio-01.txt`: the transcript, as plain text.
- `bio-01.json`: what should be found. Write it **before** the first run.

```json
{
  "language": "en",
  "lectureDate": "2026-10-05",
  "expected": [
    { "type": "exam", "date": "2026-10-16", "match": "midterm" },
    { "type": "prep", "date": null, "match": ["chapter 6", "chapter six"] }
  ]
}
```

- `language`: `en` or `ja`.
- `lectureDate`: the day of the lecture. Relative dates are counted from it.
- `type`: `exam`, `quiz`, `assignment` or `prep`.
- `date`: `YYYY-MM-DD`, or `null` when the lecture gives no clear date.
- `match`: words that identify the item, as they appear in the transcript. Any
  one of a list is enough.
- `upcoming` (optional): items the student already has, as
  `{ "type", "title", "course", "date" }`.

A lecture with nothing to find has `"expected": []`. Include a few: they show
whether the scan invents things.

## 2. Run

Create a Cloudflare API token with the **Workers AI** permission, then:

```bash
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pnpm eval:planner
```

Don't put the token in a file in this project. The run sends the transcripts to
Workers AI and uses your account's allocation.

To test the worker the app uses instead, with the prompt it was deployed with
(it reads `CRAB_AI_WORKER_URL` and `CRAB_AI_WORKER_SECRET` from `.env`, and needs
no token):

```bash
PLANNER_EVAL_TARGET=worker pnpm eval:planner
```

`PLANNER_EVAL_ONLY=real-ja` runs only the transcripts whose name starts so.

## 3. Read the result

`cases/report.md` (`report-worker.md` for the worker) lists what was found, missed and wrongly dated. Check the
quotes of "Not expected" items: if one is real, add it to the `.json`. Hints are
listed for you to judge but not scored. `answers.json` beside it holds what the
model said before the app's checks.
