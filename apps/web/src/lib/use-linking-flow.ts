"use client";

import { useEffect, useState } from "react";

import { ORDERZHOUSE_CONFIRM_PATH, readGrantToken } from "@/lib/orderzhouse-grant";

/**
 * True only when this sign-in or sign-up belongs to an OrderzHouse linking request: the page was opened with the
 * confirmation page as its destination, or Google returned an error (which drops the destination) while this tab
 * still holds the request. Every other visit keeps the normal behaviour.
 */
export function useLinkingFlow(): { linking: boolean; authHref: (path: string) => string } {
  const [linking, setLinking] = useState(false);
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const next = q.get("next");
    setLinking(next === ORDERZHOUSE_CONFIRM_PATH || (!next && q.has("error") && readGrantToken() !== null));
  }, []);
  return { linking, authHref: (path) => (linking ? linkingAuthHref(path) : path) };
}

export const linkingAuthHref = (path: string) => `${path}?next=${encodeURIComponent(ORDERZHOUSE_CONFIRM_PATH)}`;
