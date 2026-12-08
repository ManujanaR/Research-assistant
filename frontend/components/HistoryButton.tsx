"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { History, Search, Trash2, X } from "lucide-react";
import {
  WorkspaceResponse,
  WorkspaceSummary,
  deleteWorkspace,
  getWorkspace,
  listWorkspaces,
  renameWorkspace,
} from "@/lib/api";

export function HistoryButton({
  onRestore,
  onDelete,
}: {
  onRestore: (workspace: WorkspaceResponse) => Promise<void>;
  onDelete?: (workspaceId: string) => void;
}) {
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [isOpen, setIsOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<WorkspaceSummary[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    const actions = document.querySelector('[data-testid="top-bar-actions"]');
    if (!actions) return;
    const container = document.createElement("div");
    container.setAttribute("data-testid", "history-button-container");
    actions.prepend(container);
    setPortalTarget(container);
    return () => container.remove();
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const timer = window.setTimeout(() => {
      setError("");
      listWorkspaces(search).then(setItems).catch((err) => setError(err.message));
    }, 250);
    return () => window.clearTimeout(timer);
  }, [isOpen, search]);

  const restore = async (id: string) => {
    try {
      const workspace = await getWorkspace(id);
      await onRestore(workspace);
      setIsOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not restore workspace.");
    }
  };

  const rename = async (item: WorkspaceSummary) => {
    const name = window.prompt("Workspace name", item.name)?.trim();
    if (!name) return;
    try {
      await renameWorkspace(item.id, name);
      setItems(await listWorkspaces(search));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not rename workspace.");
    }
  };

  const remove = async (item: WorkspaceSummary) => {
    if (!window.confirm(`Delete workspace “${item.name}”? Papers remain in your library.`)) return;
    try {
      await deleteWorkspace(item.id);
      setItems((current) => current.filter((entry) => entry.id !== item.id));
      onDelete?.(item.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete workspace.");
    }
  };

  const button = (
    <button type="button" onClick={() => setIsOpen(true)} aria-label="Research history" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-panel px-3 text-xs font-medium">
      <History className="h-4 w-4" /><span className="hidden sm:inline">History</span>
    </button>
  );

  return <>{portalTarget ? createPortal(button, portalTarget) : button}{isOpen && createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
      <div role="dialog" aria-modal="true" aria-label="Research history" className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl bg-surface-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-border-subtle p-4"><h2 className="font-semibold">Research History</h2><button type="button" onClick={() => setIsOpen(false)} aria-label="Close history"><X className="h-5 w-5" /></button></div>
        <div className="p-4"><label className="flex items-center gap-2 rounded-xl border border-border-subtle px-3"><Search className="h-4 w-4" /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search workspace or paper" className="w-full bg-transparent py-2 outline-none" /></label></div>
        <div className="flex-1 space-y-2 overflow-y-auto px-4 pb-4">{error && <p role="alert" className="text-sm text-red-600">{error}</p>}{!error && items.length === 0 && <p className="text-sm text-text-muted">No saved workspaces found.</p>}{items.map((item) => <div key={item.id} className="rounded-xl border border-border-subtle p-3"><button type="button" onClick={() => restore(item.id)} className="w-full text-left"><p className="font-medium">{item.name}</p><p className="mt-1 text-xs text-text-muted">{item.paper_titles.join(" · ")} · {new Date(item.updated_at).toLocaleString()}</p></button><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => rename(item)} className="text-xs underline">Rename</button><button type="button" onClick={() => remove(item)} aria-label={`Delete ${item.name}`} className="text-red-600"><Trash2 className="h-4 w-4" /></button></div></div>)}</div>
      </div>
    </div>, document.body)}</>;
}
