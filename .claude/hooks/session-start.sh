#!/bin/bash
# Se ejecuta al iniciar cada sesión de Claude Code en la nube.
# Instala markitdown (convierte xlsx, docx, pptx, pdf, etc. a Markdown para leerlos
# gastando menos tokens). Solo instala si falta: en sesiones siguientes no demora nada.
set -euo pipefail

if [ "${CLAUDE_CODE_REMOTE:-}" != "true" ]; then
  exit 0
fi

if ! command -v markitdown >/dev/null 2>&1; then
  python3 -m pip install -q 'markitdown[all]' >&2
fi
