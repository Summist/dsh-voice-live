"""Persistent local faster-whisper worker for Russian speech with embedded English terms.

The plugin creates and owns the isolated virtual environment. This process reads JSON lines containing
base64 signed-16 little-endian 16 kHz mono PCM and writes one JSON result line per request.
"""
import base64
import json
import os
import sys

import numpy as np
from faster_whisper import WhisperModel


def emit(value):
    sys.stdout.write(json.dumps(value, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def main():
    if len(sys.argv) != 2:
        raise SystemExit("usage: stt_worker.py MODEL_DIRECTORY")
    sys.stdin.reconfigure(encoding="utf-8")
    sys.stdout.reconfigure(encoding="utf-8")
    model_dir = sys.argv[1]
    compute_type = os.environ.get("VOICE_LIVE_FW_COMPUTE", "int8")
    threads = int(os.environ.get("VOICE_LIVE_FW_THREADS", "4"))
    initial_prompt = os.environ.get("VOICE_LIVE_FW_PROMPT") or None
    model = WhisperModel(
        model_dir,
        device="cpu",
        compute_type=compute_type,
        cpu_threads=threads,
    )
    emit({"ready": True, "model": os.path.basename(model_dir), "computeType": compute_type, "threads": threads})
    for line in sys.stdin:
        if not line.strip():
            continue
        request_id = None
        try:
            request = json.loads(line)
            request_id = request.get("id")
            if request.get("command") == "shutdown":
                break
            pcm = base64.b64decode(request["pcm"], validate=True)
            if len(pcm) == 0 or len(pcm) % 2 != 0:
                raise ValueError("PCM must contain signed 16-bit little-endian samples")
            samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768.0
            segments, info = model.transcribe(
                samples,
                language="ru",
                task="transcribe",
                beam_size=int(request.get("beamSize", 5)),
                vad_filter=False,
                condition_on_previous_text=False,
                word_timestamps=False,
                initial_prompt=initial_prompt,
            )
            text = " ".join(segment.text.strip() for segment in segments).strip()
            emit({"id": request_id, "ok": True, "text": text, "language": info.language})
        except Exception as error:  # One bad request must not kill the persistent local worker.
            emit({"id": request_id, "ok": False, "error": str(error)})


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        sys.stderr.write(str(error) + "\n")
        sys.stderr.flush()
        raise
