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

it("grows the input as text changes, shrinks after sending, and shows the count near the limit", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onDone(); });
  render(<ChatPanel docHash={a} />);
  const input = screen.getByRole("textbox") as HTMLTextAreaElement;
  Object.defineProperty(input, "scrollHeight", { configurable: true, get: () => input.value.length > 50 ? 160 : 44 });
  fireEvent.change(input, { target: { value: "A long research question. ".repeat(5) } });
  expect(input.style.height).toBe("160px");
  expect(screen.queryByText(/\/2000/)).toBeNull();
  fireEvent.change(input, { target: { value: "q".repeat(1800) } });
  expect(screen.getByText("1800/2000")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await waitFor(() => expect(input.value).toBe(""));
  expect(input.style.height).toBe("44px");
  expect(input.className).toContain("max-h-");
});

it("preserves mobile Enter and IME composition, while desktop Enter sends", async () => {
  const originalMatchMedia = window.matchMedia;
  const matchMedia = vi.fn().mockReturnValue({ matches: false });
  window.matchMedia = matchMedia;
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onDone(); });
  try {
    render(<ChatPanel docHash={a} />);
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Question" } });
    expect(fireEvent.keyDown(input, { key: "Enter" })).toBe(true);
    expect(streamChat).not.toHaveBeenCalled();
    matchMedia.mockReturnValue({ matches: true });
    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(streamChat).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => expect(streamChat).toHaveBeenCalledTimes(1));
  } finally {
    window.matchMedia = originalMatchMedia;
  }
});

it("keeps modes, mobile suggestions and web status available", () => {
  render(<ChatPanel docHash={a} />);
  expect(screen.getByRole("tab", { name: "Reader" })).toBeDefined();
  fireEvent.click(screen.getByRole("tab", { name: "Author" }));
  expect(screen.getByRole("tab", { name: "Author" }).getAttribute("aria-selected")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Toggle suggestions" }));
  expect(screen.getByTestId("mobile-suggestions-panel")).toBeDefined();
  expect(screen.getByText("1 paper selected · Paper only")).toBeDefined();
  fireEvent.click(screen.getByRole("checkbox", { name: "Search the web" }));
  expect(screen.getByText("1 paper selected · Paper + web")).toBeDefined();
});
