import type { Project } from "@shipgate/core";
import { useCallback, useEffect, useMemo, useState } from "react";

import { Problem, Waiting } from "@/components/Status";
import { ReleasesScreen } from "@/features/releases/ReleasesScreen";
import type { Bridge } from "@/lib/bridge";
import { BridgeContext, useBridge } from "@/lib/useBridge";
import { useRequest } from "@/lib/useRequest";

/** ShipGate's page under Apps: choose a project, then see the same page as inside that project. */
export function HomeScreen() {
  const bridge = useBridge();
  const { data: projects, error, run } = useRequest<readonly Project[]>();
  const [chosenKey, setChosenKey] = useState<string | null>(null);
  const load = useCallback(() => run(() => bridge.ask("listProjects")), [bridge, run]);
  const projectKey = chosenKey ?? projects?.[0]?.key;

  useEffect(() => void load(), [load]);

  if (error !== null) {
    return <Problem message={error} onRetry={() => void load()} />;
  }
  if (projects === undefined) {
    return <Waiting>Reading your projects…</Waiting>;
  }
  if (projectKey === undefined) {
    return <p className="notice">There is no Jira project that you can see.</p>;
  }
  return (
    <>
      <label className="field project-picker">
        Project
        <select value={projectKey} onChange={(event) => setChosenKey(event.target.value)}>
          {projects.map(({ id, key, name }) => (
            <option key={id} value={key}>
              {name} ({key})
            </option>
          ))}
        </select>
      </label>
      <InProject key={projectKey} projectKey={projectKey} />
    </>
  );
}

/** Names the project with every question, because this page is not open in one. */
function InProject({ projectKey }: { readonly projectKey: string }) {
  const bridge = useBridge();
  const inProject = useMemo<Bridge>(
    () => ({
      ...bridge,
      ask: (name, payload) => bridge.ask(name, { ...payload, projectKey }),
    }),
    [bridge, projectKey],
  );
  return (
    <BridgeContext value={inProject}>
      <ReleasesScreen />
    </BridgeContext>
  );
}
