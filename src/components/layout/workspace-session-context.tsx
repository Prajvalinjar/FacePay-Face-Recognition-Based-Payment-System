"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import type { Person } from "@/types";

interface WorkspaceSessionContextValue {
  syncedMe: Person | null;
  syncMe: (person: Person) => void;
}

const WorkspaceSessionContext = createContext<WorkspaceSessionContextValue | null>(null);

function personFingerprint(p: Person | null): string {
  if (!p) return "";
  return [
    p.id,
    p.name,
    p.email,
    p.role,
    p.phone,
    p.workspace ?? "",
    p.email_verified ?? "",
    p.phone_verified ?? "",
    p.identity_verified ?? "",
    p.identity_verification_level ?? "",
    p.privacy_notice_accepted ?? "",
    p.payment_eligible ?? "",
    p.has_active_biometric ?? "",
    p.biometric_status ?? "",
    p.biometric_canonical_status ?? "",
    p.biometric_label ?? "",
  ].join("|");
}

export function WorkspaceSessionProvider({
  initialMe,
  children,
}: {
  initialMe: Person | null;
  children: React.ReactNode;
}) {
  const [syncedMe, setSyncedMe] = useState<Person | null>(initialMe);

  useEffect(() => {
    setSyncedMe((prev) =>
      personFingerprint(prev) === personFingerprint(initialMe) ? prev : initialMe,
    );
  }, [initialMe]);

  const syncMe = useCallback((person: Person) => {
    setSyncedMe((prev) =>
      personFingerprint(prev) === personFingerprint(person) ? prev : person,
    );
  }, []);

  return (
    <WorkspaceSessionContext.Provider value={{ syncedMe, syncMe }}>
      {children}
    </WorkspaceSessionContext.Provider>
  );
}

export function useSyncedPerson(fallbackMe: Person | null): Person | null {
  const ctx = useContext(WorkspaceSessionContext);
  return ctx?.syncedMe ?? fallbackMe;
}

export function WorkspaceSessionSync({ me }: { me: Person }) {
  const ctx = useContext(WorkspaceSessionContext);
  const syncMe = ctx?.syncMe;

  useEffect(() => {
    if (syncMe) syncMe(me);
  }, [me, syncMe]);

  return null;
}
