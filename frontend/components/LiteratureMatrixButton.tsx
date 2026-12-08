"use client";

import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Download, Loader2, Table2, X } from "lucide-react";
import {
  LiteratureMatrixRow,
  exportLiteratureMatrix,
  generateLiteratureMatrix,
} from "@/lib/api";

export function LiteratureMatrixButton({ docHashes }: { docHashes: string[] }) {
  const scopeKey = docHashes.slice().sort().join(":");
  const [portalTarget, setPortalTarget] = useState<Element | null>(null);
  const [rows, setRows] = useState<LiteratureMatrixRow[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const actions = document.querySelector('[data-testid="top-bar-actions"]');
    if (!actions) return;
    const container = document.createElement("div");
    container.setAttribute("data-testid", "matrix-button-container");
    actions.prepend(container);
    setPortalTarget(container);
    return () => container.remove();
  }, []);

  useEffect(() => {
    setRows([]);
    setError("");
  }, [scopeKey]);

  const openMatrix = async () => {
    if (!docHashes.length) return;
    setIsOpen(true);
    if (rows.length) return;
    setIsLoading(true);
    setError("");
    try {
      setRows(await generateLiteratureMatrix(docHashes));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Matrix generation failed.");
    } finally {
      setIsLoading(false);
    }
  };

  const download = async (format: "csv" | "docx") => {
    try {
      setError("");
      const blob = await exportLiteratureMatrix(format, rows);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `literature-matrix.${format}`;
      link.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Matrix export failed.");
    }
  };

  const button = (
    <button
      type="button"
      onClick={openMatrix}
      disabled={!docHashes.length || isLoading}
      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-border-subtle bg-surface-panel px-3 text-xs font-medium disabled:opacity-50"
      aria-label="Literature matrix"
    >
      <Table2 className="h-4 w-4" />
      <span className="hidden sm:inline">Matrix</span>
    </button>
  );

  return (
    <>
      {portalTarget ? createPortal(button, portalTarget) : button}
      {isOpen &&
        createPortal(
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4">
            <div
              role="dialog"
              aria-modal="true"
              aria-label="Literature review matrix"
              className="flex max-h-[90vh] w-full max-w-7xl flex-col rounded-2xl bg-surface-panel shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-border-subtle p-4">
                <h2 className="font-semibold">Literature Review Matrix</h2>
                <button type="button" onClick={() => setIsOpen(false)} aria-label="Close matrix">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <div className="min-h-48 flex-1 overflow-auto p-4">
                {isLoading ? (
                  <div className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />Extracting paper evidence…</div>
                ) : error ? (
                  <p role="alert" className="text-red-600">{error}</p>
                ) : (
                  <table className="min-w-[1400px] border-collapse text-xs">
                    <thead><tr>{["Title", "Problem", "Methodology", "Dataset / Sample", "Baselines", "Metrics", "Key Results", "Limitations", "Reproducibility"].map((heading) => <th key={heading} className="border border-border-subtle p-2 text-left">{heading}</th>)}</tr></thead>
                    <tbody>{rows.map((row) => <tr key={row.doc_hash}>{[row.title, row.problem, row.methodology, row.dataset_sample, row.baselines, row.metrics, row.key_results, row.limitations, row.reproducibility].map((value, index) => <td key={index} className="border border-border-subtle p-2 align-top">{value}</td>)}</tr>)}</tbody>
                  </table>
                )}
              </div>
              {rows.length > 0 && <div className="flex justify-end gap-2 border-t border-border-subtle p-4"><button type="button" onClick={() => download("csv")} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs"><Download className="h-4 w-4" />CSV</button><button type="button" onClick={() => download("docx")} className="inline-flex items-center gap-1 rounded-lg border px-3 py-2 text-xs"><Download className="h-4 w-4" />DOCX</button></div>}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
