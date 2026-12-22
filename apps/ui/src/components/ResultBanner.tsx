import { joinWords, RESULT_LABELS, type ReleaseReport, type ReleaseResult } from "@shipgate/core";

/** One shape per result, so that no result is told by its colour alone. */
const ICON_PATHS: Readonly<Record<ReleaseResult, string>> = {
  NOT_READY:
    "M5.2 1.5h5.6l3.7 3.7v5.6l-3.7 3.7H5.2l-3.7-3.7V5.2zM5.6 5.6l4.8 4.8M10.4 5.6l-4.8 4.8",
  REVIEW: "M8 1.9 14.8 13.8H1.2zM8 6.2v3.6M8 11.6v.4",
  READY: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M5 8.2l2.1 2.1L11.2 6",
  EMPTY: "M8 1.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13M5 8h6",
};

export function ResultIcon({ result }: { readonly result: ReleaseResult }) {
  return (
    <svg className={`result-icon result-icon--${result}`} viewBox="0 0 16 16" aria-hidden="true">
      <path d={ICON_PATHS[result]} />
    </svg>
  );
}

interface ResultBannerProps {
  /** Absent while the version is being checked, and when checking it failed. */
  readonly report: ReleaseReport | undefined;
  /** What is being waited for, if anything. */
  readonly waiting: string | null;
}

/**
 * The answer to "can this version ship?". The region stays on the page while its content changes,
 * so that screen readers announce each new result.
 */
export function ResultBanner({ report, waiting }: ResultBannerProps) {
  return (
    <div role="status">
      {report === undefined ? (
        waiting !== null && <p className="result result--waiting">{waiting}</p>
      ) : (
        <div className={`result result--${report.result}`}>
          <ResultIcon result={report.result} />
          <div className="result__text">
            <p className="result__label">{RESULT_LABELS[report.result]}</p>
            <p>{report.summary}</p>
            {report.notChecked.length > 0 && (
              <p className="result__gap">
                Not checked: {joinWords([...new Set(report.notChecked.map((gap) => gap.subject))])}.
              </p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
