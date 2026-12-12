# Lecture routing evaluation

Checks whether what a chat question across recordings sends to the model holds
the answer. A library of real lectures goes in, with questions whose answers you
located beforehand. Each question is run through a strategy (how lectures are
chosen), and the evaluation looks for the answer's words in the text that would
be sent.

It needs no database. The `today` strategy (the app as it is) needs no model either.
`cards` and `cards+passages` ask Workers AI (see below).

## 1. Add lectures

Put them in `tests/routing-eval/cases/library/` (the whole `cases/` folder is
ignored by git). Each lecture is two or three files with the same name:

- `bio-07.txt`: the transcript, as plain text. Copy it from the recording page.
- `bio-07.json`: what the app knows about it.
- `bio-07.summary.md` (optional): its stored summary, from Summarize. Without
  one, `today` can't fall back to a summary for that lecture, as the app
  can't either.

```json
{ "title": "Cellular respiration", "folder": ["Biology"], "date": "2026-10-05", "language": "en", "minutes": 75 }
```

- `folder`: folder names from the top; leave it out for Home.
- `date`: the day it was recorded. `today` sends the newest lectures first.
- `language`: `en` or `ja`.
- `minutes`: its length; 60 when left out.

The library must be at least twice the budget, or every strategy sends nearly
everything. With fewer lectures, lower the budget (see below).

## 2. Write questions

`tests/routing-eval/cases/questions.json`. Write them **before** the first run,
and ask what a student would ask, not what you know a strategy finds.

```json
[
  {
    "question": "Is the biology exam open-book?",
    "kind": "detail",
    "expected": [{ "lecture": "bio-07", "match": ["open book", "open-book"] }]
  },
  {
    "question": "How does glycolysis produce ATP?",
    "kind": "topic",
    "expected": [{ "lecture": "bio-03", "match": "glycolysis" }]
  },
  {
    "question": "Compare the two lectures on supply shocks",
    "kind": "topic",
    "expected": [{ "lecture": "econ-04" }, { "lecture": "econ-09" }]
  }
]
```

- `kind`: `topic` asks what a lecture is about; `detail` asks about something
  said in passing (an exam format, a changed deadline, a remark), which a
  description of the lecture would leave out. Include at least 8 detail questions.
- `expected`: every lecture the answer needs.
- `match`: words from that lecture's transcript, as written there, that hold the
  answer. Any one is enough. Required for detail questions. A topic question
  without words counts as answered when the transcript is sent, even shortened.
  Words that aren't in the transcript stop the run, so check them first.

### A held-out set

Settings (passage size, weights, budgets) are tuned on `questions.json`. Judge
the final choice on `questions-heldout.json`, which has the same format and
library but questions nobody tuned against: write it first, then run it **once
per candidate you mean to keep**, never to try settings. If you look at its
misses and change something because of them, move those questions into
`questions.json` and write new held-out ones.

```bash
ROUTING_EVAL_QUESTIONS=questions-heldout.json ROUTING_EVAL_STRATEGY=cards+passages pnpm eval:routing
```

Its report is `cases/report-<strategy>-heldout.md`, so it never overwrites a
tuning report.

A pass needs at least 20 questions. English lectures are enough; Japanese ones
would show how the cards and ranking cope with it, but aren't required.

## 3. Run

```bash
pnpm eval:routing
```

- `ROUTING_EVAL_STRATEGY=today` (default) chooses the strategy. `cards` writes
  an index card for each lecture, embeds it, and sends the lectures whose cards
  are nearest the question first, whole. It calls Workers AI directly with the
  worker's prompt and models, so set `CLOUDFLARE_ACCOUNT_ID` and
  `CLOUDFLARE_API_TOKEN`. `cards+passages` adds the transcript's passages:
  each lecture is cut into overlapping pieces, every piece is embedded, and the
  piece nearest the question votes for its lecture, which the card ranking and
  the passage ranking then fuse by rank. It sends the lecture whole.
- `ROUTING_EVAL_PASSAGE_SIZE` (weighted characters, 1000) and
  `ROUTING_EVAL_PASSAGE_OVERLAP` (200) try other cuts of `cards+passages`;
  `ROUTING_EVAL_PASSAGE_WEIGHT` (16) and `ROUTING_EVAL_RANK_CONSTANT` (60) try
  other fusions of the card ranking and the passage ranking. These are all
  read at run time, so a rerun that only changes them needs no new embeddings
  when the cut is the same. Compare
  the reports for the same questions, and keep the smallest cost that passes: the
  report lists the characters embedded per lecture. The app's defaults are
  `PASSAGE_SIZE`, `PASSAGE_OVERLAP` and `PASSAGE_WEIGHT` in
  `src/lib/chat-routing.ts`; change them there once a setting is chosen. A text sent to the worker may hold at most 4,000
  characters.
- Answers from Workers AI are kept in `cases/.cache/`, so a rerun is free; a
  changed prompt, model or transcript asks again. Delete the folder to start over.
- `ROUTING_EVAL_TARGET=worker` asks the deployed worker the app is set to, instead
  of Workers AI directly: its card prompt and model, its embedding model and the
  batches the app sends. It reads `CRAB_AI_WORKER_URL` and `CRAB_AI_WORKER_SECRET`
  from `.env`, as the app does, and needs no Cloudflare token. Nothing is kept
  in `cases/.cache/`, so every run asks again (a card for each lecture and its
  passages' embeddings) and waits when the worker's limit of 20 requests a minute
  is reached, which takes a few minutes for a library of twenty lectures. A failure
  other than that stops the run. The report is `report-<strategy>-worker.md`.
  `today` needs no model, so it ignores the target.

  ```bash
  ROUTING_EVAL_TARGET=worker ROUTING_EVAL_STRATEGY=cards+passages \
    ROUTING_EVAL_QUESTIONS=questions-heldout.json pnpm eval:routing
  ```
- `ROUTING_EVAL_BUDGET=100000` lowers the budget from the app's 400,000 weighted
  characters, so a smaller library acts like a larger one.
- `ROUTING_EVAL_QUESTIONS=questions-heldout.json` reads another questions file
  of the cases' folder (a plain file name).
- `ROUTING_EVAL_CASES=/some/folder` reads the cases from elsewhere.

## 4. Read the result

`cases/report-<strategy>.md` lists missed questions first, with how each needed
lecture was sent: `whole`, `shortened` (its start and end only), `summary` or
`left out`. Passing needs 95% of topic and 90% of detail questions answered.
`today` is expected to fail on details; its report is the baseline the other
strategies must beat. `cards` and `cards+passages` add the characters they embedded
per lecture (its card, and with passages their text and count) and per question,
which is what the model's price is judged by.
