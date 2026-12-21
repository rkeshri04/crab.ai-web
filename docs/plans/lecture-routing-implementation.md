# Plan: Choosing the lectures a chat question sends

Status: **complete**. Phases 1–3 (the offline work) are implemented.
[Phase 1](#phase-1-evaluation-and-baseline)'s baseline has run on a real
library. [Phase 2](#phase-2-index-cards-and-ranking-offline) was a smoke test on
two lectures ([results](#phase-2-results)). [Phase 3](#phase-3-passages-offline)
ran on an eight-lecture library ([results](#phase-3-results)): it passes the
bar, and passages beat cards alone on remarks a card can't hold, with passages
of 1,000 weighted characters and a vote 16 times a card's. It passes the bar on
a held-out set of 22 questions over a 20-lecture library at a budget of 120,000;
at 60,000 it misses it narrowly ([results](#phase-3-results)). Cards stayed in
the design until tested ([why](#keeping-cards-until-tested)). Phase 4 (the database) is implemented and
its database tests pass ([results](#phase-4-results)). Phase 5 (indexing) is
implemented ([results](#phase-5-results)). Phase 6 (the chat uses it) is
implemented ([results](#phase-6-results)); its evaluation against the deployed
worker and the rollout are still to do. The cards test is done
([results](#cards-test-results)): **cards are dropped**, in Phases 7 to 9 below
(the database, the code and the worker, then the text and the checks). Phase 7
is implemented ([results](#phase-7-results)), and so is Phase 8 ([results](#phase-8-results)):
the code, the worker and the evaluation no longer have cards. Phase 9's text is
done ([results](#phase-9-results)): the privacy page and the documents no longer
describe cards. Its checks pass, so the plan is complete; the [rollout](#rollout)
is still to finish. The sections above Phase 7 still describe the design that had
cards.
Answer the [open questions](#open-questions) before the phase each one names.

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
| 3 | How a lecture is found | ~~Two ways: its index card and its passages.~~ **Superseded by decision 13**: only its **passages** (pieces of its transcript). |
| 4 | Combining the two | ~~Weighted reciprocal rank fusion of the card and passage rankings.~~ **Superseded by decision 13**: one ranking, by each lecture's nearest passage. |
| 5 | Filling the budget | Lectures in rank order, whole, while they fit. The rest give way to a summary or a catalog line, as today. The chosen ones are still sent oldest first. A lecture that doesn't fit is never shortened to make room, and smaller ones after it still go in. Only the first choice is shortened, and only when it alone is longer than the budget; it may use the room kept for summaries. |
| 6 | Follow-ups | The ranking reads the question together with the previous question in the chat. The lectures the previous answer used come first, up to half the budget, so "what about the second one?" keeps its lectures and the cached prompt prefix. |
| 7 | When ranking can't run | When the question's embedding fails or nothing is indexed yet, the chat falls back to today's newest-first choice. Ranking never makes a question fail. |
| 8 | A lecture without an index | Ranked after the indexed ones, newest first. |
| 9 | Ranking method | Embeddings: a multilingual Workers AI embedding model (bge-m3, to confirm in Phase 2) and pgvector in Supabase, searched exactly within the user's own rows. No new npm dependency. |
| 10 | What is stored for a passage | Its vector and position, not its text: the transcript is already stored once. |
| 11 | Index card text | ~~At most 800 characters, written from the filtered transcript.~~ **Superseded by decision 13**: there is no card. |
| 12 | The bar | The evaluation [passes](#evaluation). Phases 2–3 must reach it before anything is stored. |
| 13 | Cards | **Dropped.** On two held-out sets, `passages-only` sent the same lectures as `cards+passages` for every question at every budget, wide questions included ([results](#cards-test-results)). Dropping them removes a model call per saved recording, two columns, and model-written text from the system, and keeps the privacy text shorter. |
| 14 | Knowing a lecture is indexed | A timestamp, `recording_ai.indexed_at`, set when the index is saved and cleared when the recording is saved again. The card's embedding used to say it; passages can't, since a lecture may have none. A transcript too short to cut is saved as indexed with no passages, so it isn't tried again on every question. |
| 15 | Ranking without cards | A lecture's distance is its nearest passage; lectures are ordered by it, nearest first, ties by id. The rank constant and the passage weight go away with the card ranking they balanced. Follow-ups (decision 6) and the order of filling the budget (decision 5) are unchanged. |

## Open questions

| Question | Needed before |
| --- | --- |
| ~~Does writing an index card count against a usage limit?~~ Decided in Phase 5: no ([why](#phase-5-results)). | Phase 5 |
| ~~Recordings saved before indexing: when?~~ Decided in Phase 5: a few after each chat question ([why](#phase-5-results)). | Phase 5 |
| ~~Keep cards for good?~~ Decided after Phase 6: no ([results](#cards-test-results), decision 13). | Phase 7 |

## Where we start

| Layer | Today |
| --- | --- |
| Context | `planChatContext()` (`src/lib/chat-context.ts`) plans from sizes. It sends the newest recordings while each gets at least 2,000; older ones send their summary (a quarter of the budget) or only their catalog line. |
| Summaries | Long study notes, generated in the background after saving (`pregenerateSummary`), counted against `summaries`. Some recordings have none: over the limit, after saving again, or before the job ran. |
| Seam | `src/server/chat-context.ts` is the only place that chooses what is sent. The route, tables and screens don't need to change. |
| Precedent | `myrag` (a local CLI tool): one-sentence file summaries route a question to files, then chunks of those files answer it. Here the first step is kept and the answering step reads whole lectures. |

## Design

> Phases 7 to 9 drop the index card. Wherever this section and the phases up to 6
> speak of a card, a card ranking or fusion, they describe what was built; the
> design after Phase 9 is passages only (decisions 13 to 15).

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

> Decided after Phase 6: the cards are dropped ([results](#cards-test-results), decision 13). This section is the reasoning that held them until the test.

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

### Cards test results

Run through the deployed worker (`ROUTING_EVAL_TARGET=worker`) on a new held-out
set, `questions-heldout-b.json` (21 questions: 10 topic, of which 5 name two
lectures, and 11 detail), written before any run. The library grew from 20 to 35
lectures (about 1.3 million characters, 3.2 times the real budget) with 15 Open
Yale lectures: the American Revolution (4), the Civil War (3), introductory
psychology (3) and philosophy of death (5), several on neighbouring topics.

| Budget | Strategy | Topic | Detail |
| --- | --- | --- | --- |
| 400,000 | `today` | 100% | 9% |
| 400,000 | `passages-only` | 100% | 82% |
| 400,000 | `cards+passages` | 100% | 82% |
| 120,000 | `passages-only` and `cards+passages` | 90% | 73% |
| 60,000 | `passages-only` and `cards+passages` | 50% | 73% |

- **`passages-only` and `cards+passages` sent the same lectures for every
  question at every budget**, wide questions included. By the rule above, the
  cards can be dropped. Not applied yet: decisions 3 and 11 and the Phase 4
  and 5 code still have them.
- **Neither passes the bar** on this set (detail under 90%, even at the real
  budget). The misses are questions that name nothing of the lecture's topic:
  the book the professor published, what students asked about after class, and
  a gift from his wife. At 60,000 only one lecture fits (these run 35,000 to
  48,000 characters), so every question that names two lectures fails; that is
  the budget, not the ranking.
- The set has now been used once, like the first. Settings were not changed
  after seeing it.

### Phase 6 results

`buildChatContext()` ranks as decisions 2 and 7 allow (`fitsWhole()` in
`src/lib/chat-context.ts`; the choice in `src/server/chat-context.ts`), and
`/api/chat` hands it the question, the one before it and the previous answer's
stored report. The line under an answer says "chosen for your question" when
`context.routed` is set (an optional field, so older answers are unchanged). The
privacy page names the question embedding and the card and passage embeddings.

- **Cards were kept**, as the plan says until tested. The open question stays
  open; a `passages-only` strategy was added to the evaluation to decide it, and
  on the existing held-out set it scored the same as `cards+passages`. That set
  has been used once, so the deciding run still needs new questions.
- **`CRAB_CHAT_BUDGET`** is read by the server only to lower the budget in the
  end-to-end tests, which write a few lectures' index directly and use the stub's
  vectors (they depend on a text's length alone).
- Tests: unit tests of the route (a ranked choice, a follow-up, a report that
  doesn't parse, mentions, a library that fits, each way ranking can fail, and
  what is logged), `fitsWhole()`, the line under an answer and the report's
  schema; four e2e tests in `chat.spec.ts`.
- **The evaluation can run against the deployed worker**:
  `ROUTING_EVAL_TARGET=worker` (see its README), as `PLANNER_EVAL_TARGET=worker`
  does for the Planner. It has not been run yet.
- **Not done:** that run, and the rollout below. The visual baselines are
  unchanged by this phase.

## Phase 7: the database without cards

One new migration, `20261216000000_drop_index_cards.sql`. The one that made the
index (`20261215000000`) may have been pushed, so it is not edited. Plus
`supabase/schema.sql`, `src/lib/supabase/database.types.ts` and
`tests/database/rls_isolation.test.sql` (set `plan()` to the new count).

- `recording_ai`: add `indexed_at timestamptz`. Fill it for recordings that
  already have passages, so the ones indexed so far aren't indexed again. Drop the
  two constraints on the card (`recording_ai_index_card_length` and
  `recording_ai_index_card_pair`), then `index_card` and `index_card_embedding`.
  The table's `SELECT` grant is table-wide, so the new column needs no grant of
  its own (it isn't a column of `folders` or `recordings`).
- `private.refresh_recording_ai()`, which clears the index when a recording is
  saved again: clear `indexed_at` instead of nulling the card columns. It
  already deletes the passages.
- `save_recording_index(p_recording_id, p_passages)`: drop the old function (its
  argument list changes, so `create or replace` can't) and create the new one. It
  is still `SECURITY DEFINER`, resolves the user with `auth.uid()`, has an empty
  `search_path`, and has `EXECUTE` revoked from `public` and `anon`. It replaces
  the recording's passages and sets `indexed_at`. An empty list already passes the
  checks and now means "indexed, nothing to find" (decision 14). Same checks as before: the recording is the caller's, not in
  Trash, has a filtered transcript; at most 3000 passages; vectors of 1024
  numbers. Same error codes (`P0002`, `22023`).
- `rank_chat_sources(query, ids)`: drop and create again with
  `returns table (id uuid, passage double precision)`. Only recordings with
  passages come back, the caller's own and not in Trash.
- Existing passage rows stay. Cards and their vectors are deleted with the
  columns; nothing else read them.

**Tests (pgTAP):** the card checks go; added or kept: another user can't save,
read or rank an index; Trash is left out of ranking; saving again replaces the
passages; saving the recording again clears `indexed_at` and the passages;
an empty list marks the recording indexed with no passages and it is not ranked;
the vector size and the 3000 limit are enforced; deleting a user removes
everything; the old `save_recording_index` signature no longer exists. The old
schema plus the new migration gives the same schema as the new `schema.sql`.

**Done when** `pnpm test:db` (or the throwaway Postgres with pgvector and pgTAP,
as in Phase 4, and say so) passes, plus `pnpm typecheck` and `pnpm test`.

### Phase 7 results

Migration `20261216000000_drop_index_cards.sql`, with `schema.sql`,
`database.types.ts` and `rls_isolation.test.sql` (`plan(447)`: the card checks
went, and tests were added for `indexed_at`, a recording with nothing to find,
the repeated ids of a ranking and the removed signature and column).

- The migration marks every recording that has passages as indexed (`indexed_at =
  now()`), then drops the card columns and constraints. A recording that had only
  a card is indexed again.
- `rank_chat_sources` groups the passages by recording instead of running a
  subquery per recording, so a recording is returned once however often its id is
  named.
- Verified without Docker on a throwaway Postgres 15 with pgvector and pgTAP, as
  in Phase 4 (`pg_cron` and `cron.job` stubbed): the old `schema.sql` plus the
  migration gives the same schema as the new `schema.sql` (compared with
  `pg_dump`, ignoring keyword case), the backfill marks a recording with passages
  and not one with only a card, and `rls_isolation.test.sql` passes 447 of 447 on
  both. `pnpm test:db` itself was not run.
- `pnpm test` passes (1080). **`pnpm typecheck` fails by design**, in the three files
  that Phase 8 rewrites: `src/server/chat-context.ts` (a row without
  `card`), `src/server/recording-index.ts` (reads `index_card`) and
  `tests/e2e/chat.spec.ts` (writes a card). The e2e tests were not run. Until
  Phase 8, the app against this database can't save an index or rank.

The app code of Phase 5 and 6 calls the functions with their old arguments, so
the two phases are committed one after the other and nothing is pushed to the
hosted project between them (see [Rollout](#rollout)).

## Phase 8: no cards in the app, the worker or the evaluation

- **Worker** (`workers/ai/`): remove the `card` shape (`parseCard`, `runCard`,
  `MAX_CARD_TEXT_CHARS`), `card-prompt.js` and `card-prompt.d.ts`, and the card
  lines of the header comment. `embed` is unchanged. The worker stays
  compatible with the app deployed before routing, which never sent `card`.
- **`src/server/ai.ts`:** remove `askCardWorker()`.
- **`src/server/recording-index.ts`:** no card step. `indexRecording()` reads the
  filtered transcript and `indexed_at`, skips a recording in Trash, without a
  transcript, or already indexed, cuts the passages, embeds them in batches, and
  calls `save_recording_index(id, passages)`. A transcript with no passages is
  saved with an empty list (decision 14). All or nothing, never throws, logs only
  ids and codes, as before. `indexMissingRecordings()` finds recordings with
  `indexed_at` null instead of a null card embedding.
- **`src/lib/chat-routing.ts`:** `SourceDistance` is `{ id, passage }`.
  `rankSources()` orders by nearest passage (decision 15); `fuseRankings()`,
  `RANK_CONSTANT` and `PASSAGE_WEIGHT` go, with their long comments.
  `blendQueries()`, `routingOrder()`, `usedRecordings()`, `cutPassages()` and the
  passage size and overlap stay.
- **`src/server/chat-context.ts`:** reads `{ id, passage }` rows and ranks them.
  Everything about when ranking applies and what it falls back to is unchanged.
- **Evaluation** (`tests/routing-eval/`): the strategies are `today` and
  `passages` (the old `passages-only`). `cards` and `cards+passages`, `model.card()`
  and the card prompt import go; so do `ROUTING_EVAL_PASSAGE_WEIGHT` and
  `ROUTING_EVAL_RANK_CONSTANT`. `ROUTING_EVAL_TARGET=worker` stays. The README
  and the unit tests follow. Old reports in `cases/` are left as they are.
- **E2E:** the AI stub stops answering `card`; `chat.spec.ts` writes passages and
  `indexed_at` instead of a card and its vector.

**Tests:** unit tests for the index job without a card (a failure stores nothing;
a short transcript is saved empty; an indexed recording is skipped; the backfill
reads `indexed_at`), for `rankSources()` by nearest passage (ties, a recording
without passages, ids that repeat), for the route as before, for the worker
(`card` is now refused as an unknown shape, `embed` unchanged) and for the
evaluation's strategies. The four routing e2e tests of Phase 6 pass unchanged in
what they assert.

**Done when** those and `pnpm typecheck && pnpm lint && pnpm test` pass, and
`pnpm e2e tests/e2e/chat.spec.ts` passes.

### Phase 8 results

- **Worker:** `card`, `card-prompt.js` and `card-prompt.d.ts` are gone. A body with
  `card` now reads as a chat body and is refused with a 400 ("message is
  required"), as any body of no known shape is. `embed` is unchanged.
- **App:** `askCardWorker()` is gone. `indexRecording()` reads `clean_transcript`
  and `indexed_at`, embeds the passages and calls `save_recording_index(id,
  passages)`; a transcript that cuts into no passages is saved with an empty list.
  `indexMissingRecordings()` finds recordings with `indexed_at` null.
  `rankSources()` takes `{ id, passage }` rows and orders by nearest passage
  (ties by id, repeated ids by their nearest, non-finite distances ignored);
  `fuseRankings()`, `RANK_CONSTANT`, `PASSAGE_WEIGHT` and `FusionOptions` are gone.
  `src/server/chat-context.ts` needed no change.
- **Evaluation:** the strategies are `today` and `passages`. The model no longer
  has `card()`, and `ROUTING_EVAL_PASSAGE_WEIGHT` and `ROUTING_EVAL_RANK_CONSTANT`
  are gone. The README follows. Reports are named `report-passages*.md`.
- **E2E:** the AI stub no longer answers `card`; `chat.spec.ts` marks its lectures
  indexed with `indexed_at` and writes one passage each.
- **Verified:** `pnpm typecheck`, `pnpm lint` and `pnpm test` (1055) pass.
  `pnpm e2e tests/e2e/chat.spec.ts` passes: the 39 other chat tests, and, after
  the Phase 7 migration was pushed to the hosted project, the four routing tests
  (a question sends its lecture whole, a follow-up keeps its lectures, a failed
  embedding falls back to the newest lecture, mentions rank nothing). Before the
  push they failed on the missing `indexed_at` column. The full `pnpm e2e` suite
  was not run.
- **Not run:** the evaluation against the deployed worker (Phase 9, check 2).
- **Phase 9 still owes** the `docs/agents/ai.md` and `database.md` rewrites (only
  the source map in `index.md` was fixed, since it named removed functions).

## Phase 9: text, documents and the last checks

- **Privacy page** (`src/app/privacy`): the passage that says a short description
  of each lecture is written and kept is removed. What stays: after saving, or
  when a question covers older recordings, the transcript is cut into pieces that
  are turned into numbers (embeddings) to find the lectures a question is about;
  the numbers are kept, not copies of the pieces, and go with the recording; a
  question without mentions that covers more lectures than fit is embedded too.
- **`docs/agents/`:** `ai.md` (the worker's shapes), `chat.md` and
  `lecture-routing.md` (the index, choosing by the question, the evaluation; split
  from `ai.md`), `database.md` (the lecture index and the functions),
  `index.md` (source map). Rewritten in place, in the present tense, with no
  history. **`docs/architecture.md`:** the paragraph on the search index and the
  data model line lose the description of the lecture.
- **This plan:** each of Phase 7 to 9 gets a results section; the
  [cards test results](#cards-test-results) stay as the record of the decision;
  the status line says the plan is complete once Phase 9 is.

**Checks, each run and its result written here:**

1. `pnpm typecheck && pnpm lint && pnpm test`, and `pnpm e2e`. Visual baselines
   only if something visible changed (the line under an answer doesn't).
2. The evaluation on `questions-heldout.json` and `questions-heldout-b.json`
   with `ROUTING_EVAL_TARGET=worker` and `ROUTING_EVAL_STRATEGY=passages`. It
   should match what `passages-only` scored, as the ranking is the same: 100% topic
   and 93% detail on the first set at 120,000, and 100% and 82% on the second at
   400,000. A difference is looked into before anything is pushed.
3. After the migration is pushed (Rollout): one recording saved or backfilled
   through the app on localhost against the hosted project, then a question that
   ranks. This is also the first real test of saving an index against the hosted
   database, which no run so far has done.

**Done when** the checks pass and what was not run is said in the results.

### Phase 9 results

- **Privacy page:** the sentence about a short description of each lecture is
  gone. It now says the transcript is cut into pieces turned into numbers, that
  the numbers are kept (not copies of the pieces, never sent with a question) and
  removed with the recording. The paragraph on the question's embedding is
  unchanged.
- **Documents:** `docs/agents/ai.md` was split in three, with no cards in any of
  them: `ai.md` (the worker and its one routing shape `embed`, the chat inside a
  recording, summaries, what leaves the app), `chat.md` (the chat across
  recordings) and `lecture-routing.md` (ranking by nearest passage, the index
  job, the evaluation's `passages` strategy). `index.md` lists all three and the
  links into `ai.md` from other files were pointed at their new places.
  `docs/architecture.md` (the search-index paragraph and the data model line) has
  no cards either. `database.md` already matched the code. Every path, function
  name and link in the three files was checked against the code.
- **Check 1:** `pnpm typecheck`, `pnpm lint` and `pnpm test` (1055) pass. `pnpm e2e`:
  219 passed, 2 skipped, 19 failed, all in `visual.spec.ts` (screens of
  signed-in pages, none of them the privacy page). The same test fails the same
  way (1,575 pixels) with this phase's changes stashed, so the baselines were
  already out of date; they were not regenerated. The run also wrote two new
  baselines (`modal-usage.png`), which were deleted. The chat and routing specs
  pass.
- **Check 2 passes: the ranking is unchanged.** Run through the deployed worker
  with `ROUTING_EVAL_STRATEGY=passages`.
  - `questions-heldout.json` at 120,000: 100% topic, 93% detail (passes the
    bar). It ran on a copy of the 20 lectures the set was first scored on, since
    the library has 35 now.
  - `questions-heldout-b.json` at 400,000: 100% topic, 82% detail (under the
    bar, as before). Every question got the same lectures as `passages-only` did.
  - An earlier try the same phase got a 502 from the worker, with its Workers AI
    limit used up.
- **Check 3 passes, on the development project.** The app on localhost, with the
  deployed worker and the hosted project the end-to-end tests use (not the one in
  `.env`), and a throwaway account deleted afterwards. Three lectures of 12,000
  characters were saved with `finalize_recording`, `CRAB_CHAT_BUDGET=20000`.
  - The first question had no index to rank by and sent the lectures newest
    first. The backfill then indexed all three, 15 passages each.
  - A question about the oldest lecture sent that lecture alone, "chosen for your
    question". It was shortened, as it is longer than the 9,700 or so that the
    Planner's part and the catalog leave of 20,000.
  - Not covered: indexing by the job that runs after saving in the app, and a
    chosen lecture sent whole (the end-to-end tests cover that with the stub).
- On the project in `.env`, only a read-only check: `recording_ai.indexed_at`,
  `save_recording_index` and `rank_chat_sources` are there and `index_card` is
  gone. No index has been saved or ranked there.

## Rollout

Each step needs a go-ahead. Where things stand: the worker and the migration of
Phase 4 are on the hosted project, and the app with routing is not deployed. The
deployed app (before routing) never calls the index, so the changes below don't
reach it. Localhost uses the hosted project, so once the migration is pushed it
needs the code of Phase 7 to 9.

1. Back up the data.
2. Push the new migration (Phase 7). From here the Phase 5 and 6 code can't save
   an index; the code of Phase 8 can.
3. Deploy the worker without `card` (Phase 8). The deployed app and the new one
   never ask for it.
4. Deploy the app (Phase 8 and 9, with the privacy text). Recordings indexed so
   far keep their passages and are marked indexed by the migration; the others
   are indexed as decided in Phase 5.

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
