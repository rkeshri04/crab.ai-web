import { useState, type FormEvent, type ReactNode } from "react";
import { AppLink } from "@/components/layout/AppLink";
import { ItemFields, toItemInput, type ItemDraft } from "@/components/planner/ItemFields";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { pathLabel, pathTo, type FolderTree } from "@/lib/folder-tree";
import { describeDue, TYPE_LABELS, type LectureLink, type PlannerHint, type PlannerItem } from "@/lib/planner/view";
import { recordingHref } from "@/lib/routes";
import { useSubmit } from "@/lib/use-submit";
import type { NewPlannerItemInput } from "@/lib/validation";

/** Each resolves with the error to show, or null. */
export interface ItemDetailsActions {
  onSave: (input: NewPlannerItemInput) => Promise<string | null>;
  onReview: (status: "confirmed" | "dismissed") => Promise<string | null>;
  onDone: (done: boolean) => Promise<string | null>;
  onProposal: (accept: boolean) => Promise<string | null>;
  onDelete: () => Promise<string | null>;
}

interface ItemDetailsProps extends ItemDetailsActions {
  open: boolean;
  item: PlannerItem;
  /** Of an exam. */
  hints: readonly PlannerHint[];
  tree: FolderTree;
  /** The page is being read again after a change. */
  disabled: boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
}

/** Everything about one item: a panel, which is a bottom sheet on phones. */
export function ItemDetails({ open, onClose, onCloseAutoFocus, ...body }: ItemDetailsProps) {
  return (
    <Dialog open={open} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="md:max-h-[90dvh] md:overflow-y-auto" onCloseAutoFocus={onCloseAutoFocus}>
        {/* Mounted only while open, so unsaved changes are gone the next time. */}
        <Details {...body} onClose={onClose} />
      </DialogContent>
    </Dialog>
  );
}

function Details({
  item,
  hints,
  tree,
  disabled,
  onClose,
  onSave,
  onReview,
  onDone,
  onProposal,
  onDelete,
}: Omit<ItemDetailsProps, "open" | "onCloseAutoFocus">) {
  const { error, isSubmitting, submit } = useSubmit();
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  // Only what the user changed, so that the other fields follow the item when it
  // changes underneath (accepting a proposed date, say).
  const [changes, setChanges] = useState<Partial<ItemDraft>>({});
  const draft: ItemDraft = {
    type: item.type,
    title: item.title,
    dueDate: item.dueDate ?? "",
    dueTime: item.dueTime ?? "",
    notes: item.notes ?? "",
    folderId: item.folderId,
    ...changes,
  };
  const busy = disabled || isSubmitting;

  /** Runs one change, and closes the panel after one that leaves nothing to look at. */
  const run = async (task: () => Promise<string | null>, close = false) => {
    if ((await submit(task)) && close) onClose();
  };

  const answerProposal = (accept: boolean) =>
    run(async () => {
      const failure = await onProposal(accept);
      // An accepted date replaces one typed but not saved. The keys have to go:
      // set to undefined, they would still override the item's.
      if (accept && failure === null) {
        setChanges((previous) => {
          const rest = { ...previous };
          delete rest.dueDate;
          delete rest.dueTime;
          return rest;
        });
      }
      return failure;
    });

  const save = (event: FormEvent) => {
    event.preventDefault();
    run(() => onSave(toItemInput(draft)), true);
  };

  return (
    <>
      <DialogHeader className="min-w-0">
        <DialogTitle className="px-6 leading-snug [overflow-wrap:anywhere] sm:pl-0">{item.title}</DialogTitle>
        <DialogDescription>
          {TYPE_LABELS[item.type]} · {describeDue(item.dueDate, item.dueTime)}
          {item.dateWords && !item.dueDate && ` · “${item.dateWords}”`}
        </DialogDescription>
      </DialogHeader>

      <div className="min-w-0 space-y-4 [overflow-wrap:anywhere]">
        {item.suggested && (
          <Box title="Found in a lecture. Is it right?">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => run(() => onReview("confirmed"))}>
                Confirm
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => onReview("dismissed"), true)}>
                Dismiss
              </Button>
            </div>
          </Box>
        )}

        {item.proposal && (
          <Box title={`New date proposed: ${describeDue(item.proposal.dueDate, item.proposal.dueTime ?? item.dueTime)}`}>
            {item.proposal.quote && <Quote text={item.proposal.quote} source={item.proposal.source} />}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={busy} onClick={() => answerProposal(true)}>
                Accept
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => answerProposal(false)}>
                Keep mine
              </Button>
            </div>
          </Box>
        )}

        <form onSubmit={save} className="space-y-4">
          <ItemFields
            draft={draft}
            tree={tree}
            fixedCourse={item.recordingId ? pathLabel(pathTo(tree, item.folderId)) : undefined}
            onChange={(next) => setChanges((previous) => ({ ...previous, ...next }))}
          />
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="h-5 w-5 accent-primary"
              checked={item.doneAt !== null}
              disabled={busy}
              onChange={(event) => {
                const done = event.target.checked;
                run(() => onDone(done));
              }}
            />
            Done
          </label>
          {error !== null && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={busy || !draft.title.trim() || Object.keys(changes).length === 0}>
              Save
            </Button>
          </div>
        </form>

        {item.quote && (
          <section className="space-y-1">
            <h3 className="text-sm font-semibold">From the lecture</h3>
            <Quote text={item.quote} source={item.source} />
          </section>
        )}

        {hints.length > 0 && (
          <section className="space-y-2">
            <h3 className="text-sm font-semibold">Exam hints</h3>
            <ul aria-label="Exam hints" className="space-y-3">
              {hints.map((hint) => (
                <li key={hint.id} className="space-y-1">
                  <p className="text-sm">{hint.text}</p>
                  <Quote text={hint.quote} source={hint.source} />
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="border-t border-border pt-3">
          {confirmingDelete ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm">Delete this item?</p>
              <Button size="sm" variant="destructive" autoFocus disabled={busy} onClick={() => run(onDelete, true)}>
                Yes, delete
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirmingDelete(false)}>
                Keep it
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setConfirmingDelete(true)}>
              Delete
            </Button>
          )}
        </div>
      </div>
    </>
  );
}

function Box({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2 rounded-lg border border-border bg-card p-3">
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** Words from a lecture, as plain text, with a link the app builds to that lecture. */
function Quote({ text, source }: { text: string; source: LectureLink | null }) {
  return (
    <figure className="space-y-1">
      <blockquote className="border-l-2 border-border pl-3 text-sm text-muted-foreground">“{text}”</blockquote>
      {source && (
        <figcaption className="text-sm">
          <AppLink href={recordingHref(source.recordingId)} className="text-primary underline-offset-4 hover:underline">
            {source.title}
          </AppLink>
        </figcaption>
      )}
    </figure>
  );
}
