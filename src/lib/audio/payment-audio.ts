/**
 * FacePay Soundbox — Web Audio & Speech Synthesis Engine
 *
 * Designed specifically for Store Owner Portal and POS checkouts.
 * Generates an original 3-tone electronic digital confirmation chime via Web Audio API,
 * followed by natural voice announcements via Web Speech API.
 *
 * Architectural Features:
 * - Single FIFO playback queue serializing chime and speech with zero overlap
 * - Collapsing rule: if >5 events pending, collapses older ones into "{n} more payments received"
 * - Deduplication via Set + sessionStorage + BroadcastChannel
 * - Multi-tab leader coordination via Web Locks API / lease locks (only leader tab plays audio)
 * - 60-second stale-event filter (missed events render toast silently)
 * - Safe user gesture unlock for both AudioContext and SpeechSynthesis
 * - Strong utterance reference holding to defeat Chrome GC bug
 * - Rate ~0.9, pitch 1.0, length-based failsafe timeout, Indian English voice priority
 */

import {
  amountMinorToWords,
  buildPaymentSuccessSentence,
  buildRecognitionSentence,
  NameStyle,
} from "./amount-to-words";

// ============================================================================
// Types
// ============================================================================

export type SpeechState = "off" | "enabled" | "needs_activation" | "unavailable";

export interface PaymentAudioPayload {
  eventId: string;
  amountMinor: number;
  customerName?: string | null;
  currency?: string;
  timestamp?: string;
}

export interface RecognitionAudioPayload {
  sessionId: string;
  customerName?: string | null;
}

type QueueItem =
  | {
      type: "payment";
      payload: PaymentAudioPayload;
      volume: number;
      voiceEnabled: boolean;
      nameStyle: NameStyle;
      preferredVoiceUri?: string;
    }
  | {
      type: "recognition";
      payload: RecognitionAudioPayload;
      volume: number;
      nameStyle: NameStyle;
      preferredVoiceUri?: string;
    }
  | {
      type: "collapsed";
      count: number;
      volume: number;
      preferredVoiceUri?: string;
    }
  | {
      type: "test_chime";
      volume: number;
    }
  | {
      type: "test_voice";
      volume: number;
      preferredVoiceUri?: string;
    };

// ============================================================================
// Deduplication & Storage Keys
// ============================================================================

const PLAYED_TX_KEY = "facepay_soundbox_played_txs";
const RECOGNIZED_SESSIONS_KEY = "facepay_soundbox_recognized_sessions";
const MAX_TRACKED_TX = 500;
const STALE_EVENT_THRESHOLD_MS = 60 * 1000; // 60 seconds

const memoryPlayedSet = new Set<string>();
const memoryRecognizedSet = new Set<string>();

export function resetMemoryPlayedSetForTesting() {
  memoryPlayedSet.clear();
  memoryRecognizedSet.clear();
  queue = [];
  isProcessingQueue = false;
  activeUtterance = null;
}

function getStoredPlayedIds(): Set<string> {
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") {
    return memoryPlayedSet;
  }
  try {
    const raw = sessionStorage.getItem(PLAYED_TX_KEY);
    if (!raw) return memoryPlayedSet;
    const arr = JSON.parse(raw);
    const set = new Set(Array.isArray(arr) ? arr : []);
    memoryPlayedSet.forEach((id) => set.add(id));
    return set;
  } catch {
    return memoryPlayedSet;
  }
}

function persistPlayedId(id: string) {
  if (!id) return;
  memoryPlayedSet.add(id);
  if (typeof window === "undefined" || typeof sessionStorage === "undefined") return;
  try {
    const set = getStoredPlayedIds();
    set.add(id);
    const arr = Array.from(set).slice(-MAX_TRACKED_TX);
    sessionStorage.setItem(PLAYED_TX_KEY, JSON.stringify(arr));
  } catch {}
}

export function isTransactionPlayed(id?: string | null): boolean {
  if (!id) return false;
  return getStoredPlayedIds().has(id);
}

export function isSessionRecognized(sessionId?: string | null): boolean {
  if (!sessionId) return false;
  return memoryRecognizedSet.has(sessionId);
}

export function markSessionRecognized(sessionId?: string | null) {
  if (sessionId) memoryRecognizedSet.add(sessionId);
}

// ============================================================================
// Multi-Tab Coordination (BroadcastChannel & Leader Lock)
// ============================================================================

const TAB_ID = typeof crypto !== "undefined" && "randomUUID" in crypto
  ? crypto.randomUUID()
  : `tab_${Math.random().toString(36).substring(2, 9)}`;

let broadcastChannel: BroadcastChannel | null = null;
if (typeof window !== "undefined" && typeof BroadcastChannel !== "undefined") {
  try {
    broadcastChannel = new BroadcastChannel("facepay_soundbox_channel");
    broadcastChannel.onmessage = (event) => {
      if (event.data?.type === "TX_SOUND_PLAYED" && event.data.id) {
        persistPlayedId(event.data.id);
      }
    };
  } catch {}
}

export function notifyTabPlayed(id: string) {
  persistPlayedId(id);
  try {
    broadcastChannel?.postMessage({ type: "TX_SOUND_PLAYED", id });
  } catch {}
}

/**
 * Executes an action under multi-tab leader exclusivity.
 * Uses navigator.locks when available; falls back to single-execution.
 */
async function runWithTabLeaderLock<T>(action: () => Promise<T>): Promise<T | null> {
  if (typeof window === "undefined") return action();

  if (typeof navigator !== "undefined" && "locks" in navigator && navigator.locks) {
    try {
      return await navigator.locks.request(
        "facepay_soundbox_audio_leader",
        { ifAvailable: true },
        async (lock) => {
          if (!lock) {
            // Another tab is actively holding the audio lock
            return null;
          }
          return await action();
        },
      );
    } catch {
      return await action();
    }
  }

  // Fallback for browsers without Web Locks
  return await action();
}

// ============================================================================
// Web Audio API Synthesis Engine (Chime)
// ============================================================================

let audioCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  if (!audioCtx || audioCtx.state === "closed") {
    audioCtx = new AudioCtx();
  }
  return audioCtx;
}

export async function unlockAudioContext(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    return ctx.state === "running";
  } catch {
    return false;
  }
}

/**
 * Synthesizes the signature FacePay 3-tone ascending digital confirmation chime.
 * Note 1: D5 (587.33 Hz) — 0.22s
 * Note 2: A5 (880.00 Hz) — 0.22s
 * Note 3: D6 (1174.66 Hz) — 0.85s (warm exponential bell decay)
 */
export function playFacePaySuccessSound(volume = 0.85): Promise<void> {
  return new Promise((resolve) => {
    const ctx = getAudioContext();
    if (!ctx) {
      resolve();
      return;
    }

    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    const clampedVolume = Math.max(0.01, Math.min(1.0, volume));

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(clampedVolume, now);
    masterGain.connect(ctx.destination);

    const notes: [number, number, number, number][] = [
      [587.33, 0.00, 0.22, 0.65], // D5
      [880.00, 0.15, 0.22, 0.8], // A5
      [1174.66, 0.30, 0.9, 1.0], // D6
    ];

    notes.forEach(([freq, offset, duration, noteGain]) => {
      const startTime = now + offset;
      const stopTime = startTime + duration;

      const osc1 = ctx.createOscillator();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, startTime);

      const osc2 = ctx.createOscillator();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(freq * 2, startTime);

      const gain1 = ctx.createGain();
      gain1.gain.setValueAtTime(0.0001, startTime);
      gain1.gain.linearRampToValueAtTime(noteGain * 0.8, startTime + 0.008);
      gain1.gain.exponentialRampToValueAtTime(0.0001, stopTime);

      const gain2 = ctx.createGain();
      gain2.gain.setValueAtTime(0.0001, startTime);
      gain2.gain.linearRampToValueAtTime(noteGain * 0.18, startTime + 0.008);
      gain2.gain.exponentialRampToValueAtTime(0.0001, stopTime);

      osc1.connect(gain1);
      gain1.connect(masterGain);

      osc2.connect(gain2);
      gain2.connect(masterGain);

      osc1.start(startTime);
      osc2.start(startTime);
      osc1.stop(stopTime + 0.05);
      osc2.stop(stopTime + 0.05);
    });

    // Total chime duration: 1.25s
    setTimeout(() => {
      resolve();
    }, 1250);
  });
}

// ============================================================================
// Web Speech API Synthesis Engine
// ============================================================================

// Strong module-level reference preventing Chrome Garbage Collection bug from cutting off onend
let activeUtterance: SpeechSynthesisUtterance | null = null;

let isSpeechSynthesisUnlocked = false;

export function checkSpeechSupport(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window && "SpeechSynthesisUtterance" in window;
}

/**
 * Unlocks speech synthesis inside the user gesture handler (speaks volume 0 silent utterance).
 */
export async function unlockSpeechSynthesis(): Promise<boolean> {
  if (!checkSpeechSupport()) return false;

  return new Promise((resolve) => {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }

      const silent = new SpeechSynthesisUtterance("");
      silent.volume = 0;
      silent.onend = () => {
        isSpeechSynthesisUnlocked = true;
        resolve(true);
      };
      silent.onerror = () => {
        isSpeechSynthesisUnlocked = true;
        resolve(true);
      };

      window.speechSynthesis.speak(silent);

      setTimeout(() => {
        isSpeechSynthesisUnlocked = true;
        resolve(true);
      }, 200);
    } catch {
      resolve(false);
    }
  });
}

export function isSpeechUnlocked(): boolean {
  return isSpeechSynthesisUnlocked;
}

/**
 * Retrieves loaded speech voices, waiting for voiceschanged if necessary
 */
export async function getSpeechVoices(): Promise<SpeechSynthesisVoice[]> {
  if (!checkSpeechSupport()) return [];

  const existing = window.speechSynthesis.getVoices();
  if (existing && existing.length > 0) {
    return existing;
  }

  return new Promise((resolve) => {
    let resolved = false;
    const timeout = setTimeout(() => {
      if (!resolved) {
        resolved = true;
        resolve(window.speechSynthesis.getVoices() || []);
      }
    }, 1000);

    const onVoices = () => {
      if (!resolved) {
        resolved = true;
        clearTimeout(timeout);
        window.speechSynthesis.removeEventListener("voiceschanged", onVoices);
        resolve(window.speechSynthesis.getVoices() || []);
      }
    };

    window.speechSynthesis.addEventListener("voiceschanged", onVoices);
  });
}

/**
 * Selects preferred English voice:
 * 1. lang en-IN
 * 2. Known Indian English voice names (Neerja, Prabhat, Heera, Ravi, India)
 * 3. Any en-* voice
 * 4. Browser default voice
 */
export function selectBestVoice(
  voices: SpeechSynthesisVoice[],
  preferredVoiceUri?: string,
): SpeechSynthesisVoice | undefined {
  if (!voices || voices.length === 0) return undefined;

  if (preferredVoiceUri) {
    const found = voices.find((v) => v.voiceURI === preferredVoiceUri);
    if (found) return found;
  }

  // 1. lang en-IN
  const enIn = voices.find((v) => v.lang.toLowerCase() === "en-in" || v.lang.toLowerCase().replace("_", "-") === "en-in");
  if (enIn) return enIn;

  // 2. Known Indian English voice names
  const indianKeywords = ["neerja", "prabhat", "heera", "ravi", "india"];
  const indianNameVoice = voices.find((v) =>
    indianKeywords.some((kw) => v.name.toLowerCase().includes(kw)),
  );
  if (indianNameVoice) return indianNameVoice;

  // 3. Any English voice
  const anyEn =
    voices.find((v) => v.lang.toLowerCase().startsWith("en-gb")) ||
    voices.find((v) => v.lang.toLowerCase().startsWith("en-us")) ||
    voices.find((v) => v.lang.toLowerCase().startsWith("en"));
  if (anyEn) return anyEn;

  // 4. Default voice
  return voices.find((v) => v.default) || voices[0];
}

/**
 * Speaks an announcement string with Chrome-failsafe timeout and error handling.
 */
export async function speakSpeechSentence(
  text: string,
  volume = 0.85,
  preferredVoiceUri?: string,
): Promise<void> {
  if (!checkSpeechSupport() || !text) return;

  const voices = await getSpeechVoices();
  const selectedVoice = selectBestVoice(voices, preferredVoiceUri);

  return new Promise((resolve) => {
    try {
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      activeUtterance = utterance;

      utterance.volume = Math.max(0.1, Math.min(1.0, volume));
      utterance.rate = 0.92; // Natural, steady cadence
      utterance.pitch = 1.0;

      if (selectedVoice) {
        utterance.voice = selectedVoice;
        utterance.lang = selectedVoice.lang;
      } else {
        utterance.lang = "en-IN";
      }

      // Failsafe timeout based on text length: ~85ms per character, minimum 2.8s
      const failsafeMs = Math.max(2800, text.length * 85);
      const failsafeTimer = setTimeout(() => {
        activeUtterance = null;
        resolve();
      }, failsafeMs);

      utterance.onend = () => {
        clearTimeout(failsafeTimer);
        activeUtterance = null;
        resolve();
      };

      utterance.onerror = (e) => {
        clearTimeout(failsafeTimer);
        activeUtterance = null;
        console.warn("[FacePay Speech] Speech error handled non-blockingly:", e.error);
        resolve();
      };

      window.speechSynthesis.speak(utterance);
    } catch (err) {
      activeUtterance = null;
      console.warn("[FacePay Speech] Speak exception ignored:", err);
      resolve();
    }
  });
}

// ============================================================================
// Single Sequential FIFO Audio Queue
// ============================================================================

let queue: QueueItem[] = [];
let isProcessingQueue = false;

async function processQueueItem(item: QueueItem): Promise<void> {
  if (item.type === "payment") {
    // 1. Chime
    await playFacePaySuccessSound(item.volume);

    // 2. Voice announcement (if enabled)
    if (item.voiceEnabled && item.payload.amountMinor > 0) {
      await new Promise((r) => setTimeout(r, 160));
      const sentence = buildPaymentSuccessSentence(
        item.payload.amountMinor,
        item.payload.customerName,
        item.nameStyle,
        item.payload.currency || "INR",
      );
      await speakSpeechSentence(sentence, item.volume, item.preferredVoiceUri);
    }
  } else if (item.type === "recognition") {
    // Recognition only speaks (no chime)
    const sentence = buildRecognitionSentence(item.payload.customerName, item.nameStyle);
    await speakSpeechSentence(sentence, item.volume, item.preferredVoiceUri);
  } else if (item.type === "collapsed") {
    await playFacePaySuccessSound(item.volume);
    await new Promise((r) => setTimeout(r, 160));
    const sentence = `${item.count} more payments received.`;
    await speakSpeechSentence(sentence, item.volume, item.preferredVoiceUri);
  } else if (item.type === "test_chime") {
    await playFacePaySuccessSound(item.volume);
  } else if (item.type === "test_voice") {
    await playFacePaySuccessSound(item.volume);
    await new Promise((r) => setTimeout(r, 160));
    const sentence = "Payment of five hundred rupees completed successfully by Sample Customer.";
    await speakSpeechSentence(sentence, item.volume, item.preferredVoiceUri);
  }
}

async function pumpQueue(): Promise<void> {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  try {
    while (queue.length > 0) {
      // Check collapsing rule: if queue > 5 items, collapse older ones
      if (queue.length > 5) {
        const excess = queue.length - 2;
        queue.splice(0, excess);
        const collapseItem: QueueItem = {
          type: "collapsed",
          count: excess,
          volume: 0.85,
        };
        queue.unshift(collapseItem);
      }

      const item = queue.shift();
      if (item) {
        await processQueueItem(item);
      }
    }
  } finally {
    isProcessingQueue = false;
  }
}

// ============================================================================
// Public Audio API
// ============================================================================

/**
 * Enqueues a verified payment notification into the audio pipeline.
 * Evaluates stale-event rule (60s) and multi-tab leader exclusivity.
 */
export async function enqueuePaymentAudio(
  payload: PaymentAudioPayload,
  volume = 0.85,
  voiceEnabled = true,
  nameStyle: NameStyle = "full",
  preferredVoiceUri?: string,
): Promise<boolean> {
  // Stale event rule: events older than 60 seconds are skipped for audio
  if (payload.timestamp) {
    const eventTime = new Date(payload.timestamp).getTime();
    if (!isNaN(eventTime) && Date.now() - eventTime > STALE_EVENT_THRESHOLD_MS) {
      notifyTabPlayed(payload.eventId);
      return false;
    }
  }

  // Deduplication check
  if (isTransactionPlayed(payload.eventId)) {
    return false;
  }

  // Mark played across tabs
  notifyTabPlayed(payload.eventId);

  // Multi-tab leader execution: Only the active leader tab queues the audio
  const result = await runWithTabLeaderLock(async () => {
    queue.push({
      type: "payment",
      payload,
      volume,
      voiceEnabled,
      nameStyle,
      preferredVoiceUri,
    });
    void pumpQueue();
    return true;
  });

  return result === true;
}

/**
 * Enqueues a verified customer recognition voice announcement.
 */
export async function enqueueRecognitionAudio(
  payload: RecognitionAudioPayload,
  volume = 0.85,
  nameStyle: NameStyle = "full",
  preferredVoiceUri?: string,
): Promise<boolean> {
  if (isSessionRecognized(payload.sessionId)) {
    return false;
  }
  markSessionRecognized(payload.sessionId);

  const result = await runWithTabLeaderLock(async () => {
    queue.push({
      type: "recognition",
      payload,
      volume,
      nameStyle,
      preferredVoiceUri,
    });
    void pumpQueue();
    return true;
  });

  return result === true;
}

/**
 * Plays a test chime (user settings)
 */
export async function playTestChime(volume = 0.85): Promise<void> {
  queue.push({ type: "test_chime", volume });
  void pumpQueue();
}

/**
 * Plays a test voice announcement with sample text (user settings)
 */
export async function playTestVoiceAnnouncement(
  volume = 0.85,
  preferredVoiceUri?: string,
): Promise<void> {
  queue.push({ type: "test_voice", volume, preferredVoiceUri });
  void pumpQueue();
}

/**
 * Backwards compatibility helper for existing test suites
 */
export function formatAmountForSpeech(rupees: number): string {
  if (!rupees || isNaN(rupees)) return "Payment received.";
  const minor = Math.round(rupees * 100);
  return `Payment received. ${amountMinorToWords(minor)}.`;
}

export function queuePaymentNotification(
  rupees: number,
  volume = 0.85,
  voiceEnabled = true,
): Promise<void> {
  const dummyPayload: PaymentAudioPayload = {
    eventId: `test_${Math.random()}`,
    amountMinor: Math.round(rupees * 100),
    customerName: "Sample Customer",
  };
  return enqueuePaymentAudio(dummyPayload, volume, voiceEnabled).then(() => {});
}
