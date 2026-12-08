import { WifiOff } from "lucide-react";

export default function OfflinePage() {
  return (
    <div className="flex min-h-full items-center justify-center bg-bg-base p-6 text-text-primary">
      <main className="w-full max-w-md rounded-2xl border border-border-subtle bg-surface-panel p-8 text-center shadow-xl">
        <WifiOff className="mx-auto h-10 w-10 text-text-secondary" />
        <h1 className="mt-4 text-xl font-semibold">You are offline</h1>
        <p className="mt-2 text-sm text-text-secondary">
          Reconnect to upload papers, restore research history, or ask questions. Private research data is not stored in the offline cache.
        </p>
      </main>
    </div>
  );
}
