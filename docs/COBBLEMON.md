# Cobblemon Support (`golem-harness` Fork)

Opt-in support for running **Golem** on a modded **Cobblemon** server (Minecraft `1.21.1` / NeoForge `21.1.x`) while preserving **100% vanilla backwards compatibility** and Golem's **fair-play ethos**.

> **Honesty first:** Everything in this fork is engineered against primary-source NeoForge `1.21.1` and Cobblemon `1.8.4+1.21.1` networking/entity code and verified with automated unit & HTTP integration tests. **No live Cobblemon NeoForge server integration test has been run yet.** See [Built & Tested vs Researched Only vs Known Limitations](#built--tested-vs-researched-only-vs-known-limitations) before deploying to a live server.

---

## Pinned Target Stack

| Component | Pinned Version | Notes |
|---|---|---|
| **Minecraft** | `1.21.1` | Protocol `767`, supported natively by `minecraft-data` `3.111.0` |
| **Mod Loader** | NeoForge `21.1.265` (`21.1.x`) | Latest Maven `21.1.x` release checked: `21.1.268` |
| **Cobblemon** | `1.8.4+1.21.1` (Modrinth `1.8.4NF`) | `Cobblemon-neoforge-1.8.4+1.21.1.jar` (published `2026-10-27`) |
| **Cobblemon Network Protocol** | `1.0.0` | `CobblemonNeoForgeNetworkManager.PROTOCOL_VERSION` |
| **Required Mod Dependency** | Kotlin for Forge (`kotlinforforge`) | Required by Cobblemon NeoForge (Modrinth project `ordsPcFz`) |
| **Node / Runtime** | Node `>=22` (tested on `v26.13.0`) | CommonJS, zero new runtime dependencies |
| **Mineflayer Stack** | `mineflayer@4.37.1`, `minecraft-protocol@1.66.2`, `minecraft-data@3.111.0`, `prismarine-registry@1.12.0` | Locked in `package-lock.json` |

---

## Architecture

Vanilla mode remains the default (`COBBLEMON_ENABLED=false`). When `COBBLEMON_ENABLED=true`, `lib/cobblemon/` activates cleanly on top of `bot.js`:

- **`lib/cobblemon/config.js`** — Parses opt-in env vars (`COBBLEMON_ENABLED`, `MOD_LOADER`, `MC_VERSION`, `MC_AUTH`, `COBBLEMON_REGISTRY_PATH`, `COBBLEMON_CHANNELS_PATH`, perception/throw range caps).
- **`lib/cobblemon/codec.js`** — Zero-dependency Minecraft 1.21.1 `FriendlyByteBuf` / NeoForge `StreamCodec` codecs verified against `neoforged/NeoForge@1.21.1`:
  - `c:version` (`CommonVersionPayload`)
  - `c:register` (`CommonRegisterPayload`)
  - `neoforge:register` (`ModdedNetworkQueryPayload` + `ModdedNetworkQueryComponent`)
  - `neoforge:frozen_registry_sync_start` & `neoforge:frozen_registry` (`RegistrySnapshot` IDs & aliases)
  - `neoforge:known_registry_data_maps` & `neoforge:known_registry_data_maps_reply`
  - `minecraft:register` (Dinnerbone null-separated channel strings)
  - `cobblemon:send_out_pokemon` (1-byte unsigned party slot `0..5`)
- **`lib/cobblemon/handshake.js`** — NeoForge 1.21.1 configuration-phase adapter attached to `bot._client`:
  - Replies to `c:version`, `c:register`, `neoforge:register` (declaring NeoForge config channels + Cobblemon `1.0.0` play channels + any custom channels file).
  - Decodes `neoforge:frozen_registry` packets live during configuration and feeds modded `minecraft:entity_type`, `minecraft:block`, and `minecraft:item` IDs into `CobblemonRegistryOverlay`.
  - ACKs `neoforge:frozen_registry_sync_completed`, `neoforge:extensible_enum_data`, `neoforge:feature_flags`, and `neoforge:known_registry_data_maps`.
  - Captures human-readable diagnostics on `neoforge:modded_network_setup_failed`.
  - Gates outbound Cobblemon C2S packets so unnegotiated channels are refused cleanly instead of causing a disconnect.
- **`lib/cobblemon/catalog.js` & `lib/cobblemon/registry.js`** — Bundled Cobblemon `1.8.4+1.21.1` entity/block/item catalog + live `CobblemonRegistryOverlay`:
  - Maps server-assigned numeric IDs (from live `neoforge:frozen_registry` sync and/or `COBBLEMON_REGISTRY_PATH` JSON) to `cobblemon:*` resource locations.
  - Injects mapped entries non-destructively into `bot.registry` / `mcData` on spawn and rescues mineflayer's `name='unknown', type='other'` entities on `entitySpawn`/`entityUpdate`.
- **`lib/cobblemon/perception.js`** — Fair-play Cobblemon senses (strictly LOS/shared-air gated, no x-ray, no hidden IV/EV/nature/ability/moveset leaks).
- **`lib/cobblemon/verbs.js`** — HTTP GET endpoints matching `bot.js`'s `ok/err` JSON API.

---

## Fair-Play Guarantees

Golem's inscription (*emet* — truth) applies equally to Cobblemon:

1. **No x-ray:** `/cobblemon/pokemon` and `/cobblemon/stations` use Golem's existing `entityPerceptible` / `losClear` / `canSeeBlock` / `airFlood` fairness gates. Pokémon or PCs/Healing Machines sealed behind walls are absent from perception.
2. **No reading hidden server-only stats:** Pokémon perception exposes **only** what a human player can visibly see in-world (species, visible nickname, visible nameplate level, visible shiny/alpha/battle stance cues, wild-vs-owned cue, distance, compass bearing, direct sight). IVs, EVs, hidden nature, hidden ability, and wild movesets are never exposed.
3. **Honest Pokéball throws:** `/cobblemon/throw_ball` requires a ball in inventory, clear eye-ray line of sight (`losClear`) within range (`COBBLEMON_BALL_MAX_RANGE`, default `18`), refuses visibly owned Pokémon, never auto-picks a Master Ball unless explicitly requested, aims with slight gravity hold-over, respects the 2-tick aim race, and activates the held item like a real player.
4. **Honest packet refusals:** Cobblemon actions whose C2S custom packet codecs are not yet live-verified (`battle_move`, `battle_switch`, `battle_flee`, `select_starter`, `pc_move`) return a structured `UNWIRED_COBBLEMON_PACKET` JSON error rather than faking success or risking a protocol kick.

---

## HTTP API Reference

All endpoints use HTTP GET on `CTRL_PORT` (default `http://127.0.0.1:3000`) and return `{ ok: boolean, ... }`.

| Endpoint | Params | Description |
|---|---|---|
| `/cobblemon` or `/cobblemon/status` | — | Mode state, pinned versions, NeoForge handshake telemetry, registry overlay summary, visible battle/event notes, plus (when enabled & spawned) visible Pokémon, stations, and Cobblemon gear. |
| `/cobblemon/pokemon` | `radius=32` `species=` `wild=1` `los=1` | Nearby fairness-gated visible Pokémon (species, visible level, shiny/alpha/inBattle/ownership cues, pos, dist, bearing, `inDirectSight`). |
| `/cobblemon/stations` | `radius=24` `kind=all\|healing_machine\|pc\|pasture\|apricorn\|berry\|fossil\|evolution_ore` `sense=0` | Nearby fairness-gated visible Cobblemon blocks/stations (includes apricorn ripeness & healing machine charge when block properties are known). |
| `/cobblemon/gear` | — | Categorized Cobblemon inventory (`pokeballs`, `healing`, `apricorns`, `berries`, `evolution`, `candies`, `other`) + totals. |
| `/cobblemon/throw_ball` | `species=` `entityId=` `ball=` `radius=18` | Checks inventory, verifies range + direct eye-ray LOS, refuses owned Pokémon, equips ball, aims, and throws. |
| `/cobblemon/interact` | `kind=` or `x y z`, `radius=20`, `force=0` | Walks into reach and right-clicks a visible Cobblemon block (`healing_machine`, `pc`, `pasture`, `apricorn`, `berry`). Refuses unripe apricorns (`age < 3`) unless `force=1`. |
| `/cobblemon/send_out` | `slot=0..5` | Sends Cobblemon's 1-byte `cobblemon:send_out_pokemon` C2S packet to send out/recall party slot `0..5`. Refuses cleanly with `CHANNEL_NOT_NEGOTIATED` if NeoForge channel negotiation did not succeed. |
| `/cobblemon/action` | `type=battle_move\|battle_switch\|battle_flee\|select_starter\|pc_move` | Structured router that honestly reports `UNWIRED_COBBLEMON_PACKET` and the required Cobblemon channel until live-verified. |

When `COBBLEMON_ENABLED=true`, `/scene` also appends a concise `Cobblemon: ...` line (only when non-empty) and includes a `cobblemon` object in the JSON reply; `/boot` adds a small `cobblemon` status object; `/inventory` resolves mapped `cobblemon:*` item names.

---

## Setup Guide

### 1. Harness Configuration (`.env`)

Copy `.env.example` to `.env` and enable Cobblemon mode:

```dotenv
MC_HOST=127.0.0.1
MC_PORT=25565
MC_VERSION=1.21.1
MC_USER=Lyra
MC_AUTH=offline

COBBLEMON_ENABLED=true
MOD_LOADER=neoforge
COBBLEMON_PROTOCOL_VERSION=1.0.0
# Optional (recommended after first server boot — see Registry Overlay below):
# COBBLEMON_REGISTRY_PATH=./cobblemon-registry.json
# COBBLEMON_CHANNELS_PATH=./cobblemon-channels.json
```

Start with `npm start` or `bash start.sh <port> [name]`.

### 2. Server Setup Hints (`itzg/minecraft-server:java21`)

For a local or disposable test server using `itzg/minecraft-server:java21` (never touch an existing production/vanilla world!):

```yaml
services:
  cobblemon-test:
    image: itzg/minecraft-server:java21
    environment:
      EULA: "TRUE"
      TYPE: "NEOFORGE"
      VERSION: "1.21.1"
      NEOFORGE_VERSION: "21.1.265"
      ONLINE_MODE: "FALSE"           # matches MC_AUTH=offline
      MODRINTH_PROJECTS: |
        kotlin-for-forge
        cobblemon:1.8.4NF
      MEMORY: "4G"
    ports:
      - "127.0.0.1:25566:25565"
```

### 3. Optional Server-Exported Registry & Channels Overlay

NeoForge's `neoforge:frozen_registry` sync populates numeric IDs for `minecraft:entity_type`, `minecraft:block`, and `minecraft:item` automatically on join. However, modded **block state IDs** (the expanded property palette used inside chunk sections) and any extra/new Cobblemon play channels can be supplied via JSON:

```json
{
  "entities": { "155": "cobblemon:pokemon" },
  "blocks": { "1200": "cobblemon:healing_machine", "1201": "cobblemon:red_apricorn" },
  "blockStates": {
    "27501": { "name": "cobblemon:red_apricorn", "properties": { "age": 3 }, "boundingBox": "empty", "transparent": true }
  },
  "items": { "1500": "cobblemon:poke_ball" },
  "channels": [
    { "id": "cobblemon:spawn_pokemon", "version": "1.0.0", "flow": "CLIENTBOUND" }
  ]
}
```

Point `COBBLEMON_REGISTRY_PATH` (and/or `COBBLEMON_CHANNELS_PATH`) at that file.

---

## Built & Tested vs Researched Only vs Known Limitations

### Built & Automated-Test Verified (`npm test`)
- Opt-in Cobblemon runtime & config gating (`COBBLEMON_ENABLED=false` keeps vanilla behavior untouched).
- Pure-Node NeoForge 1.21.1 configuration-phase binary codecs (`c:version`, `c:register`, `neoforge:register`, `neoforge:frozen_registry`, `neoforge:known_registry_data_maps`, `minecraft:register`) and Cobblemon `cobblemon:send_out_pokemon` codec.
- Simulated NeoForge 1.21.1 configuration handshake, frozen registry ingestion into `CobblemonRegistryOverlay`, setup-failure diagnostics, and channel-negotiation gating for outbound C2S packets.
- Bundled Cobblemon `1.8.4+1.21.1` entity/block/item catalog, non-destructive `bot.registry` / `mcData` injection, and `entitySpawn` rescue for `name='unknown', type='other'` modded entities.
- Fair-play Cobblemon perception (LOS/range/no-xray enforcement, zero leakage of hidden IVs/EVs/nature/ability/moves, visible nameplate/chat/battle tracking, Cobblemon gear categorization, `/scene` addendum).
- Full HTTP API suite (`/cobblemon/status`, `/cobblemon/pokemon`, `/cobblemon/stations`, `/cobblemon/gear`, `/cobblemon/throw_ball`, `/cobblemon/interact`, `/cobblemon/send_out`, `/cobblemon/action`) verified against mock worlds over real Express loopback sockets.

### Researched Only (Not Yet Verified Against a Live Cobblemon Server)
- **Complete Cobblemon `1.8.4+1.21.1` channel list negotiation:** Cobblemon registers ~180+ S2C/C2S non-optional channels at `PROTOCOL_VERSION = "1.0.0"` in `CobblemonNetwork.kt`. Because NeoForge's `NetworkComponentNegotiator` rejects connections missing *any* non-optional server channel, the first live test will likely print missing channel IDs in `neoforge:modded_network_setup_failed` — export the complete server channel list into `COBBLEMON_CHANNELS_PATH` (or expand `catalog.js` from that exact server dump) to pass negotiation cleanly.
- **Live chunk section block-state palette for modded blocks:** `neoforge:frozen_registry` syncs block IDs (`minecraft:block`), not the expanded `BlockState` numeric palette sent in chunk packets. Without either a server-exported `blockStates` table (`COBBLEMON_REGISTRY_PATH`) or a `prismarine-chunk` / server-side palette adapter, modded Cobblemon blocks in chunks may decode as unknown state IDs in `bot.blockAt()`.
- **Cobblemon's 4 custom `EntityDataSerializer`s on `PokemonEntity`:** `PokemonEntity.kt` registers 4 custom serializers (`PlatformTypeDataSerializer`, `StringSetDataSerializer`, `PoseTypeDataSerializer`, `RideBoostsDataSerializer`). Stock `minecraft-protocol` only knows vanilla MC 1.21.1 serializers (`0..27`). When the server sends `set_entity_data` containing custom serializer IDs (`>= 28`), `minecraft-protocol` will emit `PartialReadError` (swallowed safely by `bot.js`'s hardening so the bot does not crash, but raw metadata past that field won't parse until either `minecraft-protocol`'s metadata parser is extended for those 4 serializers or a lightweight server-side bridge/companion mod mirrors visible cues).
- **Cobblemon battle & PC custom GUIs:** Battle turns (`cobblemon:battle_initialize`, `cobblemon:battle_make_choice`, `cobblemon:battle_select_actions`), starter selection (`cobblemon:open_starter_ui`, `cobblemon:select_starter`), and PC box management (`cobblemon:open_pc`, `cobblemon:move_pc_pokemon_to_party`) are custom Cobblemon protocols, not vanilla container windows. They are explicitly gated behind `UNWIRED_COBBLEMON_PACKET` until verified on a live packet capture.
- **Prismarine Viewer (`:3001`) rendering:** Vanilla `prismarine-viewer` does not have Cobblemon Bedrock entity models or modded block textures; text perception (`/scene`, `/cobblemon/*`) is the authoritative sense.

---

## Next Live Integration Test Checklist

Run these steps against a **fresh disposable local Cobblemon test server** (never against an active vanilla world):

1. **Spin up the disposable server:** Start `itzg/minecraft-server:java21` with `TYPE=NEOFORGE`, `VERSION=1.21.1`, `NEOFORGE_VERSION=21.1.265`, `ONLINE_MODE=FALSE`, `kotlin-for-forge`, and `cobblemon:1.8.4NF` on a separate port (e.g. `127.0.0.1:25566`). Wait until `Done (...)! For help, type "help"`.
2. **First handshake probe:** Launch the harness with:
   ```bash
   COBBLEMON_ENABLED=true MOD_LOADER=neoforge MC_HOST=127.0.0.1 MC_PORT=25566 MC_VERSION=1.21.1 MC_USER=LyraTest npm start
   ```
3. **Inspect negotiation & channel diagnostics:** Check stdout and `curl -s http://127.0.0.1:3000/cobblemon/status | jq .`:
   - If `handshake.setupFailures` lists missing `cobblemon:*` channels, capture the complete server channel list (from server logs or a 1-time NeoForge dump), put it in `COBBLEMON_CHANNELS_PATH`, and reconnect until `handshake.negotiated === true` and `ready === true`.
4. **Verify live frozen registry sync:** Confirm `registry.entitiesMapped > 0`, `registry.itemsMapped > 0`, `registry.blocksMapped > 0` in `/cobblemon/status`, and confirm `cobblemon:pokemon` and `cobblemon:poke_ball` resolved dynamically.
5. **Verify entity spawning & metadata behavior:** Spawn/walk near a wild Pokémon and check `bot.log` for `PartialReadError` on `entity_metadata`. Verify whether `/cobblemon/pokemon` sees the Pokémon via entity ID + nameplate/metadata, and note whether custom `EntityDataSerializer` decoding (`>= 28`) needs to be added next.
6. **Verify Pokéball throw & station interaction:** Give the test bot Pokéballs, confirm `/cobblemon/gear` lists them, call `/cobblemon/throw_ball` on a visible wild Pokémon, and call `/cobblemon/interact?kind=healing_machine` next to a placed Healing Machine.
7. **Verify `send_out` & capture follow-up packet traces:** Once a starter is owned, test `/cobblemon/send_out?slot=0` and capture live `cobblemon:battle_initialize` / `cobblemon:battle_make_choice` / `cobblemon:open_starter_ui` payloads to wire battle & starter codecs in the next PR.
