import { RESULT_LABELS, type VersionList, type VersionSummary } from "@shipgate/core";

import { ResultIcon } from "@/components/ResultBanner";
import { formatDay } from "@/lib/days";

interface VersionPickerProps {
  readonly list: VersionList;
  readonly chosenId: string | undefined;
  readonly onChoose: (versionId: string) => void;
}

/** The unreleased versions of the project, each with its result. */
export function VersionPicker({ list, chosenId, onChoose }: VersionPickerProps) {
  const { versions, unreleasedCount, isConfluenceConnected } = list;
  return (
    <section className="versions" aria-labelledby="versions-title">
      <h2 id="versions-title">Unreleased versions</h2>
      <ul>
        {versions.map((summary) => {
          const { id, name, releaseDate } = summary.version;
          return (
            <li key={id}>
              <button
                type="button"
                className="version"
                aria-current={id === chosenId ? "true" : undefined}
                onClick={() => onChoose(id)}
              >
                <span className="version__name">{name}</span>
                <span className={`version__result version__result--${summary.result}`}>
                  <ResultIcon result={summary.result} />
                  {describeStanding(summary)}
                </span>
                {releaseDate !== null && (
                  <span className="hint">Release date {formatDay(releaseDate)}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
      {unreleasedCount > versions.length && (
        <p className="hint">
          Showing the {versions.length} newest of {unreleasedCount} unreleased versions.
        </p>
      )}
      {!isConfluenceConnected && (
        <p className="hint">
          Confluence is not connected, so release notes and freezes are not checked.
        </p>
      )}
    </section>
  );
}

/** A "Review" with nothing open means something went unread, and the list has to say so. */
function describeStanding({ result, openFindings }: VersionSummary): string {
  if (openFindings > 0) {
    return `${RESULT_LABELS[result]} · ${String(openFindings)} open`;
  }
  return result === "REVIEW"
    ? `${RESULT_LABELS[result]} · not everything checked`
    : RESULT_LABELS[result];
}
