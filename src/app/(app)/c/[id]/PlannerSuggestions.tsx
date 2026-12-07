"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PlannerSuggestionCard } from "@/components/chat/PlannerSuggestionCard";
import { useUserData } from "@/context/UserDataContext";
import { suggestionFolder, type PlannerSuggestion, type SuggestionMatch } from "@/lib/planner/suggestion";
import type { ChatAnswerContext } from "@/lib/validation";
import { addPlannerItem, findPlannerMatches } from "@/server/actions/planner";

const CHECK_FAILED = "Couldn't check your Planner.";
const ADD_FAILED = "Couldn't add the item. Try again.";

interface PlannerSuggestionsProps {
  suggestions: PlannerSuggestion[];
  /** What the answer was built from, which says what lecture each number is. */
  context: ChatAnswerContext | null;
  /** Changes when something was added from this chat. */
  added: number;
  onAdded: () => void;
}

/** The items one answer offers: looks which the Planner has, and adds one when asked. */
export function PlannerSuggestions({ suggestions, context, added, onAdded }: PlannerSuggestionsProps) {
  const router = useRouter();
  const { recordings, folderTree } = useUserData();
  const folders = suggestions.map((s) => suggestionFolder(s, context, recordings, folderTree));
  // As text, so that rendering again doesn't look again.
  const request = JSON.stringify(
    suggestions.map(({ type, title, dueDate }, i) => ({ type, title, dueDate, folderId: folders[i] })),
  );

  const [checked, setChecked] = useState<{ request: string; matches: (SuggestionMatch | null)[] | null }>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let current = true;
    const done = (matches: (SuggestionMatch | null)[] | null) => {
      if (current) setChecked({ request, matches });
    };
    findPlannerMatches({ suggestions: JSON.parse(request) }).then(
      (result) => done(result.data ?? null),
      () => done(null),
    );
    return () => {
      current = false;
    };
  }, [request, added, attempt]);

  /** By position, as the other state here: a stored answer doesn't change. */
  const [addedIds, setAddedIds] = useState<Record<number, string>>({});
  const [adding, setAdding] = useState<number | null>(null);
  const [failure, setFailure] = useState<{ index: number; error: string } | null>(null);

  const add = async (index: number) => {
    const { type, title, dueDate, dueTime } = suggestions[index];
    setAdding(index);
    setFailure(null);
    try {
      const result = await addPlannerItem({ type, title, dueDate, dueTime, notes: null, folderId: folders[index] });
      if (result.error !== undefined) return setFailure({ index, error: result.error });
      setAddedIds((ids) => ({ ...ids, [index]: result.data.id }));
      onAdded();
      // So that a copy of the Planner page kept from before isn't shown.
      router.refresh();
    } catch (error) {
      console.error("Failed to add a Planner item", error);
      setFailure({ index, error: ADD_FAILED });
    } finally {
      setAdding(null);
    }
  };

  const latest = checked?.request === request ? checked : undefined;
  const checkFailed = latest?.matches === null;

  return (
    <ul aria-label="Suggested for your Planner" className="space-y-2">
      {suggestions.map((suggestion, i) => (
        <PlannerSuggestionCard
          key={i}
          suggestion={suggestion}
          course={folders[i] ? (folderTree.byId.get(folders[i])?.name ?? null) : null}
          match={latest?.matches?.[i]}
          addedId={addedIds[i]}
          adding={adding !== null}
          error={failure?.index === i ? failure.error : checkFailed && i === 0 ? CHECK_FAILED : null}
          onCheckAgain={
            checkFailed
              ? () => {
                  setChecked(undefined);
                  setAttempt((n) => n + 1);
                }
              : undefined
          }
          onAdd={() => void add(i)}
        />
      ))}
    </ul>
  );
}
