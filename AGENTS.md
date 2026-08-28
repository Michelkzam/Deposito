# Deposito PDV - Regras do Projeto

## Build
- **SEMPRE** rodar `npm run build:win` apos qualquer modificacao no codigo para atualizar o instalador em `dist_instalador/DepositoPDV-1.0.1-Setup.exe`
- Verificar sintaxe com `node -e "new Function(require('fs').readFileSync('arquivo','utf8'))"` antes de buildar

## Stack
- Electron + Express + better-sqlite3 + Socket.IO + Baileys (WhatsApp)
- Database: SQLite em `data/deposits.db`, config em `data/configuracoes.json`
- Frontend: vanilla HTML/JS/Tailwind, SPA via `public/js/app.js`

## Convenções
- Nao adicionar comentarios no codigo除非 solicitado
- Manter estilo existente do codigo
- Validar sintaxe antes de commits
