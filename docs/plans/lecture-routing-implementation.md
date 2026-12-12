# Plan: Choosing the lectures a chat question sends

Status: **in progress**. [Phase 1](#phase-1-evaluation-and-baseline) is
implemented; its baseline hasn't been run on a real library yet.
[Phase 2](#phase-2-index-cards-and-ranking-offline) is implemented and was run
once on a two-lecture library ([results](#phase-2-results)), which is a smoke
test and not a verdict on the bar. Phases 3–6 are open. Answer the [open questions](#open-questions) before the phase each one
names.

Goal: when a user's lectures don't fit the chat's budget, the chat across
recordings sends the lectures the question is about, **whole**, instead of the
newest ones. Today, past the budget, the oldest recordings give way to their
summary or a catalog line, whatever the question asks.

Libraries reach this soon. The budget is 400,000 weighted characters, about six
to eight one-hour lectures in English and fewer in Japanese.

See [global-chat-implementation.md](global-chat-implementation.md) for the chat
this builds on, and [architecture.md](../architecture.md) for the app.

## Decisions

| # | Question | Decision |
| --- | --- | --- |
| 1 | What the model reads | Whole transcripts of the chosen lectures. A single transcript too long for its share is still cut at its start and end, as today. A passage is **never** sent on its own. |
| 2 | When choosing applies | Only for a question without mentions whose scope doesn't fit the budget. When everything fits, nothing changes. Mentions still mean exactly those lectures. |
| 3 | How a lecture is found | Two ways, and either one brings it in: its **index card** (a short description written when it is saved) and its **passages** (pieces of its transcript). |
| 4 | Combining the two | Reciprocal rank fusion of the two rankings: it uses ranks only, so the two kinds of score never need to be compared. |
| 5 | Filling the budget | Lectures in rank order, whole, while they fit. The rest give way to a summary or a catalog line, as today. The chosen ones are still sent oldest first. A lecture that doesn't fit is never shortened to make room, and smaller ones after it still go in. Only the first choice is shortened, and only when it alone is longer than the budget; it may use the room kept for summaries. |
| 6 | Follow-ups | The ranking reads the question together with the previous question in the chat. The lectures the previous answer used come first, up to half the budget, so "what about the second one?" keeps its lectures and the cached prompt prefix. |
| 7 | When ranking can't run | When the question's embedding fails or nothing is indexed yet, the chat falls back to today's newest-first choice. Ranking never makes a question fail. |
| 8 | A lecture without an index | Ranked after the indexed ones, newest first. |
| 9 | Ranking method | Embeddings: a multilingual Workers AI embedding model (bge-m3, to confirm in Phase 2) and pgvector in Supabase, searched exactly within the user's own rows. No new npm dependency. |
| 10 | What is stored for a passage | Its vector and position, not its text: the transcript is already stored once. |
| 11 | Index card text | At most 800 characters, in the lecture's language, written from the filtered transcript. It is never sent to the answering model, only embedded. |
| 12 | The bar | The evaluation [passes](#evaluation). Phases 2–3 must reach it before anything is stored. |

## Open questions

| Question | Needed before |
| --- | --- |
| Does writing an index card count against a usage limit (as summaries do), or is it free because it happens once per saved recording? | Phase 5 |
| Recordings saved before indexing: index a few after each chat question, or when the recording is next opened? | Phase 5 |
| If cards alone reach the bar in Phase 2, skip passages (Phase 3) and their storage? | After Phase 2's numbers. The smoke test says no: cards missed details a card can't hold ([results](#phase-2-results)). A larger library should confirm it. |

## Where we start

| Layer | Today |
| --- | --- |
| Context | `planChatContext()` (`src/lib/chat-context.ts`) plans from sizes. It sends the newest recordings while each gets at least 2,000; older ones send their summary (a quarter of the budget) or only their catalog line. |
| Summaries | Long study notes, generated in the background after saving (`pregenerateSummary`), counted against `summaries`. Some recordings have none: over the limit, after saving again, or before the job ran. |
| Seam | `src/server/chat-context.ts` is the only place that chooses what is sent. The route, tables and screens don't need to change. |
| Precedent | `myrag` (a local CLI tool): one-sentence file summaries route a question to files, then chunks of those files answer it. Here the first step is kept and the answering step reads whole lectures. |

## Design

### The two ways in

The index card describes what the lecture is about, plus what was said in
passing:

```
Topic: Cellular respiration: glycolysis, the Krebs cycle, the electron transport chain
Terms: ATP, NADH, pyruvate, mitochondria, chemiosmosis
Also said: lab report due Friday; the midterm moves to October 19; open-book exam
```

A card has to stay short, so some side remarks won't make it in. Passages cover
those: the transcript is cut into overlapping pieces of about 2,000 weighted
characters, each piece is embedded, and a piece that matches the question votes
for its lecture. The vote brings in the **whole** lecture.

A question is ranked against both lists. Each lecture's best card rank and best
passage rank are fused (`1 / (60 + rank)`, summed), which is a pure helper
(`src/lib/chat-routing.ts`).

### A question

1. The route claims the question and reads it and its mentions, as today.
2. Mentions, or a scope that fits the budget: unchanged.
3. Otherwise the route asks the worker to embed the question and the previous
   one, then `rank_chat_sources` returns each recording's best card and passage
   distance (`SECURITY INVOKER`, the user's rows only, none in Trash).
4. `planChatContext()` receives the fused order and fills the budget by it.
5. The stream's first line and `chat_messages.context` report the chosen
   lectures as today; the line under the answer says they were chosen for the
   question.

### Storage

| Object | Holds | Users may |
| --- | --- | --- |
| `recording_ai.index_card`, `index_card_embedding halfvec(1024)` | The card and its vector | read |
| `recording_passages` | `recording_id`, `user_id`, `seq`, `start`, `embedding halfvec(1024)` | read |
| `save_recording_index(recording_id, card, card_embedding, passages)` | Replaces a recording's index, if the caller owns it and it isn't in Trash | execute |
| `rank_chat_sources(query, ids)` | Best distances per recording | execute |

- Saving a recording again clears its index, as it clears the summary. Deleting
  it removes the index.
- `halfvec` keeps a vector at 2 KB. An English hour is about 25 passages, so
  about 50 KB per lecture and 50 MB per thousand lectures.
- At first, no approximate index: an exact search over one user's rows is
  accurate and should be fast enough. Measure it before adding HNSW.
- A user can store invented vectors for their own recordings. That only changes
  their own ranking.

### Worker

- `card`: a transcript in, the card out, without streaming. The prompt lives in
  `workers/ai/card-prompt.js`, so the evaluation imports the same prompt.
- `embed`: up to 100 texts in, their vectors out, with size limits per text and
  in all.
- Both go through the shared secret, the user id check and the rate limit.

### Evaluation

`tests/routing-eval/`, run with `pnpm eval:routing` (see its README). It needs
no database and, for `today`, no model.

- **Library:** transcripts of real lectures, each with its title, folder, date
  and language, and optionally its stored summary.
- **Questions:** each with its kind and where its answer is: the lecture, and
  words from that lecture that hold the answer. **Topic** questions ask what a
  lecture is about. **Detail** questions ask about something said in passing.
- **Score:** a question is answered when, for each of its lectures, what is sent
  holds one of its words (for a topic question without words, when its
  transcript is sent, even shortened).
- **Strategies:** `today` (the current code) now; `cards` and
  `cards+passages` in Phases 2 and 3. Each writes `cases/report-<strategy>.md`.
- **Budget:** `ROUTING_EVAL_BUDGET` lowers it, so a smaller library acts like a
  larger one.

Passes when at least 95% of topic questions and 90% of detail questions are
answered, over at least 20 questions (8 of them detail; English is enough, Japanese lectures are optional)
and a library at least twice the budget. The `today` baseline is expected to
fail on details; its numbers are what the later strategies must beat.

### Security and privacy

| Risk | Answer |
| --- | --- |
| Reading others' data | Ranking runs as the user under RLS. Foreign ids are ignored. |
| Prompt injection through a card | The card is model output written from a lecture. It is only embedded and never reaches the answering model's prompt. |
| Faked index | Only the user's own ranking changes. |
| Logs | Embedding requests carry transcript text. An AI Gateway logs them unless its logging is off. |
| Privacy | Transcripts already go to Workers AI for summaries; passages now also go there to be embedded at save time. The privacy page says so, and that cards and vectors are deleted with the recording. |

### Cost

Measure before deciding: Phase 2's evaluation reports characters embedded per
lecture and per question. Check the embedding model's price on the
[Workers AI pricing page](https://developers.cloudflare.com/workers-ai/platform/pricing/)
then. A card is one model call per saved recording, over the same text the
summary reads.

## Phase 1: evaluation and baseline

| Area | Change |
| --- | --- |
| `tests/routing-eval/` | Cases, scoring, report, the `today` strategy (the real `planChatContext()` and `assembleChatContext()`, with the database's listing and cutting rules copied in TypeScript), README. |
| `src/lib/chat-context.ts` | `planChatContext()` takes an optional budget, for the evaluation. |
| `package.json`, `.gitignore` | `eval:routing`; `cases/` stays out of git. |

**Tests:** case parsing and checks (unknown lecture, words not in the
transcript, a detail question without words), the copied cutting rules, the
`today` strategy over and under the budget, scoring and the verdict.

**Done when** the full verification passes. Then: write a library and
questions, run the baseline, and keep `report-today.md`.

## Phase 2: index cards and ranking, offline

| Area | Change |
| --- | --- |
| `workers/ai/card-prompt.js`, `workers/ai/index.js` | The `card` and `embed` shapes. Not deployed. |
| `src/lib/chat-routing.ts` | Passage cutting, rank fusion, follow-up order. |
| `src/lib/chat-context.ts` | `planChatContext()` fills by a given order; without one it behaves as today. |
| `tests/routing-eval/` | The `cards` strategy: cards and vectors from Workers AI directly (as the Planner evaluation does), cached in `cases/.cache/` so reruns are free. Characters embedded. |

**Tests:** fusion and order, filling by order equals today when everything fits,
follow-up order, worker validation of both shapes, the old shapes unchanged.

**Done when** the full verification passes and `report-cards.md` exists.

### Phase 2 results

Run on two real lectures of one course (12,000 and 25,000 characters, both
English, 13 questions, 9 of them detail) with `ROUTING_EVAL_BUDGET=37000`, so
that the two can't both fit. The verdict is FAIL for `today` and `cards` alike,
and would be INCOMPLETE on the cases alone: there are fewer than 20 questions and
the library is 1.0 times the budget, not 2. Treat it as a smoke test.

| | `today` | `cards` |
| --- | --- | --- |
| Topic questions answered | 75% | 75% |
| Detail questions answered | 78% | 78% |
| Characters embedded | none | about 640 per card, 57 per question |

- **The pipeline works.** The worker's card prompt and bge-m3 run end to end
  against Workers AI, and the cards are good: the 25,000-character lecture's
  card names the people, terms and figures said in it, and the other card names
  its capital and the advice to take notes by hand.
- **Routing changes which questions are answered.** `today` misses the three
  questions whose answers sit in the middle of the longer lecture, because it
  shortens that lecture. `cards` sends it whole when the question is about it and
  answers them.
- **Cards alone miss details.** `cards` missed two detail questions about the
  shorter lecture (a percentage and a population) because the facts aren't in its
  card, so the longer lecture ranked first and the shorter was left out. That is
  the case passages are for (Phase 3).
- **A question that needs both lectures can't be answered** when together they
  exceed the budget. That follows from sending lectures whole (decision 1).
- Filling found a flaw, since fixed: summaries' reserved room made the first
  choice shortened when it would have fit.

Numbers on a larger library are still needed before the bar can be judged. Cards
and embeddings are kept in `cases/.cache/`, so Phase 3 reuses them.

## Phase 3: passages, offline

The `cards+passages` strategy; passage size and overlap chosen by the
evaluation.

**Tests:** passage cutting for English and Japanese, a vote bringing in a whole
lecture.

**Done when** `report-cards+passages.md` passes the bar.

## Phase 4: database

One migration: the `vector` extension (in `extensions`), the columns and table,
RLS, grants, the two functions; `schema.sql`, `database.types.ts`,
`rls_isolation.test.sql` (raise `plan()`).

**Tests:** another user can't read, save or rank an index; Trash is left out of
ranking; saving again replaces; re-saving the recording clears its index;
deleting a user removes everything.

**Done when** `pnpm test:db`, `pnpm typecheck` and `pnpm test` pass.

## Phase 5: indexing

The card and the passage vectors are written in the background job after saving,
beside the summary; recordings saved earlier are indexed as the open question
decides; the usage limit as decided.

**Tests:** unit tests for the job's failure paths (a failure stores nothing and
never fails the save); e2e with the AI stub taught `card` and `embed`.

**Done when** those and the full verification pass.

## Phase 6: the chat uses it

`src/server/chat-context.ts` and the route rank when decisions 2 and 7 allow;
the line under an answer; privacy page; `docs/agents/` (`ai.md`, `database.md`,
index source map), `docs/architecture.md`.

**Tests:** e2e with the AI stub over a scaled-down budget: a question about an
old lecture sends that lecture whole; a failed embedding falls back; mentions
are unchanged; a follow-up keeps its lectures. Visual baselines if the line
under an answer changes.

**Done when** those and the full verification pass, and the evaluation run
against the deployed worker (as `PLANNER_EVAL_TARGET=worker` does) still passes.

## Rollout

Each step needs a go-ahead.

1. Deploy the worker. It still serves the current app.
2. Back up the data, then push the migration.
3. Deploy the app. Existing recordings are indexed as decided.

## To verify

- bge-m3 (or the chosen model) is available on Workers AI and ranks Japanese as
  well as English.
- Exact ranking stays fast at a thousand lectures per user.
- Cards of two-hour lectures still name their side remarks.
- How often follow-ups lose the cached prompt prefix compared with today.

## Out of scope

Answering from passages alone, rerank models, keyword search (Postgres
full-text search handles Japanese poorly), ranking inside mentioned folders, and
the recording chat.
