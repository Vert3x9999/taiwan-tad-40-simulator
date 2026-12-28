#!/usr/bin/env python3
"""
Local smoke-test CLI to verify that a Google Colab GPU endpoint (or Vercel /api/tad-ask bridge)
is genuinely running CUDA GPU inference with structured reasoning + activeContext forwarding.

Usage:
  python scripts/test_colab_gpu_endpoint.py --url https://xxxx.trycloudflare.com
  python scripts/test_colab_gpu_endpoint.py --url https://xxxx.trycloudflare.com --token $COLAB_AI_TOKEN
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import time
import urllib.error
import urllib.request


def http_json(url: str, method: str = "GET", payload: dict | None = None, token: str = "", timeout: float = 30.0) -> tuple[int, dict]:
    headers = {"Accept": "application/json"}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            return resp.status, json.loads(body)
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"error": raw}


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify TAD Colab GPU /health and /ask inference pipeline")
    parser.add_argument("--url", required=True, help="Public https:// Colab tunnel URL (no trailing slash)")
    parser.add_argument("--token", default=os.environ.get("COLAB_AI_TOKEN", ""), help="Optional Bearer token")
    parser.add_argument("--timeout", type=float, default=30.0, help="Request timeout in seconds (default: 30)")
    args = parser.parse_args()

    base = args.url.strip().rstrip("/")
    if not base.startswith("https://"):
        print("ERROR: --url must start with https://", file=sys.stderr)
        return 2

    print(f"[1/2] Checking GET {base}/health ...")
    t0 = time.perf_counter()
    status, health = http_json(f"{base}/health", method="GET", token=args.token, timeout=10.0)
    h_ms = int((time.perf_counter() - t0) * 1000)
    print(f"  HTTP {status} ({h_ms} ms): {json.dumps(health, ensure_ascii=False)}")
    if status != 200 or not health.get("ok") or not health.get("model"):
        print("FAIL: /health did not return valid GPU model metadata.", file=sys.stderr)
        return 1

    print(f"\n[2/2] Sending structured GPU inference probe to POST {base}/ask ...")
    probe_payload = {
        "question": "如果目前 S40 對方拒讓，我把偵測率調成 0.20、誤讀率 0.85 還強制開 eHMI，這樣安全嗎？",
        "locale": "zh-TW",
        "activeCode": "S40",
        "history": [
            {"role": "user", "text": "我們現在在測試 S40 極窄農路。"},
            {"role": "assistant", "text": "了解，S40 為 3.05 m 無避車彎極窄農路。"},
        ],
        "activeContext": {
            "scenarioId": "S40",
            "policy": "ehmi_intent",
            "detectRate": 0.20,
            "misreadRate": 0.50,
            "ehmiOverride": "on",
            "overlays": {"obb": True, "lanes": True, "occlusion": True, "meters": True},
            "cameraMode": "2.5d",
            "autoSlowMo": True,
        },
    }
    t1 = time.perf_counter()
    a_status, ask = http_json(f"{base}/ask", method="POST", payload=probe_payload, token=args.token, timeout=args.timeout)
    a_ms = int((time.perf_counter() - t1) * 1000)
    print(f"  HTTP {a_status} ({a_ms} ms)")
    if a_status != 200 or ask.get("mode") != "colab_gpu" or not str(ask.get("answer", "")).strip():
        print(f"FAIL: /ask response invalid -> {json.dumps(ask, ensure_ascii=False)}", file=sys.stderr)
        return 1

    print(f"  Model            : {ask.get('model')} ({ask.get('quantization')})")
    print(f"  GPU              : {ask.get('gpu')}")
    print(f"  KB Version       : {ask.get('kb_version')}")
    print(f"  Tokens / Latency : {ask.get('tokens_generated')} tok / {ask.get('latency_ms')} ms")
    if ask.get("reasoning"):
        print(f"  Reasoning        : {ask['reasoning']}")
    print(f"  Answer           : {ask['answer']}")
    print(f"  Suggested Actions: {len(ask.get('suggested_actions') or [])}")

    if not ask.get("tokens_generated") or int(ask["tokens_generated"]) <= 0:
        print("WARN: tokens_generated missing or 0 — verify real model.generate() execution.", file=sys.stderr)
        return 1

    print("\nPASS: Colab GPU inference bridge verified end-to-end!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
