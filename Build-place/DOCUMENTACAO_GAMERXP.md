# GamerXP — Documentação Mestre, Arquitetura, Passo a Passo e Guia de Subagentes OpenCode

> **Aviso (v0.2.0):** Este arquivo documenta o histórico **v0.1.0 (`F0`–`F5`)**. A atualização **v0.2.0 (`Build-place` + `build-mobile` + Agendamentos + Logo Oficial, Fases `F6`–`F10`)** está documentada em [`../DOCUMENTACAO_ATUALIZACAO_V2.md`](../DOCUMENTACAO_ATUALIZACAO_V2.md) e [`../PASSO_A_PASSO_ATUALIZACAO_V2.md`](../PASSO_A_PASSO_ATUALIZACAO_V2.md).

> **Resumo executivo:** Aplicativo desktop **100% local para Windows**, executado **exclusivamente no PC do funcionário** da LAN House (sem instalar cliente nos PCs dos jogadores, consoles, VRs ou Kart/Kard). Reúne dois módulos centrais:
> 1. **Gestão de Tempo de Clientes** — controle de entrada/saída, alerta **persistente e bloqueante** (não fecha até o funcionário clicar em um botão) e **botão de incidente** para falhas técnicas com reposição do tempo inicial.
> 2. **Aba Especial "Corujão" (HUD Broadcast)** — painel de controle no monitor do funcionário que envia placar, equipes e histórico de rounds em tempo real para um **monitor auxiliar/TV**, com templates prontos de jogos clássicos (Valorant, CS2, LoL, Rocket League, R6, EA FC, Jogos de Luta e Genérico) e assets offline.

---

## 1. O Que Temos Hoje (Inventário do Workspace e Ambiente)

Atualizado após a conclusão da **Fase 0** em **19/12/2026** — ambiente **100% local para produção, sem GitHub**.

### 1.1. Estado do Workspace
- **Diretório:** `C:\Users\gamer\OneDrive\Documentos\gamerxp`
- **Status:** **Pronto para iniciar a Fase 1 (`F1.1`)** — toolchain, dependências npm, assets offline, repositório Git **somente local** (sem `remote`/GitHub) e 7 subagentes OpenCode já configurados.

### 1.2. Ferramentas e Dependências Instaladas (Escopo de Usuário — Sem Admin / UAC)
| Ferramenta / Pacote | Status | Versão / Caminho Verificado |
| :--- | :--- | :--- |
| **Node.js LTS** | ✅ Instalado | `v26.15.1` (`%LOCALAPPDATA%\Programs\nodejs`, no PATH do usuário) |
| **npm** | ✅ Instalado | `11.21.3` *(no PowerShell, use `npm.cmd` / `npx.cmd`)* |
| **Git (MinGit portátil)** | ✅ Instalado (local-only) | `2.56.1.windows.2` (`%LOCALAPPDATA%\Programs\Git\cmd`, sem `remote`/GitHub) |
| **OpenCode CLI** | ✅ Instalado | `C:\Users\gamer\.local\bin\opencode.exe` |
| **Subagentes OpenCode** | ✅ Configurados | `opencode.json` + 7 arquivos em `.opencode/agents/` (10 modelos free verificados) |
| **Electron + Toolchain** | ✅ Instalados | `electron` `36.9.5`, `electron-vite` `3.1.0`, `electron-builder` `26.18.0`, `vite` `6.4.6`, `typescript` `5.9.3`, `vitest` `3.2.7`, `esbuild` `0.25.12` |
| **Stack UI / Dados** | ✅ Instalados | `react` / `react-dom` `19.3.1`, `@vitejs/plugin-react` `4.7.0`, `tailwindcss` / `@tailwindcss/vite` `4.3.5`, `zustand` `5.1.0`, `lucide-react` `0.511.0`, `sql.js` `1.17.0`, `clsx` `2.1.1`, `tailwind-merge` `3.7.3` |
| **Assets Offline** | ✅ Baixados/Gerados | **66 arquivos (968,4 KB)** em `public/assets/` (`manifest.json`), incluindo 13 mapas PNG do Valorant, metadados LoL Data Dragon `16.24.1`, SVGs dos 8 templates e 2 áudios `.wav` |
| **winget / WSL / T3 Code** | ✅ Presentes | `winget v1.30.320`, `WSL`, `%LOCALAPPDATA%\Programs\t3code` |

### 1.3. Observações Técnicas do Ambiente Windows Local
- **Sem elevação de Administrador (`IsAdmin: False`):** Node.js e MinGit foram instalados em `%LOCALAPPDATA%\Programs\` para evitar UAC.
- **PowerShell ExecutionPolicy:** scripts `.ps1` estão bloqueados neste Windows; sempre invoque **`npm.cmd`** e **`npx.cmd`** nos terminais PowerShell (ou em scripts `.cmd`).
- **Banco local sem C++ Build Tools:** usamos **`sql.js` `1.17.0`** (SQLite em WebAssembly puro) em vez de `better-sqlite3`, evitando compilar módulos nativos com Visual Studio Build Tools.
- **Variável `ELECTRON_RUN_AS_NODE`:** alguns ambientes/terminais podem herdar essa variável e fazer `electron.exe` exibir a versão do Node embutido (`v22.19.0`); ao rodar `electron` manualmente, remova `Env:ELECTRON_RUN_AS_NODE` se necessário.
- **Zero GitHub:** `git remote -v` deve permanecer vazio. Use Git apenas localmente para checkpoints e rollback.
- *(Opcional)* **VS Code:** pode ser instalado manualmente se desejar editor gráfico (`winget install --id Microsoft.VisualStudioCode -e --source winget`).

---

## 2. Pesquisa de Arquitetura e Melhores Métodos

### 2.1. Framework Desktop: Electron vs Tauri v2 vs Web Pura

Como o app precisa de **janela de alerta acima de qualquer programa** que só fecha após clique e de **controle automático de monitor auxiliar** (sem popups de permissão do navegador), comparamos as três abordagens:

| Critério | **Electron (Recomendado)** | Tauri v2 | Web App + Window Management API |
| :--- | :--- | :--- | :--- |
| **Alerta persistente acima de tudo** | ✅ `setAlwaysOnTop(true, 'screen-saver', 1)` + `closable: false` | ✅ Suportado (via API Rust/JS) | ❌ Navegador bloqueia janelas acima de outros apps; Web Notifications somem sozinhas ou são silenciadas pelo "Não Perturbe" do Windows |
| **Monitor auxiliar (Corujão)** | ✅ `screen.getAllDisplays()` + `BrowserWindow` fullscreen sem moldura, sem pedir permissão | ✅ Suportado, porém com nuances por WebView | ⚠️ `window.getScreenDetails()` exige permissão explícita, gesto de clique e só funciona bem em Chromium |
| **Curva de stack no projeto** | ✅ **100% TypeScript** (ideal para subagentes free) | ❌ Exige Rust + MSVC Build Tools (não instalados na máquina) | ✅ HTML/TS, mas limitado pelo sandbox |
| **Acesso local (SQLite, áudio, logos)** | ✅ Nativo e imediato via Node.js | ✅ Via plugins Rust | ❌ Limitado (IndexedDB/File API) |
| **Renderização consistente** | ✅ Chromium embutido idêntico em qualquer PC | ⚠️ Depende do WebView2 do Windows | ⚠️ Depende do navegador |
| **Tamanho do instalador (~100 MB)** | Irrelevante (roda **apenas no PC do funcionário**) | ~15–30 MB | Zero instalação |

**Veredito:** **Electron** é a escolha técnica mais segura, rápida de construir e com menos pontos de falha para este cenário.

### 2.2. Stack Recomendada
- **Shell Desktop:** Electron (criado com `electron-vite` ou Electron Forge + Vite)
- **Interface (Renderer):** React 19 + TypeScript + Tailwind CSS + componentes Radix UI / `shadcn/ui` + ícones `lucide-react`
- **Estado no Renderer:** Zustand (leve, simples e ótimo para sincronização de HUD e listas em tempo real)
- **Fonte Única da Verdade:** **Main Process** do Electron (mantém timers, fila de alertas e estado oficial do Corujão)
- **Persistência Local:** **SQLite** (`better-sqlite3` — ou `sql.js` caso queira evitar compilação nativa no Windows) + backup automático em JSON em `app.getPath('userData')`
- **Empacotamento Windows:** `electron-builder` (instalador NSIS `.exe` local)

> **Dica de build no Windows:** Se não quiser instalar Build Tools do Visual Studio para compilar `better-sqlite3`, prefira `sql.js` (SQLite em WebAssembly puro) ou verifique o binário pré-compilado do `better-sqlite3` compatível com a versão do Node/Electron.

### 2.3. Melhor Método para Notificação Persistente (Não Sai Até Clicar)

**Por que notificações nativas do Windows (Toast) NÃO servem:**
Elas expiram automaticamente após alguns segundos, são facilmente ignoradas na Central de Ações e podem ser silenciadas pelo modo **Não Perturbe / Foco** do Windows.

**Solução Bulletproof (Janela de Alerta Dedicada no Main Process):**
Quando `Date.now() >= session.expectedEndAt`:
1. Abrir (ou reutilizar) uma **`BrowserWindow` dedicada de Alerta** com:
   - `alwaysOnTop: true` e chamada explícita `alertWin.setAlwaysOnTop(true, 'screen-saver', 1)` — garante ficar acima de navegadores, planilhas e apps abertos no PC do funcionário.
   - `frame: false`, centralizada no monitor **primário** (onde o funcionário trabalha, nunca no monitor auxiliar do Corujão!).
   - `closable: false` + interceptação de fechamento:
     ```ts
     alertWin.on('close', (e) => {
       if (hasUnacknowledgedAlerts()) {
         e.preventDefault();
       }
     });
     ```
   - `mainWin.flashFrame(true)` para piscar na barra de tarefas até que o funcionário dê foco/confirme.
   - **Alarme sonoro local em loop** (Web Audio API ou `<audio>` com arquivo embutido em `public/assets/sounds/`), com botão **"Silenciar Som"** que **mantém a janela travada na tela** até a confirmação explícita.
2. **Fila de Alertas (Alert Queue):** Se 3 ou 4 clientes vencerem no mesmo minuto, todos aparecem **empilhados em uma única janela de alerta**, cada um com botões individuais:
   - **Confirmar / Encerrar Sessão**
   - **Adicionar Tempo** (`+15 min`, `+30 min`, `+1 h`)
   - **Registrar Incidente** (caso o atraso tenha sido falha técnica)
3. **Recuperação pós-reinício:** Ao abrir o app, o Main Process checa sessões no SQLite cujo `expectedEndAt <= Date.now()` e `status !== 'finished'`; se houver alguma, dispara a janela de alerta imediatamente.

### 2.4. Melhor Método para Cronômetros Confiáveis e Botão de Incidente

**Anti-padrão a evitar:** Nunca usar `setInterval(() => seconds--, 1000)` em memória no React. Isso sofre *drift* (atraso acumulado), congela se o Windows suspender ou o PC reiniciar e causa dessincronização entre abas.

**Padrão recomendado (Timestamps Absolutos + SQLite):**
- Persistir na sessão:
  - `originalStartedAt` (timestamp ISO/epoch da entrada inicial)
  - `initialDurationMs` (duração contratada inicialmente pelo cliente, ex.: `3600000` para 1h)
  - `startedAt` (início do ciclo vigente após eventual reposição)
  - `expectedEndAt` (timestamp absoluto de término)
  - `status`: `'active' | 'paused_incident' | 'expired_unacked' | 'finished'`
  - `pausedRemainingMs` (tempo restante salvo caso esteja pausada por incidente)
- O Main Process roda um tick leve a cada **500 ms** calculando `remainingMs = expectedEndAt - Date.now()` e notificando o renderer via IPC apenas quando houver mudança de segundo/status.

**Lógica do Botão de Incidente (ao lado de cada cliente ativo):**
Ao clicar no botão **Incidente**, abre um modal rápido com motivo opcional (ex.: *PC travou*, *queda de energia*, *troca de controle/VR*, *problema no Kart/Kard*) e opções claras:
1. **Repor Tempo Inicial (Padrão):**
   - Devolve integralmente a duração inicial contratada (`initialDurationMs`).
   - Recalcula `startedAt = agora` e `expectedEndAt = agora + initialDurationMs`.
   - Mantém `originalStartedAt` intacto e grava um registro na tabela `incidents` para auditoria.
   - Se a sessão estava com alerta vencido na tela, limpa o alerta correspondente automaticamente.
2. **Pausar por Falha Técnica / Trocar Máquina:**
   - Salva `pausedRemainingMs = Math.max(0, expectedEndAt - agora)` e altera `status = 'paused_incident'`.
   - Permite selecionar **outra estação livre** (ex.: migrar do *PC-04* para o *PC-09*) sem perder o tempo.
   - Ao clicar em **Retomar**, calcula `expectedEndAt = agora + pausedRemainingMs`.
   - Também oferece campo opcional para **bônus manual** (ex.: `+10 min` de cortesia).

### 2.5. Melhor Método para o HUD do Corujão no Monitor Auxiliar

**Arquitetura Dual-Window (Painel de Controle + Saída Limpa):**
- **Janela 1 — Controle (`/`):** Fica no monitor principal do funcionário. Exibe a aba Corujão com botões grandes, atalhos de teclado, preview em miniatura, seletor de monitor e botão **Desfazer (Undo)**.
- **Janela 2 — HUD Público (`/hud`):** Posicionada automaticamente no monitor auxiliar escolhido via `screen.getAllDisplays()`:
  ```ts
  const displays = screen.getAllDisplays();
  const primaryId = screen.getPrimaryDisplay().id;
  const target = displays.find((d) => d.id === selectedDisplayId)
    ?? displays.find((d) => d.id !== primaryId)
    ?? displays[0];

  const hudWin = new BrowserWindow({
    x: target.bounds.x,
    y: target.bounds.y,
    width: target.bounds.width,
    height: target.bounds.height,
    frame: false,
    fullscreen: true,
    alwaysOnTop: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
    },
  });
  ```
- **Botão "Identificar Monitores":** Exibe rapidamente o número grande (`1`, `2`, `3`) em cada tela conectada para o funcionário nunca jogar o HUD no monitor errado.

**Sincronização em Tempo Real (Híbrida: Main Authority + IPC):**
- O **Main Process** guarda o `hudState` oficial (Single Source of Truth) e salva em disco/SQLite para sobreviver a recarregamentos.
- Painel envia comandos via `ipcRenderer.invoke('hud:dispatch', action)` → Main valida, grava no histórico de Undo, atualiza o estado e faz broadcast via `hudWin.webContents.send('hud:state-update', nextState)` (latência `< 16 ms`).
- Quando a janela `/hud` abre ou é reaberta após desconectar o cabo HDMI, ela chama `hud:get-state` e hidrata imediatamente com o placar exato.
- *(Opcional — Bônus para Live/OBS):* Subir um micro-servidor HTTP/WebSocket local embutido em `http://localhost:4545/hud` para que o mesmo HUD possa ser adicionado como **Browser Source no OBS Studio** se o Corujão for transmitido na Twitch/YouTube.

### 2.6. Gestão de Imagens e Assets dos Jogos (100% Offline)

Em eventos/Corujões não se pode depender de CDN externa carregando na hora. **Estratégia:** baixar e embutir os assets localmente dentro de `public/assets/games/<jogo>/`.

| Jogo | Fonte Recomendada de Assets | O que Embutir Localmente |
| :--- | :--- | :--- |
| **Valorant** | `valorant-api.com` (API aberta da comunidade) | Ícones de **condição de vitória de round** (Eliminação, Spike Detonada, Spike Defusada, Tempo Esgotado), logo, ícones de mapas e agentes |
| **CS2** | SVGs/PNGs oficiais/comunitários embutidos + mapas | Ícones de **Eliminação**, **C4 Explodida**, **Kit Defuse**, **Tempo Esgotado**, badges CT/TR e banners de mapas (Mirage, Inferno, Dust2, Nuke, Ancient, Anubis, Train) *(integração futura opcional: CS2 Game State Integration / GSI)* |
| **League of Legends** | **Riot Data Dragon** (`ddragon.leagueoflegends.com`) | Ícones de Dragões Elementais (Fogo, Água, Terra, Vento, Hextech, Chemtech, Ancião), Barão, Arauto, Torres e campeões (se desejado) |
| **Rocket League** | Ícones/SVGs locais | Escudos padrão Azul/Laranja, bola, banner animado de `GOL!` e indicadores de Overtime |
| **R6 / EA FC / Fighting / Genérico** | SVGs locais + Upload do usuário | Ícones de round/set/tempo + upload de **logos dos times da LAN House** copiados para `userData/team-logos/` |

> **Aviso de marca/uso:** Os ativos dos jogos pertencem aos respectivos publishers (Riot, Valve, etc.) e devem ser usados apenas em contexto local/comunitário de eventos presenciais da LAN House, respeitando os termos de fã/comunidade de cada publisher.

---

## 3. Especificação Funcional Detalhada

### 3.1. Módulo 1 — Aba "Gestão de Tempo"

**Objetivo:** Permitir ao funcionário dar entrada rápida em clientes, acompanhar todos os horários em uma tela limpa, receber alertas impossíveis de perder e tratar falhas técnicas em 2 cliques.

**Campos obrigatórios por cliente/sessão:**
- **Nome da pessoa** (ex.: *João Silva*)
- **Máquina / Estação** (com categoria):
  - **PCs** (ex.: `PC-01` .. `PC-20`)
  - **Consoles** (ex.: `PS5-01`, `Xbox-01`)
  - **VRs** (ex.: `VR-01`, `VR-02`)
  - **VR/Console** (ex.: `VR/Console-01`)
  - **Kart / Kard** *(confirmar significado exato na Seção 6 — cadastro 100% editável pela aba Estações)*
- **Hora de início** (`originalStartedAt` e `startedAt` atual; campo opcional `<input type="time">` na **Nova Entrada** permite informar horário retroativo com virada de meia-noite automática — vazio usa o horário atual)
- **Durações rápidas:** `1h`, `2h`, `3h`, `4h`, `5h`, `Corujão (8h)` e minutos customizados
- **Corujão multi-PC (`groupId`):** um único Corujão pode ocupar **1 ou mais máquinas** simultaneamente em cartão agrupado (`CorujaoGroupCard.tsx`), com ações em grupo (`+15m/+30m/+1h`, **`Encerrar Corujão`**) e gerenciamento individual expansível
- **Hora de término previsto** (`expectedEndAt`)
- **Tempo restante em tempo real** com barra de progresso visual:
  - Verde: `> 10 min`
  - Amarelo: `<= 10 min`
  - Vermelho pulsante: `<= 5 min`
  - Vermelho travado + ícone de sino: `Expirado (aguardando clique)`
- **Ações rápidas na linha/card:**
  - `+15 min`, `+30 min`, `+1 h`
  - **`Trocar máquina`** (troca direta sem abrir incidente, preservando tempos/status via `sessions:changeStation`)
  - **Botão `Incidente`** (sempre visível ao lado de cada cliente ativo)
  - `Encerrar` (ou **`Encerrar Corujão`** no grupo e na aba **Corujão (HUD)**)

**Modelo de dados inicial (TypeScript):**
```ts
export type StationCategory = 'pc' | 'console' | 'vr' | 'vr_console' | 'kart_kard';

export interface Station {
  id: string;
  name: string;         // ex.: "PC-01", "PS5-02", "VR-01", "VR/Console-01", "Kard-01"
  category: StationCategory;
  active: boolean;
}

export type SessionStatus =
  | 'active'
  | 'paused_incident'
  | 'expired_unacked'
  | 'finished';

export interface ClientSession {
  id: string;
  customerName: string;
  stationId: string;
  originalStartedAt: number; // epoch ms da entrada original
  startedAt: number;         // epoch ms do ciclo atual (atualiza se repor tempo)
  initialDurationMs: number; // tempo contratado inicialmente
  expectedEndAt: number;     // epoch ms de término
  pausedRemainingMs?: number;
  status: SessionStatus;
  notes?: string;
}

export interface IncidentLog {
  id: string;
  sessionId: string;
  action: 'reset_initial_time' | 'pause' | 'resume' | 'station_swap' | 'bonus_time';
  reason: string;
  previousStationId?: string;
  newStationId?: string;
  createdAt: number;
}
```

**Tabelas SQLite:** `stations`, `sessions`, `incidents`, `hud_presets`, `hud_match_history`, `app_settings`.

---

### 3.2. Módulo 2 — Aba Especial "Corujão" (HUD & Placar)

**Painel do Funcionário (Monitor 1):**
- Seletor de **Template de Jogo** (8 presets prontos)
- Edição rápida dos times: **Nome**, **Tag (3–4 letras)**, **Cor principal**, **Upload de Logo** (local) e botão **Inverter Lados**
- Configuração da partida: **MD1 / MD3 / MD5** (ou FT2/FT3 para jogos de luta), mapa atual, placar de mapas/séries
- Controles de pontuação ao vivo com **atalhos de teclado configuráveis** e botão **Desfazer (Undo)** / **Refazer (Redo)**
- **Preview ao vivo** (miniatura 16:9 fiel ao que aparece no monitor auxiliar)
- Seletor de **Monitor Auxiliar**, botão **Identificar Monitores**, toggle **Abrir/Fechar HUD no Monitor Auxiliar** e opção **Salvar como Preset / Novo Jogo**

**Templates Prontos Inclusos:**

1. **Valorant *(Template Prioritário Completo)***
   - Placar principal (Atacantes vs Defensores com cores verde-água/vermelho), placar de série (MD1/MD3/MD5), mapa atual e badge de lados.
   - **Troca automática de lado** após o **Round 12** e suporte a **Overtime** (`12–12` em diante).
   - **Barra de Histórico de Rounds** (dividida em `1º Half | Intervalo | 2º Half | OT`):
     - Cada slot exibe a **cor/lado do time vencedor** e a **imagem/ícone oficial de como o round foi ganho**:
       - `Eliminação` (caveira/miras)
       - `Spike Detonada` (ícone da Spike explodida)
       - `Spike Defusada` (ícone de defuse)
       - `Tempo Esgotado` (ícone de ampulheta/relógio)
     - Botão rápido no painel do funcionário: `[Time A venceu] -> [Elim | Spike | Defuse | Tempo]` e `[Time B venceu] -> [...]`, além de clicar em um round antigo para corrigir.

2. **Counter-Strike 2 (CS2)**
   - Sistema **MR12 + Overtime**, cores CT (azul) vs TR (âmbar), troca automática de lado no round 12.
   - Barra de histórico de rounds com ícones: `Eliminação`, `C4 Explodida`, `Kit Defuse`, `Tempo Esgotado`.

3. **League of Legends (LoL)**
   - Lado Azul vs Lado Vermelho, placar de Kills, Torres, Ouro (opcional), cronômetro da partida e placar da série.
   - Fila visual de **ícones oficiais do Data Dragon**: Dragões Elementais (Fogo, Água, Terra, Vento, Hextech, Chemtech, Ancião), Arauto e Barão.

4. **Rocket League**
   - Azul vs Laranja, placar de gols, cronômetro `5:00` + modo `OVERTIME (+0:00)`, placar de série e banner rápido animado `GOL!`.

5. **Rainbow Six Siege (R6)**
   - Atacantes vs Defensores, rounds + barra de vitória com ícones (`Eliminação`, `Defuser Plantado`, `Defuser Desarmado`, `Tempo`).

6. **EA FC / FIFA (Consoles)**
   - Barra estilo transmissão de TV (escudos, cores de uniforme, placar, cronômetro, indicador `1T / INT / 2T / PRO / PÊN` e placar de pênaltis).

7. **Jogos de Luta (Street Fighter 6 / Tekken 8 / Mortal Kombat)**
   - Formato `FT2 / FT3`, nomes/tags dos jogadores, marcadores de rounds vencidos, placar de sets e indicador `LOSERS/WINNERS`.

8. **Overwatch 2 (OWCS)**
   - Modos `CONTROL`, `ESCORT`, `HYBRID`, `PUSH`, `FLASHPOINT`, `CLASH`, 16 mapas, progresso/distância e checkpoints (0–6 pips), relógio regressivo `4:00` (`240s`).

9. **Marvel Rivals (MRC)**
   - Estética comic-cyber (`CONVOY`, `DOMINATION`, `CONVERGENCE`), 11 mapas, progresso/checkpoints (0–6 pips), pills de Hero Bans (até 4 por time), relógio regressivo `4:00` (`240s`).

10. **Fortnite (FNCS)**
    - Layout exclusivo de Battle Royale com modo **1 Esquadrão** (`Solo/Duo/Trio/Squad`) ou **2 Esquadrões lado a lado (VS)** mostrando todos os jogadores com **Nome**, status **Vivo/Elim**, **Kills**, **Assistências**, `K+A`, colocação (`#1` com coroa dourada `VICTORY ROYALE!`), pontos, Partida #, Tempestade e Vivos.

11. **Brawlhalla (BCX)**
    - Modo `1v1` / `2v2`, **Stocks** visuais (`1–6`), Legends, 10 mapas, chaveamento (`WINNERS`, `LOSERS`, `GRAND FINALS`, `POOLS`), sets/games e relógio regressivo `8:00` (`480s`).

12. **Genérico / Personalizável (VR / Kart / Eventos Livres)**
    - Placar livre, cores e logos customizáveis, contador de rodadas/voltas/pontos digitável, cronômetro opcional e seletor visual das 16 opções de fonte (`HUD_FONT_PRESETS`).

**Tipografia oficial offline (26 `.woff2` embutidos — `380 KB`) & Auto-fit:**
- Fontes oficiais dos campeonatos mapeadas em `src/shared/hudFonts.ts` (`Tungsten/Teko`, `Stratum2/Rajdhani`, `Beaufort/Cinzel`, `Futura/Montserrat`, `Scout/Oswald`, `Cruyff/Kanit`, `Russo One`, `BigNoodle/Bebas Neue`, `Refrigerator Deluxe/Anton/Orbitron`, `Burbank/Lilita One`, `Bungee`, `Barlow Condensed`, mais campo opcional para fonte instalada no Windows e escala digitável `65–140%`).
- Quebra inteligente de até 2 linhas (`TEAM_NAME_CLASS`) e escala dinâmica para nomes grandes (até 60 caracteres) e placares altos (`scaledTeamFontSize`, `scaledTitleFontSize`, `scaledScoreFontSize`).
- Todos os placares, séries, cronômetro (`MM:SS`), escalas e contadores por jogo aceitam **digitação direta** além de `−/+`.

---

## 4. Passo a Passo de Desenvolvimento (Roadmap)

### Estrutura Sugerida de Pastas
```text
gamerxp/
├── opencode.json                  # Configuração de subagentes e modelos free
├── .opencode/
│   └── agents/                    # Subagentes especializados em Markdown
│       ├── explore.md
│       ├── builder-ui.md
│       ├── hud-vision.md
│       └── reviewer.md
├── public/
│   └── assets/
│       ├── games/                 # Assets 100% offline (valorant, cs2, lol, rl, r6, eafc)
│       └── sounds/                # Áudio local de alarme (loop)
├── src/
│   ├── main/                      # Main Process Electron (timers, alerts, SQLite, HUD window, IPC)
│   │   ├── index.ts
│   │   ├── db.ts
│   │   ├── timerEngine.ts
│   │   ├── alertWindow.ts
│   │   ├── hudWindow.ts
│   │   └── ipc.ts
│   ├── preload/                   # contextBridge seguro e tipado
│   │   └── index.ts
│   └── renderer/                  # App React + Tailwind
│       ├── routes/
│       │   ├── Dashboard.tsx      # Monitor 1 (abas: Tempo, Corujão, Estações, Histórico)
│       │   ├── AlertModal.tsx     # Janela bloqueante de fim de tempo
│       │   └── HudOutput.tsx      # Monitor 2 (saída fullscreen limpa do Corujão)
│       ├── components/
│       │   ├── time/              # Cards/tabela de clientes + Modal de Incidente
│       │   └── hud/templates/     # Um arquivo por jogo (isolado para subagentes em paralelo!)
│       │       ├── ValorantHud.tsx
│       │       ├── Cs2Hud.tsx
│       │       ├── LolHud.tsx
│       │       ├── RocketLeagueHud.tsx
│       │       ├── R6Hud.tsx
│       │       ├── EaFcHud.tsx
│       │       ├── FightingHud.tsx
│       │       └── GenericHud.tsx
│       └── store/                 # Zustand stores sincronizados via IPC
└── package.json
```

### Fases de Execução (Checklist Mestre Verificável — 100% Local, Sem GitHub)

> **Guia operacional detalhado:** siga a ordem e os comandos em [PASSO_A_PASSO_PRODUCAO.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/PASSO_A_PASSO_PRODUCAO.md).  
> **Ao concluir cada item:** marque `[x]` abaixo e registre um comentário de handoff na **Seção 7**.

#### Fase 0 — Setup Local, Dependências, Assets e Agentes OpenCode ✅
- [x] **[F0.1]** Instalar Node.js LTS (`v26.15.1`) e MinGit portátil (`2.56.1.windows.2`) em escopo de usuário (sem UAC) e adicionar ao `Path` do usuário.
- [x] **[F0.2]** Inicializar repositório Git **100% local** (`git init`, `user.name`/`user.email` locais, **sem** `remote`/GitHub) e criar `.gitignore`.
- [x] **[F0.3]** Criar `package.json`, `tsconfig*.json`, `electron.vite.config.ts` e `electron-builder.yml` (`publish: null`) e instalar todas as dependências (`438` pacotes + binário `electron` `36.9.5` extraído e verificado).
- [x] **[F0.4]** Criar e executar `scripts/download-assets.mjs` preenchendo `public/assets/` (`66` arquivos, `968,4 KB`, `manifest.json` + 13 mapas PNG Valorant + LoL Data Dragon `16.24.1` + SVGs + 2 `.wav`).
- [x] **[F0.5]** Configurar `opencode.json` e os 7 subagentes em `.opencode/agents/` com protocolo obrigatório de leitura/handoff pela Seção 7.
- [x] **[F0.6]** Atualizar `DOCUMENTACAO_GAMERXP.md` (Seções 1, 4 e 7), gerar `PASSO_A_PASSO_PRODUCAO.md` e realizar commit inicial local.

#### Fase 1 — Base Electron + React + Tailwind + SQLite (`sql.js`) ✅
- [x] **[F1.1]** Criar contratos/tipos compartilhados em `src/shared/types.ts` e canais IPC em `src/shared/ipc.ts` (estações, sessões, incidentes, fila de alertas e estado do HUD).
- [x] **[F1.2]** Criar `src/preload/index.ts` e `src/preload/index.d.ts` com `contextBridge` seguro (`contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`).
- [x] **[F1.3]** Implementar `src/main/db.ts` usando **`sql.js` (WASM)** com persistência automática atômica em arquivo no `userData`, `transaction()` com rollback e backup JSON (`stations`, `sessions`, `incidents`, `hud_presets`, `hud_match_history`, `app_settings`).
- [x] **[F1.4]** Criar entrypoints `src/main/index.ts`, `src/main/ipc.ts` e bootstrap `src/renderer/index.html` + `src/renderer/src/main.tsx` + `src/renderer/src/index.css` (Tailwind v4).
- [x] **[F1.5]** Criar shell de navegação `Dashboard.tsx` com as abas **Gestão de Tempo**, **Corujão (HUD)**, **Estações** e **Histórico / Incidentes**, validar `typecheck` + `test` + `build` + revisão `@reviewer`.

#### Fase 2 — Gestão de Tempo + Alerta Persistente + Botão de Incidente ✅
- [x] **[F2.1]** Implementar CRUD completo de estações (`pc`, `console`, `vr`, `kart_kard`) na aba Estações + seed inicial editável.
- [x] **[F2.2]** Implementar `src/main/timerEngine.ts` com **timestamps absolutos** (`originalStartedAt`, `startedAt`, `initialDurationMs`, `expectedEndAt`, `pausedRemainingMs`), tick de `500 ms` e recuperação pós-reinício + testes unitários em Vitest (e recuperação de `.sqlite` corrompido via backup JSON em `db.ts`).
- [x] **[F2.3]** Implementar `src/main/alertWindow.ts` e rota `AlertModal.tsx` (`alwaysOnTop`, `setAlwaysOnTop(true, 'screen-saver', 1)`, `closable: false`, `flashFrame(true)`, áudio `./assets/sounds/alarm-expired.wav` em loop com botão de silenciar sem fechar e **fila de múltiplos alertas**).
- [x] **[F2.4]** Implementar interface da aba **Gestão de Tempo** (`TimeTab.tsx`, `SessionCard.tsx` — entrada rápida `30m/1h/2h/3h/8h/custom`, barras de progresso verde/amarelo/vermelho, aviso `./assets/sounds/warning-5min.wav`, `+15m/+30m/+1h`, `Encerrar`).
- [x] **[F2.5]** Implementar **Botão de Incidente** (`IncidentModal.tsx` com **Repor Tempo Inicial** usando `initialDurationMs`, **Pausar / Retomar / Trocar Máquina**, bônus manual e gravação em `incidents` + aba `HistoryTab.tsx`).
- [x] **[F2.6]** Validar suíte Vitest (`15/15`), `typecheck`, `electron-vite build` e revisar diff com `@reviewer` (`F2-review`).

#### Fase 3 — Engine Multi-Monitor do Corujão ✅
- [x] **[F3.1]** Implementar `src/main/hudWindow.ts` listando monitores via `screen.getAllDisplays()`, overlay temporário **Identificar Monitores** (`screen-saver` nível 2) e abertura/fechamento da janela `/hud` fullscreen sem bordas no monitor auxiliar (fallback seguro `1280×720` em 1 monitor).
- [x] **[F3.2]** Implementar store autoritativo do HUD no Main Process (`src/main/hudStore.ts` — `hud:dispatch`, Undo/Redo cap `100` + coalescing `1200 ms`, persistência em `app_settings`, broadcast `hud:state-update`, hidratação `hud:get-state`) + `19` testes unitários em Vitest.
- [x] **[F3.3]** Criar serviço local de upload de logos de times (`src/main/teamLogos.ts` — `userData/team-logos/`, limite 2 MB, proteção anti-XSS SVG/entidades e anti-path-traversal) + `7` testes unitários em Vitest.
- [x] **[F3.4]** Criar painel de controle da aba **Corujão (HUD)** (`CorujaoTab.tsx`, `HudStage.tsx`, `HudOutput.tsx` — times, cores, logos, série MD1/MD3/MD5/FT2/FT3, atalhos de teclado, preview 16:9 ao vivo, seletor de monitor e Undo/Redo) + revisão `@reviewer` (`F3-review`).

#### Fase 4 — Templates de Jogos Offline (Execução Paralela com Arquivos Exclusivos) ✅
- [x] **[F4.1]** Definir `src/renderer/src/components/hud/templates/types.ts` (contrato `HudTemplateProps`), `shared.tsx` e presets/extras offline em `src/shared/hudPresets.ts`, além das regras CS2 MR3 OT, R6 e limpeza de `extra` em `hudStore.ts`.
- [x] **[F4.2]** Implementar `ValorantHud.tsx` *(Prioridade 1)*: placar, troca automática de lado no round 12, Overtime, **barra de histórico de rounds** com ícones offline (`./assets/games/valorant/` — Eliminação, Spike Detonada, Spike Defusada, Tempo Esgotado) e banner dos 13 mapas PNG.
- [x] **[F4.3]** Implementar em paralelo: `Cs2Hud.tsx`, `LolHud.tsx` (dragões/Barão/Arauto/Vastilarvas/torres/ouro) e `RocketLeagueHud.tsx` (`5:00` + OT + banner `GOL!`).
- [x] **[F4.4]** Implementar em paralelo: `R6Hud.tsx`, `EaFcHud.tsx`, `FightingHud.tsx` e `GenericHud.tsx` (VR / Kart / personalizado) + roteador `HudStage.tsx`, `GameExtraControls.tsx` e integração em `CorujaoTab.tsx`.
- [x] **[F4.5]** Revisar diff consolidado (`F4-review`), corrigir achados `ALTA`/`MEDIA`/`BAIXA`, validar `typecheck`, `48/48` testes Vitest, `build` e auditoria de assets offline (`ABS_ASSETS_IN_BUNDLE=0`, `MISSING_OUT_ASSETS=0`).

#### Fase 5 — Polimento, Testes Integrados e Build Instalador `.exe` Local ✅
- [x] **[F5.1]** Testar cenários críticos em suíte integrada (`src/main/__tests__/integration.test.ts`): múltiplos alertas simultâneos com resoluções variadas, troca de estação durante incidente, reinício com sessão vencida/pausada + HUD Valorant no R13, recuperação pós-corrupção SQLite e ciclo `TeamLogoStore` + hot-plug HDMI (`display-added`/`display-metrics-changed`/`display-removed`).
- [x] **[F5.2]** Implementar micro-servidor HTTP/SSE local `src/main/obsServer.ts` (loopback `127.0.0.1:4545`, `/hud`, `/api/hud/state`, `/api/hud/events`, `/assets/*` anti-path-traversal) para uso como **Browser Source no OBS Studio**, com controle `Ativar/Parar` e `Copiar URL` em `CorujaoTab.tsx`.
- [x] **[F5.3]** Gerar ícones multi-resolução do app (`scripts/generate-icon.mjs` → `build/icon.ico` + `build/icon.png`), validar `npm.cmd run typecheck` + `npm.cmd run test` (**60/60**) e gerar instalador NSIS local com `npm.cmd run dist:win` (`publish: null`).
- [x] **[F5.4]** Validar boot real do executável empacotado (`release/win-unpacked/GamerXP.exe` criando `gamerxp.sqlite` e `gamerxp-backup.json` via `sql-wasm.wasm` desempacotado), concluir revisão independente `F5-review` e realizar checkpoint final local no Git.

---

## 5. Subagentes no OpenCode: Economia de Tokens e Guia dos Modelos Free

### 5.1. Como Subagentes Economizam Tokens (e o Mito Comum)

> **Mito comum:** "Usar subagentes sempre gasta menos tokens totais."
> **Realidade (documentação OpenCode + comunidade):** Cada subagente abre uma sessão filha com overhead próprio. O que os subagentes **realmente economizam** são:
> 1. **A janela de contexto da thread principal** — buscas extensas, logs e leitura de dezenas de arquivos ficam isolados no subagente e morrem com ele; apenas um **resumo curto** volta para a conversa principal, evitando crescimento exponencial de custo por turno.
> 2. **Cota paga / limites de modelos fortes** — quando você combina subagentes com **Model Routing**, tarefas braçais (exploração, templates repetitivos, revisão visual) rodam em modelos **gratuitos** especializados.

**Regras de ouro para economizar cota e evitar retrabalho:**
- **Thread principal = Coordenação:** planeja, divide tarefas e revisa o resumo final.
- **Subagentes de busca = Read-Only:** negue `edit` e `shell` para `@explore` e `@reviewer`, evitando loops de correção caros.
- **Profundidade rasa (`1` nível):** nunca deixe um subagente disparar outro subagente em cascata.
- **Arquivos exclusivos em paralelo:** ao criar os HUDs, mande 1 subagente para `ValorantHud.tsx`, outro para `Cs2Hud.tsx` e outro para `LolHud.tsx` — **nunca dois editando o mesmo arquivo**.
- **Prompts curtos e fechados:** passe objetivo, arquivo exato, interface TypeScript de entrada e critério de pronto.

> **⚠️ Privacidade e Rate Limits no OpenCode Free (Zen / Console):**
> - Os modelos gratuitos do OpenCode (gateway Zen, agora redirecionado para **OpenCode Console**) operam com **limites de taxa variáveis** (`FreeUsageLimitError`) e podem **rotacionar** ao longo do tempo.
> - **Atenção à privacidade:** Alguns modelos gratuitos/contributor/stealth podem registrar ou usar prompts para treino/feedback (enquanto modelos específicos como variantes DeepSeek Flash costumam divulgar política zero-retention — sempre confira a tag do modelo no Console). **Regra prática:** **nunca envie dados reais de clientes (CPF, telefone, senha) nem arquivos de configuração com segredos/tokens** para modelos free.

---

### 5.2. Raio-X e Comentários da Comunidade dos 10 Modelos Disponíveis no OpenCode Free

Todos os 10 IDs abaixo foram **verificados diretamente nesta máquina** via `opencode models`. Os comentários refletem o consenso coletado em comunidades como `r/opencode`, `r/opencodeCLI`, `r/LocalLLaMA`, blogs técnicos e benchmarks públicos.

#### Tabela Comparativa Rápida

| Modelo (ID exato) | Perfil Principal | Velocidade | Qualidade em Código | Consenso da Comunidade | Uso Ideal no GamerXP |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `opencode/deepseek-v4.1-flash-free` | Raciocínio / Arquitetura | Média | ⭐⭐⭐⭐⭐ | Mais forte em lógica/planejamento; rate limit aperta rápido | Arquitetura, `timerEngine`, `alertWindow`, lógica de incidente e revisão crítica |
| `opencode/subq-savant-1.4-free` | Precisão / Orquestração | Lenta | ⭐⭐⭐⭐⭐ | Top em exatidão determinística e aderência a specs | Contratos TypeScript, SQLite, IPC e auditoria estrita |
| `opencode/hy4-flash-free` | Operário de Código | Muito rápida | ⭐⭐⭐⭐ | Favorito p/ subagente barato; ótimo tool-calling e limite generoso | Implementação diária, CRUDs, templates de HUD com spec pronta |
| `opencode/muse-ember-1.1-free` | Scaffolding / Docs | Muito rápida | ⭐⭐⭐½ | Muito rápido e econômico (Meta); às vezes "preguiçoso"/superficial | Docs, boilerplate, componentes simples, rascunhos (sempre revisar diff) |
| `opencode/iceman-free` | Executor Estruturado | Média | ⭐⭐⭐½ | Bom meio-termo velocidade/precisão; oscila em pico | Fallback de código estruturado e tarefas médias |
| `opencode/big-pickle` | Stealth Router / Geral | Variável | ⭐⭐⭐⭐ | Queridinho do `r/opencode`; rota dinâmica (ex.: GLM/DeepSeek Flash) | Uso geral e fallback principal (cuidado com tamanho do contexto) |
| `opencode/mimo-v2.6-flash-free` | UI / Estilo Isolado | Rápida | ⭐⭐⭐ | Sentimento misto: bom em benchmarks/UI, mas loops em multi-arquivo | Componentes visuais/CSS isolados de um único HUD |
| `opencode/nemotron-3.5-super-vl-free` | **Visão + Texto (120B MoE)** | Média | ⭐⭐⭐ | Bom lendo imagens/prints/tabelas; edita código demais | **Analisar prints reais de HUDs** e validar screenshots dos templates |
| `opencode/flint-v1.1-free` | MoE 40B Bugs/Repo | Média | ⭐⭐½ | Bons números no papel, mas "experts" inconsistentes na prática | Reserva para funções pequenas e isoladas |
| `opencode/nemotron-3.5-lightning-free` | Ultra-rápido / Contexto 1M | Extrema | ⭐⭐ | Muito rápido (200–600 tok/s), mas ruim em código/UI e tool-calling | **Apenas leitura/resumo bruto** de logs/arquivos enormes (não editar código) |

---

#### Detalhamento Individual por Modelo

1. **`opencode/deepseek-v4.1-flash-free`**
   - **O que dizem na internet:** Amplamente considerado o modelo gratuito mais inteligente para lógica de programação, planejamento e depuração desde o primeiro prompt. Usuários no `r/opencode` e guias de privacidade costumam destacá-lo como referência em raciocínio e frequentemente citam políticas de não-retenção/zero-training melhores que modelos stealth (sempre confirmar no Console).
   - **Críticas/cuidados:** Os limites gratuitos apertam rapidamente em sessões longas; pode ocasionalmente pensar demais (saída verbosa) ou tentar extrapolar o escopo pedido se não receber instruções rígidas.
   - **Onde usar no GamerXP:** Planejamento de fases, engine de timers absolutos, lógica bloqueante de alertas, regras de incidente e revisão final de código crítico.

2. **`opencode/subq-savant-1.4-free`**
   - **O que dizem na internet:** Destaca-se em benchmarks determinísticos da comunidade (precisão/exatidão) e é usado por power users como orquestrador/dispatcher técnico por seguir rigorosamente contratos, tipos e estrutura de arquivos.
   - **Críticas/cuidados:** É mais lento que modelos "Flash" — usar para iterar CSS ou rascunhos desperdiça tempo.
   - **Onde usar no GamerXP:** Definir schemas SQLite, interfaces TypeScript compartilhadas, handlers IPC seguros (`contextBridge`) e auditar bugs sutis de estado.

3. **`opencode/hy4-flash-free`**
   - **O que dizem na internet:** Queridinho do `r/opencode` como **subagente executor**: respostas rápidas, ótimo cumprimento de *tool-calling*, texto natural e limites geralmente mais generosos que DeepSeek. A estratégia mais citada na comunidade é planejar com um modelo forte e descarregar o trabalho pesado/repetitivo no `hy4-flash-free`.
   - **Críticas/cuidados:** Não tem a mesma profundidade arquitetural do DeepSeek — entregue tarefas atômicas e bem especificadas.
   - **Onde usar no GamerXP:** CRUD de estações, telas da aba Gestão de Tempo, botões rápidos, e implementação dos templates de jogos seguindo uma interface pronta.

4. **`opencode/muse-ember-1.1-free`**
   - **O que dizem na internet:** Modelo da Meta muito elogiado pela velocidade e eficiência de tokens em múltiplas interações e janelas grandes.
   - **Críticas/cuidados:** Relatos frequentes no `r/opencode` apontam que pode ser "superficial" ou "preguiçoso" em tarefas difíceis, deixando itens pela metade ou parando no meio da resposta. Comunidade recomenda **nunca aceitar sem revisão**.
   - **Onde usar no GamerXP:** Documentação, textos/labels da UI, scaffolding inicial, criação de dados mockados de teste e rascunhos rápidos.

5. **`opencode/iceman-free`**
   - **O que dizem na internet:** Modelo *stealth/contributor* que aparece bem em pipelines estruturados como um bom meio-termo entre velocidade e precisão.
   - **Críticas/cuidados:** Relatos iniciais mistos (alucinações ocasionais, lentidão em horários de pico) e por ser *contributor/stealth*, trate como podendo registrar prompts.
   - **Onde usar no GamerXP:** Fallback confiável quando `hy4-flash-free` ou `deepseek-v4.1-flash-free` atingirem `FreeUsageLimitError` em tarefas médias.

6. **`opencode/big-pickle`** *(modelo padrão atual da sua máquina)*
   - **O que dizem na internet:** Clássico "coringa" do OpenCode — na prática atua como um alias/roteador stealth que já redirecionou para backends fortes (como variantes GLM e DeepSeek Flash). Adorado no `r/opencode` para o dia a dia.
   - **Críticas/cuidados:** Justamente por rotear dinamicamente, seu comportamento muda de um dia para o outro: usuários relatam dias excelentes e dias com loops repetitivos ou texto ultra-telegráfico. Também consome muitos tokens se deixado livre para ler diretórios grandes. Trate privacidade como desconhecida.
   - **Onde usar no GamerXP:** Conversa geral, tarefas rápidas, revisões auxiliares e fallback quando um modelo específico falhar.

7. **`opencode/mimo-v2.6-flash-free`**
   - **O que dizem na internet:** Opiniões divididas. Em alguns testes de estilo/UI e benchmarks pontuais (ex.: passar suítes `pytest` curtas), usuários elogiam sua inteligência e criatividade visual; em contrapartida, no `r/opencode` muitos chamam de *"benchmaxxed"*, relatando que entra em loop ou perde qualidade em edições multi-arquivo complexas.
   - **Críticas/cuidados:** Evite passar refatorações que mexam em mais de 1–2 arquivos de uma vez.
   - **Onde usar no GamerXP:** Prototipagem visual e polimento CSS/Tailwind de **um componente isolado por vez** (ex.: ajustar a estética do placar de Valorant ou Rocket League).

8. **`opencode/nemotron-3.5-super-vl-free`**
   - **O que dizem na internet:** Modelo aberto multimodal **Visão + Texto (120B-A12B MoE)** da NVIDIA. Bem avaliado para leitura de imagens, prints, tabelas, PDFs e chamadas de ferramenta enxutas.
   - **Críticas/cuidados:** Em programação pura tende a editar código demais ou alucinar restrições pequenas (atrás de DeepSeek/Hy4), e variantes VL gratuitas frequentemente coletam feedback.
   - **Onde usar no GamerXP *(uso estratégico!)*:** Analisar **prints de referência de HUDs oficiais** (Valorant, CS2, LoL, Rocket League) para descrever layout/cores/espaçamento e **revisar screenshots reais do app rodando** para apontar cortes ou desalinhamentos no monitor auxiliar.

9. **`opencode/flint-v1.1-free`**
   - **O que dizem na internet:** MoE de 40B (Recursive) focado em agentes de código e investigação de bugs, com bons números divulgados em benchmarks (SWE-bench/Terminal-Bench).
   - **Críticas/cuidados:** Feedback prático no Reddit é crítico quanto à consistência — vários usuários relatam "experts" erráticos e recomendam evitar em engenharia multi-arquivo pesada.
   - **Onde usar no GamerXP:** Apenas reserva para funções pequenas e isoladas ou caça rápida a bugs pontuais quando os principais estiverem sem cota.

10. **`opencode/nemotron-3.5-lightning-free`**
    - **O que dizem na internet:** Variante ultra-rápida da NVIDIA (200 a 600+ tokens/s) com janela de contexto enorme (até 1M em vários provedores).
    - **Críticas/cuidados:** Consenso muito claro no `r/LocalLLaMA` e `r/opencode`: qualidade fraca em código e UI, "pensa demais" entregando código ruim e costuma quebrar ou entrar em loop em *tool-calling*.
    - **Onde usar no GamerXP:** **Não usar para editar código.** Reserve apenas para tarefas de leitura/resumo bruto de arquivos de log, JSONs gigantes (ex.: listar UUIDs do `valorant-api.com`) ou triagem inicial ultrarrápida.

---

### 5.3. Matriz de Alocação de Subagentes para o Projeto GamerXP

| Subagente | Função | Modelo Primário | Fallback (se bater limite) | Permissões |
| :--- | :--- | :--- | :--- | :--- |
| **`primary` / `@planner`** | Coordenação, arquitetura e quebra de tarefas | `opencode/deepseek-v4.1-flash-free` | `opencode/subq-savant-1.4-free` | Completo (evita leituras massivas inline) |
| **`@explore`** | Mapear arquivos, tipos, assets e dependências | `opencode/nemotron-3.5-lightning-free` (textão) ou `opencode/hy4-flash-free` | `opencode/muse-ember-1.1-free` | **Read-only** (`edit: deny`, `shell: deny`) |
| **`@builder-core`** | Main Process, SQLite, IPC, `timerEngine`, `alertWindow`, incidente | `opencode/subq-savant-1.4-free` | `opencode/deepseek-v4.1-flash-free` | `edit: allow`, `shell: allow` |
| **`@builder-ui`** | Abas React, CRUD estações, templates de HUD (1 arquivo por vez) | `opencode/hy4-flash-free` | `opencode/iceman-free` / `opencode/big-pickle` | `edit: allow`, `shell: deny` (ou restrito) |
| **`@style-hud`** | Micro-ajustes visuais/CSS em **1 template isolado** | `opencode/mimo-v2.6-flash-free` | `opencode/hy4-flash-free` | `edit: allow` (arquivo único), `shell: deny` |
| **`@hud-vision`** | Ler prints de HUDs reais e revisar screenshots da nossa UI | `opencode/nemotron-3.5-super-vl-free` | — (exige suporte a visão) | **Read-only** (`edit: deny`, `shell: deny`) |
| **`@docs-scaffold`** | READMEs, presets JSON, mocks e rascunhos | `opencode/muse-ember-1.1-free` | `opencode/flint-v1.1-free` | `edit: allow`, `shell: deny` |
| **`@reviewer`** | Revisar `git diff`, bugs de timer, vazamentos de IPC | `opencode/deepseek-v4.1-flash-free` | `opencode/big-pickle` | **Read-only** (`edit: deny`, `shell: deny`) |

---

### 5.4. Arquivos de Configuração Prontos para o Projeto

#### `gamerxp/opencode.json`
```json
{
  "$schema": "https://opencode.ai/config.json",
  "default_agent": "build",
  "model": "opencode/deepseek-v4.1-flash-free",
  "small_model": "opencode/hy4-flash-free",
  "agents": {
    "explore": {
      "description": "Busca arquivos e resume contexto sem editar nada",
      "mode": "subagent",
      "model": "opencode/hy4-flash-free",
      "permissions": [
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" }
      ]
    },
    "builder-core": {
      "description": "Implementa logica critica: Electron Main, SQLite, IPC, timers e alertas",
      "mode": "subagent",
      "model": "opencode/subq-savant-1.4-free"
    },
    "builder-ui": {
      "description": "Implementa componentes React/Tailwind e templates de HUD isolados",
      "mode": "subagent",
      "model": "opencode/hy4-flash-free"
    },
    "hud-vision": {
      "description": "Analisa prints de referencia de HUDs e screenshots da interface",
      "mode": "subagent",
      "model": "opencode/nemotron-3.5-super-vl-free",
      "permissions": [
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" }
      ]
    },
    "reviewer": {
      "description": "Revisa diffs e aponta bugs por severidade com arquivo e linha",
      "mode": "subagent",
      "model": "opencode/deepseek-v4.1-flash-free",
      "permissions": [
        { "action": "edit", "resource": "*", "effect": "deny" },
        { "action": "shell", "resource": "*", "effect": "deny" }
      ]
    }
  }
}
```

#### `.opencode/agents/explore.md`
```markdown
---
description: Exploracao read-only do repositorio GamerXP com resumo curto
mode: subagent
model: opencode/hy4-flash-free
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
---
Voce e um explorador somente leitura.
Localize arquivos, interfaces e pontos de integracao relevantes.
Devolva APENAS um resumo objetivo em bullets com caminho:linha (maximo 15 linhas), sem colar arquivos inteiros.
```

#### `.opencode/agents/builder-ui.md`
```markdown
---
description: Implementa um componente ou template de HUD isolado em React/Tailwind
mode: subagent
model: opencode/hy4-flash-free
permissions:
  - action: shell
    resource: "*"
    effect: deny
---
Implemente somente o(s) arquivo(s) explicitamente atribuido(s) no prompt.
Nao altere arquivos de outros templates, IPC ou store global sem instrucao direta.
Mantenha TypeScript estrito, classes Tailwind limpas e assets apontando para /assets/games/.
Ao terminar, informe apenas arquivos alterados e decisoes curtas.
```

#### `.opencode/agents/hud-vision.md`
```markdown
---
description: Analisa screenshots e imagens de referencia de HUDs esports
mode: subagent
model: opencode/nemotron-3.5-super-vl-free
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
---
Inspecione as imagens fornecidas e liste em bullets objetivos:
1. Hierarquia visual, proporcoes e posicionamento dos elementos.
2. Cores hex aproximadas, contraste e legibilidade a distancia (TV/monitor auxiliar).
3. Divergencias ou cortes/sobreposicoes visiveis no screenshot comparado ao template esperado.
```

#### `.opencode/agents/reviewer.md`
```markdown
---
description: Revisa mudancas do GamerXP procurando bugs, drift de timer e falhas de IPC
mode: subagent
model: opencode/deepseek-v4.1-flash-free
permissions:
  - action: edit
    resource: "*"
    effect: deny
  - action: shell
    resource: "*"
    effect: deny
---
Revise apenas as mudancas indicadas em modo somente leitura.
Priorize: (1) perda de alerta persistente ou fechamento acidental, (2) erros de timestamp/incidente, (3) dessincronizacao entre Monitor 1 e Monitor 2 (HUD), (4) exposicao indevida no preload/IPC.
Liste achados por severidade com arquivo:linha e correcao sugerida em 1 frase.
```

#### Exemplo de Fluxo Paralelo na Fase 4 (Templates de Jogos)
Em vez de pedir tudo na mesma conversa (o que explode o contexto):
1. Thread principal define o contrato `HudTemplateProps` em `src/renderer/components/hud/templates/types.ts`.
2. Dispara em paralelo 4 subagentes `@builder-ui` (cada um com **arquivo exclusivo**):
   - Tarefa A → cria **somente** `ValorantHud.tsx`
   - Tarefa B → cria **somente** `Cs2Hud.tsx`
   - Tarefa C → cria **somente** `LolHud.tsx`
   - Tarefa D → cria **somente** `RocketLeagueHud.tsx`
3. Dispara `@hud-vision` em um print real do jogo para conferir fidelidade visual.
4. Dispara `@reviewer` sobre o diff consolidado antes do `git commit`.

> Se qualquer modelo free devolver `FreeUsageLimitError`, basta trocar temporariamente o campo `model:` do subagente para o **Fallback** da tabela na Seção 5.3.

---

## 6. Decisões em Aberto (Confirmar Antes da Fase 1)

1. **O que significa exatamente "o kard" e quais estações existem hoje?**
   - É **Kart / Simulador de Corrida** ou **Cartão/Kard de acesso**? Quantos **PCs**, **Consoles**, **VRs** e **Karts/Kards** você quer pré-cadastrados logo no primeiro uso?
2. **Comportamento padrão do Botão de Incidente:**
   - Prefere que clicar em **Incidente → Repor Tempo Inicial** devolva **100% do tempo contratado** com 1 confirmação (mantendo **Pausar / Trocar Máquina** como segunda opção no mesmo modal)?
3. **Link local para OBS Studio:**
   - Além de exibir o HUD diretamente no **monitor auxiliar HDMI/DisplayPort**, deseja ativar também o micro-servidor local (`http://localhost:4545/hud`) para jogar o placar no **OBS / Twitch / YouTube** durante os Corujões?

---

## 7. Central de Comentários, Verificação e Handoff entre IAs e Subagentes

> **Finalidade:** garantir que nenhuma parte da produção fique desconexa ou perdida entre sessões, IAs diferentes ou subagentes paralelos do OpenCode.

### 7.1. Regras de Governança (Obrigatórias)
1. **Leitura antes da ação:** toda IA ou subagente deve ler a seção técnica referente à sua tarefa (consulte o mapa em [PASSO_A_PASSO_PRODUCAO.md](file:///C:/Users/gamer/OneDrive/Documentos/gamerxp/PASSO_A_PASSO_PRODUCAO.md)) e as **últimas entradas desta Seção 7**.
2. **Fechamento obrigatório:** ao concluir uma etapa, marque `[x]` na **Seção 4** e adicione uma nova entrada sequencial (`#002`, `#003`, ...) abaixo.
3. **Regra Anti-Conflito (Paralelismo):** quando vários subagentes rodarem em paralelo (ex.: Fase 4), **nenhum subagente edita este arquivo diretamente**. Cada um devolve o bloco **Handoff** preenchido no retorno, e **somente o agente coordenador/principal** consolida todos os comentários aqui em uma única edição.
4. **Segurança e Privacidade:** nunca registrar senhas, tokens, conteúdo de `service.json` ou dados pessoais reais de clientes nesta seção.
5. **100% Local:** checkpoints são feitos via Git local (`git add -A; git commit -m "..."`), **sem `remote` e sem envio ao GitHub**.

### 7.2. Template Padrão de Registro de Handoff
```markdown
### #NNN — <Título curto da entrega> (`<ID da etapa>`)
- **Data/Hora:** AAAA-MM-DD HH:MM (-03:00)
- **Agente / Modelo:** <ex.: @builder-core / opencode/subq-savant-1.4-free>
- **Etapas concluídas (Seção 4):** `[F?.?]`
- **Arquivos criados/alterados:** `<caminhos exatos>`
- **Contratos / Interfaces / Schemas afetados:** `<tipos, canais IPC, tabelas ou N/A>`
- **Validação executada:** `<comando + resultado resumido>`
- **Avisos para o próximo agente:** `<edge cases, decisões, bugs conhecidos ou lembretes>`
- **Próxima etapa sugerida:** `[F?.?]`
```

### 7.3. Histórico de Comentários e Handoffs

### #001 — Setup Completo de Produção Local, Dependências, Assets Offline e Agentes OpenCode (`F0.1`–`F0.6`)
- **Data/Hora:** 2026-12-19 19:50 (-03:00)
- **Agente / Modelo:** Orquestrador principal (Antigravity / T3 Code)
- **Etapas concluídas (Seção 4):** `[F0.1]`, `[F0.2]`, `[F0.3]`, `[F0.4]`, `[F0.5]`, `[F0.6]`
- **Arquivos criados/alterados:**
  - `.gitignore`, `package.json`, `package-lock.json`, `tsconfig.json`, `tsconfig.node.json`, `tsconfig.web.json`, `electron.vite.config.ts`, `electron-builder.yml`
  - `scripts/download-assets.mjs` + `public/assets/**` (`manifest.json` + 65 arquivos de imagem/metadados/áudio)
  - `opencode.json` + `.opencode/agents/{explore,builder-core,builder-ui,style-hud,hud-vision,docs-scaffold,reviewer}.md`
  - `DOCUMENTACAO_GAMERXP.md` (Seções 1, 4 e 7) e `PASSO_A_PASSO_PRODUCAO.md`
- **Contratos / Interfaces / Schemas afetados:** toolchain configurada com aliases `@shared` e `@renderer`; `electron-builder.yml` configurado com `publish: null` e `asarUnpack` para `sql-wasm.wasm`.
- **Validação executada:**
  - `node -v` → `v26.15.1` | `npm.cmd -v` → `11.21.3` | `git --version` → `2.56.1.windows.2`
  - `git remote -v` → vazio (100% local, zero GitHub)
  - `npm.cmd install --no-audit --no-fund` → `438` pacotes instalados (`react 19.3.1`, `electron 36.9.5`, `electron-vite 3.1.0`, `electron-builder 26.18.0`, `vite 6.4.6`, `tailwindcss 4.3.5`, `typescript 5.9.3`, `vitest 3.2.7`, `zustand 5.1.0`, `sql.js 1.17.0`, `lucide-react 0.511.0`, `esbuild 0.25.12`)
  - Binário `electron.exe` `36.9.5` verificado (sem `ELECTRON_RUN_AS_NODE`)
  - `node scripts/download-assets.mjs` → `66` arquivos (`968,4 KB`): `valorant` (`19`, incl. 13 mapas PNG + `maps.json`), `lol` (`14`, incl. `ddragon-meta.json` `16.24.1`), `cs2` (`8`), `r6` (`5`), `eafc` (`5`), `generic` (`5`), `rocket-league` (`4`), `fighting` (`4`), `sounds` (`2`: `alarm-expired.wav` `88.244 B`, `warning-5min.wav` `26.504 B`)
- **Avisos para o próximo agente:**
  1. **Use `sql.js` (`1.17.0`)**, NÃO `better-sqlite3` — máquina sem C++ Build Tools. Em produção empacotada, localizar `sql-wasm.wasm` em `process.resourcesPath` (`app.asar.unpacked`) quando `app.isPackaged === true`.
  2. **PowerShell ExecutionPolicy:** sempre use `npm.cmd` / `npx.cmd` em vez de `npm` / `npx`.
  3. **Extração do Electron:** o `extract-zip` do `postinstall` falhou silenciosamente no Node v26; o zip do cache (`%LOCALAPPDATA%\electron\Cache\`) foi extraído manualmente via `Expand-Archive` e `path.txt` foi gravado. Se reinstalar `node_modules` no futuro, valide `npx.cmd electron --version`.
  4. **`ELECTRON_RUN_AS_NODE`:** se `electron --version` imprimir `v22.19.0`, limpe `Env:ELECTRON_RUN_AS_NODE` antes de executar.
  5. **Sem admin e sem GitHub:** nunca rodar instaladores que exijam UAC e nunca adicionar `git remote`.
  6. **Decisões em aberto da Seção 6:** `"o kard"` (Kart/Simulador vs Cartão/Kard), comportamento padrão do Botão de Incidente e servidor opcional do OBS Studio ainda aguardam confirmação do dono antes de finalizar F2/F5.
- **Próxima etapa sugerida:** `[F1.1]` — criar `src/shared/types.ts` e `src/shared/ipc.ts` (delegar a `@builder-core`).

### #002 — Base Completa da Fase 1: Electron + React + Tailwind v4 + `sql.js` + IPC + Dashboard (`F1.1`–`F1.5`)
- **Data/Hora:** 2026-12-19 20:20 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes OpenCode (`subq-savant-1.4-free` em `F1.1`/`F1.2`/`F1.4-main`, `deepseek-v4.1-flash-free` em `F1.3` e `F1-review`, `hy4-flash-free` em `F1.4-renderer`/`F1.5`)
- **Etapas concluídas (Seção 4):** `[F1.1]`, `[F1.2]`, `[F1.3]`, `[F1.4]`, `[F1.5]`
- **Arquivos criados/alterados:**
  - `src/shared/types.ts`, `src/shared/ipc.ts`, `vitest.config.ts`, `tsconfig.node.json` (`@shared/*`), `opencode.json` (`default_agent: "build"`), `electron-builder.yml` (limpeza de `files` duplicados)
  - `src/preload/index.ts`, `src/preload/index.d.ts` (`window.gamerxp` via `contextBridge`)
  - `src/main/db.ts`, `src/main/__tests__/db.test.ts`, `src/main/ipc.ts`, `src/main/index.ts`
  - `src/renderer/index.html`, `src/renderer/src/{main.tsx,index.css,App.tsx}`, `src/renderer/src/lib/cn.ts`, `src/renderer/src/routes/{Dashboard.tsx,AlertModal.tsx,HudOutput.tsx}`
- **Contratos / Interfaces / Schemas afetados:**
  - **27 canais** em `IPC_CHANNELS` (**24 handlers invoke** no Main + **3 eventos push** com unsubscribe) e interface `GamerXpApi` 1:1 entre `shared`, `preload` e `main`.
  - `GamerXpDatabase` (`sql.js` WASM puro, sem `better-sqlite3`): 6 tabelas + seed automático de 10 estações + `transaction()` atômica com rollback + backup JSON automático.
- **Validação executada:**
  - `npm.cmd run typecheck` → exit `0` (`tsconfig.node.json` + `tsconfig.web.json`)
  - `npm.cmd run test` → **8/8 testes passando** em `src/main/__tests__/db.test.ts` (inclui rollback de `transaction()`)
  - `npm.cmd run build` → `out/main/index.js` (`31,32 kB`), `out/preload/index.js` (`3,92 kB`), `out/renderer/index.html` (`0,48 kB`), CSS (`35,12 kB`), JS (`808,02 kB`)
  - Verificação de assets no bundle: `./assets/games/valorant/logo.svg` presente (`True`) e `"/assets/games/` ausente (`False`)
  - **Revisão independente (`F1-review` — `deepseek-v4.1-flash-free`):** `APROVADO COM RESSALVAS`; aplicados ajustes: caminhos `./assets/games/...` (compatível com `loadFile` no `.exe`), `transaction()` em `applyIncident`, guards de `pause`/`resume`/`station_swap`/`finished`/`addMs <= 0`, `extendSession` de `expired_unacked` a partir de `Date.now()`, `ackAlert` resolvendo sessão antes de remover da fila, `activeSessionsCount` filtrando `status === 'active'`, cap de 100 e no-op guard no Undo do HUD, stubs de janela HUD retornando `ok: false`, `app.requestSingleInstanceLock()`, `sandbox: true`, `will-navigate` deny, CSP em produção e remoção de entradas redundantes em `electron-builder.yml`.
- **Avisos para o próximo agente:**
  1. **`opencode.json` usa `"default_agent": "build"`** — anteriormente `"plan"` bloqueou o primeiro worker delegado em modo somente leitura. Workers de revisão (`role: "review"`) devem sempre receber instrução explícita de não editar arquivos.
  2. **Assets em `src/renderer/**`:** sempre use **`./assets/...`** (nunca `/assets/...`) para funcionar corretamente sob `file://` após empacotamento `dist:win`.
  3. **Pendências conscientes para F2/F3 (da revisão `F1-review`):** (a) implementar restauração automática a partir do `backupPath` JSON caso `gamerxp.sqlite` corrompa; (b) conectar `onSessionsTick` + formatação de segundos abaixo de `1 min` no `Dashboard`; (c) remover os casts locais redundantes de `window.gamerxp` quando editar as rotas em F2/F3; (d) substituir os stubs `ok: false` de janela HUD (`HUD_IDENTIFY_DISPLAYS`, `HUD_OPEN_WINDOW`, `HUD_CLOSE_WINDOW`) na F3; (e) `vitest.config.ts` ainda não entra no `include` de `tsconfig.node.json`.
  4. **Decisões em aberto da Seção 6 (para F2):** confirmar significado de `"o kard"` e se o padrão do Botão de Incidente deve ser **Repor 100% do tempo inicial**.
- **Próxima etapa sugerida:** `[F2.1]` — CRUD completo de estações e início da Fase 2 (`timerEngine.ts`, `alertWindow.ts`, `TimeTab.tsx`, `IncidentModal.tsx`).

### #003 — Módulo Completo de Gestão de Tempo, `TimerEngine`, Alerta Bloqueante e Botão de Incidente (`F2.1`–`F2.6`)
- **Data/Hora:** 2026-12-19 21:07 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes OpenCode (`subq-savant-1.4-free` em `F2.2`/`F2-main-wiring`, `deepseek-v4.1-flash-free` em `F2.3` e `F2-review`, `hy4-flash-free` em `F2.1`/`F2.4`/`F2.5`/`F2-dashboard`)
- **Etapas concluídas (Seção 4):** `[F2.1]`, `[F2.2]`, `[F2.3]`, `[F2.4]`, `[F2.5]`, `[F2.6]`
- **Arquivos criados/alterados:**
  - `src/main/timerEngine.ts`, `src/main/__tests__/timerEngine.test.ts` (`6` testes), `src/main/alertWindow.ts`
  - `src/main/db.ts` (recovery de `.sqlite` corrompido via backup JSON + `save()` fora do `ROLLBACK`), `src/main/__tests__/db.test.ts` (`9` testes)
  - `src/main/ipc.ts` (integração `TimerEngine` + validações de domínio), `src/main/index.ts` (`TimerEngine` + `AlertWindowManager` + `did-finish-load` sync + `shutdown()` idempotente)
  - `src/renderer/src/routes/AlertModal.tsx`, `src/renderer/src/routes/Dashboard.tsx`
  - `src/renderer/src/components/stations/StationsTab.tsx`, `src/renderer/src/components/history/HistoryTab.tsx`
  - `src/renderer/src/components/time/{TimeTab,SessionCard,IncidentModal}.tsx`
  - `.gitignore` (`*.tsbuildinfo` adicionado e `tsconfig.*.tsbuildinfo` removidos do índice do Git)
- **Contratos / Interfaces / Schemas afetados:**
  - `TimerEngineOptions` / `TimerEngine { start, stop, tick, sync, getAlerts }` (puro Node/TS, sem Electron).
  - `AlertWindowManager { syncAlerts(alerts, mainWindow), forceClose() }`.
  - `registerIpcHandlers(db, { timerEngine })` — fila de alertas agora tem fonte única no SQLite (`expired_unacked`).
  - Props React: `StationsTabProps`, `HistoryTabProps`, `TimeTabProps`, `SessionCardProps`, `IncidentModalProps`.
- **Validação executada:**
  - `npm.cmd run typecheck` → exit `0` (`tsconfig.node.json` + `tsconfig.web.json`)
  - `npm.cmd run test` → **2 arquivos / 15 testes passando** (`timerEngine.test.ts`: 6/6, `db.test.ts`: 9/9 incl. rollback de `transaction()` e recovery de `.sqlite` corrompido)
  - `npm.cmd run build` → `out/main/index.js` (`47,12 kB`), `out/preload/index.js` (`3,92 kB`), `out/renderer/index.html` (`0,48 kB`), CSS (`60,02 kB`), JS (`919,38 kB`)
  - Assets no bundle: `./assets/sounds/alarm-expired.wav` (`True`), `./assets/sounds/warning-5min.wav` (`True`), `./assets/games/valorant/logo.svg` (`True`), `"/assets/` (`False`)
  - **Revisão independente (`F2-review` — `deepseek-v4.1-flash-free`):** `APROVADO COM RESSALVAS`; aplicados ajustes: filtro `status !== 'finished'` em `TimeTab`, reset de `durationMs` ao limpar/invalidar minutos customizados, poda/cleanup de `Audio` de 5 min, `bonus_time` reativando `expired_unacked` e validando `> 0`, whitelist de `StationCategory` no IPC, `try/catch` no ciclo de `TimerEngine`, `save()` após `COMMIT` fora do `ROLLBACK`, `console.warn` + isolamento de erro no restore de backup JSON, reposicionamento/evitar flash branco em `alertWindow.ts`, guarda anti-race `receivedPush` em `AlertModal.tsx` e bloqueio de botão Desativar em estação ocupada em `StationsTab.tsx`.
- **Avisos para o próximo agente:**
  1. **Melhorias opcionais adiadas da `F2-review`:** (a) adicionar coluna `finished_at` (`finishedAt`) via migração `ALTER TABLE ... ADD COLUMN` com `PRAGMA table_info` para exibir hora real de encerramento no Histórico; (b) debounce de backup JSON (ex.: 30s + `close()`) se o histórico crescer muito; (c) checagem de nome duplicado de estação e `event.senderFrame` no IPC.
  2. **Teste manual recomendado no Windows antes da entrega final:** abrir `npm.cmd run dev`, criar uma sessão curta de 1 min, minimizar/cobrir o app, confirmar alerta `screen-saver` bloqueando fechamento até clicar, testar silenciar som, testar **Incidente → Repor Tempo Inicial** e fechar/reabrir o app com sessão vencida.
  3. **`*.tsbuildinfo` agora está no `.gitignore`** e não entra mais nos commits.
- **Próxima etapa sugerida:** `[F3.1]` — Engine Multi-Monitor do Corujão (`hudWindow.ts`, `hudStore.ts`, `teamLogos.ts`, `CorujaoTab.tsx` e `HudOutput.tsx`).

### #004 — Engine Multi-Monitor do Corujão, `HudStore`, Logos Locais e Painel de Controle (`F3.1`–`F3.4`)
- **Data/Hora:** 2026-12-19 21:54 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes OpenCode (`subq-savant-1.4-free` em `F3.0`/`F3.2`/`F3-main-wiring`, `deepseek-v4.1-flash-free` em `F3.1` e `F3-review`, `hy4-flash-free` em `F3.3`/`F3.4-stage`/`F3-corujao-ui`)
- **Etapas concluídas (Seção 4):** `[F3.1]`, `[F3.2]`, `[F3.3]`, `[F3.4]`
- **Arquivos criados/alterados:**
  - `src/shared/types.ts`, `src/shared/ipc.ts`, `src/preload/index.ts` (novas ações `UPDATE_ROUND`/`ADJUST_SCORE`/`RESET_MATCH.resetSeries`, tipos `HudWindowStatus`/`TeamLogoAsset`/`TeamLogoPickResult`, 5 novos canais IPC)
  - `src/main/hudWindow.ts`, `src/main/hudStore.ts`, `src/main/__tests__/hudStore.test.ts` (`19` testes), `src/main/teamLogos.ts`, `src/main/__tests__/teamLogos.test.ts` (`7` testes)
  - `src/main/ipc.ts` (`IpcHandlerDeps` conectando `HudStore`, `HudWindowManager`, `TeamLogoStore`, `dialog.showOpenDialog`), `src/main/index.ts` (`sendToMain`, `hudStore.startClock()`, `shutdown()`)
  - `src/renderer/src/components/hud/HudStage.tsx`, `src/renderer/src/components/hud/CorujaoTab.tsx`, `src/renderer/src/routes/HudOutput.tsx`, `src/renderer/src/routes/Dashboard.tsx`
- **Contratos / Interfaces / Schemas afetados:**
  - `HudWindowManager { listDisplays, getStatus, open, close, identifyDisplays, pushState, forceClose }`.
  - `HudStore { getState, dispatch, undo, redo, canUndo, canRedo, tickClock, startClock, stopClock }` + `createDefaultHudState` / `reduceHudState` (MR12 auto-swap R12/OT simétrico).
  - `TeamLogoStore { importFromPath, listLogos, deleteLogo }` (puro Node/TS, `dataUrl` base64 compatível com CSP).
  - `HudStageProps { state, compact? }` e `CorujaoTabProps { displays, onRefreshDisplays }`.
- **Validação executada:**
  - `npm.cmd run typecheck` → exit `0` (`tsconfig.node.json` + `tsconfig.web.json`)
  - `npm.cmd run test` → **4 arquivos / 41 testes passando** (`timerEngine.test.ts`: 6/6, `db.test.ts`: 9/9, `teamLogos.test.ts`: 7/7, `hudStore.test.ts`: 19/19)
  - `npm.cmd run build` → `out/main/index.js` (`75,01 kB`), `out/preload/index.js` (`4,60 kB`), `out/renderer/index.html` (`0,48 kB`), CSS (`68,93 kB`), JS (`969,42 kB`)
  - Assets no bundle: `./assets/games/valorant/round-spike-defused.svg` (`True`), `./assets/games/cs2/round-bomb-defused.svg` (`True`), `"/assets/` (`False`)
  - **Revisão independente (`F3-review` — `deepseek-v4.1-flash-free`):** `APROVADO COM RESSALVAS`; aplicados ajustes: coalescing de Undo (`1200 ms`) para `UPDATE_TEAMS`/`UPDATE_MATCH`, `tickClock` sem gravar SQLite a cada segundo (apenas transições de `isOvertime`/`clockRunning` e `stopClock`), `try/catch` no `setInterval` do relógio, validação de `rounds` corrompidos em `normalizeHudState` e guarda de `templateId` em `SET_TEMPLATE`, janela secundária sem roubar foco (`focusable: false` + `showInactive()`), overlays de `identifyDisplays` em `screen-saver` nível 2, decodificação de entidades HTML e bloqueio de tags SMIL/embed em `teamLogos.ts` (com casos extras no teste), e guard de `Space` em `BUTTON`/`A` em `CorujaoTab.tsx`.
- **Avisos para o próximo agente:**
  1. **Melhorias opcionais adiadas da `F3-review`:** (a) na F4/F5, considerar armazenar logos no `HudState` por referência/protocolo local em vez de `dataUrl` base64 (se usarem logos muito grandes em eventos ao vivo); (b) parametrizar troca de lados em OT do CS2 (MR3, a cada 3 rounds) vs Valorant (a cada round) e incluir `r6` em `isRoundBasedTemplate`; (c) relógio derivado de wall-clock (`clockStartedAt`/`clockBaseline`) e backup de `index.json` corrompido em `teamLogos.ts`; (d) listeners `display-added`/`display-metrics-changed` em `hudWindow.ts`.
  2. **Arquitetura pronta para Fase 4:** `HudStage.tsx` já renderiza o palco 16:9 com barra de rounds e será o ponto de encaixe limpo dos 8 templates especializados em `src/renderer/src/components/hud/templates/` (arquivos exclusivos para paralelizar subagentes).
- **Próxima etapa sugerida:** `[F4.1]` — definir `templates/types.ts` e iniciar os 8 templates especializados offline (Valorant completo em prioridade 1).

### #005 — Templates Offline de Jogos do Corujão, Presets e Controles por Jogo (`F4.1`–`F4.5`)
- **Data/Hora:** 2026-12-19 22:35 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes delegados (Waves 1–4 + `F4-review` read-only)
- **Etapas concluídas (Seção 4):** `[F4.1]`, `[F4.2]`, `[F4.3]`, `[F4.4]`, `[F4.5]`
- **Arquivos criados/alterados:**
  - `src/shared/hudPresets.ts` (novo: `VALORANT_MAPS` com 13 PNGs relativos, `CS2_MAPS`, `R6_MAPS`, leitores defensivos `readLolExtra`/`readRlExtra`/`readEaFcExtra`/`readFightingExtra`/`readGenericExtra`, `GENERIC_ICON_PATHS` e `BUILT_IN_PRESETS` com 8 presets offline)
  - `src/renderer/src/components/hud/templates/{types.ts,shared.tsx}` (novos: `HudTemplateProps`, `FONT` em `cqw`, `SERIES_TARGETS`, `formatClock`, `StageFrame`, `TeamBadgeLogo`, `SeriesPips`, `RoundSlotButton`)
  - `src/renderer/src/components/hud/templates/{ValorantHud,Cs2Hud,LolHud,RocketLeagueHud,R6Hud,EaFcHud,FightingHud,GenericHud}.tsx` (8 templates 16:9 especializados e 100% offline)
  - `src/renderer/src/components/hud/HudStage.tsx` (roteador `switch (state.templateId)` para os 8 templates)
  - `src/renderer/src/components/hud/GameExtraControls.tsx` (novo: edição de round antigo `UPDATE_ROUND` + controles de LoL, Rocket League, EA FC, Fighting e Generic)
  - `src/renderer/src/components/hud/CorujaoTab.tsx` (13 mapas Valorant, 9 CS2, 9 R6, 8 presets prontos offline, `selectedRoundNumber`, merge raso de `extra`, controle anti-race de mutações otimistas)
  - `src/renderer/src/routes/HudOutput.tsx` (enquadramento `w-[min(100vw,calc(100vh*16/9))]` contra corte vertical em ultrawide/janelas)
  - `src/main/hudStore.ts` e `src/main/__tests__/hudStore.test.ts` (`r6` round-based, CS2 MR3 OT, `isRoundOvertime` corrigido, `resolveUpdatedWinnerSide`, `ADD_ROUND`/`UNDO_ROUND` simétricos, `cloneExtra` + normalização em `LOAD_STATE`, limpeza de `extra` em `SET_TEMPLATE`/`RESET_MATCH`)
- **Contratos / Interfaces / Schemas afetados:**
  - `HudTemplateProps { state, compact?, onRoundClick?, selectedRoundNumber? }` e `HudStageProps = HudTemplateProps`.
  - `GameExtraControlsProps { hud, selectedRoundNumber, onSelectRound, onDispatch, onUpdateExtra }`.
  - `isRoundOvertime(templateId, roundsCount, scoreA, scoreB)` e `shouldSwapSidesOnRoundEnd(roundNumber, templateId?)`.
- **Validação executada:**
  - `npm.cmd run typecheck` → exit `0` (`tsconfig.node.json` + `tsconfig.web.json`)
  - `npm.cmd run test` → **4 arquivos / 48 testes passando** (`timerEngine.test.ts`: 6/6, `db.test.ts`: 9/9, `teamLogos.test.ts`: 7/7, `hudStore.test.ts`: 26/26)
  - `npm.cmd run build` → `out/main/index.js` (`77,26 kB`), `out/preload/index.js` (`4,60 kB`), `out/renderer/index.html` (`0,48 kB`), CSS (`165,53 kB`), JS (`1.230,62 kB`)
  - Auditoria de bundle: `ABS_ASSETS_IN_BUNDLE=0` (zero `"/assets/`) e `MISSING_OUT_ASSETS=0`
  - **Revisão independente (`F4-review` read-only):** inicialmente `REPROVADO` por 3 bugs `ALTA`, 6 `MEDIA` e 6 `BAIXA`; **todos corrigidos e revalidados**:
    - `ALTA`: `isRoundOvertime` trocado para `>` (evita `OVERTIME` falso em `13–11` e `7–5`); banner `GOL!` no Rocket League corrigido (1 único `ADJUST_SCORE`, `GOAL_BANNER_MAX_AGE_MS = 3200`, `lastGoalBannerAtRef` inicializado com estado atual, comparação monotônica); controle de sequência/pendentes `pendingMutationsRef` + `mutationSeqRef` + rollback em erro em `CorujaoTab.tsx`.
    - `MEDIA`: `resolveUpdatedWinnerSide` em `hudStore.ts`; simetria `ADD_ROUND`/`UNDO_ROUND` via `state.rounds.length + 1` e `normalizeHudState`; preservação de `logoUrl` ao carregar `BUILT_IN_PRESETS`; contador `ROUND` de `FightingHud` derivado de `extra.roundsA + extra.roundsB + 1`; limite `w-[min(100vw,calc(100vh*16/9))]` em `HudOutput.tsx`; `truncate`/`max-w` contra overflow em `GenericHud.tsx` e rodapé de `RocketLeagueHud.tsx`.
    - `BAIXA`: `CARTÕES` em `EaFcHud.tsx` condicionado a `!compact`; `cloneExtra` + `normalizeHudState` em `LOAD_STATE`; `maxLength={10}` no input `Lado` (comporta `LARANJA`); `Ctrl+Shift+Z` → `redo()` e `if (event.repeat) return`; `color-mix()` em vez de concatenação hex alpha em `GameExtraControls.tsx`; fixtures alinhadas ao contrato real em `hudStore.test.ts`.
- **Avisos para o próximo agente:**
  1. **Regra CS2 OT (nota da `F4-review`):** `shouldSwapSidesOnRoundEnd` troca lados em R24 e depois a cada 3 rounds (`27, 30, ...`); caso o operador queira aderir à regra oficial Valve/Major (manter lado do 2º half em R25–R27 e trocar somente após R27), basta ajustar `roundNumber >= 27` em `hudStore.ts` e o teste correspondente.
  2. **Inspeção visual real pendente no Windows:** abrir `npm.cmd run dev` e conferir visualmente os 8 templates em monitor auxiliar 1920×1080 (e testar os fluxos de `F5.1`: multi-alerta, HDMI desconectado, troca de estação e reinício).
  3. **Decisão em aberto da Seção 6.3 (para Fase 5):** confirmar com o usuário se deseja incluir o micro-servidor local opcional para **OBS Studio (`[F5.2]` `http://localhost:4545/hud`)** antes do build `.exe` NSIS.
- **Próxima etapa sugerida:** `[F5.1]`–`[F5.4]` — testes ponta a ponta, servidor OBS opcional (se solicitado), `build/icon.ico` e instalador local Windows (`npm.cmd run dist:win`).

### #006 — Testes Integrados, Servidor Local OBS, Ícone e Build Instalador Windows `.exe` (`F5.1`–`F5.4`)
- **Data/Hora:** 2026-12-19 23:50 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes delegados (Waves 1–2 + `F5-review` read-only)
- **Etapas concluídas (Seção 4):** `[F5.1]`, `[F5.2]`, `[F5.3]`, `[F5.4]`
- **Arquivos criados/alterados:**
  - `src/shared/types.ts` (`ObsServerStatus`), `src/shared/ipc.ts` (5 novos canais: `OBS_GET_STATUS`, `OBS_START`, `OBS_STOP`, `EVENTS_OBS_STATUS`, `EVENTS_DISPLAYS_UPDATE`), `src/preload/index.ts`
  - `src/main/obsServer.ts` (novo: servidor HTTP + SSE puro Node em `127.0.0.1:4545`, zero deps novas, CSP, anti-path-traversal, serialização `start()`/`stop()`, backpressure e `'error'` em SSE)
  - `src/main/__tests__/obsServer.test.ts` (novo: `8` testes) e `src/main/__tests__/integration.test.ts` (novo: `4` testes ponta a ponta)
  - `src/main/hudWindow.ts` (`display-added`/`display-metrics-changed`/`display-removed` + `onDisplaysChange`), `src/main/ipc.ts` (handlers `OBS_*` com validação de porta `1024..65535`), `src/main/index.ts` (`ObsHudServer`, `EVENTS_DISPLAYS_UPDATE`, `resolveWindowIcon()`, `shutdown()`)
  - `src/renderer/src/App.tsx` (rota `pathname === '/hud'`), `src/renderer/src/routes/HudOutput.tsx` (fallback `fetch` + `EventSource` SSE fora do Electron), `src/renderer/src/routes/Dashboard.tsx` (`onDisplaysUpdate`), `src/renderer/src/components/hud/CorujaoTab.tsx` (bloco OBS Studio + `Ativar/Parar` + `Copiar URL`)
  - `scripts/generate-icon.mjs` (novo), `build/icon.ico` (`54.622` B, 5 frames: 16/32/48/64 DIB + 256 PNG), `build/icon.png` (`22.568` B), `electron-builder.yml` (`win.icon: build/icon.ico`, `publish: null`, `asarUnpack: sql-wasm.wasm`)
- **Contratos / Interfaces / Schemas afetados:**
  - `ObsServerStatus { running, port, url, clientsCount, error? }` e `ObsHudServer { getStatus, start, stop, pushState }`.
  - `HudWindowManagerOptions.onDisplaysChange?: (displays: DisplayInfo[]) => void`.
  - `IpcHandlerDeps.obsServer: ObsHudServer`.
- **Validação executada:**
  - `npm.cmd run typecheck` → exit `0` (`tsconfig.node.json` + `tsconfig.web.json`)
  - `npm.cmd run test` → **6 arquivos / 60 testes passando** (`db`: 9, `integration`: 4, `obsServer`: 8, `timerEngine`: 6, `teamLogos`: 7, `hudStore`: 26)
  - `npm.cmd run dist:win` (`ELECTRON_RUN_AS_NODE` limpo, `CSC_IDENTITY_AUTO_DISCOVERY=false`) → exit `0`:
    - `release/GamerXP Setup 0.1.0.exe` (`106.521.107` B)
    - `release/win-unpacked/GamerXP.exe` (`202.708.480` B)
    - `release/win-unpacked/resources/app.asar` (`67.218.057` B)
    - `release/win-unpacked/resources/app.asar.unpacked/node_modules/sql.js/dist/sql-wasm.wasm` (`688.280` B)
    - Bundle offline: `ABS_ASSETS_IN_BUNDLE=0`, `MISSING_OUT_ASSETS=0`
  - **Smoke test do executável empacotado:** `release/win-unpacked/GamerXP.exe --user-data-dir=<temp>` → `ALIVE=True` após 7s, `gamerxp.sqlite` (`69.632` B) e `gamerxp-backup.json` (`2.172` B) criados com sucesso!
  - **Revisão independente (`F5-review` read-only):** `APROVADO COM RESSALVAS` (`0 ALTA`, `2 MEDIA`, `4 BAIXA`). Achados corrigidos e revalidados antes do build final: serialização `start()`/`stop()` concorrentes (`startSeq` + `stopPromise`), guarda `!this.running`, listeners `'error'` em `req`/`res` e backpressure/destroy em SSE (`obsServer.ts`); testes extras `%5c`, `%00`, `assets2` e concorrência (`obsServer.test.ts`); remoção do candidato morto em `resolveWindowIcon()` (`index.ts`); `127.0.0.1` no rótulo do botão e `mountedRef` em `copyObsUrl` (`CorujaoTab.tsx`).
- **Avisos / Próximos passos operacionais:**
  1. Para instalar no PC do funcionário, execute `release\GamerXP Setup 0.1.0.exe` (100% local, sem assinatura digital paga — se o Windows SmartScreen avisar, clique em **Mais informações → Executar assim mesmo**).
  2. No OBS Studio, ative o servidor em **Corujão (HUD) → Controle multi-monitor → Ativar OBS (127.0.0.1:4545)** e crie uma fonte **Navegador (Browser Source)** apontando para `http://127.0.0.1:4545/hud` em `1920×1080`.
  3. **Recomendação prática no local:** testar fisicamente 1 vez com o monitor auxiliar/TV via HDMI conectado para conferir escala/contraste e o alarme sonoro de fim de tempo nas caixas de som do balcão.
- **Estado do projeto:** **Fases 0 a 5 concluídas (100% local, `git remote -v` vazio).**

### #007 — Nova categoria de estação `VR/Console` (`vr_console`)
- **Data/Hora:** 2026-12-20 00:05 (-03:00)
- **Agente / Modelo:** Executor (`gemini-pro-orchestrator-neon` planejador + execução local)
- **Escopo:** Adição da 5ª categoria de estação `vr_console` (rótulo **`VR/Console`**, ícone `Headset`), mantendo `pc`, `console`, `vr` e `kart_kard` separados.
- **Arquivos alterados:**
  - `src/shared/types.ts` (`StationCategory` ampliado com `'vr_console'`)
  - `src/main/ipc.ts` (`VALID_STATION_CATEGORIES` com `'vr_console'`)
  - `src/main/db.ts` (seed inicial passa a 11 estações com `{ name: 'VR/Console-01', category: 'vr_console' }`)
  - `src/renderer/src/components/stations/StationsTab.tsx` (`CATEGORY_META`, `FILTERS` e subtítulo atualizados com `Headset` / `VR/Console`)
  - `src/renderer/src/components/time/TimeTab.tsx` (`CATEGORY_GROUPS` com `vr_console`)
  - `src/renderer/src/components/time/SessionCard.tsx` (`CATEGORY_META` com `Headset` / `VR/Console`)
  - `src/renderer/src/components/time/IncidentModal.tsx` (`CATEGORY_META` e `CATEGORY_ORDER` com `Headset` / `VR/Console`)
  - `src/renderer/src/routes/AlertModal.tsx` (`CATEGORY_LABELS` com `vr_console: 'VR/Console'`)
  - `src/main/__tests__/db.test.ts` (seed 11 estações, CRUD de `vr_console`, contagens pós-criação ajustadas para 12)
  - `src/main/__tests__/integration.test.ts` (contagem pós-recuperação ajustada para 12)
- **Contratos / Compatibilidade:** Bancos SQLite já existentes não são sobrescritos; `VR/Console` fica imediatamente disponível nos filtros e formulários **Nova Estação / Editar** da aba **Estações**. O seed automático `VR/Console-01` aplica-se a bancos novos.
- **Validação & Build:** `npm.cmd run typecheck` (exit `0`), `npm.cmd run test` (**6 arquivos / 60 testes passando**), `npm.cmd run dist:win` (exit `0`, `release/GamerXP Setup 0.1.0.exe` — `106.521.778` B).

### #008 — Durações 4h/5h, Corujão Multi-PC, Horário Inicial Opcional, Troca de Máquina, Tipografia Oficial Offline e 4 Novos Templates (`OW2`, `Marvel Rivals`, `Fortnite`, `Brawlhalla`)
- **Data/Hora:** 2026-12-20 01:20 (-03:00)
- **Agente / Modelo:** Orquestrador + subagentes paralelos (Ondas 2–5) + revisão independente read-only
- **Escopo concluído:**
  1. **Gestão de Tempo:** removida duração `30m`, adicionadas `4h` e `5h` (`1h`, `2h`, `3h`, `4h`, `5h`, `Corujão 8h`); suporte a **Corujão multi-PC** via `group_id` no SQLite (com migração idempotente `ALTER TABLE sessions ADD COLUMN group_id TEXT` sem gerar `.corrupt-*`); `CorujaoGroupCard.tsx` com extensão/encerramento em lote (**`Encerrar Corujão`**) e painel expansível por máquina; botão **`Encerrar Corujão`** também na aba `Corujão (HUD)`.
  2. **Horário inicial opcional:** `<input type="time">` na `Nova Entrada` (vazio = horário atual; preenchido = timestamp retroativo com virada de meia-noite alinhada ao limite de `+15 min` no IPC).
  3. **Troca direta de máquina:** novo canal `sessions:changeStation` preservando tempos/status sem criar incidente, acessível diretamente em `SessionCard.tsx` e nas linhas expansíveis de `CorujaoGroupCard.tsx`.
  4. **Tipografia oficial dos campeonatos (100% offline), auto-fit e valores digitáveis:** `scripts/download-fonts.mjs` baixando **26 `.woff2`** (`380.0 KB`) para `src/renderer/src/assets/fonts/`; `src/shared/hudFonts.ts`; MIME `.woff2`/`.woff`/`.ttf` e CSP `font-src 'self' data:` em `obsServer.ts` e `index.ts`; helpers `scaledTeamFontSize`/`scaledTitleFontSize`/`scaledScoreFontSize` + `TEAM_NAME_CLASS` aplicados nos **12 templates**; `maxLength` de nomes aumentado para `60`; campos numéricos digitáveis em placares, séries, cronômetro `MM:SS`, escala `%` e todos os contadores de `GameExtraControls.tsx`; seletor visual de fontes no `GenericExtraControls`.
  5. **4 novos templates offline (8 → 12):** 19 novos SVGs em `public/assets/games/{ow2,marvel-rivals,fortnite,brawlhalla}/` (67 SVGs / 85 arquivos no manifesto); `Ow2Hud.tsx` (OWCS), `MarvelRivalsHud.tsx` (MRC com Hero Bans), `FortniteHud.tsx` (FNCS exclusivo com modo **1 Esquadrão** ou **2 Esquadrões lado a lado**, kills + assistências individuais, vivo/elim, coroa `#1`) e `BrawlhallaHud.tsx` (BCX 1v1/2v2 com stocks visuais e Legends); 4 novos presets offline em `src/shared/hudPresets.ts` (12 presets); contagem regressiva em `HudStore.tickClock()` para `ow2`, `marvel-rivals` e `brawlhalla`.
- **Revisão independente read-only (`1 ALTA`, `4 MEDIA`, `5 BAIXA`) — todos corrigidos:**
  - `ALTA #1`: `TimeTab` agora agrupa sobre **todas** as sessões abertas mantendo o grupo completo visível sempre que 1 membro casa com filtro/busca (evitando que ações em lote afetem máquinas ocultas).
  - `MEDIA #1`: limiar de wrap de `computeStartTimestamp` alinhado para `14 min` (compatível com `+15 min` no IPC).
  - `MEDIA #2`: `HudStore.tickClock()` passou a decrementar até `0` em `ow2`, `marvel-rivals` e `brawlhalla`.
  - `MEDIA #3`: `NumericField` usa `dirtyRef` para não retroceder o cronômetro ao perder foco sem edição.
  - `MEDIA #4`: relógio de `BrawlhallaHud` passou a usar `scaledTitleFontSize` (`3.4cqw`) em vez de `scaledScoreFontSize`.
  - `BAIXA #1–#5`: sanitização de controle em `sanitizeCustomFontName`, `quickScore`/controle rápido do Fortnite ligado a `fnPointsA`/`fnPointsB`, limpeza de `hudCustomFont` ao escolher preset, checkpoints alinhados em `max={6}`, fixtures corrigidas e novos testes (`tickClock` regressivo + `groupId`/`startedAt` no backup JSON).
- **Validação & Build:** `npm.cmd run typecheck` (exit `0`), `npm.cmd run test` (**6 arquivos / 72 testes passando**), `npm.cmd run build` (exit `0`, `ABS_ASSETS_IN_BUNDLE=0`, `WOFF2_COUNT=26`), `npm.cmd run dist:win` (exit `0`, `release/GamerXP Setup 0.1.0.exe` — `106.949.046` B).

### #009 — Abertura da Documentação v0.2.0 (Ecossistema Build-place + build-mobile)
- **Data/Hora:** 2026-12-20
- **Agente / Modelo:** Orquestrador + Lane C (configs OpenCode da raiz, `.gitignore` da raiz e sincronização dos docs legados de `Build-place/`)
- **Escopo:** Abertura da documentação da **v0.2.0**: migração da raiz para o monorepo (`Build-place/` para o app desktop/servidor Electron e `build-mobile/` para o app React + Vite + Tailwind + Capacitor/PWA), logo oficial salva em `assets/brand/gamerxp-logo.png` (raiz do monorepo) e configs OpenCode na raiz (`opencode.json`, `.opencode/agents/*.md` e `.gitignore` cobrindo `Build-place/` e `build-mobile/`).
- **Ponteiro:** A documentação completa da v0.2.0 (Agendamentos + Logo Oficial, Fases `F6`–`F10`) está em [`../DOCUMENTACAO_ATUALIZACAO_V2.md`](../DOCUMENTACAO_ATUALIZACAO_V2.md); a **Seção 9** desse arquivo continua o log a partir de `#009+`. Passo a passo em [`../PASSO_A_PASSO_ATUALIZACAO_V2.md`](../PASSO_A_PASSO_ATUALIZACAO_V2.md).
