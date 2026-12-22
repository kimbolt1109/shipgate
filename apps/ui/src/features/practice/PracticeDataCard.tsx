import {
  countOf,
  getIssuePath,
  getPagePath,
  joinWords,
  type PracticeData,
  type PracticeTarget,
} from "@shipgate/core";
import { useCallback, useEffect, useState } from "react";

import { AppLink } from "@/components/AppLink";
import { Problem, Waiting } from "@/components/Status";
import { useBridge } from "@/lib/useBridge";
import { useFocusReturn } from "@/lib/useFocusReturn";
import { useRequest } from "@/lib/useRequest";

interface PracticeDataCardProps {
  /** The project the page is open in, once it is known. */
  readonly projectKey: string | undefined;
  /** Told after every change, also one that stopped halfway. */
  readonly onChange: () => void;
}

/** Example versions, issues and pages, for trying ShipGate on a site that has none. */
export function PracticeDataCard({ projectKey, onChange }: PracticeDataCardProps) {
  const bridge = useBridge();
  const { data: practice, error: loadError, run: runLoad } = useRequest<PracticeData | null>();
  const { error: changeError, run: runChange } = useRequest<PracticeData | null>();
  const [isChanging, setIsChanging] = useState(false);
  const titleRef = useFocusReturn<HTMLHeadingElement>(isChanging);
  const load = useCallback(() => runLoad(() => bridge.ask("getPracticeData")), [bridge, runLoad]);

  useEffect(() => void load(), [load]);

  /** A change that stops halfway leaves things behind, so look again whether it worked or not. */
  const change = async (send: () => Promise<PracticeData | null>): Promise<void> => {
    setIsChanging(true);
    await runChange(send);
    await load();
    setIsChanging(false);
    onChange();
  };

  return (
    <section className="section" aria-labelledby="practice-title">
      <h2 id="practice-title" ref={titleRef} tabIndex={-1}>
        Practice data
      </h2>
      {practice === undefined && loadError === null && (
        <Waiting>Looking for practice data…</Waiting>
      )}
      {loadError !== null && <Problem message={loadError} onRetry={() => void load()} />}
      {practice === null && (
        <AddPracticeData
          projectKey={projectKey}
          isBusy={isChanging}
          onAdd={(spaceId) => void change(() => bridge.ask("addPracticeData", { spaceId }))}
        />
      )}
      {practice !== undefined && practice !== null && (
        <AddedPracticeData
          practice={practice}
          isBusy={isChanging}
          onRemove={() => void change(() => bridge.ask("removePracticeData"))}
        />
      )}
      {changeError !== null && <Problem message={changeError} />}
    </section>
  );
}

function AddPracticeData({
  projectKey,
  isBusy,
  onAdd,
}: {
  readonly projectKey: string | undefined;
  readonly isBusy: boolean;
  readonly onAdd: (spaceId: string) => void;
}) {
  const bridge = useBridge();
  const { data: spaces, error, isBusy: isLoading, run } = useRequest<readonly PracticeTarget[]>();
  return (
    <>
      <p>
        Try ShipGate on an example. Adding creates items on this site: 2 versions and 7 issues in{" "}
        {projectKey ?? "this project"}, and 3 Confluence pages in a space you choose.
      </p>
      <p className="hint">Each name ends in (practice), and one button removes exactly these.</p>
      {error !== null && <Problem message={error} />}
      {spaces === undefined ? (
        <button
          className="button"
          type="button"
          disabled={isLoading}
          onClick={() => void run(() => bridge.ask("listPracticeSpaces"))}
        >
          {isLoading ? "Reading your spaces…" : "Choose a space"}
        </button>
      ) : spaces.length === 0 ? (
        <Problem message="There is no Confluence space that you can see. Create one in Confluence, then reload this page." />
      ) : (
        <form
          className="form"
          onSubmit={(event) => {
            event.preventDefault();
            onAdd(String(new FormData(event.currentTarget).get("spaceId")));
          }}
        >
          <label className="field">
            Confluence space
            <select name="spaceId" autoFocus>
              {spaces.map((space) => (
                <option key={space.id} value={space.id}>
                  {space.name} ({space.key})
                </option>
              ))}
            </select>
          </label>
          <button className="button button--primary" type="submit" disabled={isBusy}>
            {isBusy ? "Adding practice data…" : "Add practice data"}
          </button>
        </form>
      )}
    </>
  );
}

function AddedPracticeData({
  practice: { projectKey, versions, issues, pages, isComplete },
  isBusy,
  onRemove,
}: {
  readonly practice: PracticeData;
  readonly isBusy: boolean;
  readonly onRemove: () => void;
}) {
  const [isSure, setIsSure] = useState(false);
  const choiceRef = useFocusReturn<HTMLDivElement>(isSure);
  const counted = joinWords([
    countOf(versions.length, "version"),
    countOf(issues.length, "issue"),
    countOf(pages.length, "page"),
  ]);
  return (
    <>
      <p role="status">
        {isComplete
          ? `Added for ${projectKey}: ${counted}.`
          : `Adding stopped halfway, after ${counted}. Remove them, then add the practice data again.`}
      </p>
      <ul className="practice">
        {versions.map(({ id, name, lesson }) => (
          <li key={id}>
            <strong>{name}</strong>
            <p>{lesson}</p>
          </li>
        ))}
      </ul>
      <details>
        <summary>Added issues and pages</summary>
        <ul>
          {issues.map(({ id, key, title }) => (
            <li key={id}>
              <AppLink to={getIssuePath(key)}>{`${key}: ${title}`}</AppLink>
            </li>
          ))}
          {pages.map(({ id, title }) => (
            <li key={id}>
              <AppLink to={getPagePath(id)}>{title}</AppLink>
            </li>
          ))}
        </ul>
      </details>
      <div className="form" ref={choiceRef}>
        {isSure ? (
          <>
            <p>This deletes the {counted} that ShipGate created, and nothing else.</p>
            <div className="actions">
              <button className="button" type="button" disabled={isBusy} onClick={onRemove}>
                {isBusy ? "Removing…" : "Delete them"}
              </button>
              <button
                className="button"
                type="button"
                autoFocus
                disabled={isBusy}
                onClick={() => setIsSure(false)}
              >
                Keep them
              </button>
            </div>
          </>
        ) : (
          <button className="button" type="button" onClick={() => setIsSure(true)}>
            Remove practice data
          </button>
        )}
      </div>
    </>
  );
}
