/**
 * FacePay Soundbox — Web Audio & Speech Synthesis Engine
 * 
 * Generates an original, pleasant 3-tone electronic digital confirmation chime
 * using the Web Audio API (OscillatorNode, GainNode, AudioContext).
 * Designed specifically for laptop built-in speakers.
 * 
 * Features:
 * - Pure programmatic synthesis (zero external audio file dependency)
 * - Safe user-gesture audio unlock handling
 * - Sequential queue for rapid burst payments
 * - Deduplication via Set + sessionStorage
 * - Multi-tab coordination via BroadcastChannel
 * - Optional voice announcement via window.speechSynthesis
 */

// Bounded deduplication set
const PLAYED_TX_KEY = "facepay_soundbox_played_txs";
const MAX_TRACKED_TX = 500;
const memoryPlayedSet = new Set<string>();

export function resetMemoryPlayedSetForTesting() {
  memoryPlayedSet.clear();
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

// Multi-tab coordination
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

export function isTransactionPlayed(id: string): boolean {
  if (!id) return false;
  return getStoredPlayedIds().has(id);
}

// Global AudioContext singleton
let audioCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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
 * Synthesizes the signature FacePay 3-tone ascending digital chime.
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

    // Master volume gain
    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(clampedVolume, now);
    masterGain.connect(ctx.destination);

    // Chime notes: [frequency, startTimeOffset, duration, peakGain]
    const notes: [number, number, number, number][] = [
      [587.33, 0.00, 0.22, 0.65],  // D5
      [880.00, 0.15, 0.22, 0.80],  // A5
      [1174.66, 0.30, 0.90, 1.00], // D6
    ];

    notes.forEach(([freq, offset, duration, noteGain]) => {
      const startTime = now + offset;
      const stopTime = startTime + duration;

      // Primary sine oscillator (clean pure fundamental)
      const osc1 = ctx.createOscillator();
      osc1.type = "sine";
      osc1.frequency.setValueAtTime(freq, startTime);

      // Secondary triangle oscillator (subtle harmonic warmth for laptop speakers)
      const osc2 = ctx.createOscillator();
      osc2.type = "triangle";
      osc2.frequency.setValueAtTime(freq * 2, startTime); // 1 octave overtone

      // Gain envelope for primary
      const gain1 = ctx.createGain();
      gain1.gain.setValueAtTime(0.0001, startTime);
      gain1.gain.linearRampToValueAtTime(noteGain * 0.8, startTime + 0.008); // 8ms attack
      gain1.gain.exponentialRampToValueAtTime(0.0001, stopTime);

      // Gain envelope for secondary harmonic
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

    // Resolve after the total chime duration (~1.25s)
    setTimeout(() => {
      resolve();
    }, 1250);
  });
}

/**
 * Converts a numeric amount to standard speech text (e.g. 500 -> "Five hundred rupees")
 */
export function formatAmountForSpeech(rupees: number): string {
  if (!rupees || isNaN(rupees)) return "Payment received.";
  const formatted = Math.round(rupees) === rupees ? String(rupees) : rupees.toFixed(2);
  return `Payment received. ${formatted} rupees.`;
}

/**
 * Synthesizes voice announcement using window.speechSynthesis
 */
export function playVoiceAnnouncement(rupees: number, volume = 0.85): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      resolve();
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const text = formatAmountForSpeech(rupees);
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.volume = Math.max(0.1, Math.min(1.0, volume));
      utterance.rate = 1.05;
      utterance.pitch = 1.0;

      // Prefer Indian English voice or standard English voice if available
      const voices = window.speechSynthesis.getVoices();
      const preferred =
        voices.find((v) => v.lang === "en-IN") ||
        voices.find((v) => v.lang.startsWith("en-GB")) ||
        voices.find((v) => v.lang.startsWith("en-US")) ||
        voices.find((v) => v.lang.startsWith("en"));

      if (preferred) {
        utterance.voice = preferred;
      }

      utterance.onend = () => resolve();
      utterance.onerror = () => resolve();

      // Guard against hanging speech synthesis
      setTimeout(() => resolve(), 3500);

      window.speechSynthesis.speak(utterance);
    } catch {
      resolve();
    }
  });
}

// Sequential playback queue to serialize rapid consecutive payments
let playbackPromise: Promise<void> = Promise.resolve();

export function queuePaymentNotification(
  rupees: number,
  volume = 0.85,
  voiceEnabled = true,
): Promise<void> {
  playbackPromise = playbackPromise
    .then(async () => {
      // 1. Play the signature FacePay confirmation chime
      await playFacePaySuccessSound(volume);

      // 2. Play the optional Paytm-style voice announcement
      if (voiceEnabled && rupees > 0) {
        await new Promise((r) => setTimeout(r, 150));
        await playVoiceAnnouncement(rupees, volume);
      }
    })
    .catch((err) => {
      console.warn("[FacePay Audio] Playback error ignored:", err);
    });

  return playbackPromise;
}
