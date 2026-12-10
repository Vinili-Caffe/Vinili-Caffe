#!/usr/bin/env python3
"""
STT locale OpenAI-compatible: POST /v1/audio/transcriptions
Usato dai bot Vinili (clip / automod vocale) al posto di Groq quando disponibile.
"""
from __future__ import annotations

import json
import os
import tempfile
import threading
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

HOST = os.environ.get("WHISPER_HOST", "127.0.0.1")
PORT = int(os.environ.get("WHISPER_PORT", "8090"))
MODEL_NAME = os.environ.get("WHISPER_MODEL", "small")
DEVICE = os.environ.get("WHISPER_DEVICE", "cpu")
COMPUTE = os.environ.get("WHISPER_COMPUTE", "int8")
DEFAULT_LANG = os.environ.get("WHISPER_LANGUAGE", "it")
BEAM = int(os.environ.get("WHISPER_BEAM", "1"))
# VAD su clip corti (insulti 1 parola) spesso azzera tutto → testo vuoto.
VAD = str(os.environ.get("WHISPER_VAD", "0")).strip() not in ("0", "false", "no", "")
QUIET_HTTP = str(os.environ.get("WHISPER_QUIET_HTTP", "1")).strip() not in ("0", "false", "no", "")

_model = None
_model_lock = threading.Lock()
_infer_lock = threading.Lock()
_http_ok = 0


def get_model():
    global _model
    if _model is not None:
        return _model
    with _model_lock:
        if _model is not None:
            return _model
        from faster_whisper import WhisperModel

        print(f"[local-whisper] loading model={MODEL_NAME} device={DEVICE} compute={COMPUTE}", flush=True)
        _model = WhisperModel(MODEL_NAME, device=DEVICE, compute_type=COMPUTE)
        print("[local-whisper] model ready", flush=True)
        return _model


def parse_multipart(headers, body: bytes):
    """Estrae file + campi testo da multipart/form-data senza dipendenze."""
    ctype = headers.get("Content-Type") or headers.get("content-type") or ""
    if "multipart/form-data" not in ctype:
        raise ValueError("expected multipart/form-data")
    boundary = None
    for part in ctype.split(";"):
        part = part.strip()
        if part.startswith("boundary="):
            boundary = part.split("=", 1)[1].strip().strip('"')
            break
    if not boundary:
        raise ValueError("missing boundary")
    delim = b"--" + boundary.encode("utf-8")
    fields: dict[str, str] = {}
    file_bytes = None
    file_name = "audio.wav"
    for chunk in body.split(delim):
        if not chunk or chunk in (b"--", b"--\r\n", b"\r\n"):
            continue
        if chunk.startswith(b"--"):
            continue
        if chunk.startswith(b"\r\n"):
            chunk = chunk[2:]
        if chunk.endswith(b"\r\n"):
            chunk = chunk[:-2]
        head, _, data = chunk.partition(b"\r\n\r\n")
        if not data and b"\n\n" in chunk:
            head, _, data = chunk.partition(b"\n\n")
        if data.endswith(b"\r\n"):
            data = data[:-2]
        head_s = head.decode("utf-8", "replace")
        name = None
        filename = None
        for line in head_s.split("\r\n"):
            if line.lower().startswith("content-disposition:"):
                for bit in line.split(";"):
                    bit = bit.strip()
                    if bit.startswith("name="):
                        name = bit.split("=", 1)[1].strip().strip('"')
                    elif bit.startswith("filename="):
                        filename = bit.split("=", 1)[1].strip().strip('"')
        if not name:
            continue
        if filename is not None:
            file_bytes = data
            file_name = filename or file_name
        else:
            fields[name] = data.decode("utf-8", "replace")
    return fields, file_bytes, file_name


def transcribe_bytes(raw: bytes, filename: str, language: str | None, prompt: str | None) -> str:
    suffix = os.path.splitext(filename or "")[1] or ".wav"
    if len(suffix) > 8:
        suffix = ".wav"
    fd, path = tempfile.mkstemp(prefix="vc-stt-", suffix=suffix)
    os.close(fd)
    try:
        with open(path, "wb") as f:
            f.write(raw)
        model = get_model()
        lang = (language or DEFAULT_LANG or "").strip() or None
        beam = max(1, BEAM)
        kwargs = {
            "beam_size": beam,
            "best_of": 1 if beam <= 1 else min(beam, 5),
            "vad_filter": VAD,
            "condition_on_previous_text": False,
            "without_timestamps": True,
            "temperature": 0.0,
        }
        if lang and lang.lower() not in ("auto", "detect", ""):
            kwargs["language"] = lang.lower().split("-")[0]
        # Prompt spesso → allucinazioni su clip Discord corte/rumorose.
        if prompt and str(os.environ.get("WHISPER_ALLOW_PROMPT", "0")).strip() == "1":
            kwargs["initial_prompt"] = str(prompt)[:800]
        with _infer_lock:
            segments, info = model.transcribe(path, **kwargs)
            parts = []
            for seg in segments:
                if not seg.text or not str(seg.text).strip():
                    continue
                if float(getattr(seg, "no_speech_prob", 0) or 0) > 0.55:
                    continue
                if float(getattr(seg, "avg_logprob", 0) or 0) < -0.9:
                    continue
                if float(getattr(seg, "compression_ratio", 0) or 0) > 2.4:
                    continue
                parts.append(str(seg.text).strip())
            text = " ".join(parts).strip()
            dur = float(getattr(info, "duration", 0) or 0)
            if text and dur > 0:
                words = len(text.split())
                # Troppe parole / secondo su clip corte = tipica allucinazione Whisper.
                if words >= 4 and (words / dur) > 3.8:
                    return ""
                if dur < 0.7 and words >= 5:
                    return ""
        return text
    finally:
        try:
            os.unlink(path)
        except OSError:
            pass


class Handler(BaseHTTPRequestHandler):
    server_version = "ViniliLocalWhisper/1.0"

    def log_message(self, fmt, *args):
        msg = fmt % args if args else str(fmt)
        # Evita spam: 200 su /v1/... ogni tick automod.
        if QUIET_HTTP and " 200 " in msg and "/v1/audio/transcriptions" in msg:
            global _http_ok
            _http_ok += 1
            if _http_ok % 25 != 0:
                return
            print(f"[local-whisper] ok x{_http_ok} (ultimo {msg})", flush=True)
            return
        print(f"[local-whisper] {self.address_string()} {msg}", flush=True)

    def _json(self, code: int, obj: dict):
        raw = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        try:
            self.send_response(code)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            # client chiuso (timeout/abort): niente follow-up
            pass

    def do_GET(self):
        path = urlparse(self.path).path
        if path in ("/health", "/healthz", "/"):
            ready = _model is not None
            self._json(200, {"ok": True, "ready": ready, "model": MODEL_NAME, "device": DEVICE})
            return
        self._json(404, {"ok": False, "error": "not_found"})

    def do_POST(self):
        path = urlparse(self.path).path
        if path.rstrip("/") != "/v1/audio/transcriptions":
            self._json(404, {"ok": False, "error": "not_found"})
            return
        try:
            length = int(self.headers.get("Content-Length") or 0)
            if length <= 0 or length > 40 * 1024 * 1024:
                self._json(400, {"ok": False, "error": "invalid_body"})
                return
            body = self.rfile.read(length)
            fields, file_bytes, file_name = parse_multipart(self.headers, body)
            if not file_bytes:
                self._json(400, {"ok": False, "error": "missing_file"})
                return
            language = fields.get("language") or DEFAULT_LANG
            prompt = fields.get("prompt") or None
            text = transcribe_bytes(file_bytes, file_name, language, prompt)
            self._json(200, {"text": text})
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            print("[local-whisper] client gone (broken pipe) after/during work", flush=True)
        except Exception as err:
            print("[local-whisper] error:", err, flush=True)
            traceback.print_exc()
            try:
                self._json(500, {"ok": False, "error": str(err)[:300]})
            except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
                pass


def main():
    # preload
    get_model()
    httpd = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"[local-whisper] listening on http://{HOST}:{PORT}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
