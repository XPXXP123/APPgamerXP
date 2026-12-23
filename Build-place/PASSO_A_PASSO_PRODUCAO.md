# GamerXP — Passo a Passo Operacional de Produção (100% Local)

> **Aviso (v0.2.0):** `F0`–`F5` (v0.1.0) foram concluídas aqui; os próximos passos **v0.2.0 (`F6`–`F10`)** estão em [`../PASSO_A_PASSO_ATUALIZACAO_V2.md`](../PASSO_A_PASSO_ATUALIZACAO_V2.md).

> **Como usar os dois `.md` juntos:**
> - **`PASSO_A_PASSO_PRODUCAO.md` *(este arquivo)*:** roteiro prático de execução etapa por etapa (`F0` → `F5`), indicando **qual seção ler** em `DOCUMENTACAO_GAMERXP.md`, **qual subagente OpenCode acionar**, **quais arquivos são exclusivos** e **como validar localmente**.
> - **[DOCUMENTACAO_GAMERXP.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/DOCUMENTACAO_GAMERXP.md):** manual técnico completo + **Seção 4 (Checklist Mestre para marcar `[x]`)** + **Seção 7 (Central de Comentários e Handoff entre IAs e Subagentes)** para que nenhuma etapa fique desconexa ou perdida.
>
> **Regra do projeto:** Produção **100% local neste PC Windows, sem GitHub**. O Git instalado serve apenas para checkpoints e rollback locais (`git remote -v` permanece vazio).

---

## 1. Inventário do Que Já Foi Baixado e Está Pronto

Tudo abaixo foi instalado e verificado em **19/12/2026** (escopo de usuário, sem exigir privilégios de administrador):

| Item | Versão / Quantidade | Local / Observação |
| :--- | :--- | :--- |
| **Node.js LTS** | `v26.15.1` | `%LOCALAPPDATA%\Programs\nodejs` (no PATH do usuário) |
| **npm** | `11.21.3` | No PowerShell, usar **`npm.cmd`** e **`npx.cmd`** |
| **Git (MinGit portátil)** | `2.56.1.windows.2` | `%LOCALAPPDATA%\Programs\Git\cmd` (somente local, sem GitHub) |
| **Electron** | `36.9.5` | Binário extraído em `node_modules\electron\dist\electron.exe` |
| **electron-vite / vite** | `3.1.0` / `6.4.6` | Build e dev server de `main`, `preload` e `renderer` |
| **electron-builder** | `26.18.0` | Gera instalador Windows NSIS `.exe` local (`publish: null`) |
| **React / React DOM** | `19.3.1` | `@vitejs/plugin-react` `4.7.0` |
| **Tailwind CSS** | `4.3.5` | Integrado via `@tailwindcss/vite` `4.3.5` |
| **TypeScript / Vitest** | `5.9.3` / `3.2.7` | Checagem estrita + testes unitários locais |
| **Zustand / Lucide / Utils** | `5.1.0` / `0.511.0` / `clsx 2.1.1` + `tailwind-merge 3.7.3` | Estado leve e ícones de UI |
| **sql.js (SQLite WASM)** | `1.17.0` | Banco local sem precisar de Visual Studio C++ Build Tools |
| **esbuild** | `0.25.12` | Verificado e funcionando |
| **Assets Offline** | **66 arquivos (968,4 KB)** | `public/assets/manifest.json` (`valorant: 19` incl. 13 mapas PNG, `lol: 14` incl. Data Dragon `16.24.1`, `cs2: 8`, `r6: 5`, `eafc: 5`, `generic: 5`, `rocket-league: 4`, `fighting: 4`, `sounds: 2` `.wav`) |
| **Subagentes OpenCode** | **7 agentes prontos** | `opencode.json` + `.opencode/agents/{explore,builder-core,builder-ui,style-hud,hud-vision,docs-scaffold,reviewer}.md` |

> **Total de pacotes npm instalados:** `438` pacotes em `node_modules/`.

---

## 2. Mapa de Referência Cruzada (`PASSO_A_PASSO` → `DOCUMENTACAO_GAMERXP.md`)

Sempre que for executar ou explicar um passo, consulte a seção exata no documento principal:

| Tema / Etapa | Seção em `DOCUMENTACAO_GAMERXP.md` | O que contém lá |
| :--- | :--- | :--- |
| Ambiente e versões reais | **Seção 1** (`1.1`–`1.3`) | Inventário local, caminhos, restrições Windows (`npm.cmd`, `sql.js`, sem UAC) |
| Escolha do framework (Electron) | **Seção 2.1 e 2.2** | Comparativo Electron vs Tauri vs Web Pura e stack completa |
| Notificação persistente bloqueante | **Seção 2.3** | `BrowserWindow` `screen-saver`, `closable: false`, `flashFrame`, som em loop e fila |
| Cronômetros e Botão de Incidente | **Seção 2.4** | Timestamps absolutos, recovery pós-reinício, reposição de `initialDurationMs` e pausa/troca |
| HUD do Corujão no monitor auxiliar | **Seção 2.5** | Dual-window (`screen.getAllDisplays()`), IPC híbrido, Undo/Redo e bônus OBS |
| Assets e imagens offline dos jogos | **Seção 2.6** | Estratégia offline em `public/assets/games/` e aviso de marca |
| Campos, interfaces e SQLite (Tempo) | **Seção 3.1** | `Station`, `ClientSession`, `IncidentLog`, cores de barra e tabelas |
| Os 8 templates do Corujão | **Seção 3.2** | Valorant completo (rounds + ícones), CS2, LoL, Rocket League, R6, EA FC, Fighting, Genérico |
| Checklist Mestre para marcar `[x]` | **Seção 4** | Estrutura de pastas + checklist `F0.1` até `F5.4` |
| Economia de tokens e 10 modelos free | **Seção 5.1, 5.2 e 5.3** | Consenso da comunidade por modelo, matriz de alocação e fallbacks |
| Configs dos subagentes OpenCode | **Seção 5.4** | Explicação de `opencode.json` e `.opencode/agents/*.md` |
| Perguntas abertas antes do código | **Seção 6** | `"o kard"`, padrão do botão de Incidente, servidor OBS opcional |
| Log entre IAs e Subagentes | **Seção 7** (`7.1`–`7.3`) | Regras anti-conflito, template padrão e histórico (`#001`, `#002`, ...) |

---

## 3. Passo a Passo Operacional Completo (`F0` → `F5`)

> **Fechamento padrão de TODA etapa:**  
> 1. Validar com os comandos/testes locais da etapa.  
> 2. Marcar `[x]` no ID correspondente da **Seção 4** de [DOCUMENTACAO_GAMERXP.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/DOCUMENTACAO_GAMERXP.md).  
> 3. Adicionar o registro `#NNN` na **Seção 7** de [DOCUMENTACAO_GAMERXP.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/DOCUMENTACAO_GAMERXP.md) com os comentários/handoff para o próximo agente.  
> 4. Fazer checkpoint local no Git (sem GitHub): `git add -A; git commit -m "feat(<ID>): resumo"`.

---

### Fase 0 — Setup Local, Dependências, Assets e Agentes ✅ *(CONCLUÍDA)*

| ID | Status | Explicação no `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- |
| **F0.1** | ✅ | Seção 1.2 e 1.3 | Node.js `v26.15.1` + MinGit `2.56.1.windows.2` instalados sem UAC e no PATH de usuário |
| **F0.2** | ✅ | Seção 1.1 e 7.1 | `git init` local, `git remote -v` vazio, `.gitignore` criado |
| **F0.3** | ✅ | Seção 2.2 | `package.json`, `tsconfig*.json`, `electron.vite.config.ts`, `electron-builder.yml`, `438` pacotes + `electron 36.9.5` |
| **F0.4** | ✅ | Seção 2.6 | `scripts/download-assets.mjs` gerou `public/assets/manifest.json` com `66` arquivos (`968,4 KB`) |
| **F0.5** | ✅ | Seção 5.3 e 5.4 | `opencode.json` e 7 subagentes em `.opencode/agents/` com protocolo de Handoff |
| **F0.6** | ✅ | Seções 4 e 7 | Documentos atualizados, entrada `#001` gravada e commit inicial local |

---

### Fase 1 — Base Electron + React + Tailwind + SQLite (`sql.js`) ✅ *(CONCLUÍDA)*

| ID | Status | Tarefa | Explicação em `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- | :--- |
| **F1.1** | ✅ | Criar tipos compartilhados e contratos IPC | Seções **3.1**, **3.2** e **2.5** | `src/shared/types.ts`, `src/shared/ipc.ts` (27 canais / 24 invokes + 3 eventos), `vitest.config.ts` |
| **F1.2** | ✅ | Criar bridge segura `preload` | Seções **2.2** e **2.5** | `src/preload/index.ts`, `src/preload/index.d.ts` (`contextBridge`, `sandbox: true`, 1:1 com `GamerXpApi`) |
| **F1.3** | ✅ | Implementar banco SQLite em `sql.js` (WASM) + backup JSON | Seções **2.2**, **2.4** e **3.1** | `src/main/db.ts` (6 tabelas, seed 11 estações incl. `VR/Console-01`, `transaction()` atômica) + testes Vitest |
| **F1.4** | ✅ | Entrypoints Main, IPC e Renderer (Tailwind v4) | Seções **2.2** e **4** | `src/main/{index,ipc}.ts` (single-instance lock, CSP, `will-navigate`, guards de domínio) + `src/renderer/**` |
| **F1.5** | ✅ | Shell `Dashboard.tsx` (4 abas) + revisão da Fase 1 | Seções **3.1**, **3.2** e **4** | `Dashboard.tsx` (paths `./assets/`), `AlertModal.tsx`, `HudOutput.tsx`, `build` + `F1-review` aplicados |

---

### Fase 2 — Gestão de Tempo + Alerta Persistente + Incidente ✅ *(CONCLUÍDA)*

| ID | Status | Tarefa | Explicação em `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- | :--- |
| **F2.1** | ✅ | CRUD de Estações (PCs, Consoles, VRs, VR/Console, Kart/Kard) | Seção **3.1** *(+ Seção **6.1**)* | `StationsTab.tsx` (KPIs, filtros, criar/editar/ativar/desativar/remover, bloqueio em ocupada) + validações IPC |
| **F2.2** | ✅ | `timerEngine.ts` (timestamps absolutos + tick `500 ms` + recovery) | Seção **2.4** | `timerEngine.ts` + recovery JSON em `db.ts` + **15/15 testes Vitest** (`6` timerEngine + `9` db) |
| **F2.3** | ✅ | `alertWindow.ts` + `AlertModal.tsx` (bloqueante, som loop, fila) | Seção **2.3** | `screen-saver` nível 1, `closable: false`, monitor primário, `./assets/sounds/alarm-expired.wav` em loop + reativação por novo alerta |
| **F2.4** | ✅ | Aba **Gestão de Tempo** (entrada rápida, horário opcional, multi-PC, troca direta) | Seção **3.1** | `TimeTab.tsx`, `SessionCard.tsx`, `CorujaoGroupCard.tsx` (`1h–5h`, `Corujão 8h`, início opcional, troca sem incidente, `Encerrar Corujão`) |
| **F2.5** | ✅ | **Botão de Incidente** (repor `initialDurationMs`, pausar/trocar máquina, log) | Seções **2.4** e **3.1** *(+ Seção **6.2**)* | `IncidentModal.tsx` (5 ações, motivo obrigatório, `originalStartedAt` preservado) + `HistoryTab.tsx` |
| **F2.6** | ✅ | Bateria de testes da Fase 2 + revisão crítica | Seções **2.3**, **2.4** e **7** | `typecheck`, `15/15 Vitest`, `build`, bundle `./assets/` verificado e `F2-review` aplicado |

---

### Fase 3 — Engine Multi-Monitor do Corujão ✅ *(CONCLUÍDA)*

| ID | Status | Tarefa | Explicação em `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- | :--- |
| **F3.1** | ✅ | `hudWindow.ts` (`screen.getAllDisplays()`, identificar monitores, `/hud` fullscreen) | Seção **2.5** | Secundário fullscreen sem roubar foco (`showInactive`), primário modo teste `1280×720`, overlays `screen-saver` nível 2 |
| **F3.2** | ✅ | Store autoritativo do HUD no Main + Undo/Redo + hidratação | Seção **2.5** | `hudStore.ts` (coalescing Undo `1200 ms`, `tickClock` sem spam SQLite, MR12 auto-swap/OT) + **19/19 testes Vitest** |
| **F3.3** | ✅ | Upload local de logos de times (`userData/team-logos/`) | Seção **2.6** e **3.2** | `teamLogos.ts` (2 MB max, anti-XSS SVG/entidades/SMIL, anti-traversal) + **7/7 testes Vitest** |
| **F3.4** | ✅ | Painel **Corujão (HUD)** + Preview 16:9 + atalhos + rota `HudOutput.tsx` | Seção **2.5** e **3.2** | `CorujaoTab.tsx`, `HudStage.tsx`, `HudOutput.tsx`, `typecheck`, **41/41 Vitest**, `build` e `F3-review` aplicados |

---

### Fase 4 — Templates de Jogos Offline *(Paralelo por Arquivo Exclusivo!)* ✅ *(CONCLUÍDA)*

| ID | Status | Tarefa | Explicação em `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- | :--- |
| **F4.1** | ✅ | Contrato `HudTemplateProps`, helpers compartilhados, presets offline e regras de store | Seções **3.2**, **5.4** e **2.6** | `types.ts`, `shared.tsx`, `hudPresets.ts` (8 presets + 13 mapas Valorant + parsers `extra`) + CS2 MR3 OT, R6 e limpeza de `extra` em `hudStore.ts` |
| **F4.2** | ✅ | **Prioridade 1:** `ValorantHud.tsx` (barra de rounds + ícones + OT + troca lado) | Seções **3.2 (item 1)** e **2.6** | Placar VCT, 13 banners PNG offline, 4 ícones SVG (`./assets/games/valorant/`), `1º HALF | INT | 2º HALF | OT` clicável |
| **F4.3** | ✅ | `Cs2Hud.tsx`, `LolHud.tsx`, `RocketLeagueHud.tsx` | Seção **3.2 (itens 2–4)** | CT/TR MR12 + OT, LoL kills/torres/ouro/dragões/Barão/Arauto/Vastilarvas, RL `5:00` + OT + banner `GOL!` sem leak |
| **F4.4** | ✅ | **12 templates offline** + fontes oficiais + controles digitáveis | Seção **3.2 (itens 1–12)** | `OW2`, `Marvel Rivals`, `Fortnite` (1/2 esquadrões, kills+assists), `Brawlhalla` + 26 `.woff2` embutidos + auto-fit + `Encerrar Corujão` |
| **F4.5** | ✅ | Revisão independente (`F4-review`), correções e revalidação | Seção **5.2**, **5.3** e **7** | `F4-review` corrigida (3 ALTA, 6 MEDIA, 6 BAIXA); `typecheck`, **48/48 Vitest**, `build`, `ABS_ASSETS_IN_BUNDLE=0`, `MISSING_OUT_ASSETS=0` |

---

### Fase 5 — Polimento, Testes Integrados e Build `.exe` Local ✅ *(CONCLUÍDA)*

| ID | Status | Tarefa | Explicação em `DOCUMENTACAO_GAMERXP.md` | Resultado Verificado |
| :--- | :--- | :--- | :--- | :--- |
| **F5.1** | ✅ | Testes ponta a ponta + hot-plug HDMI | Seções **2.3**, **2.4** e **2.5** | `integration.test.ts` (**4/4** cenários reais) + `display-added`/`display-metrics-changed`/`display-removed` em `hudWindow.ts`/`Dashboard.tsx` |
| **F5.2** | ✅ | Micro-servidor local `http://127.0.0.1:4545/hud` para OBS Studio | Seções **2.5** e **6.3** | `src/main/obsServer.ts` (loopback HTTP+SSE, anti-traversal, `8/8` testes) + `HudOutput.tsx` SSE + toggle/copiar em `CorujaoTab.tsx` |
| **F5.3** | ✅ | Ícone do app + build instalador NSIS `.exe` local (`publish: null`) | Seção **2.2** | `build/icon.ico` (`54.622` B, 5 frames) + `typecheck` + **60/60 Vitest** + `release/GamerXP Setup 0.1.0.exe` (`106.521.107` B) |
| **F5.4** | ✅ | Smoke test do `.exe` empacotado + revisões + commits locais | Seção **4** e **7** | **72/72 Vitest**, 26 `.woff2` offline, `ABS_ASSETS_IN_BUNDLE=0`, revisão independente aplicada e `dist:win` atualizado (`#008`) |

---

## 4. Como Conduzir os Subagentes no OpenCode Sem Perder Contexto

### Prompt Padrão (copie e troque apenas o ID e os arquivos)
```text
Execute a etapa [F1.1] do projeto GamerXP (100% local, sem GitHub).
1. Leia a Seção [3.1, 3.2 e 2.5] de DOCUMENTACAO_GAMERXP.md e a última entrada da Seção 7 (Central de Comentários e Handoff).
2. Edite EXCLUSIVAMENTE os arquivos: src/shared/types.ts, src/shared/ipc.ts.
3. Não edite DOCUMENTACAO_GAMERXP.md se estiver rodando em paralelo — devolva o bloco de Handoff padronizado (Etapa ID, Arquivos alterados, Contratos/Interfaces, Avisos para o próximo agente).
```

### Fluxo Recomendado para Economizar Tokens Free
1. Abra a thread principal (`plan` / `deepseek-v4.1-flash-free`) apenas para **coordenar, consolidar a Seção 7 e fazer commits locais**.
2. Delegue buscas para **`@explore`** (read-only), lógica crítica para **`@builder-core`** (`subq-savant-1.4-free`), telas/templates para **`@builder-ui`** (`hy4-flash-free`), inspeção de prints para **`@hud-vision`** (`nemotron-3.5-super-vl-free`) e revisão de diff para **`@reviewer`** (`deepseek-v4.1-flash-free`).
3. **Paralelismo seguro:** na **F4.3** e **F4.4**, dispare vários `@builder-ui` em paralelo dando **1 único arquivo `.tsx` diferente para cada**. Quando todos responderem, o coordenador junta os blocos de Handoff em **uma única entrada** na Seção 7 de `DOCUMENTACAO_GAMERXP.md`.
4. Se algum modelo free exibir `FreeUsageLimitError`, troque temporariamente `model:` em `.opencode/agents/<agente>.md` pelo **Fallback** listado na tabela acima (ou na Seção 5.3 de `DOCUMENTACAO_GAMERXP.md`).

---

## 5. Comandos Locais do Dia a Dia (Windows PowerShell — Sem GitHub)

> **Importante:** neste Windows, use **`npm.cmd`** e **`npx.cmd`** (o PowerShell bloqueia wrappers `.ps1`).

```powershell
# Entrar na pasta do projeto
cd "C:\Users\gamer\OneDrive\Documentos\gamerxp"

# Rodar em modo desenvolvimento (janela Electron + hot reload)
npm.cmd run dev

# Checar tipos TypeScript (main + preload + renderer)
npm.cmd run typecheck

# Rodar testes unitários (Vitest)
npm.cmd run test

# Atualizar/rebaixar assets offline (valorant-api + LoL Data Dragon + SVGs + WAVs)
npm.cmd run assets:sync

# Gerar build de produção e instalador Windows (.exe em release/)
npm.cmd run dist:win

# Checkpoints locais com Git (ZERO GitHub!)
git status -sb
git add -A
git commit -m "feat(F1.1): resumo do que foi feito"
git log --oneline -n 10

# Desfazer alteração acidental em um arquivo ainda não commitado
git diff
git checkout -- caminho/do/arquivo.ts
```

> **Dicas rápidas:**
> - **Se `electron --version` imprimir `v22.19.0`:** limpe a variável herdada rodando `Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue` antes do comando.
> - **OneDrive:** se notar lentidão durante `npm.cmd run dist:win`, pause a sincronização do OneDrive por alguns minutos enquanto gera o instalador `.exe`.
> - **Segurança:** `git remote -v` deve continuar vazio — nada sai deste computador.
> - **Próximos passos v0.2.0 (`F6`–`F10`):** ver [`../PASSO_A_PASSO_ATUALIZACAO_V2.md`](../PASSO_A_PASSO_ATUALIZACAO_V2.md).
