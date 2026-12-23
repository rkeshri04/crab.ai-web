# Cited times evaluation

The app can check that a time in an answer exists, not that it is the right one.
This asks the real model questions whose place in a lecture is known, each once
with the timed transcript and once without. It passes when, over at least 20
questions:

- at least 90% of the times cited are within one paragraph of the right place,
- at least 80% of the answers cite a time,
- at most one answer fewer is right with times than without.

## 1. Lectures and questions

Lectures are those of the [routing evaluation](../routing-eval/README.md)
(`tests/routing-eval/cases/library/`); `TIMES_EVAL_LIBRARY=/some/folder` reads them from
elsewhere. Their files have no times, so each gets the paragraphs a recording of it
would have, as if it had been spoken evenly over its `minutes`.

Questions are in `tests/times-eval/cases/questions.json` (ignored by git). Write
them **before** the first run:

```json
[
  {
    "lecture": "bio-22",
    "question": "How did Salk kill poliovirus for his vaccine?",
    "match": "formaldehyde",
    "answer": "formaldehyde"
  }
]
```

- `match`: words of the transcript, as written there, where the answer is said. Any
  one of a list is enough, and so is any place that holds it.
- `answer`: words a right answer holds. Any one of a list is enough.

Ask about something said in one part of the lecture, since every answer is
expected to have a time.

### Across lectures

`tests/times-eval/cases/questions-across.json` has the questions of the chat across
recordings. Each is asked with the lectures that hold its answer and the three next to
them by name, which are often of the same course. A time is right only in a lecture
that holds the answer, so list every one of them that could be sent:

```json
[
  {
    "question": "Why did the Olive Branch Petition fail?",
    "places": [
      { "lecture": "rev-10", "match": "Olive Branch Petition" },
      { "lecture": "rev-11", "match": "Olive Branch Petition" }
    ],
    "answer": ["king", "George"]
  }
]
```

## 2. Run

It sends the lectures to Workers AI and uses your account's allocation: two calls
for each question. `TIMES_EVAL_CHAT=across` asks the questions across lectures, which
send about four times as much text; without it, those of a recording's chat are asked.

With the worker's code in this project, before it is deployed. It needs a
Cloudflare API token with the **Workers AI** permission; don't put it in a file in
this project:

```bash
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... pnpm eval:times
```

With the deployed worker the app is set to (`CRAB_AI_WORKER_URL` and
`CRAB_AI_WORKER_SECRET` in `.env`). It allows 20 requests a minute, so the run waits
when it is told to:

```bash
TIMES_EVAL_TARGET=worker pnpm eval:times
TIMES_EVAL_TARGET=worker TIMES_EVAL_CHAT=across pnpm eval:times
```

## 3. Read the result

Each question shows PASS or FAIL, and why, as soon as it is answered. The verdict comes
at the end and is judged over all of them, so a run can pass with some that failed.

`cases/report.md` (`report-across.md` across lectures, and `-worker` after either for
the deployed worker) has both answers to
every question, those to look at first. A time counted as wrong can be right when
the answer is also said, or adds something from, elsewhere in the lecture. Read the
transcript there: if it does say so, add its words to `match`.
