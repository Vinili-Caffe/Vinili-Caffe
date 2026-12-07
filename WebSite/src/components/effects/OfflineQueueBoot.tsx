"use client";

import { useCallback } from "react";
import { useAuth } from "@/lib/auth";
import { loadVote } from "@/lib/vote";
import { toggleLike } from "@/lib/reviews";
import { react, saveTicketComposerDraft } from "@/lib/tickets";
import { submitApplication, type RoleType } from "@/lib/applications";
import { type OfflineAction, useOfflineQueueFlush } from "@/lib/offline-queue";
import { showToast } from "@/components/ui";

/** Ritenta la coda offline globale (sync voti, like, react ticket, draft, candidature). */
export function OfflineQueueBoot() {
  const { token, user, ready } = useAuth();

  const handleItem = useCallback(
    async (item: OfflineAction): Promise<boolean> => {
      if (item.type === "vote") {
        const userId = typeof item.payload.userId === "string" ? item.payload.userId : user?.id;
        try {
          const data = await loadVote({ userId });
          return data != null;
        } catch {
          return false;
        }
      }
      if (item.type === "react") {
        if (!token) return false;
        const scope = item.payload.scope;
        if (scope === "review") {
          const reviewId = String(item.payload.reviewId || "");
          if (!reviewId) return true;
          const r = await toggleLike(token, reviewId);
          return r.ok;
        }
        if (scope === "ticket") {
          const ticketId = String(item.payload.ticketId || "");
          const messageId = String(item.payload.messageId || "");
          const emoji = String(item.payload.emoji || "");
          if (!ticketId || !messageId || !emoji) return true;
          const r = await react(token, ticketId, messageId, emoji);
          return r.ok;
        }
        return true;
      }
      if (item.type === "draft") {
        const ticketId = String(item.payload.ticketId || "");
        const text = String(item.payload.text || "");
        if (!ticketId) return true;
        saveTicketComposerDraft(ticketId, text);
        return true;
      }
      if (item.type === "candidature") {
        if (!token) return false;
        const type = String(item.payload.type || "") as RoleType;
        const answers = item.payload.answers;
        if (!type || !answers || typeof answers !== "object" || Array.isArray(answers)) return true;
        const r = await submitApplication(token, type, answers as Record<string, string>);
        if (r.ok) {
          showToast(r.data.message || "Candidatura inviata.");
          return true;
        }
        /* cooldown / già inviata: togli dalla coda; rete: ritenta */
        if (r.status && r.status >= 400 && r.status < 500) return true;
        return false;
      }
      return true;
    },
    [token, user?.id],
  );

  useOfflineQueueFlush(handleItem, ready);
  return null;
}
