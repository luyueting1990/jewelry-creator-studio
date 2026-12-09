"use client";

import { useSyncExternalStore } from "react";
import { Studio } from "./Studio";

/** Renders the studio only in the browser, so it can read a trend handed over from the Trends page. */
export function ClientStudio() {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  );
  return mounted ? <Studio /> : <div className="h-96" />;
}
