#!/bin/bash
# Lançador do operário de nível 0 (só leitura): Read, Glob, Grep.
# Sem MCP, sem Bash, sem escrita, sem web, sem subagente. Nunca em bypass (a garantia é este lançador, não o settings).
# Uso: bash rodar-operario.sh "pedido"   (roda nesta pasta; o quintal é o diretório de trabalho)
# Requer o Claude Code instalado (`claude` no PATH). Testado com Claude Code 2.1.311 no Windows, Git Bash.
cd "$(dirname "$0")" || exit 1
timeout 300 claude -p "$1" \
  --tools "Read,Glob,Grep" \
  --strict-mcp-config --mcp-config vazio.mcp.json \
  --settings settings-operario.json \
  --permission-mode default \
  --output-format text < /dev/null
