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
  playFacePaySuccessSound,
  queuePaymentNotification,
  isTransactionPlayed,
  notifyTabPlayed,
} from "@/lib/audio/payment-audio";

export interface PaymentSuccessNotification {
  paymentId: string;
  transactionId?: string;
  orderId?: string;
  amountRupees: number;
  receiptNumber: string;
  storeName: string;
  timestamp: string;
  customerName?: string;
}

interface PaymentAudioContextType {
  soundEnabled: boolean;
  voiceEnabled: boolean;
  volume: number;
  audioUnlocked: boolean;
  settingsOpen: boolean;
  activeNotification: PaymentSuccessNotification | null;
  enableSound: () => Promise<boolean>;
  disableSound: () => void;
  setVolume: (v: number) => void;
  setVoiceEnabled: (on: boolean) => void;
  playTestSound: () => Promise<void>;
  dismissNotification: () => void;
  setSettingsOpen: (open: boolean) => void;
  handlePaymentSucceededEvent: (data: Record<string, unknown>, currentUserId?: string) => void;
}

const PaymentAudioContext = createContext<PaymentAudioContextType | null>(null);

const LS_SOUND_ENABLED = "facepay_soundbox_enabled";
const LS_VOICE_ENABLED = "facepay_soundbox_voice";
const LS_VOLUME = "facepay_soundbox_volume";

export function PaymentAudioProvider({ children }: { children: React.ReactNode }) {
  const [soundEnabled, setSoundEnabled] = useState<boolean>(true);
  const [voiceEnabled, setVoiceEnabledState] = useState<boolean>(true);
  const [volume, setVolumeState] = useState<number>(0.85);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [activeNotification, setActiveNotification] = useState<PaymentSuccessNotification | null>(null);

  const notificationTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Load preferences from localStorage on client mount
  useEffect(() => {
    try {
      const storedSound = localStorage.getItem(LS_SOUND_ENABLED);
      if (storedSound !== null) setSoundEnabled(storedSound === "true");

      const storedVoice = localStorage.getItem(LS_VOICE_ENABLED);
      if (storedVoice !== null) setVoiceEnabled(storedVoice !== "false");

      const storedVol = localStorage.getItem(LS_VOLUME);
      if (storedVol !== null) {
        const v = parseFloat(storedVol);
        if (!isNaN(v) && v >= 0 && v <= 1) setVolumeState(v);
      }
    } catch {}
  }, []);

  // Dismiss notification helper
  const dismissNotification = useCallback(() => {
    if (notificationTimeoutRef.current) {
      clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = null;
    }
    setActiveNotification(null);
  }, []);

  // Enable payment sound (Single user interaction unlock)
  const enableSound = useCallback(async (): Promise<boolean> => {
    const ok = await unlockAudioContext();
    setAudioUnlocked(true);
    setSoundEnabled(true);
    try {
      localStorage.setItem(LS_SOUND_ENABLED, "true");
    } catch {}

    // Play immediate test confirmation chime to prove laptop speaker output
    try {
      await playFacePaySuccessSound(volume);
    } catch {}

    return ok;
  }, [volume]);

  // Disable sound
  const disableSound = useCallback(() => {
    setSoundEnabled(false);
    try {
      localStorage.setItem(LS_SOUND_ENABLED, "false");
    } catch {}
  }, []);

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

  // Test sound function
  const playTestSound = useCallback(async () => {
    await unlockAudioContext();
    setAudioUnlocked(true);
    await queuePaymentNotification(500, volume, voiceEnabled);
  }, [volume, voiceEnabled]);

  // Central payment event handler
  const handlePaymentSucceededEvent = useCallback(
    (data: Record<string, unknown>, currentUserId?: string) => {
      if (!data) return;

      const paymentId = (data.payment_id || data.transaction_id || data.order_id) as string;
      const merchantId = (data.merchant_id || data.user_id) as string;

      // Ownership filter: If a specific merchantId is present, ensure it belongs to this merchant
      if (currentUserId && merchantId && merchantId !== currentUserId) {
        return;
      }

      // Strict duplicate protection
      if (!paymentId || isTransactionPlayed(paymentId)) {
        return;
      }

      // Mark transaction as played locally and across all open tabs
      notifyTabPlayed(paymentId);

      const amountRupees =
        typeof data.amount_rupees === "number"
          ? data.amount_rupees
          : typeof data.amount_paise === "number"
            ? data.amount_paise / 100.0
            : 0;

      const receiptNumber = (data.receipt_number as string) || `RCP-${Date.now().toString(36).toUpperCase()}`;
      const storeName = (data.store_name as string) || "D-Mart Retail Store";
      const timestamp = (data.timestamp as string) || new Date().toISOString();
      const customerName = (data.customer_name as string) || "FacePay Verified Customer";

      // 1. Trigger audio playback through laptop speakers
      if (soundEnabled) {
        void queuePaymentNotification(amountRupees, volume, voiceEnabled);
      }

      // 2. Set active notification popup
      const notification: PaymentSuccessNotification = {
        paymentId,
        transactionId: (data.transaction_id as string) || paymentId,
        orderId: (data.order_id as string) || paymentId,
        amountRupees,
        receiptNumber,
        storeName,
        timestamp,
        customerName,
      };

      setActiveNotification(notification);

      // Auto-dismiss notification after 10 seconds
      if (notificationTimeoutRef.current) clearTimeout(notificationTimeoutRef.current);
      notificationTimeoutRef.current = setTimeout(() => {
        setActiveNotification(null);
      }, 10000);
    },
    [soundEnabled, volume, voiceEnabled],
  );

  return (
    <PaymentAudioContext.Provider
      value={{
        soundEnabled,
        voiceEnabled,
        volume,
        audioUnlocked,
        settingsOpen,
        activeNotification,
        enableSound,
        disableSound,
        setVolume,
        setVoiceEnabled,
        playTestSound,
        dismissNotification,
        setSettingsOpen,
        handlePaymentSucceededEvent,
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
