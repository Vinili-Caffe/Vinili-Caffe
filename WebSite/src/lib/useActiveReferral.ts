"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth";
import {
  applyReferralFromCode,
  loadReferralPending,
  readReferralCookie,
  type ReferralStaff,
} from "@/lib/staffReferral";

/** Referral attivo (URL / cookie / pending profilo) — usato da banner e CTA PayPal. */
export function useActiveReferral() {
  const { token, ready } = useAuth();
  const [staff, setStaff] = useState<ReferralStaff | null>(null);
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!ready) return;
    let alive = true;
    void (async () => {
      setLoading(true);
      const q = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
      const fromUrl = String(q?.get("ref") || q?.get("c") || "").trim();
      if (fromUrl) {
        const r = await applyReferralFromCode(fromUrl, token);
        if (!alive) return;
        if (r.ok && "staff" in r && r.staff) {
          setStaff(r.staff);
          setCode(r.code || fromUrl);
          setLoading(false);
          return;
        }
      }
      const pending = await loadReferralPending(token);
      if (!alive) return;
      if (pending.pending && pending.staff) {
        setStaff(pending.staff);
        setCode(pending.pending.code);
        setLoading(false);
        return;
      }
      const cookie = readReferralCookie();
      if (cookie) {
        const r = await applyReferralFromCode(cookie, token);
        if (!alive) return;
        if (r.ok && "staff" in r && r.staff) {
          setStaff(r.staff);
          setCode(r.code || cookie);
          setLoading(false);
          return;
        }
      }
      if (!alive) return;
      setStaff(null);
      setCode("");
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, [ready, token]);

  return { staff, code, loading, setStaff, setCode, token };
}
