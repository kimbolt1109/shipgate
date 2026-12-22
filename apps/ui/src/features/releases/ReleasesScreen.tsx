import { useState } from "react";

import { Problem, Waiting } from "@/components/Status";
import { PracticeDataCard } from "@/features/practice/PracticeDataCard";

import { useVersionCheck } from "./useVersionCheck";
import { useVersionList } from "./useVersionList";
import { VersionPicker } from "./VersionPicker";
import { VersionReport } from "./VersionReport";

/** ShipGate's page in a Jira project. */
export function ReleasesScreen() {
  const { list, error, reload } = useVersionList();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  // The newest is open at first, and again when the chosen one is gone.
  const chosen = list?.versions.find(({ version }) => version.id === chosenId) ?? list?.versions[0];
  const state = useVersionCheck(chosen?.version.id ?? null, revision, () => void reload());
  const hasNoVersion = list !== undefined && chosen === undefined;

  /**
   * Opens the newest version again, and checks it anew: practice data brings versions and a freeze
   * page with it, which change what the list and every report show.
   */
  const showPracticeChange = async (): Promise<void> => {
    setChosenId(null);
    await reload();
    setRevision((before) => before + 1);
  };

  return (
    <main className="page">
      <header className="page__header">
        <h1>Can this version ship?</h1>
        <p>
          ShipGate checks each version against Jira and Confluence by fixed rules, not by a language
          model. Coding agents get the same answer over MCP.
        </p>
      </header>
      <div className={hasNoVersion ? "releases releases--empty" : "releases"}>
        {list !== undefined && !hasNoVersion && (
          <VersionPicker list={list} chosenId={chosen?.version.id} onChoose={setChosenId} />
        )}
        <div className="releases__report">
          {error !== null && <Problem message={error} onRetry={() => void reload()} />}
          {list === undefined && error === null && (
            <Waiting>Reading the versions of this project…</Waiting>
          )}
          {hasNoVersion && <NoVersion projectKey={list.projectKey} />}
          {chosen !== undefined && (
            <VersionReport
              key={chosen.version.id}
              versionName={chosen.version.name}
              state={state}
            />
          )}
        </div>
        <div className="releases__extras">
          <PracticeDataCard
            projectKey={list?.projectKey}
            onChange={() => void showPracticeChange()}
          />
        </div>
      </div>
    </main>
  );
}

function NoVersion({ projectKey }: { readonly projectKey: string }) {
  return (
    <section className="report" aria-labelledby="no-version-title">
      <h2 id="no-version-title">No version to check yet</h2>
      <p>
        {projectKey} has no unreleased version. Create one under Releases in Jira and set it as the
        Fix version of your issues, or add the practice data to see ShipGate at work.
      </p>
    </section>
  );
}
