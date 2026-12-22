import type { VersionList } from "@shipgate/core";
import { useCallback, useEffect } from "react";

import { useBridge } from "@/lib/useBridge";
import { useRequest } from "@/lib/useRequest";

export interface VersionListState {
  readonly list: VersionList | undefined;
  readonly error: string | null;
  readonly reload: () => Promise<boolean>;
}

/** The unreleased versions of the project that the page is open in. */
export function useVersionList(): VersionListState {
  const bridge = useBridge();
  const { data: list, error, run } = useRequest<VersionList>();
  const reload = useCallback(() => run(() => bridge.ask("listVersions")), [bridge, run]);

  useEffect(() => void reload(), [reload]);

  return { list, error, reload };
}
