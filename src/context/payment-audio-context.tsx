"use client";
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
} from "react";
import {
  unlockAudioContext,
  unlockSpeechSynthesis,
  checkSpeechSupport,
  getSpeechVoices,
  enqueuePaymentAudio,
  enqueueRecognitionAudio,
  playTestChime,
  playTestVoiceAnnouncement as playTestVoice,
  isTransactionPlayed,
  notifyTabPlayed,
  PaymentAudioPayload,
  RecognitionAudioPayload,
  SpeechState,
} from "@/lib/audio/payment-audio";
import { NameStyle } from "@/lib/audio/amount-to-words";

export interface PaymentSuccessNotification {
  paymentId: string;
  transactionId?: string;
  orderId?: string;
  amountRupees: number;
  amountMinor: number;
  receiptNumber: string;
  storeName: string;
  timestamp: string;
  customerName?: string;
}

interface PaymentAudioContextType {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  recognitionVoiceEnabled: boolean;
  nameStyle: NameStyle;
  volume: number;
  audioUnlocked: boolean;
  needsActivation: boolean;
  speechState: SpeechState;
  availableVoices: SpeechSynthesisVoice[];
  selectedVoiceUri: string | undefined;
  settingsOpen: boolean;
  activeNotification: PaymentSuccessNotification | null;

  enableSound: () => Promise<boolean>;
  disableSound: () => void;
  toggleSound: () => Promise<void>;
  setVolume: (v: number) => void;
  setVoiceEnabled: (on: boolean) => void;
  setRecognitionVoiceEnabled: (on: boolean) => void;
  setNameStyle: (style: NameStyle) => void;
  setSelectedVoiceUri: (uri: string | undefined) => void;
  playTestSound: () => Promise<void>;
  playTestVoiceAnnouncement: () => Promise<void>;
  dismissNotification: () => void;
  setSettingsOpen: (open: boolean) => void;
  handlePaymentSucceededEvent: (data: Record<string, unknown>, currentUserId?: string) => void;
  handleCustomerRecognizedEvent: (data: Record<string, unknown>, currentUserId?: string) => void;
}

const PaymentAudioContext = createContext<PaymentAudioContextType | null>(null);

const LS_SOUND_ENABLED = "facepay_soundbox_enabled";
const LS_VOICE_ENABLED = "facepay_soundbox_voice";
const LS_RECOGNITION_ENABLED = "facepay_soundbox_recognition";
const LS_NAME_STYLE = "facepay_soundbox_name_style";
const LS_VOLUME = "facepay_soundbox_volume";
const LS_VOICE_URI = "facepay_soundbox_voice_uri";

export function PaymentAudioProvider({ children }: { children: React.ReactNode }) {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabledState] = useState<boolean>(true);
  const [recognitionVoiceEnabled, setRecognitionVoiceEnabledState] = useState<boolean>(false);
  const [nameStyle, setNameStyleState] = useState<NameStyle>("full");
  const [volume, setVolumeState] = useState<number>(0.85);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [speechUnlocked, setSpeechUnlocked] = useState<boolean>(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceUri, setSelectedVoiceUriState] = useState<string | undefined>(undefined);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [activeNotification, setActiveNotification] = useState<PaymentSuccessNotification | null>(null);

  const notificationTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const speechSupported = checkSpeechSupport();
  const needsActivation =
    soundEnabled && (!audioUnlocked || (voiceEnabled && speechSupported && !speechUnlocked));

  // Compute honest speech status
  const speechState: SpeechState = !speechSupported
    ? "unavailable"
    : !soundEnabled || !voiceEnabled
      ? "off"
      : audioUnlocked && speechUnlocked
        ? "enabled"
        : "needs_activation";

  // Load preferences from localStorage on client mount
  useEffect(() => {
    try {
      const storedSound = localStorage.getItem(LS_SOUND_ENABLED);
      if (storedSound !== null) setSoundEnabled(storedSound === "true");

      const storedVoice = localStorage.getItem(LS_VOICE_ENABLED);
      if (storedVoice !== null) setVoiceEnabledState(storedVoice !== "false");

      const storedRecog = localStorage.getItem(LS_RECOGNITION_ENABLED);
      if (storedRecog !== null) setRecognitionVoiceEnabledState(storedRecog === "true");

      const storedStyle = localStorage.getItem(LS_NAME_STYLE) as NameStyle;
      if (storedStyle === "full" || storedStyle === "first" || storedStyle === "none") {
        setNameStyleState(storedStyle);
      }

      const storedVol = localStorage.getItem(LS_VOLUME);
      if (storedVol !== null) {
        const v = parseFloat(storedVol);
        if (!isNaN(v) && v >= 0 && v <= 1) setVolumeState(v);
      }

      const storedVoiceUri = localStorage.getItem(LS_VOICE_URI);
      if (storedVoiceUri) setSelectedVoiceUriState(storedVoiceUri);
    } catch {}

    // Populate voices asynchronously
    void getSpeechVoices().then((voices) => {
      setAvailableVoices(voices);
    });
  }, []);

  // Dismiss notification helper
  const dismissNotification = useCallback(() => {
    if (notificationTimeoutRef.current) {
      clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = null;
    }
    setActiveNotification(null);
  }, []);

  // Enable payment sound (Single user interaction unlock for both AudioContext and Speech)
  const enableSound = useCallback(async (): Promise<boolean> => {
    const audioOk = await unlockAudioContext();
    const speechOk = checkSpeechSupport() ? await unlockSpeechSynthesis() : false;

    setAudioUnlocked(audioOk);
    setSpeechUnlocked(speechOk);
    setSoundEnabled(true);

    try {
      localStorage.setItem(LS_SOUND_ENABLED, "true");
    } catch {}

    // Only play test confirmation chime when browser unlocked AudioContext
    if (audioOk) {
      try {
        await playTestChime(volume);
      } catch {}
    }

    return audioOk && (!voiceEnabled || !checkSpeechSupport() || speechOk);
  }, [volume, voiceEnabled]);

  // Disable sound
  const disableSound = useCallback(() => {
    setSoundEnabled(false);
    try {
      localStorage.setItem(LS_SOUND_ENABLED, "false");
    } catch {}
  }, []);

  const toggleSound = useCallback(async () => {
    if (soundEnabled && !needsActivation) {
      disableSound();
    } else {
      await enableSound();
    }
  }, [soundEnabled, needsActivation, disableSound, enableSound]);

  // Volume setter
  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0.0, Math.min(1.0, v));
    setVolumeState(clamped);
    try {
      localStorage.setItem(LS_VOLUME, String(clamped));
    } catch {}
  }, []);

  // Voice toggle setter
  const setVoiceEnabled = useCallback((on: boolean) => {
    setVoiceEnabledState(on);
    try {
      localStorage.setItem(LS_VOICE_ENABLED, on ? "true" : "false");
    } catch {}
  }, []);

  // Recognition voice setter (default OFF)
  const setRecognitionVoiceEnabled = useCallback((on: boolean) => {
    setRecognitionVoiceEnabledState(on);
    try {
      localStorage.setItem(LS_RECOGNITION_ENABLED, on ? "true" : "false");
    } catch {}
  }, []);

  // Name style setter
  const setNameStyle = useCallback((style: NameStyle) => {
    setNameStyleState(style);
    try {
      localStorage.setItem(LS_NAME_STYLE, style);
    } catch {}
  }, []);

  // Voice selector
  const setSelectedVoiceUri = useCallback((uri: string | undefined) => {
    setSelectedVoiceUriState(uri);
    try {
      if (uri) {
        localStorage.setItem(LS_VOICE_URI, uri);
      } else {
        localStorage.removeItem(LS_VOICE_URI);
      }
    } catch {}
  }, []);

  // Test sound function (Chime only)
  const playTestSound = useCallback(async () => {
    await unlockAudioContext();
    setAudioUnlocked(true);
    await playTestChime(volume);
  }, [volume]);

  // Test voice announcement function (Chime + Sample Speech)
  const playTestVoiceAnnouncement = useCallback(async () => {
    await unlockAudioContext();
    await unlockSpeechSynthesis();
    setAudioUnlocked(true);
    setSpeechUnlocked(true);
    await playTestVoice(volume, selectedVoiceUri);
  }, [volume, selectedVoiceUri]);

  // Central payment success event handler
  const handlePaymentSucceededEvent = useCallback(
    (data: Record<string, unknown>, currentUserId?: string) => {
      if (!data) return;

      const eventId = (data.eventId || data.event_id || data.payment_id || data.transaction_id || data.order_id) as string;
      const merchantId = (data.merchantId || data.merchant_id || data.user_id) as string;

      // Ownership filter: Must belong to current merchant
      if (currentUserId && merchantId && merchantId !== currentUserId) {
        return;
      }

      // Deduplication check
      if (!eventId || isTransactionPlayed(eventId)) {
        return;
      }

      const amountMinor =
        typeof data.amountMinor === "number"
          ? data.amountMinor
          : typeof data.amount_paise === "number"
            ? data.amount_paise
            : Math.round(((data.amount_rupees as number) || (data.amount as number) || 0) * 100);

      const amountRupees = amountMinor / 100.0;
      const customerName = (data.customerName || data.customer_name || null) as string | null;
      const receiptNumber = (data.receipt_number as string) || `RCP-${Date.now().toString(36).toUpperCase()}`;
      const storeName = (data.store_name as string) || "D-Mart Retail Store";
      const timestamp = (data.timestamp as string) || new Date().toISOString();
      const transactionId = (data.transactionId || data.transaction_id || eventId) as string;
      const orderId = (data.orderId || data.order_id || eventId) as string;

      // 1. Audio playback (evaluated against stale rule & multi-tab lock)
      if (soundEnabled) {
        const payload: PaymentAudioPayload = {
          eventId,
          amountMinor,
          customerName,
          currency: (data.currency as string) || "INR",
          timestamp,
        };
        void enqueuePaymentAudio(
          payload,
          volume,
          voiceEnabled,
          nameStyle,
          selectedVoiceUri,
        );
      } else {
        // Mark played even if muted so unmute later doesn't replay
        notifyTabPlayed(eventId);
      }

      // 2. Set active notification popup (always shows even if audio is muted or stale)
      const notification: PaymentSuccessNotification = {
        paymentId: eventId,
        transactionId,
        orderId,
        amountRupees,
        amountMinor,
        receiptNumber,
        storeName,
        timestamp,
        customerName: customerName || undefined,
      };

      setActiveNotification(notification);

      // Auto-dismiss notification after 10 seconds
      if (notificationTimeoutRef.current) clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = setTimeout(() => {
        setActiveNotification(null);
      }, 10000);
    },
    [soundEnabled, volume, voiceEnabled, nameStyle, selectedVoiceUri],
  );

  // Central customer recognized event handler
  const handleCustomerRecognizedEvent = useCallback(
    (data: Record<string, unknown>, currentUserId?: string) => {
      if (!data || !soundEnabled || !recognitionVoiceEnabled) return;

      const merchantId = (data.merchantId || data.merchant_id) as string;
      if (currentUserId && merchantId && merchantId !== currentUserId) {
        return;
      }

      const sessionId = (data.sessionId || data.session_id) as string;
      if (!sessionId) return;

      const customerName = (data.customerName || data.customer_name || null) as string | null;
      const payload: RecognitionAudioPayload = {
        sessionId,
        customerName,
      };

      void enqueueRecognitionAudio(payload, volume, nameStyle, selectedVoiceUri);
    },
    [soundEnabled, recognitionVoiceEnabled, volume, nameStyle, selectedVoiceUri],
  );

  return (
    <PaymentAudioContext.Provider
      value={{
        soundEnabled,
        voiceEnabled,
        recognitionVoiceEnabled,
        nameStyle,
        volume,
        audioUnlocked,
        needsActivation,
        speechState,
        availableVoices,
        selectedVoiceUri,
        settingsOpen,
        activeNotification,
        enableSound,
        disableSound,
        toggleSound,
        setVolume,
        setVoiceEnabled,
        setRecognitionVoiceEnabled,
        setNameStyle,
        setSelectedVoiceUri,
        playTestSound,
        playTestVoiceAnnouncement,
        dismissNotification,
        setSettingsOpen,
        handlePaymentSucceededEvent,
        handleCustomerRecognizedEvent,
      }}
    >
      {children}
    </PaymentAudioContext.Provider>
  );
}

export function usePaymentAudio() {
  const ctx = useContext(PaymentAudioContext);
  if (!ctx) {
    throw new Error("usePaymentAudio must be used within PaymentAudioProvider");
  }
  return ctx;
}
