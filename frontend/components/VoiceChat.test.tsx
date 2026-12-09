import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { ChatPanel } from "./ChatPanel";
import { streamChat } from "@/lib/api";
import { recognitionError, spokenText, useVoiceChat } from "@/lib/useVoiceChat";

vi.mock("@/lib/api", () => ({ streamChat: vi.fn() }));

class FakeRecognition {
  static instances: FakeRecognition[] = [];
  lang = "";
  continuous = false;
  interimResults = false;
  onresult: ((event: { results: { 0: { transcript: string } }[] }) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: { error: string }) => void) | null = null;
  start = vi.fn();
  stop = vi.fn(() => this.onend?.());
  abort = vi.fn();
  constructor() { FakeRecognition.instances.push(this); }
  result(text: string) { this.onresult?.({ results: [{ 0: { transcript: text } }] }); }
}
class FakeUtterance {
  lang = "";
  onend: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public text: string) {}
}
const synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: vi.fn(), addEventListener: vi.fn(), removeEventListener: vi.fn() };
const doc = "a".repeat(64);

beforeEach(() => {
  vi.useFakeTimers();
  synth.getVoices.mockReturnValue([{ localService: true, lang: navigator.language || "en-US", voiceURI: "local-default", name: "Device voice" }]);
  FakeRecognition.instances = [];
  vi.stubGlobal("SpeechRecognition", FakeRecognition);
  vi.stubGlobal("SpeechSynthesisUtterance", FakeUtterance);
  vi.stubGlobal("speechSynthesis", synth);
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function setup(scopeKey = "paper") {
  const onTranscript = vi.fn();
  const onAutoSend = vi.fn().mockReturnValue(true);
  const hook = renderHook(({ scope }) => useVoiceChat({ scopeKey: scope, onTranscript, onAutoSend }), { initialProps: { scope: scopeKey } });
  return { ...hook, onTranscript, onAutoSend };
}
function finishRecording(hook: ReturnType<typeof setup>, text = "Explain the methodology") {
  act(() => hook.result.current.startRecording(""));
  const recognition = FakeRecognition.instances.at(-1)!;
  act(() => recognition.result(text));
  act(() => hook.result.current.stopRecording());
  return recognition;
}

it("resets the silence timer on new speech and sends once without a second mic tap", () => {
  const hook = setup();
  act(() => hook.result.current.startRecording("Draft"));
  const recognition = FakeRecognition.instances[0];
  act(() => recognition.result("explain"));
  expect(hook.onTranscript).toHaveBeenLastCalledWith("Draft explain");
  expect(hook.result.current.seconds).toBe(3);
  act(() => vi.advanceTimersByTime(2000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
  act(() => recognition.result("explain this"));
  expect(hook.result.current.seconds).toBe(3);
  act(() => vi.advanceTimersByTime(2000));
  expect(hook.result.current.seconds).toBe(1);
  expect(hook.onAutoSend).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1000));
  expect(recognition.abort).toHaveBeenCalledTimes(1);
  expect(hook.onAutoSend).toHaveBeenCalledTimes(1);
  expect(hook.result.current.listening).toBe(false);
  act(() => recognition.onend?.());
  act(() => vi.advanceTimersByTime(6000));
  expect(hook.onAutoSend).toHaveBeenCalledTimes(1);
});

it("does not add another countdown when the browser ends recording early", () => {
  const hook = setup();
  act(() => hook.result.current.startRecording(""));
  const recognition = FakeRecognition.instances[0];
  act(() => recognition.result("Question"));
  act(() => vi.advanceTimersByTime(2000));
  act(() => recognition.onend?.());
  expect(hook.result.current.seconds).toBe(1);
  act(() => vi.advanceTimersByTime(1000));
  expect(hook.onAutoSend).toHaveBeenCalledTimes(1);
});

it("cancels countdown without discarding the transcript", () => {
  const hook = setup();
  finishRecording(hook);
  act(() => hook.result.current.cancelAutoSend());
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
  expect(hook.result.current.voiceDraftRef.current).toBe(true);
  expect(hook.onTranscript).toHaveBeenLastCalledWith("Explain the methodology");
});

it("cancels pending sends on paper changes, hidden pages, and unmount", () => {
  const hook = setup();
  finishRecording(hook);
  hook.rerender({ scope: "different-paper" });
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
  finishRecording(hook);
  vi.spyOn(document, "hidden", "get").mockReturnValue(true);
  act(() => document.dispatchEvent(new Event("visibilitychange")));
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
  vi.spyOn(document, "hidden", "get").mockReturnValue(false);
  const recognition = finishRecording(hook);
  hook.unmount();
  act(() => recognition.onend?.());
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
});

it("restores the typed draft on recording cancellation and ignores late results", () => {
  const hook = setup();
  act(() => hook.result.current.startRecording("Existing draft"));
  const recognition = FakeRecognition.instances[0];
  act(() => recognition.result("new words"));
  act(() => hook.result.current.cancelRecording());
  expect(recognition.abort).toHaveBeenCalledTimes(1);
  expect(hook.onTranscript).toHaveBeenLastCalledWith("Existing draft");
  act(() => recognition.result("late words"));
  expect(hook.onTranscript).toHaveBeenLastCalledWith("Existing draft");
});

it("does not send permission failures, empty speech or oversized transcripts", () => {
  const hook = setup();
  act(() => hook.result.current.startRecording(""));
  const recognition = FakeRecognition.instances[0];
  act(() => recognition.onerror?.({ error: "not-allowed" }));
  act(() => recognition.onend?.());
  expect(hook.result.current.notice).toContain("denied");
  finishRecording(hook, "");
  expect(hook.result.current.notice).toContain("No speech");
  finishRecording(hook, "x".repeat(2001));
  expect(hook.result.current.notice).toContain("Shorten");
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
});

it("preserves typed chat when recognition is unsupported", () => {
  vi.stubGlobal("SpeechRecognition", undefined);
  const hook = setup();
  act(() => hook.result.current.startRecording("Typed draft"));
  expect(hook.result.current.notice).toContain("not supported");
  expect(hook.onTranscript).not.toHaveBeenCalled();
  expect(hook.onAutoSend).not.toHaveBeenCalled();
});

it("speaks cleaned answers, stops playback, and offers retry if autoplay fails", () => {
  const hook = setup();
  act(() => hook.result.current.speakReply("**Finding** [1]: [Study](https://example.org) https://example.org/long"));
  const utterance = synth.speak.mock.calls[0][0] as FakeUtterance;
  expect(utterance.text).toBe("Finding : Study");
  expect(hook.result.current.speaking).toBe(true);
  act(() => utterance.onerror?.());
  expect(hook.result.current.replay).toContain("Finding");
  expect(hook.result.current.notice).toContain("Speak");
  act(() => hook.result.current.speakReply("Second answer"));
  act(() => hook.result.current.stopSpeaking());
  expect(synth.cancel).toHaveBeenCalled();
  expect(hook.result.current.speaking).toBe(false);
  expect(spokenText("Result [2, 3] with a source")).toBe("Result  with a source");
});

it("auto-submits a voice transcript and speaks its completed answer", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => {
    handlers.onToken("**The method** uses attention. [1]");
    handlers.onDone();
  });
  render(<ChatPanel docHash={doc} />);
  const form = screen.getByRole("textbox").closest("form")!;
  vi.spyOn(form, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Explain the methodology"));
  expect(screen.getByText(/Sending after 3 seconds/)).toBeDefined();
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(streamChat).toHaveBeenCalledTimes(1);
  expect(vi.mocked(streamChat).mock.calls[0][0].message).toBe("Explain the methodology");
  expect(synth.speak).toHaveBeenCalledTimes(1);
  expect(FakeRecognition.instances[0].abort).toHaveBeenCalledTimes(1);
  expect(FakeRecognition.instances).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Stop speaking" }));
  expect(synth.cancel).toHaveBeenCalledTimes(1);
});

it("editing prevents automatic send but retains speech for the manual voice submission", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Answer"); handlers.onDone(); });
  render(<ChatPanel docHash={doc} />);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Explain this"));
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(false);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Explain the corrected topic" } });
  expect(FakeRecognition.instances[0].abort).toHaveBeenCalledTimes(1);
  act(() => FakeRecognition.instances[0].result("Late recognition"));
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe("Explain the corrected topic");
  await act(async () => { vi.advanceTimersByTime(15000); });
  expect(streamChat).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await act(async () => {});
  expect(streamChat).toHaveBeenCalledTimes(1);
  expect(synth.speak).toHaveBeenCalledTimes(1);
});

it("does not read typed answers or unsuccessful voice responses aloud", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Typed answer"); handlers.onDone(); });
  render(<ChatPanel docHash={doc} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Typed question" } });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await act(async () => {});
  expect(synth.speak).not.toHaveBeenCalled();
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Partial answer"); handlers.onError("Search unavailable"); });
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Voice question"));
  fireEvent.click(screen.getByRole("button", { name: "Stop recording" }));
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await act(async () => {});
  expect(synth.speak).not.toHaveBeenCalled();
});

it("uses an online voice automatically when no local voice is available", () => {
  const online = { localService: false, lang: navigator.language, voiceURI: "online", name: "Google English" };
  synth.getVoices.mockReturnValue([online]);
  const hook = setup();
  act(() => hook.result.current.speakReply("A paper-derived answer"));
  expect(synth.speak).toHaveBeenCalledTimes(1);
  expect(synth.speak.mock.calls[0][0].voice).toEqual(online);
});

it("does not speak late answers from a previous paper scope", () => {
  const hook = setup();
  const previousReply = hook.result.current.speakReply;
  hook.rerender({ scope: "new-paper" });
  act(() => previousReply("An answer about the previous paper"));
  expect(synth.speak).not.toHaveBeenCalled();
});

it.each([
  ["network", "could not reach"],
  ["audio-capture", "could not capture"],
  ["no-speech", "No speech"],
  ["language-not-supported", "language"],
  ["service-not-allowed", "speech recognition service"],
  ["not-allowed", "denied"],
])("reports the actionable browser error %s and prevents auto-send", (error, expected) => {
  const hook = setup();
  act(() => hook.result.current.startRecording(""));
  const recognition = FakeRecognition.instances[0];
  act(() => recognition.result("Partial transcript"));
  act(() => recognition.onerror?.({ error }));
  expect(hook.result.current.notice).toContain(expected);
  expect(hook.result.current.notice).toContain(`(${error})`);
  expect(hook.onTranscript).toHaveBeenLastCalledWith("Partial transcript");
  act(() => vi.advanceTimersByTime(15000));
  expect(hook.onAutoSend).not.toHaveBeenCalled();
});

it("explains insecure contexts without starting the microphone", () => {
  vi.stubGlobal("isSecureContext", false);
  const hook = setup();
  act(() => hook.result.current.startRecording(""));
  expect(hook.result.current.notice).toContain("HTTPS");
  expect(FakeRecognition.instances).toHaveLength(0);
  expect(recognitionError("unknown-error")).toContain("(unknown-error)");
});

it("enables replay when local voices arrive later and removes the voice listener on unmount", () => {
  synth.getVoices.mockReturnValue([]);
  const hook = setup();
  act(() => hook.result.current.speakReply("Answer"));
  expect(hook.result.current.canReplay).toBe(false);
  expect(hook.result.current.playbackHint).toContain("No voice is available");
  const refresh = synth.addEventListener.mock.calls[0][1] as () => void;
  synth.getVoices.mockReturnValue([{ localService: true, lang: navigator.language, voiceURI: "late-voice", name: "Installed voice" }]);
  act(() => refresh());
  expect(hook.result.current.canReplay).toBe(true);
  expect(hook.result.current.playbackHint).toBe("");
  act(() => hook.result.current.speakReply(hook.result.current.replay));
  expect(synth.speak).toHaveBeenCalledTimes(1);
  expect(synth.speak.mock.calls[0][0].voice.voiceURI).toBe("late-voice");
  hook.unmount();
  expect(synth.removeEventListener).toHaveBeenCalledWith("voiceschanged", refresh);
});

it("prefers a compatible local voice over online and wrong-language voices", () => {
  const local = { localService: true, lang: navigator.language, voiceURI: "local", name: "Device voice" };
  synth.getVoices.mockReturnValue([
    { localService: false, lang: navigator.language, voiceURI: "remote", name: "Remote", default: true },
    { localService: true, lang: "ja-JP", voiceURI: "japanese", name: "Japanese" },
    local,
  ]);
  const hook = setup();
  act(() => hook.result.current.speakReply("English answer"));
  expect(synth.speak.mock.calls[0][0].voice).toEqual(local);
});

it("disables Play answer in the UI until a compatible voice becomes ready", async () => {
  synth.getVoices.mockReturnValue([]);
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => {
    handlers.onToken("An answer"); handlers.onDone();
  });
  render(<ChatPanel docHash={doc} />);
  const form = screen.getByRole("textbox").closest("form")!;
  vi.spyOn(form, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Question"));
  await act(async () => { vi.advanceTimersByTime(3000); });
  const play = screen.getByRole("button", { name: "Speak" }) as HTMLButtonElement;
  expect(play.disabled).toBe(true);
  expect(screen.queryByRole("combobox", { name: "Answer voice" })).toBeNull();
  fireEvent.click(play);
  expect(synth.speak).not.toHaveBeenCalled();
  synth.getVoices.mockReturnValue([{ localService: true, lang: navigator.language, voiceURI: "ready", name: "Device voice" }]);
  const refresh = synth.addEventListener.mock.calls[0][1] as () => void;
  act(() => refresh());
  expect(play.disabled).toBe(false);
  fireEvent.click(play);
  expect(synth.speak).toHaveBeenCalledTimes(1);
});

it("explains missing language voices without enabling an incompatible one", () => {
  const hook = setup();
  act(() => hook.result.current.speakReply("සිංහල පිළිතුර"));
  expect(hook.result.current.canReplay).toBe(false);
  expect(hook.result.current.playbackHint).toContain("si-LK");
  expect(synth.speak).not.toHaveBeenCalled();
});

it("shows only one playback button and retains replay after stopping online speech", async () => {
  synth.getVoices.mockReturnValue([{ localService: false, lang: navigator.language, voiceURI: "google-en", name: "Google English" }]);
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Answer"); handlers.onDone(); });
  render(<ChatPanel docHash={doc} />);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Question"));
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await act(async () => {});
  expect(synth.speak).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("combobox", { name: "Answer voice" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "Allow online voices" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Speak" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Stop speaking" }));
  expect(synth.cancel).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button", { name: "Speak" }));
  expect(synth.speak).toHaveBeenCalledTimes(2);
  expect(screen.getByText(/online voices are enabled automatically/)).toBeDefined();
});

it("keeps typed chat usable on older Safari without speech EventTarget methods", async () => {
  vi.stubGlobal("speechSynthesis", { getVoices: synth.getVoices, speak: synth.speak, cancel: synth.cancel });
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Typed answer"); handlers.onDone(); });
  render(<ChatPanel docHash={doc} />);
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "Typed question" } });
  fireEvent.click(screen.getByRole("button", { name: "Send message" }));
  await act(async () => {});
  expect(streamChat).toHaveBeenCalledTimes(1);
  expect(screen.getByText("Typed answer")).toBeDefined();
  expect(synth.speak).not.toHaveBeenCalled();
  act(() => vi.advanceTimersByTime(1000));
});

it("falls back to a normal submit event when requestSubmit is unavailable", async () => {
  vi.mocked(streamChat).mockImplementation(async (_request, handlers) => { handlers.onToken("Voice answer"); handlers.onDone(); });
  render(<ChatPanel docHash={doc} />);
  const form = screen.getByRole("textbox").closest("form")!;
  Object.defineProperty(form, "requestSubmit", { value: undefined });
  vi.spyOn(form, "getClientRects").mockReturnValue([{}] as unknown as DOMRectList);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  act(() => FakeRecognition.instances[0].result("Explain this paper"));
  await act(async () => { vi.advanceTimersByTime(3000); });
  expect(streamChat).toHaveBeenCalledTimes(1);
  expect(synth.speak).toHaveBeenCalledTimes(1);
});

it("handles a broken optional voice API without crashing the composer", () => {
  synth.getVoices.mockImplementation(() => { throw new Error("unsupported speech engine"); });
  render(<ChatPanel docHash={doc} />);
  expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: "Start voice question" }));
  expect(screen.getByText(/Listening/)).toBeDefined();
});

it("uses prefixed recognition and recovers when its constructor fails", () => {
  vi.stubGlobal("SpeechRecognition", undefined);
  vi.stubGlobal("webkitSpeechRecognition", FakeRecognition);
  const hook = setup();
  act(() => hook.result.current.startRecording(""));
  expect(FakeRecognition.instances).toHaveLength(1);
  act(() => hook.result.current.cancelRecording());
  vi.stubGlobal("webkitSpeechRecognition", class { constructor() { throw new Error("unavailable"); } });
  act(() => hook.result.current.startRecording(""));
  expect(hook.result.current.listening).toBe(false);
  expect(hook.result.current.notice).toContain("Type your question");
});
