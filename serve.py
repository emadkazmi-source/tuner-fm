#!/usr/bin/env python3
"""
Zero-dependency local dev server for TUNER.FM.

Explicitly sets MIME types for .js/.mjs/.json/.css/.svg so browsers never reject
ES modules when the OS registry maps .js to text/plain (common on Windows).

Usage:
  python3 serve.py        # serves on http://localhost:4173
  python3 serve.py 8080   # serves on http://localhost:8080
"""

from __future__ import annotations

import functools
import http.server
import socketserver
import sys
from pathlib import Path


class TunerRequestHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript; charset=utf-8",
        ".mjs": "application/javascript; charset=utf-8",
        ".json": "application/json; charset=utf-8",
        ".css": "text/css; charset=utf-8",
        ".svg": "image/svg+xml",
    }


class ReusableTCPServer(socketserver.TCPServer):
    allow_reuse_address = True


def main() -> None:
    port = 4173
    if len(sys.argv) > 1:
        try:
            port = int(sys.argv[1])
        except ValueError:
            sys.exit(f"Invalid port: {sys.argv[1]!r}")

    serve_dir = str(Path(__file__).resolve().parent)
    handler = functools.partial(TunerRequestHandler, directory=serve_dir)

    with ReusableTCPServer(("127.0.0.1", port), handler) as httpd:
        print(f"Serving TUNER.FM at http://localhost:{port}")
        print(f"Directory: {serve_dir}")
        print("Press Ctrl+C to stop.")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nStopped TUNER.FM server.")


if __name__ == "__main__":
    main()
