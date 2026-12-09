"use client";

import { useCallback, useEffect, useRef, useState } from "react";

interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: ArrayLike<{ 0: { transcript: string } }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

type SpeechWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

export function spokenText(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/\[\d+(?:[\s,–-]+\d+)*\]/g, "")
    .replace(/[*#`_>~]/g, "")
    .trim();
}

export function recognitionError(error: string): string {
  const messages: Record<string, string> = {
    "not-allowed": "Microphone access was denied. Allow microphone access for this site in your browser and device settings.",
    "service-not-allowed": "Your browser blocked or does not support its speech recognition service. Try another supported browser or type your question.",
    "network": "Your browser could not reach its speech recognition service. Check your connection and whether your browser or network blocks that service.",
    "audio-capture": "Your browser could not capture microphone audio. Check the selected microphone and device permissions, and close other apps using it.",
    "no-speech": "No speech was detected. Check that your microphone is not muted, then tap the mic and speak again.",
    "language-not-supported": "Your browser's speech service does not support the current browser language. Try a supported browser language or type your question.",
    "aborted": "The browser canceled voice input. Tap the mic to try again.",
  };
  return `${messages[error] ?? "Voice recognition failed. Try again or type your question."} (${error}) Any transcript is kept for manual editing and sending.`;
}

export function useVoiceChat({ scopeKey, onTranscript, onAutoSend }: {
  scopeKey: string;
  onTranscript: (text: string) => void;
  onAutoSend: () => boolean;
}) {
  const [listening, setListening] = useState(false);
  const [seconds, setSeconds] = useState<number | null>(null);
  const [notice, setNotice] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [replay, setReplay] = useState("");
  const [allVoices, setAllVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [allowOnlineVoices, setAllowOnlineVoices] = useState(false);
  const allowOnlineRef = useRef(false);
  const [playbackLanguage, setPlaybackLanguage] = useState("");
  const [selectedVoiceURI, setSelectedVoiceURI] = useState("");
  const selectedVoiceRef = useRef(selectedVoiceURI);
  selectedVoiceRef.current = selectedVoiceURI;

  useEffect(() => {
    const synthesis = window.speechSynthesis;
    setPlaybackLanguage(navigator.language || "en-US");
    if (!synthesis) return;
    const refresh = () => setAllVoices(synthesis.getVoices());
    refresh();
    synthesis.addEventListener("voiceschanged", refresh);
    return () => synthesis.removeEventListener("voiceschanged", refresh);
  }, []);

  const languageCode = (lang: string) => lang.toLowerCase().replace(/_/g, "-").split("-")[0];
  const allowedVoices = allVoices.filter((voice) => voice.localService || allowOnlineVoices);
  const compatibleVoices = allowedVoices.filter((voice) => languageCode(voice.lang) === languageCode(playbackLanguage));
  const chosenVoice = compatibleVoices.find((voice) => voice.voiceURI === selectedVoiceURI)
    ?? compatibleVoices.find((voice) => voice.localService) ?? compatibleVoices.find((voice) => voice.default) ?? compatibleVoices[0];
  const canReplay = Boolean(chosenVoice) && !listening && !speaking;
  const playbackHint = !replay ? "" : chosenVoice
    ? "A compatible voice is ready. Tap Play answer."
    : !allowOnlineVoices && allVoices.some((voice) => !voice.localService && languageCode(voice.lang) === languageCode(playbackLanguage))
      ? "Only online voices are available for this language. Enable Allow online voices to use them, or install a local voice."
      : allowedVoices.length === 0
        ? "No permitted voices are available. Enable a speech voice in your device settings, then reload this page."
        : `No permitted voice supports ${playbackLanguage}. Enable a voice for that language in your device settings, then reload.`;

  const recognitionRef = useRef<Recognition | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const voiceDraftRef = useRef(false);
  const originalInputRef = useRef("");
  const currentScopeRef = useRef(scopeKey);
  currentScopeRef.current = scopeKey;
  const callbacks = useRef({ onTranscript, onAutoSend });
  callbacks.current = { onTranscript, onAutoSend };

  const clearCountdown = useCallback(() => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
    setSeconds(null);
  }, []);

  const stopSpeaking = useCallback(() => {
    if (utteranceRef.current) {
      utteranceRef.current.onend = null;
      utteranceRef.current.onerror = null;
      utteranceRef.current = null;
      window.speechSynthesis?.cancel();
    }
    setSpeaking(false);
    setReplay("");
  }, []);

  const changeOnlineVoices = (allowed: boolean) => {
    allowOnlineRef.current = allowed;
    setAllowOnlineVoices(allowed);
    if (!allowed && utteranceRef.current?.voice?.localService === false) {
      stopSpeaking();
      setNotice("Online voice playback stopped.");
    }
  };

  const cancelRecording = useCallback((restoreInput = true) => {
    const recognition = recognitionRef.current;
    recognitionRef.current = null;
    if (recognition) {
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.abort();
      if (restoreInput) callbacks.current.onTranscript(originalInputRef.current);
    }
    setListening(false);
    clearCountdown();
  }, [clearCountdown]);

  useEffect(() => {
    voiceDraftRef.current = false;
    setNotice("");
    const pause = () => {
      if (document.hidden) {
        cancelRecording(false);
        stopSpeaking();
      }
    };
    document.addEventListener("visibilitychange", pause);
    return () => {
      document.removeEventListener("visibilitychange", pause);
      cancelRecording(false);
      stopSpeaking();
    };
  }, [scopeKey, cancelRecording, stopSpeaking]);

  const startRecording = (input: string) => {
    if (recognitionRef.current) return;
    clearCountdown();
    stopSpeaking();
    setNotice("");
    setPlaybackLanguage(navigator.language || "en-US");
    window.speechSynthesis?.getVoices();
    if (window.isSecureContext === false) {
      setNotice("Voice input requires HTTPS or localhost. Open the HTTPS version of this site, or type your question.");
      return;
    }
    const browser = window as SpeechWindow;
    const Constructor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
    if (!Constructor) {
      setNotice("Voice input is not supported in this browser. You can still type your question.");
      return;
    }
    const recognition = new Constructor();
    originalInputRef.current = input;
    recognitionRef.current = recognition;
    recognition.lang = navigator.language || "en-US";
    recognition.continuous = true;
    recognition.interimResults = true;
    let transcript = "";
    recognition.onresult = (event) => {
      if (recognitionRef.current !== recognition) return;
      transcript = Array.from(event.results, (result) => result[0].transcript).join(" ").trim();
      const text = [input.trim(), transcript].filter(Boolean).join(" ");
      callbacks.current.onTranscript(text);
      clearCountdown();
      if (!transcript) return;
      voiceDraftRef.current = true;
      if (text.length > 2000) {
        setNotice("Transcript exceeds 2000 characters. Shorten it and send manually.");
        return;
      }
      // shortcut: silence follows recognition updates; use audio activity detection if timing proves inaccurate.
      const deadline = Date.now() + 3000;
      setSeconds(3);
      timerRef.current = setInterval(() => {
        const remaining = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
        if (remaining > 0) {
          setSeconds(remaining);
        } else {
          cancelRecording(false);
          if (document.hidden || !callbacks.current.onAutoSend()) {
            setNotice("Automatic send was canceled. Your transcript is ready to send manually.");
          }
        }
      }, 250);
    };
    recognition.onerror = (event) => {
      if (recognitionRef.current !== recognition) return;
      clearCountdown();
      recognitionRef.current = null;
      recognition.onresult = null;
      recognition.onend = null;
      recognition.onerror = null;
      recognition.abort();
      setListening(false);
      setNotice(recognitionError(event.error));
    };
    recognition.onend = () => {
      if (recognitionRef.current !== recognition) return;
      recognitionRef.current = null;
      setListening(false);
      if (!transcript) {
        clearCountdown();
        setNotice("No speech was detected. Try again or type your question.");
      }
    };
    try {
      setListening(true);
      recognition.start();
    } catch (error) {
      recognitionRef.current = null;
      setListening(false);
      setNotice(error instanceof DOMException
        ? recognitionError(error.name === "NotAllowedError" ? "not-allowed" : error.name)
        : "Could not start the microphone. Check your browser permissions and try again.");
    }
  };

  const speakReply = (answer: string) => {
    if (scopeKey !== currentScopeRef.current) return;
    stopSpeaking();
    const text = spokenText(answer);
    if (!text) return;
    if (!window.speechSynthesis || typeof window.SpeechSynthesisUtterance !== "function") {
      setNotice("Speech playback is unavailable in this browser. Your answer is shown in the chat.");
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = /[\u0D80-\u0DFF]/.test(text) ? "si-LK" : navigator.language || "en-US";
    setPlaybackLanguage(utterance.lang);
    const voices = window.speechSynthesis.getVoices();
    setAllVoices(voices);
    const compatible = voices.filter((voice) => (voice.localService || allowOnlineRef.current)
      && languageCode(voice.lang) === languageCode(utterance.lang));
    const playbackVoice = compatible.find((voice) => voice.voiceURI === selectedVoiceRef.current)
      ?? compatible.find((voice) => voice.localService) ?? compatible.find((voice) => voice.default) ?? compatible[0];
    if (!playbackVoice) {
      setReplay(answer);
      setNotice("");
      return;
    }
    utterance.voice = playbackVoice;
    utteranceRef.current = utterance;
    utterance.onend = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeaking(false);
    };
    utterance.onerror = () => {
      if (utteranceRef.current !== utterance) return;
      utteranceRef.current = null;
      setSpeaking(false);
      setReplay(answer);
      setNotice("Automatic playback was blocked or interrupted. Tap Play answer to try again.");
    };
    try {
      setNotice("");
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
    } catch {
      utteranceRef.current = null;
      setSpeaking(false);
      setReplay(answer);
      setNotice("Automatic playback could not start. Tap Play answer to try again.");
    }
  };

  return {
    listening, seconds, notice, speaking, replay, voiceDraftRef,
    allowOnlineVoices, setAllowOnlineVoices: changeOnlineVoices,
    compatibleVoices, selectedVoiceURI: chosenVoice?.voiceURI ?? "", setSelectedVoiceURI,
    canReplay, playbackHint,
    startRecording, stopRecording: () => recognitionRef.current?.stop(),
    cancelRecording, cancelAutoSend: () => cancelRecording(false), stopSpeaking, speakReply,
  };
}
