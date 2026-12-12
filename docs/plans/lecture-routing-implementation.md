# Plan: Choosing the lectures a chat question sends

Status: **in progress**. Phases 1–3 (the offline work) are implemented.
[Phase 1](#phase-1-evaluation-and-baseline)'s baseline has run on a real
library. [Phase 2](#phase-2-index-cards-and-ranking-offline) was a smoke test on
two lectures ([results](#phase-2-results)). [Phase 3](#phase-3-passages-offline)
ran on an eight-lecture library ([results](#phase-3-results)): it passes the
bar, and passages beat cards alone on remarks a card can't hold, with passages
of 1,000 weighted characters and a vote 16 times a card's. It passes the bar on
a held-out set of 22 questions over a 20-lecture library at a budget of 120,000;
at 60,000 it misses it narrowly ([results](#phase-3-results)). **Cards stay in
the design for now** ([why](#keeping-cards-until-tested)); more tests decide
whether they stay for good. Phase 4 (the database) is implemented and
its database tests pass ([results](#phase-4-results)). Phase 5 (indexing) is
implemented ([results](#phase-5-results)). Phase 6 is open. Answer the
[open questions](#open-questions) before the phase each one names.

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
| 4 | Combining the two | Weighted reciprocal rank fusion of the two rankings (passages count 16 times a card): it uses ranks only, so the two kinds of score never need to be compared. |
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
| ~~Does writing an index card count against a usage limit?~~ Decided in Phase 5: no ([why](#phase-5-results)). | Phase 5 |
| ~~Recordings saved before indexing: when?~~ Decided in Phase 5: a few after each chat question ([why](#phase-5-results)). | Phase 5 |
| Keep cards for good? | Before Phase 5 writes them in production. Until then they stay, as [decided below](#keeping-cards-until-tested). |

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
those: the transcript is cut into overlapping pieces of about 1,000 weighted
characters, each piece is embedded, and a piece that matches the question votes
for its lecture. The vote brings in the **whole** lecture.

A question is ranked against both lists. Each lecture's best card rank and best
passage rank are fused (`weight / (60 + rank)`, summed, passages weighing 4), which is a pure helper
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
- `halfvec` keeps a vector at 2 KB. An English hour is about 50 passages, so
  about 100 KB per lecture and 100 MB per thousand lectures.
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

The `cards+passages` strategy (`tests/routing-eval/strategies.ts`): the cards of
Phase 2 plus every lecture's passages, embedded once and cached, with each
lecture's nearest passage as its passage distance. The evaluation chose the
settings, which are `PASSAGE_SIZE` (1,000), `PASSAGE_OVERLAP` (200) and
`PASSAGE_WEIGHT` (16) in `src/lib/chat-routing.ts`. `ROUTING_EVAL_PASSAGE_SIZE`,
`_PASSAGE_OVERLAP`, `_PASSAGE_WEIGHT` and `_RANK_CONSTANT` try others. The report
adds the characters embedded per lecture for the passages.

**Tests:** passage cutting for English and Japanese, a vote bringing in a whole
lecture.

**Done when** `report-cards+passages.md` passes the bar.

### Phase 3 results

**Summary.** `cards+passages` passes the bar at a budget of 120,000. Against
`cards` alone it answers more questions at every budget tried, by up to 15
points on detail questions as the budget shrinks, because a remark made in
passing is in a passage but not in a card. The setting that did best is 1,000
weighted characters per passage, 200 repeated, and a passage ranking that counts
16 times a card ranking (4 until round 3). It costs about 42,000 weighted characters embedded per
lecture, against 726 for a card.

**Library.** The two APUSH lectures and six MIT 7.012 lectures (genetics 1 and 2,
gene regulation, cancer, immunology 1, nervous system 1): 270,000 characters, all
English. Questions came in two rounds, each written before its runs: 29 (18
detail) that name their subject, then 8 more detail questions about remarks with
no hint in the lecture's topic, 37 in all. Only one lecture has a stored summary,
so `today`'s numbers are lower than the app's would be.

**Round 1: questions that name their subject.**

| Budget | Strategy | Topic | Detail |
| --- | --- | --- | --- |
| 120,000 (2.2×) | `today` | 91% | 44% |
| 120,000 | `cards` | 100% | 100% |
| 120,000 | `cards+passages`, 1000 / 2000 / 3000 | 100% | 100% |
| 60,000 (4.5×) | `cards` and `cards+passages` | 82% | 100% |

A card ranks the right lecture first when the question names its topic, so
`cards` and `cards+passages` send the same lectures and passages add nothing.
`today` loses details by shortening lectures. (One question, about Mendel, was
reworded after this round; see round 2.)

**Round 2: all 37 questions.** Passages are 1,000 with weight 4 (the setting then).

| Budget | Strategy | Topic | Detail |
| --- | --- | --- | --- |
| 60,000 | `today` | 82% | 15% |
| 120,000 (2.2×) | `cards` | 100% | 92% |
| 120,000 | `cards+passages` | 100% | 100% |
| 60,000 (4.5×) | `cards` | 82% | 88% |
| 60,000 | `cards+passages` | 91% | 100% |
| 45,000 (6×) | `cards` | 73% | 77% |
| 45,000 | `cards+passages` | 82% | 92% |

Settings tried at 60,000, with the Mendel question as it was first worded:

| Strategy | Detail | Missed |
| --- | --- | --- |
| `cards` | 88% | dogs at a veterinary hospital, a grandfather's cold, "2.96 to one" |
| `cards+passages`, 2000, equal weights | 92% | dogs, "2.96 to one" |
| `cards+passages`, 2000, weight 4 | 96% | dogs |
| `cards+passages`, **1000, weight 4** | **100%** | none |

**Findings**

- **Passages help as soon as the remark isn't in the card.** The grandfather
  question is answered only with passages. Passage size and weight made no
  difference to round 1, where cards were enough.
- **Equal rank weights threw away a right answer.** For "2.96 to one" the
  passages ranked the right lecture first, but the cards ranked a near-identical
  lecture first, and two middling votes beat one nearest vote. Ranks at constant
  60 differ by almost nothing, so only a weight of 4 or more lets a first place
  win. The rank constant (60 or 10) made no difference.
- **Passages of 1,000 beat 2,000.** A sentence about dogs inside a long passage
  about smoking was diluted at 2,000. 1,000 costs about 12% more to embed
  (41,800 against 37,200 weighted characters per lecture, the card's 726 on top).
- **1,000 with weight 4 was never worse** in nine runs: at budgets of 120,000,
  60,000 and 45,000 it answered 100%, 100% and 92% of detail questions, against
  96%, 92% and 88% for 2,000 with equal weights.
- **One Mendel question was ambiguous.** "Why did Mendel's pea experiments give
  clean ratios?" fits two lectures that both cover Mendel. It was reworded to
  need genetics 1 only ("How did Mendel set up his pea crosses?"); passages then
  answer it and cards don't.
- **What is still missed is the budget, not the ranking.** At 60,000 it is one
  question: Mendel's ratios against gene mapping, which needs two lectures that
  exceed the budget together (decision 1). At 45,000 passages also miss the
  Columbian exchange (two lectures) and two remarks in lectures that were
  `shortened` because the lecture alone fills the budget (decision 5).
- **An embedding call is capped by tokens.** 100 passages of 3,000 characters in
  one call exceeded the model's 60,000-token limit. The evaluation now caps a call
  at 100,000 characters. The worker's own cap (200,000) is probably too high,
  above all for Japanese, and is to be revisited in Phase 5.

**Round 3: a larger library and a held-out set.** Twelve
more MIT lectures were added: algorithms (heaps, search trees, AVL trees,
Dijkstra, Bellman-Ford), linear algebra (elimination, LU, the four subspaces) and
microeconomics (competition, monopoly, oligopoly, health care), several on
near-identical neighbouring topics. The library is 20 lectures, 690,000
characters, 5.8 times a budget of 120,000. The questions are split in two files
so the settings are not judged on the questions they were tuned on:
`questions.json` (51 questions) is for trying settings, and
`questions-heldout.json` (22 questions, 14 detail) is run only to judge a setting
already chosen. The held-out set was written before any strategy was run on the
new lectures. Settings were chosen on `questions.json` alone, and each strategy
was run on the held-out set once, with the settings already fixed.

**Round 3 results (tuning set, 51 questions, 20 lectures).** Run before the
held-out set, and not on it.

| Budget | Strategy | Topic | Detail |
| --- | --- | --- | --- |
| 120,000 (5.8×) | `cards` | 100% | 86% |
| 120,000 | passages 2000, weight 1 / 4 | 100% | 86% / 94% |
| 120,000 | passages 1000, weight 1 / 4 | 100% | 94% / 97% |
| 120,000 | passages 1000, weight 8 / 16 / 64 / 1000 | 100% | 100% |
| 60,000 (11.6×) | `cards` | 87% | 72% |
| 60,000 | passages 2000, weight 1 / 4 | 93% | 86% / 83% |
| 60,000 | passages 1000, weight 1 / 4 | 93% | 83% / 92% |
| 60,000 | passages 1000, weight 8 / 16 | 93% | 94% / 97% |
| 60,000 | passages 1000, weight 64 / 1000 | 93% | 97% |
| 45,000 (8.8×) | passages 1000, weight 4 / 16 | 87% | 86% / 89% |

- **The setting chosen in round 2 (1,000, weight 4) was still the best of the
  four tried**, on a library more than twice as large and 14 questions it hadn't
  seen. Passages beat `cards` by 11 points of detail at 120,000 and 20 at 60,000.
- **A heavier weight fixes more, up to 16.** Weights 16, 64 and 1000 gave the same
  answers. For two misses at weight 4 ("2.96 to one", a joke about Gauss) the
  passages ranked the right lecture first, but the right lecture's card ranked
  9th and 13th, and another lecture's card ranked first. A card says nothing about
  a remark with no topical hint, so its ranking is noise there. 16 is now the
  default.
- **Cards added nothing measurable here.** At weight 1000 the cards only break
  ties, which is passages alone, and topic questions did as well (100% at
  120,000, 93% at 60,000) as with any weight. If the held-out set agrees, cards
  could be dropped (decision 3): no card model call per recording, no usage-limit
  question, no card text to store.
- **What is left at 60,000 is two questions.** Mendel's ratios against gene
  mapping (two lectures that exceed the budget, decision 1), and "what did the
  professor throw to a student", where a neighbouring lecture's passage ranks
  first: three lectures on trees and heaps share the same classroom talk.

**Held-out results (22 questions, 14 detail, 20 lectures).** One run per
strategy, with the default settings (passages of 1,000, weight 16). Nothing was
changed after seeing them.

| Budget | Strategy | Topic | Detail | Verdict |
| --- | --- | --- | --- | --- |
| 120,000 (5.8×) | `cards` | 100% | 86% | fail |
| 120,000 | `cards+passages` | 100% | **93%** | **pass** |
| 60,000 (11.6×) | `cards` | 63% | 50% | fail |
| 60,000 | `cards+passages` | 88% | 86% | fail |

- **Passages generalise.** On questions nobody tuned against they beat `cards`
  by 7 points of detail at 120,000 and 36 at 60,000, and by 25 points of topic
  at 60,000. They pass the bar at 120,000.
- **The tuning set was optimistic by 7 to 11 points of detail** (100% against
  93% at 120,000, 97% against 86% at 60,000). Quote the held-out figures.
- **At 120,000 one detail question is missed**, and at 60,000 three questions:
  - "What does the next lecture finish, and what does it start?" and "What did
    the professor tell the class after correcting the pivot?" both belong to the
    two elimination lectures (`la-02`, `la-04`), which are near-identical, and
    neither question names a topic. The passages ranked a neighbour first.
    These are the weakest-worded questions of the set; a student would not ask
    them without naming the subject.
  - "Compare Dijkstra's algorithm with Bellman-Ford" needs two lectures that fit
    at 120,000 but not at 60,000 (decision 1 again).
- **Cards fail on topic questions at 60,000** (63%): "How does a firm in a
  competitive market decide how much to produce?" and "How do firms behave in an
  oligopoly?" were missed. With passages ranking first they are answered. So
  cards did not just add nothing: in a larger library they cost topic answers
  when they outvote the passages at a small weight. Whether they add anything at
  weight 16 beyond tie-breaks is not yet measured separately.
- **Phase 3's bar is met** at 120,000 on the held-out set (100% topic, 93%
  detail). At 60,000 it is not (88% topic, 86% detail), and the three misses are
  the ones above.

**Limits of this evidence**

- One library of 20 lectures from one university and four subjects, and 73
  questions in all. The held-out set has 22; one question is 4.5 points.
- The held-out set has now been used once. Another round of tuning needs a new
  one.
- English only. Japanese passages weigh four times as much, so a 1,000 cut holds
  a quarter of the characters, and the model hasn't been tried on them.
- Exact ranking over a thousand lectures per user is untested (see "To verify").

### Keeping cards until tested

**Decision:** the build goes ahead with both ways in (decision 3): cards and
passages. Cards are not removed, and not yet proved necessary.

- **For removing them:** at passage weight 16 the cards mostly break ties, and no
  question so far needed one. Passages beat cards alone on the held-out set, and
  cards lost two topic questions at 60,000 when they outvoted passages at a small
  weight. Without cards there is one fewer model call per saved recording, no
  usage-limit question, no column for the card, and no model-written text in the
  system.
- **For keeping them:** a card describes a whole lecture in one vector, which is
  what wide questions need ("which lecture covered pricing?", "what did we cover
  on graphs?", "compare the two lectures on trees"). Those don't match one
  passage. The questions so far name a thing a passage mentions, so they can't
  show whether cards help here. Cards also rank a lecture whose passages are not
  indexed yet.
- **So the test comes first, and nothing is lost by waiting:** Phase 4's schema
  keeps `index_card` and `index_card_embedding` as designed. If the tests say
  drop them, a later migration removes two columns, and Phase 5 doesn't write
  them.

**Tests before deciding** (all on the evaluation's tools; none needs the app):

1. A new questions file of about 15 questions that the current settings have not
   seen, half of them wide (which lecture, what was covered, compare topics) and
   half remarks. It is a new held-out set, since the old one has been used once.
2. A `passages only` strategy, so the comparison doesn't depend on a weight of
   1,000 standing in for it.
3. Run `cards+passages` and `passages only` on the new file once each, at 120,000
   and 60,000, with the settings already fixed.
4. More lectures if they are easy to find, above all from other subjects and with
   some pairs on near-identical topics, to see that the 7–11 point gap between
   tuning and held-out doesn't grow. A Japanese lecture is left out for now.

**Rule:** drop the cards if `passages only` matches `cards+passages` on the new
set, wide questions included (within one question). Keep them if it loses on the
wide ones. Record the numbers here either way, and update decisions 3 and 11
and the open questions to match.

## Phase 4: database

One migration: the `vector` extension (in `extensions`), the columns and table,
RLS, grants, the two functions; `schema.sql`, `database.types.ts`,
`rls_isolation.test.sql` (raise `plan()`).

**Tests:** another user can't read, save or rank an index; Trash is left out of
ranking; saving again replaces; re-saving the recording clears its index;
deleting a user removes everything.

**Done when** `pnpm test:db`, `pnpm typecheck` and `pnpm test` pass.

### Phase 4 results

Migration `20261215000000_lecture_routing_index.sql`, with `schema.sql`,
`database.types.ts` and `rls_isolation.test.sql` (55 new tests, `plan(446)`).
It keeps `index_card` and `index_card_embedding` as designed, as
[decided](#keeping-cards-until-tested).

- The index functions take the vectors as `halfvec`; passages come as JSON
  (`seq`, `start`, `embedding`), at most 3000 per recording.
- `rank_chat_sources(query, ids)` returns only recordings that have an index.
  Those without one are for the app to place last, newest first (decision 8).
- The vector size (1024) is checked in the functions and the columns.
- Verified without Docker on a throwaway Postgres 15 with pgvector 0.8.0 and
  pgTAP: the old `schema.sql` plus the migration gives the same schema as the new
  `schema.sql`, and `rls_isolation.test.sql` passes 446 of 446. Supabase runs
  Postgres 17, and `pg_cron` was stubbed, so `pnpm test:db` is still worth one run
  if Docker is ever available.

## Phase 5: indexing

The card and the passage vectors are written in the background job after saving,
beside the summary; recordings saved earlier are indexed as the open question
decides; the usage limit as decided.

**Tests:** unit tests for the job's failure paths (a failure stores nothing and
never fails the save); e2e with the AI stub taught `card` and `embed`.

**Done when** those and the full verification pass.

### Phase 5 results

`src/lib/recording-index.ts` (passages, embed batches, vectors for the database),
`src/server/recording-index.ts` (the job), `askCardWorker()` and
`askEmbedWorker()` in `src/server/ai.ts`. `finalizeRecording` runs the job in its
own `after()`; `/api/chat` runs the backfill. The AI stub of the e2e runs answers
`card` and `embed` on a log of its own (`/__stub/index/requests`).

- **Decided: no usage limit.** The index is written once per saved recording, so
  the number of recordings bounds it, and a new metric would need a migration and
  a plan setting. Revisit if the worker's cost shows otherwise.
- **Decided: earlier recordings are indexed after chat questions**, up to 3 per
  question, newest first, after the answer is sent. Chat is where an index pays
  off, so the library fills in as it is used, and no request has to index it all.
  Opening a recording doesn't index it.
- All or nothing, as planned: any failure stores nothing, and the lecture ranks
  last until a later try (decision 8). A recording that keeps failing costs one
  of the 3 tries per question and no more.
- Verified by unit tests only (the job's failure paths, batching, the stub's
  shapes by hand). Not run: the e2e, and the job against the deployed worker and
  database (both are deployed, but nothing has been indexed through them yet).
- **The privacy page isn't changed yet** (Phase 6), but saving now sends passages
  to be embedded. The worker and migration are already deployed; the app shouldn't be deployed without Phase 6's privacy text.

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
