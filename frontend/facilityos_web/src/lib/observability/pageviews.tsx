"use client";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { analytics } from "./analytics";

/** Sends one sanitized `$pageview` per client-side route change. */
export function PostHogPageviews() {
  const pathname = usePathname();
  useEffect(() => {
    analytics.pageview();
  }, [pathname]);
  return null;
}
