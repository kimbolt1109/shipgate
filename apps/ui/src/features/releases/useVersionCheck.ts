import type { VersionCheck } from "@shipgate/core";
import { useCallback, useEffect, useState } from "react";

import type { Bridge } from "@/lib/bridge";
import { useBridge } from "@/lib/useBridge";
import { useRequest } from "@/lib/useRequest";

export type Task =
  | { readonly kind: "check" }
  | { readonly kind: "ask" | "accept"; readonly findingId: string; readonly reason: string }
  | { readonly kind: "decline" | "undo"; readonly findingId: string };

export interface VersionCheckState {
  /** Only ever the check of the chosen version, so that one version never shows another's result. */
  readonly check: VersionCheck | undefined;
  readonly running: Task | null;
  readonly failure: { readonly task: Task; readonly message: string } | null;
  /** Checks again or decides, and says whether it worked. */
  readonly perform: (task: Task) => Promise<boolean>;
}

const CHECK: Task = { kind: "check" };

/**
 * Checks the chosen version, again whenever `revision` changes. Every task answers with a new
 * check, and they share one runner, so a late answer never wins over a newer one.
 */
export function useVersionCheck(
  versionId: string | null,
  revision: number,
  onChange: () => void,
): VersionCheckState {
  const bridge = useBridge();
  const { data, error, isBusy, run } = useRequest<VersionCheck>();
  const [task, setTask] = useState<Task>(CHECK);

  const start = useCallback(
    (id: string, next: Task) => {
      setTask(next);
      return run(() => send(bridge, id, next));
    },
    [bridge, run],
  );

  useEffect(() => {
    if (versionId !== null) {
      void start(versionId, CHECK);
    }
  }, [start, versionId, revision]);

  const perform = async (next: Task): Promise<boolean> => {
    if (versionId === null) {
      return false;
    }
    const isDone = await start(versionId, next);
    onChange();
    return isDone;
  };

  return {
    check: data?.report.version.id === versionId ? data : undefined,
    running: isBusy ? task : null,
    failure: error === null ? null : { task, message: error },
    perform,
  };
}

function send(bridge: Bridge, versionId: string, task: Task): Promise<VersionCheck> {
  switch (task.kind) {
    case "check":
      return bridge.ask("checkVersion", { versionId });
    case "ask":
    case "accept": {
      const name = task.kind === "ask" ? "askForException" : "acceptException";
      return bridge.ask(name, { versionId, findingId: task.findingId, reason: task.reason });
    }
    case "decline":
    case "undo": {
      const name = task.kind === "decline" ? "declineRequest" : "undoException";
      return bridge.ask(name, { versionId, findingId: task.findingId });
    }
  }
}
