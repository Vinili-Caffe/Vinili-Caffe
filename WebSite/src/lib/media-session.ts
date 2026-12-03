"use client";

import { useEffect, useRef } from "react";

/**
 * Media Session: titolo, copertina e tasti play/pausa/avanti del lettore del sito nei controlli di sistema
 * (schermata di blocco del telefono, pannello audio di Windows, tasti multimediali della tastiera).
 */
export function useMediaSession({
  title,
  artist = "Vinili & Caffè",
  artwork = "/pwa-icon-512.png?v=20261201icon1",
  playing,
  onPlay,
  onPause,
  duration = 0,
  position = 0,
  onSeekTo,
  enabled = true,
}: {
  title: string;
  artist?: string;
  artwork?: string;
  playing: boolean;
  onPlay: () => void;
  onPause: () => void;
  duration?: number;
  position?: number;
  onSeekTo?: (sec: number) => void;
  enabled?: boolean;
}) {
  /* callback sempre freschi senza riregistrare i gestori a ogni render */
  const h = useRef({ onPlay, onPause, onSeekTo, duration, position });
  h.current = { onPlay, onPause, onSeekTo, duration, position };

  const supported = typeof navigator !== "undefined" && "mediaSession" in navigator;

  useEffect(() => {
    if (!supported || !enabled) return;
    const ms = navigator.mediaSession;
    try {
      ms.metadata = new MediaMetadata({
        title: title || "Vinili & Caffè",
        artist,
        album: "Vinili & Caffè",
        artwork: [
          { src: artwork, sizes: "512x512", type: "image/png" },
          { src: "/pwa-icon-192.png?v=20261201icon1", sizes: "192x192", type: "image/png" },
        ],
      });
    } catch {
      /* ignore */
    }
  }, [supported, enabled, title, artist, artwork]);

  useEffect(() => {
    if (!supported || !enabled) return;
    const ms = navigator.mediaSession;
    const set = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, fn);
      } catch {
        /* azione non supportata da questo browser */
      }
    };
    set("play", () => h.current.onPlay());
    set("pause", () => h.current.onPause());
    set("stop", () => h.current.onPause());
    const jump = (delta: number) => {
      const { onSeekTo: seek, duration: d, position: p } = h.current;
      if (!seek || !(d > 0)) return;
      seek(Math.max(0, Math.min(d, p + delta)));
    };
    set("seekbackward", (d) => jump(-(d.seekOffset || 10)));
    set("seekforward", (d) => jump(d.seekOffset || 10));
    set("seekto", (d) => {
      if (typeof d.seekTime === "number" && h.current.onSeekTo) h.current.onSeekTo(d.seekTime);
    });
    return () => {
      for (const a of ["play", "pause", "stop", "seekbackward", "seekforward", "seekto"] as MediaSessionAction[]) set(a, null);
    };
  }, [supported, enabled]);

  useEffect(() => {
    if (!supported || !enabled) return;
    try {
      navigator.mediaSession.playbackState = playing ? "playing" : "paused";
    } catch {
      /* ignore */
    }
  }, [supported, enabled, playing]);

  useEffect(() => {
    if (!supported || !enabled || !(duration > 0)) return;
    try {
      navigator.mediaSession.setPositionState?.({
        duration,
        playbackRate: 1,
        position: Math.max(0, Math.min(duration, position)),
      });
    } catch {
      /* ignore */
    }
  }, [supported, enabled, duration, Math.floor(position)]); // eslint-disable-line react-hooks/exhaustive-deps
}
