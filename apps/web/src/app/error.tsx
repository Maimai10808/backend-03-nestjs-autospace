"use client";
export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <section className="card access-panel wrap">
      <h1>Unable to load this page</h1>
      <p role="alert">
        Check that the parking service is available and try again.
      </p>
      <button className="button" onClick={() => retry()}>
        Try again
      </button>
    </section>
  );
}
