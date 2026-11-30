import { createFileRoute, ClientOnly } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

// The JSS voice-assistant app uses the microphone, speech APIs and on-device
// models at import time, so it renders in the browser only.
const JssApp = lazy(() => import("@/jss/JssApp"));

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "JSS — Ali AI Voice Assistant" },
      { name: "description", content: "Ali, a multilingual voice assistant for prayers, prices, reminders, business tools and community." },
      { property: "og:title", content: "JSS — Ali AI Voice Assistant" },
      { property: "og:description", content: "Ali, a multilingual voice assistant for prayers, prices, reminders, business tools and community." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

function Loading() {
  return (
    <div style={{ display: "flex", minHeight: "100vh", alignItems: "center", justifyContent: "center", fontFamily: "system-ui, sans-serif", fontSize: 18 }}>
      Loading JSS…
    </div>
  );
}

function Index() {
  return (
    <ClientOnly fallback={<Loading />}>
      <Suspense fallback={<Loading />}>
        <JssApp />
      </Suspense>
    </ClientOnly>
  );
}
