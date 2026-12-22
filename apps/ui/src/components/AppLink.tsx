import type { ReactNode } from "react";

import { useBridge } from "@/lib/useBridge";

/** A link that opens in a new tab. Inside the app's frame only the bridge can do that. */
export function AppLink({ to, children }: { readonly to: string; readonly children: ReactNode }) {
  const { siteUrl, open } = useBridge();
  return (
    <a
      href={new URL(to, siteUrl).href}
      onClick={(event) => {
        event.preventDefault();
        open(to);
      }}
    >
      {children}
    </a>
  );
}
