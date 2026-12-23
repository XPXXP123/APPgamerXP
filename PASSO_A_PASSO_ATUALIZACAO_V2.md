# GamerXP — Passo a Passo Operacional da Atualização v0.2.0 (`F6` → `F10`)

> **Escopo deste guia:** execução prática da v0.2.0 — monorepo, motor de agendamentos, modo **Ilimitado** (mantendo **Corujão HUD**), **histórico diário em pasta `.csv`**, **sistema de assinantes**, micro-servidor seguro REST + SSE + QR e o app `build-mobile`. Git e build permanecem **somente neste computador, sem GitHub** (`git remote -v` vazio).

---

## 1. Como usar os dois `.md` juntos

| Arquivo | Papel | Quando usar |
| :--- | :--- | :--- |
| **`PASSO_A_PASSO_ATUALIZACAO_V2.md` *(este arquivo)*** | Roteiro operacional `F6` → `F10`: **qual seção ler**, **qual subagente OpenCode acionar**, **quais arquivos são exclusivos** e **como validar localmente**. | Antes de executar qualquer ID; ao delegar; ao validar. |
| **[DOCUMENTACAO_ATUALIZACAO_V2.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/DOCUMENTACAO_ATUALIZACAO_V2.md)** | Especificação técnica completa em **9 seções**. A **Seção 8** é o checklist mestre para marcar `[x]`; a **Seção 9** é a Central de Comentários e Handoff (`#009`, `#010`, ...). | Para detalhes de contrato, regras de negócio, decisões e registro entre agentes. |
| **[Build-place/PASSO_A_PASSO_PRODUCAO.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/Build-place/PASSO_A_PASSO_PRODUCAO.md)** | **Histórico `F0`–`F5`** (já concluído): setup, Electron, timer, Corujão, templates e build `0.1.0`. | Consulta pontual; **não** é o guia da v0.2.0. |

**Regra de ouro:** o passo a passo responde *como executar*; a documentação responde *por quê / com quais contratos*. Se houver divergência, prevalece `DOCUMENTACAO_ATUALIZACAO_V2.md`.

**Fechamento padrão de TODA etapa (`F6.x` a `F10.x`):**
1. Validar com os comandos/testes da própria etapa (coluna **Validação**).
2. Marcar `[x]` no ID correspondente da **Seção 8** de `DOCUMENTACAO_ATUALIZACAO_V2.md`.
3. Adicionar a entrada `#NNN` na **Seção 9** de `DOCUMENTACAO_ATUALIZACAO_V2.md` com comentários e handoff para o próximo agente.
4. Fazer checkpoint local no Git: `git add -A` ; `git commit -m "feat(<ID>): resumo"` (sem remote).

---

## 2. Mapa de Referência Cruzado (1:1 com as Seções 1–9)

Sempre que for executar ou explicar um passo, consulte a seção exata:

| Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Tema | O que contém lá |
| :--- | :--- | :--- |
| **Seção 1** | Visão Geral v0.2.0, Monorepo, Logo Oficial, remoção do rótulo «100% Local» e nomenclatura **Ilimitado** vs **Corujão HUD** | Objetivos; `Build-place/` + `build-mobile/`; logo `assets/brand/gamerxp-logo.png` (280×280 PNG RGB opaco, `colorType: 2`, 76.378 B); inventário dos **19 pontos** a remover; e **Seção 1.5** detalhando **Ilimitado** (Gestão de Tempo) vs **Corujão HUD** (área dos corujões). |
| **Seção 2** | Rede, Conectividade Multi-Place, Segurança e Online/Offline | Tailscale gratuito (principal), Cloudflare Tunnel (alternativa) e IP local LAN; porta `4646` separada da `4545` do OBS; QR Code + Bearer Token (`timingSafeEqual`, rate limit); SSE via `fetch()` streaming com header `Authorization`, **nunca token na URL**; estados Online/Offline/Reconectando. |
| **Seção 3** | Contrato API `/api/v1/*` + SSE, canais IPC e `PlaceDomainService` | **16 endpoints REST** (incluindo `GET /api/v1/incidents`, `/subscribers`, `/history/days` e `/history/days/:date`), contratos `SessionMode`/`Subscriber*`/`DailyCsv*`, canais IPC `BOOKINGS_*`/`HISTORY_DAILY_*`/`SUBSCRIBERS_*`/`PLACE_*`, eventos SSE (`bookingAlert`, `subscriber`, `dailyHistory`) e `PlaceDomainService` (`DailyHistoryService`, `SubscriberService`). |
| **Seção 4** | Motor de Agendamentos (`bookingEngine.ts`), SQLite, sweep-line, `late_unacked` e regras `Ilimitado`/`Assinante` | `MIN_BOOKING_SESSION_MS = 1h`; `specific_stations` vs `category_pool`; atraso de `15 min` → `late_unacked` manual; check-in atômico; migração idempotente com índices após `ALTER TABLE`; bloqueio de `Ilimitado`/`Assinante` quando `maxAllocatableMs` for insuficiente (Seção 4.8). |
| **Seção 5** | Especificação e UX das Atualizações da `Build-place` | Sidebar (`Corujão HUD`, `Assinantes`, `Agendamentos`, `Histórico`), `BookingsTab`, `TimeTab`/`SessionCard`/`CorujaoGroupCard` (**`Ilimitado`** + `Assinante`), `PlaceServerModal`, **Seção 5.6** (Histórico Diário em pasta `.csv` + verificador) e **Seção 5.7** (Assinantes com botão **Habilitar**). |
| **Seção 6** | Especificação, Arquitetura e Stack da `build-mobile` | React 19 + Vite + TypeScript + Tailwind v4 + Zustand + Capacitor (APK Android) + PWA instalável; Hub multi-place, pareamento QR, `TimeView` (com `Ilimitado` crescente/`Assinante`), `AgendaView`, `HistoryView` (incl. `.csv` diário e assinantes read-only) e banner offline. |
| **Seção 7** | Estratégia de Subagentes OpenCode e Economia de Tokens | 7 agentes free, matriz de alocação (incl. Lane `A2` para `dailyHistory.ts`/`subscriberService.ts`), paralelismo por arquivo exclusivo, protocolo de handoff e fallbacks (`FreeUsageLimitError`). |
| **Seção 8** | Roadmap e Checklist Mestre Verificável (`F6.1`–`F10.3`) | Os **25 IDs** (`F7.6`–`F7.9` adicionados na Fase 7) com status, dependências e campos para marcar `[x]`. |
| **Seção 9** | Central de Comentários e Handoff da v0.2.0 (`#009`, `#010`, `#011`, `#012`, ...) | Regras anti-conflito, template de entrada e histórico de decisões entre IAs e subagentes. |

---

## 3. Estado Atual do Ambiente e O Que Falta Instalar

> Instalações abaixo **só são necessárias em `F8`/`F10`** — não instale nada agora.

| Item | Versão / Estado | Local / Observação |
| :--- | :--- | :--- |
| **Node.js LTS** | `v26.15.1` | Instalado, no PATH do usuário. |
| **npm** | `11.21.3` | Instalado. No PowerShell usar **`npm.cmd`** e **`npx.cmd`** (wrappers `.ps1` são bloqueados). |
| **Git (MinGit portátil)** | `2.56.1.windows.2` | Instalado; **somente local**, `git remote -v` vazio. |
| **OpenCode CLI** | Instalado | Já utilizado em `F0`–`F5`; 7 subagentes promovidos para a raiz (`opencode.json` + `.opencode/agents/`); duplicados legados em `Build-place/` serão removidos em `F6.1`. |
| **Stack `Build-place`** | Electron 36.x, electron-vite, electron-builder, React 19, Tailwind v4, TypeScript, Vitest, sql.js, Zustand | Presente em `node_modules/`; reutilizar na v0.2.0. |
| **Logo oficial** | `assets/brand/gamerxp-logo.png` — 280×280 PNG RGB opaco (`colorType: 2`), 76.378 B | Pronto; distribuir em `F6.2`. |
| **`tailscale`** | ❌ **NÃO instalado hoje** | Necessário em `F8`/`F10` (túnel privado principal). |
| **`cloudflared`** | ❌ **NÃO instalado hoje** | Alternativa em `F8`/`F10` (Cloudflare Tunnel). |
| **JDK 17 ou 21** | ❌ **NÃO instalado hoje** | Necessário em `F10` para gerar o APK Android via Capacitor. |
| **Android Command Line Tools / SDK** | ❌ **NÃO instalado hoje** | Necessário em `F10` (build `.apk` local, sem UAC — ver guia portátil em `F10.2`). |
| **`java` / `adb`** | ❌ **NÃO instalados hoje** | Apenas para compilar/instalar e testar o APK em dispositivo. |

---

## 4. Passo a Passo Operacional Completo (`F6` → `F10`)

> Todos os IDs iniciam **pendentes `⬜`**. A ordem dentro de cada fase é sequencial; fases diferentes podem ser paralelizadas apenas quando os arquivos forem distintos (ver coluna **Arquivos Exclusivos**).

### Fase 6 — Monorepo, Logo Oficial e remoção do rótulo «100% Local»

| ID | Status | Tarefa | Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Subagente OpenCode + Modelo Free | Arquivos Exclusivos | Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F6.1** | ✅ | Validar estrutura monorepo (`Build-place/` + `build-mobile/`), `.gitignore`, configs OpenCode na raiz, remover duplicados legados (`Build-place/opencode.json`, `Build-place/.opencode/`) e realizar checkpoint local da reorganização (`git add -A` ; `git commit`). | **Seção 1** | `@explore` — `opencode/hy4-flash-free` (somente leitura) + coordenação local | `.gitignore` (raiz), `opencode.json` (raiz), `.opencode/agents/*.md` (raiz), remoção de `Build-place/opencode.json` e `Build-place/.opencode/` | `Test-Path` das duas pastas = `True`; duplicados legados removidos; `git remote -v` vazio; `git status -sb` limpo após o commit. |
| **F6.2** | ✅ | Integrar `assets/brand/gamerxp-logo.png` em `Build-place/build/` (atualizar `scripts/generate-icon.mjs` → `icon.ico` + `icon.png`), `public/assets/brand/` e sidebar de `Dashboard.tsx`. | **Seção 1** | `@builder-ui` — `opencode/hy4-flash-free` | `Build-place/scripts/generate-icon.mjs`, `Build-place/build/icon.ico`, `Build-place/build/icon.png`, `Build-place/public/assets/brand/gamerxp-logo.png`, `Build-place/src/renderer/src/routes/Dashboard.tsx` | `npm.cmd run build`; conferir `icon.ico` com múltiplos frames e logo visível na sidebar (print). Coordenar edits de `Dashboard.tsx` com `F6.3`/`F8.3`. |
| **F6.3** | ✅ | Remover todos os **19 pontos** com «100% Local» / `100% offline` / `Offline` / `MRC Local` / `OWCS Local` listados na Seção 1.4: `Dashboard.tsx:244-245` e `:319`, `AlertModal.tsx:489`, `CorujaoTab.tsx:1093`, `HistoryTab.tsx:210`, `shared.tsx:111`, 10 templates de HUD e `package.json:4`. | **Seção 1** | `@explore` (`opencode/hy4-flash-free`) + `@builder-ui` (`opencode/hy4-flash-free`) | `Build-place/src/renderer/src/routes/Dashboard.tsx`, `Build-place/src/renderer/src/routes/AlertModal.tsx`, `.../components/hud/CorujaoTab.tsx`, `.../components/history/HistoryTab.tsx`, `.../components/hud/templates/shared.tsx`, `.../components/hud/templates/*.tsx` (10 arquivos), `Build-place/package.json` | `Select-String -Pattern '100%\s*Local|100%\s*offline|MRC Local|OWCS Local'` nos arquivos listados retorna **0 ocorrências indevidas**; `description` do `package.json` reescrita; `npm.cmd run typecheck`. |
| **F6.4** | ✅ | Executar `typecheck`, `test`, `build`, auditoria de ausência de rótulo indevido e revisão independente `@reviewer`. | **Seções 1, 8 e 9** | `@reviewer` — `opencode/deepseek-v4.1-flash-free` | Nenhum arquivo de código; somente relatório de revisão e marcações na **Seção 8**/**Seção 9** (coordenador) | `npm.cmd run typecheck` ; `npm.cmd run test` ; `npm.cmd run build` ; relatório `@reviewer` sem achados de severidade ALTA; entradas marcadas. |

### Fase 7 — Motor de Agendamentos na `Build-place`

| ID | Status | Tarefa | Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Subagente OpenCode + Modelo Free | Arquivos Exclusivos | Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F7.1** | ⬜ | Definir tipos/contratos de `Booking` (`specific_stations`, `category_pool`, status incl. `late_unacked`, `BookingAlertItem`, `AvailabilityQuery`) e canais IPC (`BOOKINGS_*`, `EVENTS_BOOKINGS_UPDATE`, `EVENTS_BOOKING_ALERTS_UPDATE`) em `Build-place/src/shared/` e `Build-place/src/preload/`. | **Seção 4** (+ Seção 3) | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/shared/place.ts`, `Build-place/src/shared/types.ts`, `Build-place/src/shared/ipc.ts`, `Build-place/src/preload/index.ts`, `Build-place/src/preload/index.d.ts` | `npm.cmd run typecheck`; bridge `preload` 1:1 com a API tipada; nenhum canal exposto fora da lista. |
| **F7.2** | ⬜ | Criar migração SQLite idempotente (`bookings`, `booking_stations`, `booking_sessions` — índices **após** `ALTER TABLE`) + backup/restore JSON em `db.ts` + testes. | **Seção 4** | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/main/db.ts`, `Build-place/src/main/__tests__/db.test.ts` | `npm.cmd run test -- db`; migração roda duas vezes sem erro; backup/restore round-trip preserva agendamentos. |
| **F7.3** | ⬜ | Implementar `bookingEngine.ts` (sweep-line, `MIN_BOOKING_SESSION_MS = 1h`, pool PCs vs específico Console/VR, atraso `15 min` → `late_unacked`, check-in atômico) + testes Vitest de borda. | **Seção 4** | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/main/bookingEngine.ts`, `Build-place/src/main/__tests__/bookingEngine.test.ts` | `npm.cmd run test -- bookingEngine`; casos: 16h→17h–18h libera só `<= 1h`, `< 1h` bloqueia, pool PCs esgotável vs Console/VR fixo, `15 min` → `late_unacked`, check-in concorrente atômico. |
| **F7.4** | ⬜ | Extrair `domainService.ts` compartilhado entre IPC e futura API HTTP, e integrar `bookingEngine` ao `TimerEngine`, `AlertWindow` e `ipc.ts` + testes integrados. | **Seções 3 e 4** | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/main/domainService.ts`, `Build-place/src/main/timerEngine.ts`, `Build-place/src/main/alertWindow.ts`, `Build-place/src/main/ipc.ts`, `Build-place/src/main/__tests__/integration.test.ts` | `npm.cmd run test`; `typecheck`; nenhuma regra de negócio duplicada entre IPC e domínio. |
| **F7.5** | ⬜ | Criar `BookingsTab.tsx` + travas/badges/duração máxima dinâmica em `TimeTab.tsx`/`SessionCard.tsx`/`AlertModal.tsx` e registrar aba em `Dashboard.tsx` + revisão independente `@reviewer`. | **Seções 4 e 5** | `@builder-ui` (`opencode/hy4-flash-free`) + `@reviewer` (`opencode/deepseek-v4.1-flash-free`) | `Build-place/src/renderer/src/components/bookings/BookingsTab.tsx` (novo), `.../components/time/TimeTab.tsx`, `.../components/time/SessionCard.tsx`, `Build-place/src/renderer/src/routes/AlertModal.tsx`, `Build-place/src/renderer/src/routes/Dashboard.tsx` | `npm.cmd run typecheck` ; `npm.cmd run test` ; `npm.cmd run build`; print das travas/badges; revisão `@reviewer` sem ALTA. |
| **F7.6** | ⬜ | Implementar modo **`Ilimitado`** nas sessões (renomeando `"Corujão (8h)"` e padronizando **`Corujão HUD`** em `Dashboard.tsx:37` e `index.ts:128`): contratos (`SessionMode`, `SessionFinishReason`), migração `sessions` em `db.ts`, `onDayRolloverCheck` **antes** da expiração e exclusão de `unlimited`/`subscriber` com `initialDurationMs === 0` de `expired_unacked` no `TimerEngine`, bloqueio de `extend`/`pause`/`resume`/`reset_initial_time`/`bonus_time` (somente `station_swap`) em `domainService.ts`/`ipc.ts`/`IncidentModal.tsx`, erros de grupo em `ipc.ts` e UI crescente em `TimeTab`/`SessionCard`/`CorujaoGroupCard`. | **Seções 1.5, 3, 4.8 e 5.4** | `@builder-core` (`opencode/subq-savant-1.4-free`) + `@builder-ui` (`opencode/hy4-flash-free`) | `Build-place/src/shared/types.ts`, `Build-place/src/main/db.ts`, `Build-place/src/main/timerEngine.ts`, `Build-place/src/main/domainService.ts`, `Build-place/src/main/ipc.ts`, `Build-place/src/main/alertWindow.ts`, `Build-place/src/main/index.ts`, `Build-place/src/main/__tests__/timerEngine.test.ts`, `Build-place/src/main/__tests__/db.test.ts`, `Build-place/src/renderer/src/components/time/TimeTab.tsx`, `.../components/time/SessionCard.tsx`, `.../components/time/CorujaoGroupCard.tsx`, `Build-place/src/renderer/src/components/time/IncidentModal.tsx`, `Build-place/src/renderer/src/routes/Dashboard.tsx` | `npm.cmd run typecheck` ; `npm.cmd run test` ; sessões `Ilimitado`/`subscriber` sem cota fixa nunca viram `expired_unacked`, bloqueiam `pause`/`resume`/`reset_initial_time`/`bonus_time`, encerram manual ou por `day_rollover`, e `Dashboard.tsx:37`/`index.ts:128` exibem **`Corujão HUD`**. |
| **F7.7** | ⬜ | Implementar `dailyHistory.ts` (`getLocalDateKey` local, `checkDayRollover`, escrita atômica `YYYY-MM-DD.csv` em `userData/history-daily/`, BOM UTF-8, `;`, anti-CSV-injection, parser RFC 4180 `;`/`,`, verificador `valid`/`warnings`/`corrupt`, anti-path-traversal) + IPC `HISTORY_DAILY_*` + sub-aba **`Histórico Diário (CSV)`** em `HistoryTab.tsx` + testes. | **Seções 3 e 5.6** | `@builder-core` (`opencode/subq-savant-1.4-free`) + `@builder-ui` (`opencode/hy4-flash-free`) | `Build-place/src/main/dailyHistory.ts` (novo), `Build-place/src/main/__tests__/dailyHistory.test.ts` (novo), `Build-place/src/main/domainService.ts`, `Build-place/src/main/timerEngine.ts`, `Build-place/src/main/ipc.ts`, `Build-place/src/main/index.ts`, `Build-place/src/shared/types.ts`, `Build-place/src/shared/ipc.ts`, `Build-place/src/preload/index.ts`, `Build-place/src/preload/index.d.ts`, `Build-place/src/renderer/src/components/history/HistoryTab.tsx` | `npm.cmd run test -- dailyHistory`; cobre data local pós-21h (`-03:00`), CSV injection, path traversal (`..`) e CSV corrompido; `npm.cmd run build`. |
| **F7.8** | ⬜ | Implementar sistema de **Assinantes** (`subscribers` + `subscriber_daily_usage` em `db.ts` + `BackupSnapshot`, `subscriberService.ts` puro Node com `enableDailyTime` atômico respeitando `bookingEngine` — `dailyQuotaMs === null` grava `initial_duration_ms = 0` e `expected_end_at = getEndOfLocalDayMs(now)` seguindo regras de `unlimited` — saldo reutilizável no dia e reset `00:00`) + IPC `SUBSCRIBERS_*` + aba **`Assinantes`** (`SubscribersTab.tsx`) com botão **`Habilitar`** + badge na sidebar e `SessionCard.tsx` + testes. | **Seções 3, 4.8 e 5.7** | `@builder-core` (`opencode/subq-savant-1.4-free`) + `@builder-ui` (`opencode/hy4-flash-free`) | `Build-place/src/main/db.ts`, `Build-place/src/main/subscriberService.ts` (novo), `Build-place/src/main/__tests__/subscriberService.test.ts` (novo), `Build-place/src/main/domainService.ts`, `Build-place/src/main/ipc.ts`, `Build-place/src/main/index.ts`, `Build-place/src/shared/types.ts`, `Build-place/src/shared/ipc.ts`, `Build-place/src/preload/index.ts`, `Build-place/src/preload/index.d.ts`, `Build-place/src/renderer/src/components/subscribers/SubscribersTab.tsx` (novo), `Build-place/src/renderer/src/components/time/SessionCard.tsx`, `Build-place/src/renderer/src/routes/Dashboard.tsx` | `npm.cmd run test -- subscriberService`; habilitação atômica, saída antecipada preserva saldo no mesmo dia, cota esgotada bloqueia, `dailyQuotaMs === null` segue regras de `unlimited` e reset diário libera; `npm.cmd run build`. |
| **F7.9** | ⬜ | Executar `typecheck`, `test`, `build` e revisão independente `@reviewer` de `F7.6`–`F7.8` (rollover `00:00`, anti-CSV-injection/path-traversal, atomicidade de `enableDailyTime`, ausência de `"Corujão"` em sessões de tempo e preservação de **`Corujão HUD`**). | **Seções 1.5, 5.6, 5.7, 8 e 9** | `@reviewer` — `opencode/deepseek-v4.1-flash-free` | Nenhum arquivo de código; relatório de revisão + marcações na **Seção 8**/**Seção 9** (coordenador) | `npm.cmd run typecheck` ; `npm.cmd run test` ; `npm.cmd run build`; revisão `@reviewer` sem achados críticos/altos. |

### Fase 8 — Micro-Servidor Seguro da `Build-place` (REST + SSE + QR)

| ID | Status | Tarefa | Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Subagente OpenCode + Modelo Free | Arquivos Exclusivos | Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F8.1** | ⬜ | Implementar `placeConfig.ts` (persistência de `placeId`, `placeName`, porta `4646`, hashes de Bearer Token, geração/rotação/revogação) + gerador QR Code SVG offline (`qrSvg.ts` via `qrcode`, sem rede) + canais IPC `PLACE_*` e `EVENTS_PLACE_SERVER_STATUS`. | **Seções 2 e 3** | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/main/placeConfig.ts`, `Build-place/src/main/qrSvg.ts`, `Build-place/src/main/ipc.ts`, `Build-place/src/shared/ipc.ts`, `Build-place/src/preload/index.ts`, `Build-place/src/preload/index.d.ts`, `Build-place/src/main/__tests__/placeConfig.test.ts` | `npm.cmd run test -- placeConfig`; rotação invalida token antigo; SVG gerado **sem nenhuma chamada de rede**; arquivo de config com permissão restrita ao usuário atual (ACL, sem segredo em log). |
| **F8.2** | ⬜ | Implementar `placeServer.ts` (**16 endpoints** `/api/v1/*` REST incl. `GET /api/v1/incidents`, `/subscribers`, `/history/days` e `/history/days/:date` + `/api/v1/events` SSE autenticado via header `Authorization`, `timingSafeEqual`, rate limit, CORS controlado, bind configurável `127.0.0.1`/LAN/Tailscale) + testes Vitest com `fetch` nativo do Node em porta `0`. | **Seções 2 e 3** | `@builder-core` — `opencode/subq-savant-1.4-free` | `Build-place/src/main/placeServer.ts`, `Build-place/src/main/__tests__/placeServer.test.ts` | `npm.cmd run test -- placeServer`; requisição sem/token inválido → `401`; **nenhum token na URL**; rate limit atinge `429`; stream SSE usa `fetch()` com header `Authorization`; porta `4646` ≠ `4545` (OBS). |
| **F8.3** | ⬜ | Criar `PlaceServerModal.tsx` (status, QR de pareamento, autodetecção de IPs LAN/Tailscale, URL Cloudflare opcional, rotacionar token) e substituir card fixo da sidebar de `Dashboard.tsx` por status dinâmico. | **Seções 2 e 5** | `@builder-ui` — `opencode/hy4-flash-free` | `Build-place/src/renderer/src/components/place/PlaceServerModal.tsx` (novo), `Build-place/src/renderer/src/routes/Dashboard.tsx` | Print do modal com QR escaneável; IP LAN detectado; rotação de token refletida no status; `npm.cmd run build`. Coordenar `Dashboard.tsx` com `F6.2`/`F6.3`. |
| **F8.4** | ⬜ | Revisão independente de segurança e concorrência `@reviewer` + validação `typecheck`/`test`/`build`. | **Seções 2, 3, 8 e 9** | `@reviewer` — `opencode/deepseek-v4.1-flash-free` | Nenhum arquivo de código; relatório de revisão + Seção 8/Seção 9 (coordenador) | `npm.cmd run typecheck` ; `npm.cmd run test` ; `npm.cmd run build`; checklist de segurança: token nunca em URL/query/log, `timingSafeEqual`, rate limit, CORS restrito, cleanup de conexões SSE. |

### Fase 9 — App `build-mobile` (React + Vite + Tailwind v4 + Capacitor + PWA)

| ID | Status | Tarefa | Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Subagente OpenCode + Modelo Free | Arquivos Exclusivos | Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F9.1** | ⬜ | Scaffold de `build-mobile/` (`package.json`, `vite.config.ts` com `vite-plugin-pwa`, `tsconfig.json`, `capacitor.config.ts` com `server.androidScheme: 'http'`, `manifest.webmanifest`, ícones/logo a partir de `assets/brand/gamerxp-logo.png` com padding de 12%, `src/lib/contracts.ts`). | **Seção 6** | `@docs-scaffold` (`opencode/muse-ember-1.1-free`) + `@builder-ui` (`opencode/hy4-flash-free`) | `build-mobile/package.json`, `build-mobile/vite.config.ts`, `build-mobile/tsconfig*.json`, `build-mobile/capacitor.config.ts`, `build-mobile/index.html`, `build-mobile/public/manifest.webmanifest`, `build-mobile/public/icons/*`, `build-mobile/src/lib/contracts.ts`, `build-mobile/src/{main.tsx,App.tsx,router.tsx}` | `npm.cmd run typecheck` e `npm.cmd run build` dentro de `build-mobile/`; manifest e service worker gerados pelo `vite-plugin-pwa` válidos (PWA instalável). |
| **F9.2** | ⬜ | Implementar `placeClient.ts`, `sse.ts` (`fetch` streaming com `Authorization: Bearer <token>`), `connectivity.ts` (ping `10s`/timeout `25s`), `storage.ts` (`@capacitor/preferences` no APK / `localStorage` no PWA, cache de snapshot) + stores Zustand + testes. | **Seções 2, 3 e 6** | `@builder-core` — `opencode/subq-savant-1.4-free` | `build-mobile/src/lib/placeClient.ts`, `build-mobile/src/lib/sse.ts`, `build-mobile/src/lib/connectivity.ts`, `build-mobile/src/lib/storage.ts`, `build-mobile/src/store/placesStore.ts`, `build-mobile/src/store/snapshotStore.ts`, `build-mobile/src/lib/__tests__/placeClient.test.ts` | `npm.cmd run test -- placeClient`; reconexão após queda, cleanup de `AbortController`, token apenas em header, cache servido quando offline. |
| **F9.3** | ⬜ | Implementar Hub Multi-Place (`PlacesView.tsx` com cards Online/Offline/Reconectando e resumo ao vivo) + modal de pareamento QR (`qr.ts` + câmera/plugin Capacitor + fallback manual host/porta/código). | **Seção 6** | `@builder-ui` — `opencode/hy4-flash-free` | `build-mobile/src/views/PlacesView.tsx`, `build-mobile/src/components/PairingModal.tsx`, `build-mobile/src/lib/qr.ts` | `npm.cmd run build`; teste manual: parear via QR e via colagem manual; estados Online/Offline/Reconectando atualizando sem reload. |
| **F9.4** | ⬜ | Implementar visões `TimeView.tsx` (suporte visual a **`Ilimitado`** crescente e **`Assinante`**), `AgendaView.tsx` (**somente leitura**: listar, filtrar por dia/status e detalhar reservas) e `HistoryView.tsx` (histórico/incidentes, **`.csv` diários verificados** e **resumo de assinantes do dia** read-only) mobile-first com `OfflineBanner.tsx` (todas as telas somente leitura na v0.2.0; escrita remota reservada para `v1.1`). | **Seção 6** | `@builder-ui` — `opencode/hy4-flash-free` | `build-mobile/src/views/TimeView.tsx`, `build-mobile/src/views/AgendaView.tsx`, `build-mobile/src/views/HistoryView.tsx`, `build-mobile/src/components/OfflineBanner.tsx` | `npm.cmd run typecheck` ; `npm.cmd run build`; em offline o banner aparece com dados do cache congelados e nenhuma tela expõe botões de mutação; layout responsivo em 360 px. |
| **F9.5** | ⬜ | Revisão independente `@reviewer` (segurança de token, SSE cleanup, UX mobile e offline) + `typecheck`/`test`/`build`. | **Seções 6, 8 e 9** | `@reviewer` — `opencode/deepseek-v4.1-flash-free` | Nenhum arquivo de código; relatório de revisão + Seção 8/Seção 9 (coordenador) | `npm.cmd run typecheck` ; `npm.cmd run test` ; `npm.cmd run build`; revisão sem ALTA em token/SSE/offline. |

### Fase 10 — Empacotamento Final `v0.2.0` e Validação Ponta a Ponta

| ID | Status | Tarefa | Seção em `DOCUMENTACAO_ATUALIZACAO_V2.md` | Subagente OpenCode + Modelo Free | Arquivos Exclusivos | Validação |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **F10.1** | ⬜ | Gerar instalador `Build-place/release/GamerXP Setup 0.2.0.exe` (atualizar `version` para `0.2.0`, limpar `ELECTRON_RUN_AS_NODE`, `CSC_IDENTITY_AUTO_DISCOVERY=false`, validar boot e logo). | **Seções 1, 5 e 8** | `@builder-core` (`opencode/subq-savant-1.4-free`) + coordenação local | `Build-place/package.json`, `Build-place/electron-builder.yml`, `Build-place/release/GamerXP Setup 0.2.0.exe` (artefato) | `Test-Path` do `.exe` = `True`; boot do instalado sem erro; logo oficial correto; variáveis de ambiente limpas no comando `dist:win`. |
| **F10.2** | ⬜ | Executar `npm.cmd run build` (PWA em `build-mobile/dist/`) e `npx.cmd cap sync android` em `build-mobile/` (+ guia opcional de JDK/Android SDK portátil sem UAC para gerar `.apk` local). | **Seções 6 e 8** | Coordenação local + `@docs-scaffold` (`opencode/muse-ember-1.1-free`) para o guia | `build-mobile/dist/` (artefato PWA), `build-mobile/android/` (artefato Capacitor), `build-mobile/docs/BUILD_APK_PORTATIL.md` | PWA servida e instalável; `npx.cmd cap sync android` sem erro; guia portátil descreve JDK 17/21 + Command Line Tools **sem UAC**. |
| **F10.3** | ⬜ | Executar roteiro ponta a ponta (2+ places simuladas/reais, acesso via 4G com Tailscale/Cloudflare, queda de internet alternando Online→Offline→Online, agendamento criado na `Build-place` refletindo instantaneamente no `build-mobile` via SSE/snapshot, validação de atraso de 15 min (`late_unacked`), check-in e encerramento, sessão **`Ilimitado`** com contador crescente/saída manual/virada do dia, **assinante** com botão **Habilitar** e saldo preservado, e abertura/verificação do **`.csv` diário** na aba Histórico), atualizar Seção 9 e fazer commit final local. | **Seções 8 e 9** | Coordenação local + `@reviewer` (`opencode/deepseek-v4.1-flash-free`) | `DOCUMENTACAO_ATUALIZACAO_V2.md` (Seção 9), `PASSO_A_PASSO_ATUALIZACAO_V2.md` (marcações), commit local — nenhum outro arquivo | Todos os cenários do roteiro passam; entrada final na Seção 9; `git add -A` ; `git commit -m "release(v0.2.0): validação ponta a ponta"` com `git remote -v` vazio. |

---

## 5. Prompts Padrão Prontos para OpenCode

### 5.1 Prompt para `Build-place/` (`F6`–`F8`)

```text
Execute a etapa [ID] da atualização v0.2.0 do GamerXP (Git e build somente neste PC, sem GitHub).
1. Leia a Seção [N] de DOCUMENTACAO_ATUALIZACAO_V2.md e a última entrada da Seção 9 (Central de Comentários e Handoff).
2. Edite EXCLUSIVAMENTE os arquivos: [lista da coluna "Arquivos Exclusivos" do ID].
3. Não toque em nenhum outro arquivo; não rode git commit; não altere outros .md.
4. Não reintroduza o rótulo "100% Local" nem textos "Offline"/"MRC Local"/"OWCS Local" como posicionamento.
5. Nomenclatura v0.2.0: use **"Ilimitado"** na Gestão de Tempo (`TimeTab`, `SessionCard`, `CorujaoGroupCard`) e mantenha **"Corujão HUD"** exclusivamente na aba/área de HUD de transmissão.
6. Se estiver rodando em paralelo, NÃO edite DOCUMENTACAO_ATUALIZACAO_V2.md — devolva o bloco de Handoff abaixo.
7. Regras Windows PowerShell 5.1: use npm.cmd/npx.cmd, ";" e $LASTEXITCODE, nunca "&&" ou "||".

BLOCO DE HANDOFF (copie e preencha):
- Etapa ID:
- Arquivos alterados:
- Contratos/Interfaces novos ou alterados:
- Decisões tomadas e por quê:
- Avisos para o próximo agente / pendências:
```

### 5.2 Prompt para `build-mobile/` (`F9`–`F10`)

```text
Execute a etapa [ID] do app build-mobile da atualização v0.2.0 do GamerXP.
Stack obrigatória: React 19 + Vite + TypeScript + Tailwind v4 + Zustand + Capacitor + PWA.
1. Leia a Seção 6 (e a Seção [N] quando indicada) de DOCUMENTACAO_ATUALIZACAO_V2.md e a última entrada da Seção 9.
2. Edite EXCLUSIVAMENTE os arquivos: [lista da coluna "Arquivos Exclusivos" do ID].
3. Não edite nada em Build-place/, não altere outros .md, não rode git commit.
4. Segurança: Bearer Token somente em header Authorization — nunca na URL/query/log; SSE via fetch() streaming com AbortController e cleanup.
5. Use npm.cmd/npx.cmd e ";" com $LASTEXITCODE (PowerShell 5.1), nunca "&&"/"||".
6. Se estiver em paralelo, NÃO edite DOCUMENTACAO_ATUALIZACAO_V2.md — devolva o bloco de Handoff.

BLOCO DE HANDOFF (copie e preencha):
- Etapa ID:
- Arquivos alterados:
- Contratos/Interfaces novos ou alterados:
- Decisões tomadas e por quê:
- Avisos para o próximo agente / pendências:
```

### 5.3 Fallback de modelo e regras de subagentes

- **OpenCode free primeiro:** `@explore` (`hy4-flash-free`) para leitura; `@builder-core` (`subq-savant-1.4-free`) para lógica crítica; `@builder-ui` (`hy4-flash-free`) para telas; `@style-hud` (`mimo-v2.6-flash-free`) para polimento visual; `@hud-vision` (`nemotron-3.5-super-vl-free`) para inspeção de prints; `@docs-scaffold` (`muse-ember-1.1-free`) para scaffolds/textos; `@reviewer` (`deepseek-v4.1-flash-free`) para revisão.
- **Paralelismo seguro:** dispatch de vários `@builder-ui` só com **1 arquivo `.tsx` exclusivo diferente** para cada; o coordenador consolida os blocos de Handoff em **uma única entrada** na Seção 9.
- **Se aparecer `FreeUsageLimitError`:** troque temporariamente o `model:` em `.opencode/agents/<agente>.md` (ou no `opencode.json` conforme `F6.1`) pelo fallback free listado na **Seção 7**.
- **Gemini/Antigravity somente** após falha dupla do mesmo agente free ou necessidade crítica — nunca como primeira opção.

---

## 6. Comandos Locais Windows PowerShell

> **PowerShell 5.1:** use `npm.cmd`/`npx.cmd`, separador `;` e `$LASTEXITCODE`. **Nunca** use `&&` ou `||`.

### 6.1 Dev simultâneo (2 terminais)

```powershell
# Terminal 1 — app desktop
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp\Build-place"
npm.cmd run dev

# Terminal 2 — app mobile (PWA em http://localhost:5173)
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp\build-mobile"
npm.cmd run dev
```

> Serve OBS na `4545` e micro-servidor do place na `4646` — portas distintas, não conflitam.

### 6.2 Validação padrão de uma etapa

```powershell
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp\Build-place"
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw "typecheck falhou" }
npm.cmd run test
if ($LASTEXITCODE -ne 0) { throw "test falhou" }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "build falhou" }
```

### 6.3 Build do instalador `Build-place` (`.exe` v0.2.0)

```powershell
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp\Build-place"
Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
$env:CSC_IDENTITY_AUTO_DISCOVERY = "false"
npm.cmd run dist:win
if ($LASTEXITCODE -ne 0) { throw "dist:win falhou" }
Test-Path ".\release\GamerXP Setup 0.2.0.exe"
```

> Dica: se notar lentidão, pause a sincronização do OneDrive durante o `dist:win`.

### 6.4 Build `build-mobile` (PWA + Capacitor)

```powershell
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp\build-mobile"
npm.cmd run typecheck
if ($LASTEXITCODE -ne 0) { throw "typecheck falhou" }
npm.cmd run test
if ($LASTEXITCODE -ne 0) { throw "test falhou" }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw "build falhou" }
npx.cmd cap sync android
if ($LASTEXITCODE -ne 0) { throw "cap sync falhou" }
Test-Path ".\dist\index.html"
```

### 6.5 Setup de conectividade (somente em `F8`/`F10`)

```powershell
# Tailscale — túnel privado principal
winget install --id Tailscale.Tailscale -e
tailscale up --accept-dns=false
tailscale ip -4

# Cloudflare Tunnel — alternativa (quick tunnel para testes)
winget install --id Cloudflare.cloudflared -e
cloudflared tunnel --url http://127.0.0.1:4646
```

> Se `winget` não estiver disponível, instalar pelos sites oficiais. O Java/Android SDK segue o guia portátil sem UAC de `F10.2`.

### 6.6 Checkpoints Git locais (sem remote)

```powershell
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp"
git status -sb
git add -A
git commit -m "feat(F6.1): validar monorepo e configs OpenCode"
git log --oneline -n 10
git remote -v
```

> `git remote -v` **deve continuar vazio** — nada sai deste computador.
