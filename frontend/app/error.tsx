"use client";

import { ErrorBanner } from "../components/error-banner";

export default function WorkspaceError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="site-width">
      <section className="intro">
        <h1>The workspace couldn’t load.</h1>
        <ErrorBanner message="Try reopening the workspace." onRetry={reset} />
      </section>
    </main>
  );
}
