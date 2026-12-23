# build-mobile — App do Gestor GamerXP (v0.2.0)

Aplicativo mobile-first e PWA do gestor para acompanhamento remoto multi-place do **GamerXP**, conectado ao micro-servidor HTTP REST + SSE de cada instalação `Build-place/` (porta `4646`).

- **Stack planejada:** React 19 + Vite + TypeScript + Tailwind v4 + Zustand + Capacitor (APK Android) + `vite-plugin-pwa`.
- **Inicialização:** Etapa **`F9.1`** (Fase 9), conforme a **Seção 6** de [DOCUMENTACAO_ATUALIZACAO_V2.md](../DOCUMENTACAO_ATUALIZACAO_V2.md) e [PASSO_A_PASSO_ATUALIZACAO_V2.md](../PASSO_A_PASSO_ATUALIZACAO_V2.md).
- **Fronteira do monorepo:** build e dependências (`package.json` / `node_modules`) independentes de `Build-place/`. Comunicação exclusivamente via HTTP/SSE (`/api/v1/*`).
