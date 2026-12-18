"use client";

import { useSearchParams } from "next/navigation";
import { useEffect } from "react";

export function OwnerRefCapture({
  courseSlug,
}: {
  courseSlug: string;
}): null {
  const searchParams = useSearchParams();
  const token = searchParams.get("owner_ref");

  useEffect(() => {
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return;
    void fetch("/api/v1/course-owner/attribution", {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token, courseSlug }),
    });
  }, [token, courseSlug]);

  return null;
}
