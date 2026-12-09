import React, { useState } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ChatPanel, type MessageWithSources } from "./ChatPanel";
import { streamChat } from "@/lib/api";

vi.mock("@/lib/api", () => ({ streamChat: vi.fn() }));
afterEach(() => { cleanup(); vi.resetAllMocks(); });
const a = "a".repeat(64);
const b = "b".repeat(64);

it("keeps all turns visible but excludes unchecked-paper and empty turns from model history", async () => {
  const messages: MessageWithSources[] = [
    { id: "one", role: "user", content: "Question on A", scopeDocumentHashes: [a] },
    { id: "two", role: "assistant", content: "Answer on A", scopeDocumentHashes: [a] },
    { id: "three", role: "assistant", content: "Both-paper answer", scopeDocumentHashes: [a, b] },
    { id: "empty", role: "assistant", content: "", scopeDocumentHashes: [a] },
  ];
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("New A answer"); handlers.onDone(); });
  render(<ChatPanel docHash={a} docHashes={[a]} messages={messages} onMessagesChange={() => {}} />);
  expect(screen.getByText("Both-paper answer")).toBeDefined();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Next question" } });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
  await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
  expect(vi.mocked(streamChat).mock.calls[0][0]).toMatchObject({ doc_hash: a, history: [
    { role: "user", content: "Question on A" }, { role: "assistant", content: "Answer on A" },
  ] });
  expect(screen.getByText("Both-paper answer")).toBeDefined();
});

it("stream completion does not overwrite turns added while the answer was running", async () => {
  let finish!: () => void;
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => new Promise<void>(resolve => {
    handlers.onToken("Streaming ");
    finish = () => { handlers.onToken("answer"); handlers.onDone(); resolve(); };
  }));
  function Harness() {
    const [messages, setMessages] = useState<MessageWithSources[]>([]);
    return <>
      <button onClick={() => setMessages(previous => [...previous, { id: "newer-turn", role: "assistant", content: "A newer turn must stay", scopeDocumentHashes: [b] }])}>Append another turn</button>
      <ChatPanel docHash={a} messages={messages} onMessagesChange={setMessages} />
    </>;
  }
  render(<Harness />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Explain A" } });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
  await screen.findByText("Streaming");
  fireEvent.click(screen.getByRole("button", { name: "Append another turn" }));
  await act(async () => finish());
  expect(screen.getByText("Streaming answer")).toBeDefined();
  expect(screen.getByText("A newer turn must stay")).toBeDefined();
});

it("aborts an old workspace stream and ignores late callbacks after unmount", async () => {
  let lateCallbacks!: () => void;
  let signal: AbortSignal | undefined;
  const onMessagesChange = vi.fn();
  vi.mocked(streamChat).mockImplementation(async (_request, handlers, passedSignal) => new Promise<void>(resolve => {
    signal = passedSignal;
    lateCallbacks = () => { handlers.onToken("Late answer"); handlers.onSources([]); handlers.onDone(); resolve(); };
  }));
  const view = render(<ChatPanel docHash={a} messages={[]} onMessagesChange={onMessagesChange} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Explain A" } });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
  await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
  view.unmount();
  expect(signal?.aborted).toBe(true);
  const changesBefore = onMessagesChange.mock.calls.length;
  await act(async () => lateCallbacks());
  expect(onMessagesChange).toHaveBeenCalledTimes(changesBefore);
});

it("sends explicit web mode and renders provider source links", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => {
    handlers.onToken("**Web research**\n\nA finding from the web.");
    handlers.onSources([{ page_number: null, snippet: "Web reference", document_title: "New paper", url: "https://example.org/paper" }]);
    handlers.onDone();
  });
  render(<ChatPanel docHash={a} />);
  fireEvent.click(screen.getByRole("checkbox", { name: "Search the web" }));
  expect(screen.getByText(/paper text and chat history are not sent/)).toBeDefined();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Find new research on transformers" } });
  fireEvent.click(screen.getByRole("button", { name: /send message/i }));
  await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
  expect(vi.mocked(streamChat).mock.calls[0][0].web_search).toBe(true);
  fireEvent.click(await screen.findByRole("button", { name: "Sources (1)" }));
  const source = await screen.findByRole("link", { name: "Web source: New paper" });
  expect(source.getAttribute("href")).toBe("https://example.org/paper");
  expect(source.getAttribute("rel")).toContain("noopener");
});
