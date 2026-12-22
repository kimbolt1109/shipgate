import type { ComponentType } from "react";

import { HomeScreen } from "@/features/home/HomeScreen";
import { ReleasesScreen } from "@/features/releases/ReleasesScreen";
import type { Bridge } from "@/lib/bridge";
import { BridgeContext } from "@/lib/useBridge";

/** The keys are the module keys in the Forge manifest. */
const SCREENS: ReadonlyMap<string, ComponentType> = new Map([
  ["home", HomeScreen],
  ["releases", ReleasesScreen],
]);

export function App({ bridge }: { readonly bridge: Bridge }) {
  const Screen = SCREENS.get(bridge.moduleKey);
  return (
    <BridgeContext value={bridge}>
      {Screen === undefined ? (
        <p className="notice">ShipGate has no screen called “{bridge.moduleKey}”.</p>
      ) : (
        <Screen />
      )}
    </BridgeContext>
  );
}
