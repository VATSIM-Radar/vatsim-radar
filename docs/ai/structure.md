# VATSIM Radar Architecture Map

This is a routing map for agents, optimized for answering **"where should I look next?"**. It describes ownership and data flow, not implementation invariants. Before changing a subsystem, open the matching section here and then check [`decisions.md`](./decisions.md) for constraints.

## How To Use This Map

1. Start with [System Overview](#system-overview) when the affected runtime or data owner is unclear.
2. Jump to [Frontend](#frontend), [Backend And Data](#backend-and-data), or [Repository Workflow](#repository-workflow).
3. Use [Common Change Paths](#common-change-paths) for cross-layer work.
4. Search `decisions.md` by subsystem or file name before changing established behavior.

Keep this file structural:

- Record directory ownership, entry points, data flow, and common change paths here.
- Record behavioral invariants and chosen tradeoffs in `decisions.md`.
- Do not append incident history, temporary debugging notes, or facts already obvious from one file.
- Update an existing section instead of adding an isolated note at the end.

## System Overview

### Project Shape

VATSIM Radar is a Nuxt 4 application with:

- A Vue/OpenLayers client in `app/`.
- Nitro server routes and plugins in `server/`.
- Shared client/server utilities in `app/utils/`, with server-only utilities under `app/utils/server/`.
- Prisma/MariaDB persistence in `prisma/`.
- A VitePress documentation site in `docs/`.
- Build-time Nuxt modules in `modules/`.

Important root files:

- `nuxt.config.ts` configures `srcDir: 'app/'`, modules, runtime config, PWA, Nitro route rules, dev port `8080`, the Vite development pre-bundling list (`vite.optimizeDeps.include`), and the Safari 15 client build target.
- `eslint.config.mjs` extends the generated `.nuxt/eslint.config.mjs` and owns the flat ESLint configuration, including Stylistic's consolidated `list-style` rule for JavaScript/TypeScript lists and Vue's rules for template expressions; `package.json` defines the `lint:ts` and `lint` commands. Check `docs/ai/decisions.md` before migrating formatting rules.
- `package.json` defines the main workflows: `yarn dev`, `yarn build`, `yarn lint`, `yarn typecheck`, `yarn docs:*`.
- `.stylelintrc.cjs` owns the Stylelint preset chain and rule overrides; `package.json` defines the `stylelint` script over `app/**/*.css`, `app/**/*.scss`, and `app/**/*.vue`. Stylelint dependency versions are pinned in `package.json` and resolved in `yarn.lock`.
- `package.json` also owns version-specific dependency build policy through `dependenciesMeta`; `.yarnrc.yml` selects the checked-in Yarn release and the `node-modules` linker.
- `prisma/schema.prisma` defines persisted user/auth/settings/list/message/notam models.
- `docker-compose*.yml` files describe local/prebuilt deployment environments.
- `.config/Dockerfile` and `.config/debug.Dockerfile` build production/prebuilt images on `node:26-slim`; `.config/dev.Dockerfile` and `.config/dev-arm64.Dockerfile` define development bases. `.config/command.sh` installs dependencies into the bind-mounted development checkout; standalone workers start through `.config/worker*.sh` and `.config/navigraph*.sh`. Image publishing is owned by `.github/workflows/publish*.yaml`, while their shared checks live in `.github/actions/codecheck/action.yaml` and run on Node 22.
- `.github/workflows/publish.yaml` and `publish-next.yaml` write the GitHub environment secret `ENV` into `.env` before building the production image; that file is copied into the image and read by the application, data worker, and Navigraph worker at runtime. Their separate public/prebuilt jobs copy `.env.example` instead.

### Navigraph Data Flow

- `app/utils/server/navigraph/db.ts` owns Navigraph token/package discovery, SQLite file validation, active database handles, cycle metadata, and cleanup of old `.s3db` files (excluding the active cycle files). It is called by the main Nitro app through `server/plugins/cron.ts`, by the data worker through `app/utils/server/tasks.ts`, and by `.config/navigraph*.sh` through `app/utils/server/worker/navigraph.ts`.
- `app/utils/server/navigraph/cache.ts` materializes validated Navigraph databases through the standalone `app/utils/server/worker/navigraph-cache-builder.ts`, which opens the source path again and removes it on a SQLite file/corruption failure; the main app and Navigraph worker consume the resulting JSON cache.
- Production application commands in `.config/Dockerfile` and `.config/debug.Dockerfile` and production worker commands in `.config/worker-prod.sh` (data worker) and `.config/navigraph-prod.sh` (Navigraph worker) load `/radar/.env` through Node's `--env-file`. Development workers use `.config/worker.sh` and `.config/navigraph.sh` and receive variables through `env_file` in `docker-compose.yml` instead; check the actual deployment command and environment-loading path when diagnosing credentials. The application runs Prisma migrations before starting Node; data-worker booking signing starts in `getBookingSignature()` in `app/utils/server/vatsim/update.ts`.
- `.config/k8s/ingress.yml` defines public host/path routing for production and next, including F5 NGINX `server-snippets` for custom upstream error handling.
- `.config/k8s/f5-values.yml` contains Helm values for the F5 NGINX Ingress Controller, including the global `worker-connections` setting used by the generated NGINX configuration.

Nuxt dev-server notes:

- In development, `@nuxt/vite-builder` creates a Vite-node Unix socket under `/tmp/nuxt-vite-*/nuxt.sock`. `connect ENOENT` for that path means Nitro/Nuxt tried to reach the dev builder socket after it was removed, failed to start, or during a restart race.
- `nuxt.config.ts` sets `imports.dirs: ['composables/**']`; Nuxt's auto-import module rescans these directories on builder file events. Its `unimport` scanner enumerates matching files and reads each one, so transient editor backup files in `app/composables/` can be encountered during a scan. The development source is bind-mounted into `/radar` by `docker-compose.yml`.
- Experimental `nuxt.config.ts` flags such as `vite.experimental.bundledDev`, top-level `experimental.watcher`, streaming, and async context settings can affect this dev-server path before application code runs.
- The development listener is configured by `devServer` in `nuxt.config.ts`; `@nuxt/cli` also caches its resolved port/hostname in `node_modules/.cache/nuxt/dev-server.json` for eager binding on the next start. Check both when startup fails before Nuxt loads the application.
- SSR streaming warnings for `/` should start with global render paths: `app/layouts/default.vue` uses `useHead()` with a `bodyClose` Cloudflare script and reads `cookiePolicyStatus()`, while `app/plugins/init.ts` calls `useIframeHeader()` which sets the CSP response header through `app/composables/iframe.ts`.

### Runtime Topology

The app has three main runtime layers:

1. Client UI and map rendering:
   - Vue pages/components under `app/pages` and `app/components`.
   - Pinia stores in `app/store`.
   - OpenLayers map setup in `app/components/views/ViewMap.vue`.
   - Map feature rendering and update logic in `app/composables/render`.

2. Nitro API and SSR context:
   - API route files under `server/api`.
   - Nitro plugins under `server/plugins`.
   - Server helpers under `app/utils/server`.

3. Background data ingestion/cache:
   - In-memory `radarStorage` in `app/utils/server/storage.ts`.
   - Redis synchronization in `app/utils/server/redis.ts` and `server/plugins/vatsim.ts`.
   - Cron/data jobs in `app/utils/server/tasks.ts` and `server/plugins/cron.ts`.
   - VATSIM-specific data enrichment in `app/utils/server/vatsim/*`.

PWA and browser-cache behavior:

- `nuxt.config.ts` configures `@vite-pwa/nuxt` with prompted service-worker updates, periodic update checks, Workbox precaching with `static/**/*` excluded, and a `static-assets` runtime cache for hashed build assets.
- Production client chunks land in `.output/public/static/` via `app.buildAssetsDir` in `nuxt.config.ts`. Nitro server chunks live in `.output/server/chunks/`. For `nuxt analyze`, use `meta.json` to locate the named chunks under `<buildDir>/dist/client/_nuxt/`.
- Production and next application images are built atomically in `.config/Dockerfile` (the Nuxt build runs inside the image). Their Kubernetes Deployments use `Recreate`, while the production HPA can scale the application to multiple identical-image pods; asset-version mismatches should therefore be traced first to browser/service-worker or edge-cache state, and then to image-tag consistency across the active pods.
- PWA manifest `handle_links: 'not-preferred'` only controls whether an installed PWA prefers handling links to its own origin; it does not make external anchors open in new tabs. External links must use `target="_blank"` (or `window.open`) at their individual call sites.
- `app/components/features/layout/LayoutUpdatePopup.vue` applies a pending service-worker update or reloads the page when the app reports a new version.
- `app/plugins/db.client.ts` initializes the browser-side Dexie database through `app/composables/render/idb.ts`; several dataset-update handlers in `app/composables/init.ts` delete the database and call `location.reload()` after IndexedDB failures. A persistent browser-cache/service-worker or IndexedDB failure can therefore appear as a page refresh loop.
- The Dexie database is named `vatsim-radar-db`; the cleanup call in `initClientDB()` targets the legacy name `vatsim-radar`, so it does not remove the current database.

### Data Flow

High-level data path:

1. Background jobs fetch external data from VATSIM, VATSpy, SimAware, VATGlasses, Navigraph, Patreon, FAA/AeroNav, etc.
2. Server jobs normalize data into `radarStorage` and/or Redis.
3. Nitro API routes expose compact or detailed datasets under `/api/data/**`.
4. Client initialization in `app/composables/init.ts` checks versions, downloads changed datasets, and caches large static datasets in IndexedDB via `app/composables/render/idb.ts`.
5. `useDataStore()` in `app/composables/render/storage.ts` holds reactive live/static data used by rendering, overlays, filters, and feature components.
6. `ViewMap.vue` creates the OpenLayers map and mounts map layers/components.
7. `app/composables/render/update/*` combines live aircraft/ATC data with static datasets into airport/sector/aircraft render state.

Fast live updates:

- Client websocket management lives in `app/composables/render/ws.ts`.
- Server websocket implementation lives in `app/utils/server/vatsim/ws.ts`.
- Websocket updates currently focus on own-flight/self-coordinate fast updates and tab coordination.
- Client reconnects are timer-driven: `checkForWSData()` checks the last server `check` timestamp every 5 seconds and does not reconnect directly from the socket `close` handler. Its cleanup closes the socket indirectly (via the `radar-socket-closed` localStorage marker) and clears the shared reconnect interval; if the socket is closed while the tab is hidden, visibility handling does not restart that websocket check until the owning component is mounted again or its setting watcher runs.

## Frontend

### Client Entry Points

- `app/app.vue` is the Nuxt app root. It provides OpenLayers `map` and `layer-group` refs to descendants and handles iframe postMessage auth/logout integration.
- `app/layouts/default.vue` is the main shell. It mounts header/footer, init/update popups, data policy UI, theme selection, supervisor checks, and route content.
- `app/pages/index.vue` renders the main map page through async `ViewMap`.
- `app/error.vue` renders Nuxt error states.

The main page is mostly client-only because the map and OpenLayers state are browser-bound.

### State Model

There are two different state layers:

- Pinia stores:
  - `app/store/index.ts` (`useStore`) owns user/session state, UI flags, settings/presets/bookmarks, init status, events/bookings, device flags, and high-level VATSIM data fetch actions.
- `app/store/map.ts` (`useMapStore`) owns map view state, overlays, selected aircraft, distance tool state, rendered IDs, and Navigraph update progress.

Favorite-list performance path:

- `useStore().lists` in `app/store/index.ts` is an enriched getter, not a raw-list lookup: it scans current VATSIM pilots/prefiles/controllers/bookings and rebuilds/sorts every list user.
- `setVatsimDataStore()` calls the list-aware filters on each live-data update; `app/composables/settings/filter.ts` invokes `store.lists` while checking each pilot/controller when a list filter is active. The total work therefore grows with both live-data volume and favorite-list membership.
- `app/composables/render/aircraft/style.ts` uses the raw `user.lists` for the aircraft style path via `favoritesMap`; this is separate from the heavier enriched `store.lists` getter.

- Module-level reactive data store:
  - `app/composables/render/storage.ts` exposes `useDataStore()`.
  - This is not Pinia. It is a singleton object of refs/shallowRefs for large live and static datasets.
  - It stores VATSIM live data, VATSpy, SimAware, VATGlasses, SIGMETs, tracks, Navigraph waypoints/procedures, airport/sector render lists, and visible pilots.

When adding general UI/session state, use Pinia. When adding large map/datafeed state used by render loops, check `useDataStore()` first.

Vue lifecycle and scope checks are concentrated in `app/composables/index.ts`, `app/composables/map/click-outside.ts`, `app/composables/render/storage.ts`, and the airport composables. Dashboard aircraft lists and `MapMinifiedOverlays.vue` also restore a captured component scope when creating airport computations after setup.

### Map And Rendering

Client performance audit entry points:

- `app/components/map/settings/filters/MapFiltersDebug.vue` displays the latest `useStore().bench` durations written by `logBench()` in `app/composables/index.ts`. `mapRender` spans OpenLayers `precompose` to `postcompose` in `ViewMap.vue`, including layer drawing and decluttering. `smoothMovement` measures active interpolation and feature updates in `aircraft/smooth.ts`. `dataShort` covers compact feed conversion, filtering and indexing in `setVatsimDataStore()` in `render/storage.ts`.
- Aircraft hot path: `app/components/map/layers/MapAircraftList.vue` throttles visibility/render updates, `app/composables/render/aircraft/index.ts` reconciles OpenLayers aircraft/line features, `app/composables/render/aircraft/style.ts` supplies the per-feature style callback, and `app/composables/render/aircraft/smooth.ts` owns the optional frame loop.
- Live-data fan-out: `app/composables/render/storage.ts` converts compact/mandatory feeds and `app/composables/index.ts` maps `short`/`mandatory` timestamps to update callbacks; `app/composables/render/update/index.ts` rebuilds derived airport/sector state.
- Aircraft startup tracing: `checkForData()` in `app/composables/init.ts` delegates to `useStore().getVATSIMData()` in `app/store/index.ts`, which owns compact-feed version gating and mandatory fallback. `MapAircraftList.vue` seeds `visiblePilots` from `_mandatoryData`; airport/dashboard restrictions also read `airportsList`, whose replacement triggers the same throttled visibility recalculation as live-feed updates. Country-based flight filters in `app/composables/settings/filter.ts` resolve countries through the VATSpy-backed `getAirportCountry()` in `app/composables/vatsim/airport.ts`.
- Visibility feedback: `app/components/views/ViewMap.vue` derives `renderedPilots`/`renderedAirports` from OpenLayers declutter during throttled `postrender` callbacks; these sets feed aircraft visibility, style decluttering, and smooth-movement decisions.
- Enriched list getters: `app/store/index.ts` computes `lists`, `friends`, and `allFriends` from current live datasets; consumers in filters and aircraft styling can therefore add live-array scans to update paths.

Core files:

- `app/components/views/ViewMap.vue` creates the OpenLayers `Map`, wires controls/popups/layers, and orchestrates map-only UI.
- `app/composables/render/index.ts` contains shared render constants/helpers.
- `app/composables/render/storage.ts` owns the client data store and VATSIM data conversion functions.
- `initBookings()` in `app/composables/render/storage.ts` constructs the map booking request window from map settings or explicit booking override times; the endpoint lives under `server/api/data/vatsim/bookings/`.
- The VATSIM worker stores `fastUpdatesEnabled` in `regularData`; `app/utils/server/storage.ts` forwards it through full/short and compact/compact-short endpoints. The client stores it in `useDataStore().vatsim.data` for mandatory fetch scheduling, short-data check cadence, and aircraft smoothing; when fast updates are disabled by either the feed or the local preference, short data also populates the mandatory aircraft state. WebSocket management remains separate.
- `app/composables/render/update/index.ts` is the main recompute entry point for controllers/aircraft/airports/sectors.
- `app/composables/render/update/aircraft.ts` updates aircraft-derived state.
- `app/composables/render/update/atc.ts` updates controller/ATC-derived state.
- `app/composables/render/update/vatglasses.ts` merges VATGlasses sector ownership into render state.
- ATIS active runways: `updateAirportAtisConfig()` in `app/composables/render/update/utils.ts` feeds combined or D/A ATIS texts to `getActiveRunways()` in `app/utils/shared/runway-detection.ts`. The parser normalizes runway lists before applying departure, arrival and common markers, with a five-word window for tentative runways and a fallback for unqualified opening lists. Its colocated tests cover ATIS phrasings from the VATSIM feed. VATGlasses uses the result to pick the active runway configuration.
- `app/composables/render/airports/index.ts` reuses TRACON matches while airport object identities and the SimAware version stay stable after initialization. `render/update/index.ts` replaces airport objects on data rebuild. `render/airports/layers/airport.ts` compares ordered controller and aircraft references before updating OpenLayers properties.
- Airport Approach/TRACON rendering has two fallback paths: `updateVATGlasses()` can add VG-owned controllers and mark them in `atcAddedDuringUpdate`, while `getRenderAirportsList()` uses that set to exclude controllers from SimAware TRACON matching; `setMapAirports()` renders a 50 km circle when no SimAware feature remains for an airport.
- `app/composables/render/aircraft/*`, `airports/*`, `sectors/*`, `navigraph/*` build OpenLayers styles/features/layers for each domain.
- `app/composables/render/aircraft/tracks.ts` builds straight arrival/departure lines and historical turn segments from QuestDB data; `app/components/map/navigraph/NavigraphRoute.vue` builds the pilot's parsed route and aircraft-to-waypoint connectors. Both families use the shared `greatCircleToOl()` helper in `app/utils/index.ts` for Turf great-circle generation, antimeridian splitting, and OpenLayers conversion.
- Navigraph static-layer rendering is coordinated by `app/components/map/navigraph/NavigraphLayers.vue`. Most Navigraph feature kinds share one `VectorImageLayer`/`VectorSource`; NDB/VHF use a separate `VectorLayer`. Waypoints, airways, navaids, holdings, and airspace use the longitude/latitude grid in `app/utils/map/spatial-index.ts` to query viewport candidates instead of scanning complete AIRAC collections after every extent change. Airspace uses bounded cached, client-generated polygon geometries. The shared style callback is `app/composables/render/navigraph/style.ts` and updates cached OpenLayers styles plus decluttering.
- `app/composables/render/aircraft/smooth.ts` owns optional smooth aircraft movement. It records mandatory-data aircraft samples while smoothing is not suspended by low zoom or an excessive rendered-pilot count, estimates render delay from accepted snapshot cadence, moves existing aircraft OpenLayers geometries on a capped `requestAnimationFrame` loop, and locally advances departure/current-tail/Navigraph line endpoints from the smoothed coordinate. During low-zoom or excessive-load suspension, `setMapAircraft()` applies mandatory coordinates directly; the RAF loop reseeds interpolation from that displayed geometry on resume so aircraft cannot roll back to stale samples. Map movement alone continues to preserve interpolated geometry until movement ends.
- `ViewMap.vue` derives `mapStore.renderedAirports` and `mapStore.renderedPilots` as stable `Set` instances from OpenLayers declutter during throttled `postrender` callbacks. They are visibility/render-result hints, not authoritative aircraft state; when `setMapAircraft()` uses `renderedPilots` to choose direct geometry updates for off-screen features, the corresponding smooth track must be reseeded from that displayed coordinate before interpolation resumes.
- Aircraft coordinates and historical turns have independent update paths. `setVatsimMandatoryData()` mutates keyed pilot coordinates and supplies smoothing samples, but while smoothing is enabled an existing aircraft feature's `Point` geometry is updated only by the animation loop. Historical turn features are fetched separately from the QuestDB-backed `/api/data/vatsim/pilot/:cid/turns` endpoint, so a growing track does not prove that the aircraft geometry path is still advancing.
- `app/composables/render/aircraft/tracks.ts` owns client turns fetching and rendering. It tracks callsign/logon flight identity per CID so a changed connection clears client turns, route, and ETA state before requesting data. If an incremental response reports a changed `flightPlanTime`, the response is discarded and a full current-flight request is scheduled instead of rendering a group selected with the previous cursor. The CID-keyed `tracksPilotsData` timestamp entry is replaced for every response with a `flightPlanTime`, including `null` departure/arrival values; `PilotOverlayFlightInfo.vue` treats that complete entry as authoritative and uses the detailed flight plan only before track data loads. Temporary turns failures preserve rendered history.
- `app/composables/render/aircraft/style.ts` owns aircraft icon/text/hitbox style caching, including async SVG/PNG icon loading and aircraft-specific rotation/label styling. Resized PNGs are loaded alongside a delayed plain-asset fallback; async icon completions batch layer refreshes through one animation frame. Current SVG/icon variants are retained per CID and pruned with the aircraft source, while decoded PNGs use a bounded shared cache.
- `app/utils/icons.ts` owns the aircraft icon catalog and `getAircraftIcon()` designator aliases. New aliases should reuse an existing `aircraftIcons` entry unless a new SVG is explicitly required.
- `setAircraftStyle()` in `app/composables/render/aircraft/style.ts` installs a layer-level OpenLayers style callback; it is therefore on the per-feature render path and should keep its work/cache lookups cheap.
- `app/utils/map/*` contains map entities, distance helpers, and aircraft scaling.
- `app/composables/map/world.ts` normalizes coordinates between the original longitude range and the currently viewed wrapped world; Navigraph viewport filters use it before comparing AIRAC features with `mapStore.extent`.

Map component groups:

- `app/components/map/layers/*`: layer-level map UI and rendered layer components.
  - `app/components/map/layers/MapLayer.vue`: base raster/vector tile layer selection, Protomaps styling, attribution layer setup, and tile source cleanup. Vector layers load the Mapbox style API through `app/utils/map/apply-style.ts`.
- `app/components/map/overlays/*`: draggable/minified overlays for pilots, airports, ATC, etc.
- `app/components/map/MapHtmlOverlay.vue`: shared OpenLayers HTML overlay wrapper. On mobile, non-persistent interactive popups render as bottom sheets; persistent coordinate overlays still use OpenLayers positioning.
- `app/components/map/MapMobileWindow.vue`: mobile overlay window/sheet host. Featured Airports/Favorite mobile menus take priority over the active overlay bottom sheet.
- `app/components/map/overlays/MapMinifiedOverlays.vue`: minimized overlay buttons; on touch devices the airport traffic-rate preview is triggered by long press while the same button still has the normal click-to-open handler.
- `app/components/map/popups/*`: OpenLayers popup content.
- `app/components/map/popups/MapPopupIpfs.vue` displays IPFS flight information and sends off-block time and ready-status updates to the pilot IPFS endpoint.
- `app/components/popups/PopupMapInfo.vue`: shared framed popup block used by map popups and as the inner content shell for fullscreen dialogs; its title close button only updates the block `modelValue`.
- `app/components/popups/PopupFullscreen.vue`: fullscreen modal wrapper with backdrop/escape/top-right close handling; it embeds `PopupMapInfo` for title/content/actions layout.
- `app/components/map/layers/MapSelect.vue`: central OpenLayers hover/click/right-click selection interaction. It applies priority ordering, opens feature popups, and owns the click multiselect menu for lower-priority overlapping features such as SIGMET, VATGlasses, and Navigraph.
- `MapPopupStand.vue` observes OpenLayers feature property changes so displayed stand metadata stays current, and groups matching guidance-line rows for display.
- Airport stand markers are owned by `app/composables/render/airports/layers/gates.ts` (`setMapGatesRunways`) and the gates source/layer in `app/components/map/layers/MapAirportsList.vue`. The interactive gates use `VectorLayer` so label decluttering and selection share the map frame; the separate ground-layout geometry retains `VectorImageLayer` and is rendered by `app/composables/render/airports/layers/layout.ts`. Stand metadata integration starts with the `NavigraphGate` model in `app/types/data/navigraph.ts` and `server/api/data/navigraph/airport/[...icao]/index.ts`, which assembles gate data from Navigraph gates and airport-layout geometry; hover/click integration belongs in `MapSelect.vue`.
- The airport endpoint copies raw AMDB `parkingstandarea.restacn` and per-line `standguidanceline.wingspan`/`status` onto gate records (`NavigraphGate.restacn`/`guidanceLines`) before stripping layout properties. `gates.ts` carries them onto stand features and refreshes retained features. `app/utils/map/stands.ts` (`parseNavigraphStand`) parses them on the frontend and returns `null` when nothing is known. `MapSelect.vue` routes gate clicks only (not hover or runway labels) to `app/components/map/popups/MapPopupStand.vue` via the `clickOnly` overlay flag. The popup reuses the shared popup/data-list primitives with inline span/status rows and a single title help tooltip. Schema support does not establish populated EKCH coverage.
- `MapSelect` invalidates delayed hover actions with a request id so stale `pointerMove` handlers cannot overwrite the current cursor, selection, or overlay state.
- `MapSelect` synchronizes the presence of its OpenLayers hover `Select` interaction with `map.preferences.hoverInteraction` and the current device/layout class; click and context-menu interactions remain persistent.
- `app/components/map/settings/*`: map filters and quick settings panels.
- `app/components/map/navigraph/*`: Navigraph visual layers and procedures.
- `app/components/map/airports/*`: airport counters/runway/traffic subviews.

### Feature Components

Feature-level UI lives under `app/components/features`:

- `header/`: app header, search, theme switcher, settings entry points, mobile menu.
- `footer/`: landing/footer content.
- `settings/`: account and profile settings.
- `events/`: VATSIM event cards/details.
- `navigation/`: AIRAC/favorites/featured airport widgets.
- `vatsim/airport/`: airport detail panels such as METAR, TAF, controllers, aircraft, NOTAMs, procedures.
  - `AirportInfo.vue` is shared by `app/pages/airport/[icao].vue` and `app/components/map/overlays/MapOverlayAirport.vue`; its airport context comes from `provideAirport`/`injectAirport` in `app/composables/vatsim/airport.ts`. `AirportSunTimes.vue` renders sunrise/sunset in the info panel and in the overlay's fallback `#name` section; `app/composables/vatsim/airport-time.ts` supplies the local clock and sun times from an optional direct VATSpy airport or the injected airport context.
- `vatsim/controllers/`: controller display helpers.
- `vatsim/pilots/`: pilot detail helpers.

Reusable UI primitives are in `app/components/ui`:

- `buttons/`, `inputs/`, `text/`, `data/`, plus layout wrappers such as `UiContainer` and `UiPageContainer`.
- `app/components/ui/data/UiDataList.vue` renders keyed item content through `#item-{key}` slots; `app/components/ui/text/UiChip.vue` supplies the compact value badges used in these rows.
- `app/components/ui/inputs/UiInputNumber.vue` wraps `UiInputText.vue` and converts input to a nullable numeric model; `UiRange.vue` embeds it when `showInput` is enabled. `SettingsComponentRange.vue` maps the settings catalog's range options to that shared slider.

For new UI, prefer these primitives and existing feature/component patterns before adding new base components.

### Settings V2

- `app/utils/settings/types.ts` defines `UserSettingsV2` and its deep key/value types; `app/utils/settings/validate.ts` defines persisted-value validation, and `app/composables/settings/v2/utils.ts` owns defaults and typed accessors. Compare all three when a default or settings key fails typechecking. The VATSpy sectorization choices are also declared in `items/layers/index.ts`.
- `app/composables/settings/v2/sections.ts` assembles the shared item catalog from `items/**` and the settings page menu. The default layout reaches the catalog through `LayoutDistanceTutorial.vue` and `LayoutMigration.vue`.
- `app/components/ui/data/UiSettingItem.vue` delegates field selection to `app/components/features/settings/v2/components/SettingsComponent.vue`. Custom components also enter through the item definitions and menu sections. `SettingsManagement.vue` embeds `MapFiltersPresets.vue`, which shares the draggable dependency with `DashboardEditPopup.vue`.

### Color System

- `app/utils/colors.ts` is the source for named color tokens (`colorsList`) and legacy color migration aliases (`legacyColorsList`).
- `modules/styles.ts` uses those tokens to generate SCSS/CSS color variables in `app/scss/colors.scss`.
- `app/scss/variables.scss` defines semantic SCSS aliases such as `$appColor`, `$brandPrimary`, and `$navigraphColor`.
- User-facing map color defaults live in `app/composables/settings/v2/utils.ts`; some values can be explicit hex colors instead of named palette tokens.
- Adding a user-customizable map color requires touching the whole chain: `UserMapSettingsColors` type in `app/utils/server/handlers/map-settings.ts`, `themeColorsSchema` in `app/utils/settings/validate.ts`, defaults in `app/composables/settings/v2/utils.ts`, the settings item in `app/composables/settings/v2/items/general/appearance/colors.ts`, its section entry in `app/composables/settings/v2/sections.ts`, and consumption at render time via `getSelectedColorFromSettings`/`getSelectedColorTransparencyFromSettings` (`app/composables/settings/colors.ts`). Defaults from `settingsDefaultValues` are applied at render via `getColorValueByKey`, so an unset user value falls back to the default, not to the render-side fallback.
- Examples of render-side consumers: FIR/UIR sector + label styling in `app/composables/render/sectors/style.ts` (`centerText`/`centerBg`), tracon/approach circle + label styling in `app/composables/render/airports/layers/airport-style.ts` (`approach`/`approachText`/`approachBg`).

### Client Composables

Important composable groups:

- `app/composables/init.ts`: startup/version checks and IndexedDB population for static datasets.
  - VATGlasses startup is gated by `isVatGlassesActive`; `checkForVG()` can be called both by the initial startup sequence and by the watcher in `setupDataFetch()` when the active state changes.
  - VATGlasses initialization first downloads the full dataset when its cached version is absent/stale, rebuilds the `vatglasses` IndexedDB stores with `bulkPut`, then separately fetches the dynamic ownership version and payload. Both dynamic requests have a 60-second timeout.
  - Combined VATGlasses geometry is cached separately in the `vatglassesCombined` IndexedDB table. `app/composables/render/vatglasses-cache.ts` owns cache keys and version cleanup; both the VATGlasses data version and the cache-format version participate in invalidation.
- `app/composables/fetchers/*`: user preset/settings/filter/bookmark fetch/save helpers.
- `app/composables/settings/*`: local settings, filters, colors, visibility rules.
- `app/composables/map/*`: map presets, world helpers, click outside behavior.
- `app/composables/map/presets.ts` builds map configuration from `query.preset` and applies supported query overrides, including `query.theme`.
- `app/composables/vatsim/*`: domain helpers for pilots, controllers, airport data, bookings, events.
- `app/composables/vatsim/airport.ts`: airport controller lists merge controllers directly attributed to the airport with controllers from rendered airport/TRACON/sector features covering its coordinates; both airport details and Featured Airport cards use this path.
- `getAircraftForAirport()` in the same composable derives airport-aircraft ETA values from cached `toGoTime` data or current aircraft coordinates/groundspeed; `AirportAircraft.vue` formats those `Date` values for arrival rows.
- `app/utils/shared/bookings.ts`: shared booking range/continuity helpers. It groups bookings by callsign, treats overlapping or exactly adjacent slots as one continuous chain, and selects the active/nearest chain for map display.
- `app/composables/navigraph/*`: Navigraph data/layout helpers.
- `app/composables/navigraph/index.ts`: flight-plan route parsing, including SID/STAR/airway/NAT handling and fallback waypoint resolution against Navigraph `vhf`/`ndb`/`waypoints` plus VATSpy `keyAirports.realIcao` airports.
  - Airway parsing keeps one session-local graph per airway identifier, shared across pilots and expired by inactivity alongside the existing short Navigraph data cache. Resolved `from -> to` paths are not cached.
  - `getNavigraphParsedDataBulk` resolves unique short-data identifier buckets from the in-memory cache and fetches remaining buckets with one IndexedDB `bulkGet`; `NavigraphRoute.vue` uses it for airway NDB/VHF enrichment.
  - `app/components/map/overlays/pilot/MapPilotOverlay.vue` clears the CID-keyed selected procedure state in memory and in `localStorage` when the pilot receives a new flight plan.
  - `app/composables/navigraph/index.ts`: also parses precise-coordinate route tokens (including five-character ARINC 424 quadrant shorthand) and fixed point-bearing-distance tokens (`POINTdddnnn`) through `getPreciseCoord` and `getBearingCoord`.
  - `app/composables/navigraph/index.ts`: NAT route helpers parse generic alias tokens (`coordinate/FIX`) emitted by normalized track data through `getPreciseCoord`.
- `app/composables/render/*`: map rendering and live data handling.
- `app/composables/vatsim/controllers.ts`: shared controller lookup, airport/sector extent resolution, and map navigation helpers. `findATCSector()` returns geographic extents with a small look-ahead gap for controller navigation.
- Controller facility IDs are resolved in `app/utils/shared/vatsim.ts`, `app/utils/data/vatsim.ts` (server), and `app/composables/vatsim/controllers.ts` (client). `app/utils/server/worker/data-worker.ts` adds missing RMP metadata when accepting a feed snapshot into storage, before controller normalization and compact feed generation. `useFacilitiesNames()` in the client controller composable supplies full or short labels by facility ID; `UiChip.vue` supplies controller list chips and `MapPopupAirport.vue` uses the full labels. Airport icons are selected in `app/composables/render/airports/layers/airport-style.ts` from `public/icons/atc/`.
- ATC position filter choices are built in `app/components/map/settings/filters/MapFilters.vue`; matching lives in `app/composables/settings/filter.ts`, and persistence validation lives in `app/utils/server/handlers/filters.ts`.
- `app/composables/render/update/vatglasses.ts`: first VATGlasses render scans live controllers, resolves position/country records from IndexedDB, constructs GeoJSON sector polygons, and optionally runs split/combine geometry work through the bounded worker pool in `app/composables/render/combination-pool.ts`; each worker executes the complete split-and-combine pipeline for one position. The first render is awaited inside `updateControllersRender()`.
- `app/utils/data/vatglasses-helper.ts`: combined geometry preprocessing groups intersecting polygon bounding boxes, performs one boundary sweep per connected group, and skips boolean operations for disjoint result fragments before preserving altitude ranges with Turf intersection/difference/union operations.
- `app/components/map/navigraph/NavigraphRoute.vue`: renders cached Navigraph route features; its route cache key must include settings that change the augmented waypoint list.
- `app/composables/errors.ts`: client error handling.
- `app/composables/iframe.ts`: iframe/dashboard integration.

Nuxt auto-imports composables from `app/composables/**` because `nuxt.config.ts` sets `imports.dirs`.

## Backend And Data

### Server API

Route files mirror URL paths under `server/api`.

Main groups:

- `server/api/data/**`: public data endpoints.
  - `vatsim/data/*`: full, compact, short, mandatory, pilot-specific, airport-specific, event, booking, and stats data.
  - `vatsim/airports/index.ts` maps to `/api/data/vatsim/airports`; sibling `metar` and `notams` routes are bulk endpoints keyed by ICAO, all accepting the comma-separated `airports` query parameter.
  - `navigraph/*`: navdata/procedure/airport/item endpoints. `navigraph/runways.ts` is a lightweight bulk runway lookup (`airports` query, shared bulk caps) used by the AWOS panel. `getNavigraphRunways()` and `getNavigraphGates()` (`app/utils/server/navigraph/index.ts`) cache their results in Redis for 24 hours, keyed by AIRAC cycle and ICAO.
  - `vatspy.ts`, `simaware.ts`, `vatglasses.ts`, `airlines.ts`, `tracks.ts`, `sigmets.ts`, `notams.ts`, `versions.ts`, `status.ts`.
  - `debug/*` and `custom/*` support data debugging and custom source comparison.
- `server/api/auth/**`: VATSIM and Navigraph OAuth/token flows.
- `server/api/user/**`: authenticated user profile, logout/delete, supervisor, private mode, iframe tokens, messages.
- `server/api/user/settings/**`, `filters/**`, `lists/**`, `bookmarks/**`: persisted user customization.

API routes are usually thin. Business logic and validation should live in `app/utils/server/**`, especially `app/utils/server/handlers/**` for user preset-like resources.

Common server helpers:

- `app/utils/server/debug/data-get.ts`: fetches and compiles SimAware/VATSpy boundary data for debug comparison endpoints; `getDiffPolygons()` marks additions, removals, and changed geometries.
- `app/utils/server/h3.ts`: error handling, data-ready validation, per-user request freezing.
- `app/utils/server/user.ts`: user lookup, token refresh, list privacy filtering.
- `app/utils/server/prisma.ts`: Prisma client configured with MariaDB adapter.
- `app/utils/server/navigraph/db.ts`: read-only Navigraph SQLite access through `better-sqlite3`; `app/utils/server/worker/navigraph-cache-builder.ts` also opens the database in a separate process. Native runtime loading is owned by the dependency's `lib/binding.js` and bundled `prebuilds/` binaries, so check these alongside Docker Node versions when auditing native-module compatibility or Nitro output tracing.
- `app/utils/server/storage.ts`: server data storage types and read helpers.
- `app/utils/server/redis.ts`: Redis helpers.

### Server Plugins And Background Work

Nitro plugins:

- `server/plugins/index.ts`: per-request storage-ready context and a one-time bookmark coordinate migration.
- `server/plugins/user.ts`: per-request user lookup, iframe referrer checks, and optional Discord-role page access gating.
- `server/plugins/vatsim.ts`: subscribes to Redis `data` channel and updates `radarStorage.vatsim`.
- `server/plugins/cron.ts`: starts Redis data fetch setup and scheduled Navigraph init.
- `server/plugins/discord.ts`: Discord bot/client setup, slash command registration, and `radarVersion` request context.
- `server/plugins/questdb.ts`: QuestDB client initialization. QuestDB HTTP SQL query helpers and official `@questdb/nodejs-client` write setup live in `app/utils/server/questdb/client.ts`.

Background tasks:

- `app/utils/server/tasks.ts` is the central scheduler for recurring jobs.
- Patreon supporter data is synchronized hourly in `patreonTask()` in `app/utils/server/tasks.ts` through Patreon API v2 campaigns/members endpoints, then published in Redis as `data-patreon` (member counts and highlighted supporters; no budget estimate).
- `app/utils/server/vatsim/update.ts` normalizes and enriches live VATSIM data, including pilot status, routes, transceivers, achievements, sectors, bookings, tracks, and websocket counters.
  - Booking ingestion, SSE parsing/signing, legacy GET fallback, and Redis publication currently live in this file; scheduling is in `app/utils/server/tasks.ts`, while booking range filtering is in `app/utils/shared/bookings.ts` and `server/api/data/vatsim/bookings/index.ts`. For v2 startup errors, inspect `getBookingSignature()` first: it parses `VATSIM_BOOKINGS_PRKEY` with Node crypto before `initBookings()` opens the SSE request. `VATSIM_BOOKINGS_PBKEY` gates v2 selection but is not parsed there.
  - Ground pilot status is assigned here: no-plan ground aircraft are `depTaxi`, planned aircraft still on their departure are `depTaxi`, and planned aircraft already away from departure or on another ground airport are `arrTaxi`.
  - `parseCoordinates()` in this file normalizes Concorde Nattrak route strings into compact decimal-degree route aliases such as `4025N06700W/SN67W`, preserving both the source coordinate semantics and the published fix name.
- `app/utils/server/vatsim/atc-duplicating.ts` contains the shared ATC duplicating settings used by client ATC render updates to duplicate controllers based on callsign shape and ATIS area text.
- `app/utils/server/vatsim/*` contains source-specific VATSIM/VATSpy/SimAware/Kafka/websocket helpers.
- `app/utils/server/vatsim/kafka.ts` merges Kafka client/position/flight-plan events into `radarStorage.vatsim.kafka`; `ADDCLIENT.SimType` is currently the only Kafka source for a pilot's `sim` field, while position events do not carry it. The worker applies this cache to the VATSIM snapshot before `updateVatsimExtendedPilots()` builds the data returned by `server/api/data/vatsim/pilot/[cid]/index.ts`; it also derives pilot vertical speed from timestamped altitude samples before the live data is published.
  - `kafkaUpdateAtis()` assembles `ATIS` topic text in the per-callsign `atisQueue` and stores ATIS code/logoff metadata in the ATC cache; its `Z` branch validates and formats logoff times. `app/utils/server/worker/data-worker.ts` merges that cache into snapshots, inserts clients missing from the snapshot, expires absent cache entries, and encodes controller/ATIS fields for the compact feed; `app/composables/render/storage.ts` decodes them on the client.
- `app/utils/server/vatsim/ws.ts` owns the server-side websocket registry: `wssPilots` maps callsigns to registered sockets, registration messages can move a socket between callsigns, and Kafka position events fan out through this registry.
- `app/utils/server/worker/kafka.ts` owns the Kafka consumer startup, topic subscription, stale-message cutoff, and periodic consumer health logs for message age, processing time, dropped stale messages, and offset lag.
- `app/utils/server/navigraph/*` handles Navigraph DB setup, navdata parsing, and file-backed full-data cache helpers. The standalone Navigraph worker serves the public Navigraph API from in-memory short data plus versioned JSON cache files under `app/data/navigraph-cache`, backed by the Kubernetes Navigraph PVC. Nitro's Navigraph data/item/procedure endpoints perform local readiness and subscription checks, then stream the worker response through `app/utils/server/h3.ts` without parsing the JSON in the main application. Non-procedure item cache files are grouped by data type and loaded through a short-lived in-memory cache; procedure files remain split by airport/group/index. Enroute airway normalization is owned by `app/utils/server/navigraph/navdata/misc.ts`. Isomorphic airspace geometry helpers live in `app/utils/shared/airspace.ts`; `app/utils/shared/airspace.ts` also splits antimeridian-crossing polygons into `MultiPolygon` geometry so OpenLayers cannot connect the ±180° edges across the world. `app/utils/server/navigraph/navdata/airspaces.ts` reads Navigraph DB restrictive and controlled airspace records, stores keyed grouped full records under `restrictedAirspace`/`controlledAirspace`, and emits short keyed records with enough point data for client extent filtering. `app/components/map/navigraph/NavigraphAirspace.vue` renders both airspace datasets from the same source, split by settings and `dbType`.
- `app/utils/server/vatglasses.ts` handles VATGlasses data.
- `app/utils/server/questdb/*` handles analytics queries/converters. `queries.ts` builds QuestDB SQL over separate `QUESTDB_TABLE_PLANS` and `QUESTDB_TABLE_MAIN` tables, filters duplicate flight-plan snapshots (including plan re-submission after a temporary missing-plan snapshot), and selects plan-time groundspeed/route for lifecycle decisions; `converters.ts` emits structured write rows for the official QuestDB Node.js client and can serialize rows to ILP text for the debug data endpoint.
  - Public pilot track reads enter through `server/api/data/vatsim/pilot/[cid]/turns.ts`; each read resolves the current flight from the plans table and then reads turn points from the main tracks table.
  - Client-side aircraft track fetching is driven by `app/components/map/layers/MapAircraftList.vue` and `app/composables/render/aircraft/tracks.ts`. Airport/pilot overlays and hover can request full tracks; per-aircraft refresh is capped at 15 seconds in the browser state.

### Persistence

Prisma schema:

- `User` is the root account model.
- `UserToken` and `UserIframeToken` store access/refresh tokens.
- `Auth` stores OAuth state/verifier rows.
- `NavigraphUser` and `VatsimUser` attach external account identities/tokens to `User`.
- `UserPreset` stores map settings, filters, bookmarks, and dashboard bookmarks as JSON.
- `UserTrackingList` stores friends/achtung/custom user lists.
- List API lifecycle is implemented by `app/utils/server/handlers/lists.ts` and exposed at `server/api/user/lists`; client mutations go through `app/composables/fetchers/lists.ts`, while `app/store/index.ts` supplies a virtual `FRIENDS` list with `id: 0` when no persisted friends list exists.
- `UserPresetList` links presets and tracking lists.
- `UserAcknowledgedMessages` tracks dismissed/acknowledged user messages.
- `Notams` stores internal NOTAM/announcement records.
- Database access is concentrated in `app/utils/server/handlers/*`, `app/utils/server/user.ts`, `app/utils/server/h3.ts`, `app/utils/server/tasks.ts`, and `server/api/**`; index coverage for these Prisma filters should be checked against `prisma/schema.prisma` when changing persistence queries.
- The standalone `UserPreset.type` and `UserTrackingList.color` indexes are currently exercised by startup data migrations in `server/plugins/index.ts` and `server/api/user/settings/v2/migrate.post.ts`, respectively.

Prisma client output is generated into `.nuxt/prisma` and imported via the `#prisma` alias configured in `nuxt.config.ts`.

### Types And Shared Utilities

Types:

- `app/types/data/vatsim.ts`: VATSIM live, compact, pilot, controller, event, booking, stats types.
- `app/types/data/vatsim-kafka.ts`: Kafka-related VATSIM types.
- `app/types/data/vatspy.ts`: VATSpy data structures.
- `app/types/data/navigraph.ts`: Navigraph client-facing types.
- `app/types/map.ts`: map settings/local settings types.
- `app/types/index.ts`: generic project types.

Shared utility split:

- `app/utils/shared/*`: safe for client and server. Flight math, VATSIM helpers, runway detection.
- `app/utils/shared/country-codes.ts`: country-of-registration lookup for aircraft overlays. `usePilotCountry` returns a computed `{ country, isVfr, isIfr }` consumed by `MapPilotOverlay.vue` (header flag) and `PilotOverlayFlightPlan.vue` (registration flag); `getCountryFromCallsignOrReg`, `getFlagUrl`, and `formatRegistration` are shared helpers.
- `../../app/utils/shared/images.ts`: resolves airline logo codes to local `/logos/{code}.png` URLs, preferring a known `OPR/` remark and falling back to the callsign prefix.
- `app/utils/data/*`: domain transforms/helpers used mostly around data/rendering.
- `app/utils/db/*`: database-facing helper types/functions.
- `app/utils/server/*`: server-only code; do not import into browser-only code.
- `app/utils/icons.ts`: aircraft icon mapping and icon metadata used by both build tooling and rendering.
- `app/utils/colors.ts`: theme color definitions.

## Repository Workflow

### Build-Time Modules And Assets

Custom Nuxt modules:

- `modules/index.ts` aliases VueUse `useStorage` as `useStorageLocal`.
- `modules/icons.ts` processes SVG/PNG assets with Sharp/SVGO, generates public aircraft icons, and writes `.nuxt/radar/icons.ts`.
- `modules/airline-logos.ts` reads `app/data/airline-logo-overrides.json` and fetches airline logos from AirHex during `yarn dev`/`yarn build`, writing optimized PNGs into `public/logos/{CODE}.png` and exporting an `airlineLogos` Set consumed by `../../app/utils/shared/images.ts`.
- `modules/styles.ts` generates SCSS color variables, the `varToRgba` helper, and `.nuxt/radar/colors.ts` imports from `app/utils/colors.ts`. Check `vite.css.preprocessorOptions.scss` and `vite.build.cssMinify` in `nuxt.config.ts` for how those styles enter the production build.

Assets:

- `app/assets/icons/**`: source SVG icons.
- `public/aircraft/**`: generated/public aircraft icons.
- `public/logos/**`: generated airline logo PNGs, committed so production builds need no external image CDN.
- `public/flags/**`: country flag PNGs downloaded via `yarn fetch:flags` (`scripts/fetch-flags.ts`), also committed.
- `public/icons/**`: public map icons and compressed/generated variants.
- `app/assets/fonts/**` stores local WOFF2 fonts; `app/scss/fonts.scss` declares their faces and is loaded by `app/layouts/default.vue`. `app/scss/**` also holds global style variables.
- `app/data/`: local data directory placeholder; `airline-logo-overrides.json` here is an exception to the `app/data` scan exclusion because the logos module reads it explicitly.

Do not hand-edit generated files under `.nuxt` or public generated icon outputs unless the generation pipeline is also updated.

### Documentation Site

The public docs site is VitePress:

- `docs/.vitepress/config.mts`: nav/sidebar/theme config.
- `docs/index.md`, `docs/introduction/**`, `docs/contributing/**`, `docs/guide/**`, `docs/blog/**`: documentation pages.
- `docs/ai/**`: AI-facing project notes. This file belongs here and should stay focused on repository orientation.

Use `yarn docs:dev`, `yarn docs:build`, and `yarn docs:preview` for documentation workflows.

### Routing Landmarks

Main app routes:

- `/`: map.
- `/airport/[icao]`: airport detail page.
- `/events` and `/events/[id]`: VATSIM events.
- `/bookings`: ATC bookings.
  - `app/pages/bookings/index.vue` owns its date-picker range, booking API fetch window, and timeline filtering; the map booking window is managed separately in `app/composables/render/storage.ts`.
- `/stats` and `/stats/*`: stats dashboards.
- `/pilots`, `/sigmets`, `/notams`, `/achievements`, `/support-us`, `/about`, `/roadmap`, `/privacy-policy`.
- `/data/[type]/[id]/compare`: data debugging comparison UI. Keep this page outside any broad `data` ignore glob: an unanchored ignore pattern can also exclude `app/pages/data` and remove the generated client route.
- `/demo/*`: UI primitive/demo pages.

### Common Change Paths

Add or change a map visual layer:

1. Check `app/components/map/layers` for the UI/layer mount point.
2. Check `app/composables/render/*` for OpenLayers feature/style generation.
3. Check `app/composables/render/update/*` if the layer depends on recomputed live data.
4. Check `app/store/index.ts`, `app/store/map.ts`, and `app/types/map.ts` for settings/state.

Add a VATSIM data field:

1. Update source/server normalization in `app/utils/server/vatsim/*` or `app/utils/server/storage.ts`.
2. Update API route return types under `server/api/data/vatsim/**`.
3. Update client data conversion in `app/composables/render/storage.ts`.
4. Update types in `app/types/data/vatsim.ts`.
5. Update render/UI consumers.

Airport details/race-prone loading:

- Map airport popups are created in `useMapStore().addAirportOverlay()` (`app/store/map.ts`). Saved and preset overlays use `app/composables/map/airport-overlays.ts` to batch initial airport info; dashboard weather and the Conditions Request popup (`app/components/popups/PopupMetar.vue`) use bulk METAR/NOTAM routes. Bulk airport routes share a 100-ICAO query cap and process at most 10 airports concurrently in fixed batches.
- Bulk airport routes live in `server/api/data/vatsim/airports/{index,metar,notams}.ts`; airport info is shared with the single-airport index route through `app/utils/server/vatsim/airport-data.ts`.
- Single and bulk airport weather requests share `getAirportWeather()` in `app/utils/server/vatsim/weather.ts`. It reads per-airport Redis keys `airport-<ICAO>-metar`, fetches Aviation Weather Center raw METAR/TAF for cache misses, and falls back to VATSIM METAR. TAF display parsing lives in `app/components/features/vatsim/airport/AirportTaf.vue`.
- The popup component is `app/components/map/overlays/MapOverlayAirport.vue`; it loads METAR and NOTAM on first expansion and refreshes them every minute while expanded, followed by a controllers/bookings-only request merged into the airport data. Airport info is fetched separately from those vendor-backed sources.
- Weather/NOTAM results are applied together after `refreshWeatherAndNotams()` settles both requests, by looking up the overlay ID in the store. METAR/TAF share `overlay.data.airport` with the initial `addAirportOverlay()` info request; NOTAMs live separately in `overlay.data.notams`. The initial info writer awaits its response before selecting the `Object.assign` target, preserving intervening weather updates. The popup timer still spreads airport data before awaiting its bookings request; overlapping timer passes can therefore restore stale weather. Its async interval has no in-flight guard or bookings-request timeout/error handler.
- The full airport page is `app/pages/airport/[icao].vue`; its initial airport data and NOTAM request are separate async operations.
- Airport-specific dashboard URLs are assembled in `app/pages/dashboard/[id].vue`; ICAO dashboards use VATSpy `realIcao` coordinates for iframe `center` and a fixed zoom, while saved dashboards can include multiple airports.
- Dashboard weather: `app/components/features/dashboard/DashboardWeather.vue` renders the header METAR/QNH/wind strip from the injected `dashboard-airports-data` (raw METAR from `getAirportWeather()` in `app/utils/server/vatsim/weather.ts`, parsed client-side with `metar-taf-parser`) plus ATIS letters from live ATIS. Dashboard settings (`showMetar`, `showAwos` etc.) are validated by `DashboardSettingsSchema` in `app/utils/shared/dashboard.ts`. Runway thresholds/bearings/elevations come from `getNavigraphRunways()` in `app/utils/server/navigraph/index.ts`, which falls back to the outdated Navigraph DB for non-subscribers; ATIS-detected active runways live on `DataAirport.atis.runways` (`app/composables/render/update/utils.ts`), but that is only populated by the map's VATGlasses update path.
- AWOS: `app/components/features/vatsim/airport/AirportAwos.vue` renders the AWOS of one airport (props `icao` + raw `metar`) with the CSS wind dial `AirportAwosWindDial.vue` next to it. It is used by `app/components/features/dashboard/DashboardAwos.vue` (dashboard side-panel section mounted in `app/pages/dashboard/[id].vue`: collapse state and airport selector), by the "AWOS" weather tab of `app/pages/airport/[icao].vue` and by the AWOS `<details>` of the Conditions Request popup (`app/components/popups/PopupMetar.vue`). `useAirportAwos()` in `app/composables/vatsim/awos.ts` combines the METAR, runways from `/api/data/navigraph/runways` (session-cached per ICAO), the live ATIS (`airportsAtis` computed map, `getAirportAtisRunways()`; the dashboard weather strip only uses `getAirportAtisLetter()`), the airport magnetic variation (`magvar`), the per-viewer manual runway choice and the in-memory QNH change alert. Pure calculations (wind components, favoured runways, QFE, RH, density altitude, flight category, runway wind limits, unit conversions, trend text) live in `app/utils/shared/awos.ts`.
- When investigating missing popup data, check whether the overlay was removed/replaced before its request resolved, and whether slow external weather/AIP requests keep the server endpoint pending.

Add a persisted user setting or preset field:

1. Add/update types in the relevant server handler under `app/utils/server/handlers/*`.
2. Add validation in the same handler.
3. Update fetcher/composable code in `app/composables/fetchers/*` or `app/composables/settings/*`.
4. Update `app/store/index.ts` if global store state/defaults are needed.
5. Add UI under `app/components/features/settings` or `app/components/map/settings`.

Add an authenticated endpoint:

1. Create a route under `server/api/user/**`.
2. Use `findUserByCookie` or `findAndRefreshUserByCookie` from `app/utils/server/user.ts`.
3. Use `handleH3Error`/`handleH3Exception` from `app/utils/server/h3.ts`.
4. Keep validation/business logic in `app/utils/server/handlers/**` when it is reusable.

Add or change static/external dataset ingestion:

1. Check existing task in `app/utils/server/tasks.ts`.
2. Add source-specific logic under `app/utils/server/<domain>`.
3. Store normalized data in `radarStorage` and/or Redis.
4. Expose it through `server/api/data/**`.
5. Add client initialization/cache logic in `app/composables/init.ts` if it is large or versioned.

Add docs:

1. Add Markdown under `docs/**`.
2. Update `docs/.vitepress/config.mts` sidebar/nav if the page should be discoverable.

### Testing And Verification

Available commands:

- The project runtime is Docker-based; do not direct users to start it with `yarn dev`.
- `yarn lint`: the complete lint pass; separate ESLint/stylelint runs are unnecessary.
- `yarn typecheck`: `nuxt typecheck`, currently backed by `vue-tsc` and TypeScript from `package.json`. Nuxt generates its TypeScript configuration in `.nuxt/`; `nuxt.config.ts` contributes compiler options and the Vue content mapper, and the generated Vue compiler options include the Vue Router route-block plugin. For direct TypeScript 7 checks with that mapper, `tsc` needs `--runExternalCode`; without it, imports of `.vue` files can report TS2307.
- Nuxt's generated TypeScript `paths` maps `defu` to its package directory. With defu 6.1.7 and TypeScript 7.1 RC this selects `dist/defu.d.ts`, where TS 7 does not expose `createDefu`; mapping to `dist/defu.d.mts` succeeds in an isolated reproduction. Check the generated alias and package declarations when investigating this import.
- `app/components/ui/inputs/UiInputText.vue` declares its model as `string | null`; check that contract when diagnosing `v-model` errors in pages such as `app/pages/settings.vue`.
- `yarn build`: production build.
- `yarn docs:build`: VitePress docs build.
- `yarn test`: Node's built-in test runner (`node --test`) over `app/**/*.test.ts`. Node runs the TypeScript directly, so there is no build step; tests use `node:test` and `node:assert/strict` and sit next to the code they cover (currently `app/utils/shared/runway-detection.test.ts` for ATIS runway detection). Tested files must stay importable by plain Node: relative imports with the `.ts` extension, no Nuxt auto-imports or `~` aliases.

If lint or typecheck fails with a permission error in `node_modules` or `.nuxt`, ask the user to fix those directory permissions before retrying.

Beyond `yarn test`, rely on lint/typecheck/build and targeted manual verification for changed flows.

### Cautions For AI Agents

- Many files are auto-imported by Nuxt. Absence of explicit imports does not mean a symbol is global JavaScript; check Nuxt composables/stores/plugins.
- `useDataStore()` is a singleton reactive object, not a Pinia store.
- `app/utils/server/**` must stay server-only. Avoid importing it into client-only Vue/composable code unless the import is type-only and safe.
- Large static datasets are cached in IndexedDB; changing data shape often requires updating both server response shape and client cache/version handling.
- API routes are intentionally thin. Look for real validation and persistence logic in `app/utils/server/handlers/**`.
- Map rendering is split between Vue layer components and composable-generated OpenLayers features/styles. Search both before making visual changes.
- `radarStorage` is process-local memory synchronized by Redis/jobs. Do not treat it as durable persistence.
- User preset JSON is validated manually in handlers. Update validators when adding fields.
- Generated icon assets are produced by `modules/icons.ts`; update source assets or generation code instead of only changing output files.
