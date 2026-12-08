import React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HistoryButton } from "./HistoryButton";
import { deleteWorkspace, getWorkspace, listWorkspaces } from "@/lib/api";

vi.mock("@/lib/api", () => ({
  listWorkspaces: vi.fn(),
  getWorkspace: vi.fn(),
  renameWorkspace: vi.fn(),
  deleteWorkspace: vi.fn(),
}));

describe("HistoryButton", () => {
  afterEach(cleanup);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(listWorkspaces).mockResolvedValue([
      {
        id: "workspace-1",
        name: "Thesis Review",
        document_hashes: ["a".repeat(64)],
        paper_titles: ["Attention Paper"],
        updated_at: "2026-12-08T10:00:00Z",
      },
    ]);
  });

  it("searches history and restores the selected workspace", async () => {
    const workspace = {
      id: "workspace-1",
      name: "Thesis Review",
      document_hashes: ["a".repeat(64)],
      selected_document_hashes: ["a".repeat(64)],
      paper_titles: ["Attention Paper"],
      updated_at: "2026-12-08T10:00:00Z",
      active_document_hash: "a".repeat(64),
      messages: [],
      persona: "author" as const,
    };
    vi.mocked(getWorkspace).mockResolvedValue(workspace);
    const onRestore = vi.fn();
    render(<HistoryButton onRestore={onRestore} />);

    fireEvent.click(screen.getByRole("button", { name: "Research history" }));
    expect(await screen.findByText("Thesis Review")).toBeDefined();
    fireEvent.change(screen.getByPlaceholderText("Search workspace or paper"), {
      target: { value: "attention" },
    });
    await waitFor(() => expect(listWorkspaces).toHaveBeenLastCalledWith("attention"));
    fireEvent.click(screen.getByText("Thesis Review"));

    await waitFor(() => expect(onRestore).toHaveBeenCalledWith(workspace));
  });

  it("reports a deleted workspace so active autosave can be suppressed", async () => {
    vi.mocked(deleteWorkspace).mockResolvedValue(undefined);
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const onDelete = vi.fn();
    render(<HistoryButton onRestore={vi.fn()} onDelete={onDelete} />);

    fireEvent.click(screen.getByRole("button", { name: "Research history" }));
    expect(await screen.findByText("Thesis Review")).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: "Delete Thesis Review" }));

    await waitFor(() => expect(onDelete).toHaveBeenCalledWith("workspace-1"));
    expect(screen.queryByText("Thesis Review")).toBeNull();
  });
});
