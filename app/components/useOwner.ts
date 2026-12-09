"use client";

import { useEffect, useState } from "react";

/** True when the signed-in account is an owner (unlimited shoots and regenerations). */
export function useOwner(): boolean {
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/credits")
      .then((r) => r.json())
      .then((j) => live && setOwner(Boolean(j.owner)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return owner;
}
