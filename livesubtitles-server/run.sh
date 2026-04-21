#!/bin/bash
cd "$(dirname "$0")"
echo ""
echo " ============================================="
echo "  LiveSubtitles Server v3.0  (local Whisper)"
echo " ============================================="
echo ""
echo " Starting on http://localhost:8765"
echo " Ctrl+C to stop the server."
echo ""
python3 server.py
