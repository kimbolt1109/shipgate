import {
  getIssuePath,
  getPagePath,
  type Decision,
  type Finding,
  type Person,
  type RuleCode,
} from "@shipgate/core";
import { useState } from "react";

import { AppLink } from "@/components/AppLink";
import { Problem } from "@/components/Status";
import { formatDay } from "@/lib/days";
import { useFocusReturn } from "@/lib/useFocusReturn";

import type { Task, VersionCheckState } from "./useVersionCheck";

/** Accepting one of these also writes a comment on its issue. */
const COMMENTED: ReadonlySet<RuleCode> = new Set([
  "UNFINISHED_ISSUE",
  "OPEN_BLOCKER",
  "MISSING_NOTE",
]);

type FormKind = "ask" | "accept";

interface FindingItemProps {
  readonly finding: Finding;
  readonly projectKey: string;
  readonly canDecide: boolean;
  readonly state: VersionCheckState;
}

/** One thing that stands in the way, how to fix it, and what people decided about it. */
export function FindingItem({ finding, projectKey, canDecide, state }: FindingItemProps) {
  const { running, failure, perform } = state;
  const { id, severity, message, fix, request, exception } = finding;
  const [form, setForm] = useState<FormKind | null>(null);
  const runningHere = running !== null && isAbout(running, id) ? running.kind : null;
  const problem = failure !== null && isAbout(failure.task, id) ? failure.message : null;
  const ref = useFocusReturn<HTMLLIElement>(form !== null || runningHere !== null);
  const isLocked = running !== null;
  const tone = exception !== null ? "accepted" : severity === "BLOCK" ? "block" : "warn";
  const target = describeTarget(finding);

  const submit = async (kind: FormKind, reason: string): Promise<void> => {
    if (await perform({ kind, findingId: id, reason })) {
      setForm(null);
    }
  };

  const renderOpenChoices = () => {
    if (form !== null) {
      return (
        <DecisionForm
          kind={form}
          projectKey={projectKey}
          finding={finding}
          problem={problem}
          isBusy={isLocked}
          onSubmit={(reason) => void submit(form, reason)}
          onCancel={() => setForm(null)}
        />
      );
    }
    if (!canDecide && request !== null) {
      return <p className="hint">Someone who administers {projectKey} can accept or decline it.</p>;
    }
    const kind: FormKind = canDecide ? "accept" : "ask";
    return (
      <div className="actions">
        <button className="button" type="button" disabled={isLocked} onClick={() => setForm(kind)}>
          {canDecide ? "Accept with a reason" : "Ask for an exception"}
        </button>
        {canDecide && request !== null && (
          <button
            className="button"
            type="button"
            disabled={isLocked}
            onClick={() => void perform({ kind: "decline", findingId: id })}
          >
            {runningHere === "decline" ? "Declining…" : "Decline"}
          </button>
        )}
      </div>
    );
  };

  return (
    <li className={`finding finding--${tone}`} ref={ref} tabIndex={-1}>
      <p className="finding__label">
        <span className="finding__severity">{describeTone(tone)}</span>
        <span className="hint">{id}</span>
      </p>
      <h4>{message}</h4>
      <p>Fix: {fix}</p>
      <p>
        <AppLink to={target.to}>{target.label}</AppLink>
      </p>
      {!finding.canBeAccepted ? (
        <p className="hint">A release freeze cannot be accepted.</p>
      ) : exception !== null ? (
        <>
          <DecisionNote lead={`${describePerson(exception.person)} accepted this`} of={exception} />
          {canDecide && (
            <button
              className="button"
              type="button"
              disabled={isLocked}
              onClick={() => void perform({ kind: "undo", findingId: id })}
            >
              {runningHere === "undo" ? "Undoing…" : "Undo"}
            </button>
          )}
        </>
      ) : (
        <>
          {request !== null && (
            <DecisionNote
              lead={`${describePerson(request.person)} asked for an exception`}
              of={request}
            />
          )}
          {renderOpenChoices()}
        </>
      )}
      {problem !== null && form === null && <Problem message={problem} />}
    </li>
  );
}

function DecisionNote({ lead, of }: { readonly lead: string; readonly of: Decision }) {
  return (
    <div className="decision">
      <p>
        {lead} on {formatDay(of.atIso)}:
      </p>
      <blockquote>{of.reason}</blockquote>
    </div>
  );
}

function DecisionForm({
  kind,
  projectKey,
  finding,
  problem,
  isBusy,
  onSubmit,
  onCancel,
}: {
  readonly kind: FormKind;
  readonly projectKey: string;
  readonly finding: Finding;
  readonly problem: string | null;
  readonly isBusy: boolean;
  readonly onSubmit: (reason: string) => void;
  readonly onCancel: () => void;
}) {
  const [reason, setReason] = useState(finding.request?.reason ?? "");
  const ref = useFocusReturn<HTMLFormElement>(isBusy);
  const isAccept = kind === "accept";
  return (
    <form
      className="form"
      ref={ref}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(reason);
      }}
    >
      <label className="field">
        {isAccept
          ? "Why is it fine to ship like this?"
          : "Why should this not hold up the release?"}
        <textarea
          autoFocus
          required
          rows={3}
          minLength={10}
          maxLength={500}
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <p className="hint">{explainForm(kind, finding, projectKey)}</p>
      {problem !== null && <Problem message={problem} />}
      <div className="actions">
        <button className="button button--primary" type="submit" disabled={isBusy}>
          {isAccept ? (isBusy ? "Accepting…" : "Accept") : isBusy ? "Sending…" : "Send request"}
        </button>
        <button className="button" type="button" disabled={isBusy} onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function isAbout(task: Task, findingId: string): boolean {
  return task.kind !== "check" && task.findingId === findingId;
}

function describeTone(tone: "block" | "warn" | "accepted"): string {
  const words = { block: "Blocks the release", warn: "Needs a look", accepted: "Accepted" };
  return words[tone];
}

/** The place to make the fix: the blocker, else the page, else the issue itself. */
function describeTarget({ blockerKey, page, issueKey }: Finding): { to: string; label: string } {
  if (blockerKey !== null) {
    return { to: getIssuePath(blockerKey), label: `Open ${blockerKey}` };
  }
  if (page !== null) {
    return { to: getPagePath(page.pageId), label: `Open the page “${page.title}”` };
  }
  return issueKey === null
    ? { to: "/wiki", label: "Open Confluence" }
    : { to: getIssuePath(issueKey), label: `Open ${issueKey}` };
}

function describePerson({ isYou, name }: Person): string {
  return isYou ? "You" : (name ?? "A person on this site");
}

function explainForm(kind: FormKind, { rule, issueKey }: Finding, projectKey: string): string {
  if (kind === "ask") {
    return `This does not change the result. Someone who administers ${projectKey} can accept or decline it.`;
  }
  return COMMENTED.has(rule) && issueKey !== null
    ? `Your name and this reason are stored with the finding, and added to ${issueKey} as a comment.`
    : "Your name and this reason are stored with the finding.";
}
