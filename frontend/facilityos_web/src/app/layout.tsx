import type { Metadata } from "next";
import { ObservabilityMeta } from "@/lib/observability/meta";
import { PostHogPageviews } from "@/lib/observability/pageviews";
import { connection } from "next/server";
import "./globals.css";
export const metadata: Metadata = {
  title: "Medryon",
  description: "Medryon hospital workspace for web and tablet",
  robots: { index: false, follow: false },
};
export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Render at request time: the observability settings below are read from
  // the runtime environment, and the per-request CSP nonce (src/proxy.ts)
  // must match the one Next stamps on its scripts.
  await connection();
  return (
    <html lang="en">
      <head>
        <ObservabilityMeta />
      </head>
      <body>
        <PostHogPageviews />
        {children}
      </body>
    </html>
  );
}
