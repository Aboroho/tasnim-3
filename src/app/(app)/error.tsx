"use client";

import { useEffect } from "react";
import { AlertTriangle, RotateCcw } from "lucide-react";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Surface the digest in the browser console for support tickets; the server log has the detail.
    console.error("Unhandled application error", error.digest ?? "", error.message);
  }, [error]);

  return (
    <div className="mx-auto max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
      <span className="mx-auto grid h-10 w-10 place-items-center rounded-full bg-red-50 text-red-600">
        <AlertTriangle className="h-5 w-5" />
      </span>
      <h1 className="mt-3 text-base font-semibold text-slate-900">Something went wrong</h1>
      <p className="mt-1 text-sm text-slate-600">
        The action was not completed. Nothing was saved — retry, and if it keeps failing share the reference below with
        your administrator.
      </p>
      {error.digest ? <p className="mt-2 font-mono text-[11px] text-slate-400">ref {error.digest}</p> : null}
      <button
        type="button"
        onClick={reset}
        className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-sm font-medium text-white hover:bg-slate-800"
      >
        <RotateCcw className="h-4 w-4" /> Try again
      </button>
    </div>
  );
}
