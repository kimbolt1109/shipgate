import { countOf, getPagePath, type ReleaseReport, type VersionCheck } from "@shipgate/core";
import { useState } from "react";

import { AgentButton } from "@/components/AgentButton";
import { AppLink } from "@/components/AppLink";
import { ResultBanner } from "@/components/ResultBanner";
import { Problem } from "@/components/Status";
import { formatDay, formatTime } from "@/lib/days";
import { useFocusReturn } from "@/lib/useFocusReturn";

import { FindingItem } from "./FindingItem";
import { PagesRead } from "./PagesRead";
import type { VersionCheckState } from "./useVersionCheck";

interface VersionReportProps {
  readonly versionName: string;
  readonly state: VersionCheckState;
}

/** Whether the chosen version can ship, why not, and what that answer rests on. */
export function VersionReport({ versionName, state }: VersionReportProps) {
  const { check, running, failure, perform } = state;
  const [isRechecking, setIsRechecking] = useState(false);
  const headerRef = useFocusReturn<HTMLDivElement>(isRechecking);
  const problem = failure?.task.kind === "check" ? failure.message : null;

  const recheck = async (): Promise<void> => {
    setIsRechecking(true);
    await perform({ kind: "check" });
    setIsRechecking(false);
  };

  return (
    <section className="report" aria-labelledby="report-title" aria-busy={running !== null}>
      <div className="report__header" ref={headerRef}>
        <h2 id="report-title">{versionName}</h2>
        <button
          className="button"
          type="button"
          disabled={running !== null}
          onClick={() => void recheck()}
        >
          {running?.kind === "check" ? "Checking…" : "Check again"}
        </button>
      </div>
      {problem !== null &&
        (check === undefined ? (
          <Problem message={problem} onRetry={() => void recheck()} />
        ) : (
          <Problem
            message={`${problem} The report below is from the check at ${formatTime(check.checkedAtIso)}.`}
          />
        ))}
      <ResultBanner
        report={check?.report}
        waiting={check === undefined && problem === null ? `Checking ${versionName}…` : null}
      />
      {check !== undefined && <Grounds check={check} state={state} />}
    </section>
  );
}

function Grounds({
  check,
  state,
}: {
  readonly check: VersionCheck;
  readonly state: VersionCheckState;
}) {
  const { report, canDecide, isConfluenceConnected, checkedAtIso } = check;
  const { date, findings, issueCount, notChecked, result, version } = report;
  return (
    <>
      <div>
        <p>
          {date.source === "today"
            ? `Checked for ${formatDay(date.day)}, today`
            : `Checked for today and for ${formatDay(date.day)}, the release date`}
        </p>
        <p className="hint">
          {countOf(issueCount, "issue")} in this version, read at {formatTime(checkedAtIso)}.
        </p>
      </div>
      {!isConfluenceConnected && <ConfluenceNotConnected />}
      {result === "EMPTY" && (
        <p>
          Set {version.name} as the Fix version of the issues that belong to it, then check again.
        </p>
      )}
      {findings.length > 0 && (
        <section className="section" aria-labelledby="findings-title">
          <h3 id="findings-title">Findings</h3>
          <ul className="findings">
            {findings.map((finding) => (
              <FindingItem
                key={finding.key}
                finding={finding}
                projectKey={report.projectKey}
                canDecide={canDecide}
                state={state}
              />
            ))}
          </ul>
        </section>
      )}
      {notChecked.length > 0 && <NotCheckedList report={report} />}
      <PagesRead report={report} />
      <AgentButton question={suggestQuestion(report)}>Ask Rovo</AgentButton>
    </>
  );
}

function ConfluenceNotConnected() {
  return (
    <div className="note">
      <p>
        ShipGate cannot read Confluence on this site. A site admin has to connect the app to
        Confluence.
      </p>
      <p>
        To connect it, open Connected apps in Atlassian Administration, choose ShipGate and add
        Confluence. Until then, no version shows as ready to ship.
      </p>
    </div>
  );
}

function NotCheckedList({ report: { notChecked } }: { readonly report: ReleaseReport }) {
  return (
    <section className="section" aria-labelledby="not-checked-title">
      <h3 id="not-checked-title">Not checked</h3>
      <ul>
        {notChecked.map(({ subject, reason, page }, index) => (
          <li key={`${subject} ${String(index)}`}>
            <strong>
              {page === null ? subject : <AppLink to={getPagePath(page.pageId)}>{subject}</AppLink>}
            </strong>
            : {reason}
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Names the project, because the agent does not see which one the page shows. */
function suggestQuestion({ projectKey, result, version }: ReleaseReport): string {
  const name = `${version.name} of project ${projectKey}`;
  switch (result) {
    case "NOT_READY":
      return `What do I have to do before ${name} can ship?`;
    case "REVIEW":
      return `What should I look at before ${name} ships?`;
    case "READY":
      return `What did you check for ${name}?`;
    case "EMPTY":
      return `Why is there nothing to check in ${name}?`;
  }
}
