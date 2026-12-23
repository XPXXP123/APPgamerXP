# build-mobile — App do Gestor GamerXP (v0.2.0)

Aplicativo mobile-first e PWA do gestor para acompanhamento remoto multi-place do **GamerXP**, conectado ao micro-servidor HTTP REST + SSE de cada instalação `Build-place/` (porta `4646`).

- **Stack:** React 19 + Vite 6 + TypeScript + Tailwind CSS + Capacitor 7 (APK Android).
- **Fronteira do monorepo:** build e dependências (`package.json` / `node_modules`) independentes de `Build-place/`. Comunicação exclusivamente via HTTP/SSE (`/api/v1/*`), com contratos copiados em [`src/types/place.ts`](src/types/place.ts).

## Comandos

```powershell
npm.cmd install
npm.cmd run dev        # Vite em http://localhost:5174
npm.cmd run typecheck  # tsc --noEmit
npm.cmd test           # vitest run
npm.cmd run build      # tsc -b && vite build (dist/)
```

## Estrutura (F9.1 + F9.2)

```text
build-mobile/
├── capacitor.config.ts        # appId com.gamerxp.mobile, webDir dist, androidScheme http
├── index.html
├── tailwind.config.js / postcss.config.js
├── vite.config.ts             # base './' + config do Vitest
├── public/assets/brand/        # gamerxp-logo.png (logo oficial)
└── src/
    ├── App.tsx / main.tsx     # shell mínimo (telas completas em F9.3/F9.4)
    ├── index.css              # tema dark/neon GamerXP
    ├── types/place.ts         # contratos do PlaceServer + SavedPlace
    └── lib/
        ├── storage.ts         # Multi-Place em localStorage (fallback memória)
        ├── placeClient.ts     # REST /api/v1/* + SSE via fetch streaming
        └── __tests__/placeClient.test.ts
```

## Camada de dados

- `storage.ts`: `PlaceStorage` (CRUD de `SavedPlace[]` + `activePlaceId`), singleton `placeStorage` e helpers (`loadPlaces`, `upsertPlace`, `removePlace`, `getActivePlace`, `touchPlace`…).
- `placeClient.ts`: `checkHealth`, `pairWithPlace`, `parsePairingPayload`, `getSnapshot`, `getAvailability`, `listBookings`, `createBooking`, `checkInBooking`, `cancelBooking`, `markBookingNoShow`, `listSubscribers`, `enableSubscriberDailyTime`, `listDailyHistory`, `readDailyHistory` e `connectPlaceEvents` (SSE com `Authorization: Bearer`, backoff exponencial e `AbortController`).

> v0.2.0 é **somente leitura**: as mutações existem para a v1.1 (`allowRemoteWrites`).
