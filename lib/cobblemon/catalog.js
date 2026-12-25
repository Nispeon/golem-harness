'use strict'

// Bundled baseline catalog for Cobblemon 1.8.4+1.21.1 on NeoForge 21.1.x (MC 1.21.1).
// Identifiers verified against Cobblemon's CobblemonEntities.kt, CobblemonBlocks.kt,
// CobblemonItems.kt, CobblemonNetwork.kt, and NeoForge 1.21.1 NetworkRegistry.java.
//
// NOTE: Numeric runtime IDs are server-assigned (depending on mod load order) and
// are NOT hardcoded here. They are populated dynamically from NeoForge's
// `neoforge:frozen_registry` sync packets or an exported server registry JSON file.

const COBBLEMON_ENTITIES = Object.freeze([
  { id: 'cobblemon:pokemon', name: 'pokemon', displayName: 'Pokemon', type: 'mob', category: 'pokemon', height: 1.0, width: 0.9 },
  { id: 'cobblemon:empty_pokeball', name: 'empty_pokeball', displayName: 'Poke Ball', type: 'projectile', category: 'projectile', height: 0.25, width: 0.25 },
  { id: 'cobblemon:npc', name: 'npc', displayName: 'Cobblemon NPC', type: 'mob', category: 'npc', height: 1.8, width: 0.6 },
  { id: 'cobblemon:poke_bobber', name: 'poke_bobber', displayName: 'Poke Bobber', type: 'object', category: 'projectile', height: 0.25, width: 0.25 },
  { id: 'cobblemon:boat', name: 'boat', displayName: 'Apricorn Boat', type: 'object', category: 'vehicle', height: 0.5625, width: 1.375 },
  { id: 'cobblemon:chest_boat', name: 'chest_boat', displayName: 'Apricorn Chest Boat', type: 'object', category: 'vehicle', height: 0.5625, width: 1.375 },
  { id: 'cobblemon:generic_bedrock', name: 'generic_bedrock', displayName: 'Generic Bedrock Entity', type: 'object', category: 'misc', height: 1.0, width: 1.0 }
])

const STATION_BLOCKS = Object.freeze({
  healing_machine: ['cobblemon:healing_machine'],
  pc: ['cobblemon:pc'],
  pasture: ['cobblemon:pasture'],
  fossil: ['cobblemon:fossil_analyzer', 'cobblemon:restoration_tank', 'cobblemon:monitor', 'cobblemon:damaged_monitor'],
  display_case: ['cobblemon:display_case'],
  campfire_pot: [
    'cobblemon:campfire_pot_red',
    'cobblemon:campfire_pot_yellow',
    'cobblemon:campfire_pot_green',
    'cobblemon:campfire_pot_blue',
    'cobblemon:campfire_pot_pink',
    'cobblemon:campfire_pot_black',
    'cobblemon:campfire_pot_white'
  ],
  gilded_chest: [
    'cobblemon:gilded_chest',
    'cobblemon:blue_gilded_chest',
    'cobblemon:black_gilded_chest',
    'cobblemon:yellow_gilded_chest',
    'cobblemon:white_gilded_chest',
    'cobblemon:green_gilded_chest',
    'cobblemon:pink_gilded_chest',
    'cobblemon:gimmighoul_chest'
  ],
  apricorn: [
    'cobblemon:red_apricorn',
    'cobblemon:yellow_apricorn',
    'cobblemon:green_apricorn',
    'cobblemon:blue_apricorn',
    'cobblemon:pink_apricorn',
    'cobblemon:black_apricorn',
    'cobblemon:white_apricorn'
  ]
})

const EVOLUTION_STONE_ORE_BLOCKS = Object.freeze([
  'cobblemon:fire_stone_ore',
  'cobblemon:water_stone_ore',
  'cobblemon:thunder_stone_ore',
  'cobblemon:leaf_stone_ore',
  'cobblemon:moon_stone_ore',
  'cobblemon:sun_stone_ore',
  'cobblemon:shiny_stone_ore',
  'cobblemon:dusk_stone_ore',
  'cobblemon:dawn_stone_ore',
  'cobblemon:ice_stone_ore',
  'cobblemon:deepslate_fire_stone_ore',
  'cobblemon:deepslate_water_stone_ore',
  'cobblemon:deepslate_thunder_stone_ore',
  'cobblemon:deepslate_leaf_stone_ore',
  'cobblemon:deepslate_moon_stone_ore',
  'cobblemon:deepslate_sun_stone_ore',
  'cobblemon:deepslate_shiny_stone_ore',
  'cobblemon:deepslate_dusk_stone_ore',
  'cobblemon:deepslate_dawn_stone_ore',
  'cobblemon:deepslate_ice_stone_ore',
  'cobblemon:nether_fire_stone_ore',
  'cobblemon:dripstone_moon_stone_ore',
  'cobblemon:terracotta_sun_stone_ore'
])

const TUMBLESTONE_BLOCKS = Object.freeze([
  'cobblemon:tumblestone_cluster',
  'cobblemon:sky_tumblestone_cluster',
  'cobblemon:black_tumblestone_cluster',
  'cobblemon:large_budding_tumblestone',
  'cobblemon:large_budding_sky_tumblestone',
  'cobblemon:large_budding_black_tumblestone'
])

const POKEBALL_ITEMS = Object.freeze([
  'poke_ball', 'great_ball', 'ultra_ball', 'master_ball', 'premier_ball',
  'safari_ball', 'fast_ball', 'level_ball', 'lure_ball', 'heavy_ball',
  'love_ball', 'friend_ball', 'moon_ball', 'sport_ball', 'park_ball',
  'net_ball', 'dive_ball', 'nest_ball', 'repeat_ball', 'timer_ball',
  'luxury_ball', 'dusk_ball', 'heal_ball', 'quick_ball', 'dream_ball',
  'beast_ball', 'cherish_ball',
  'ancient_poke_ball', 'ancient_citrine_ball', 'ancient_verdant_ball',
  'ancient_azure_ball', 'ancient_roseate_ball', 'ancient_slate_ball',
  'ancient_ivory_ball', 'ancient_great_ball', 'ancient_ultra_ball',
  'ancient_feather_ball', 'ancient_wing_ball', 'ancient_jet_ball',
  'ancient_heavy_ball', 'ancient_leaden_ball', 'ancient_gigaton_ball',
  'ancient_origin_ball'
])

// Preference order when the pilot calls /cobblemon/throw_ball without specifying ball=
const POKEBALL_DEFAULT_ORDER = Object.freeze([
  'poke_ball', 'premier_ball', 'ancient_poke_ball', 'heal_ball', 'nest_ball',
  'great_ball', 'ancient_great_ball', 'net_ball', 'dive_ball', 'dusk_ball',
  'quick_ball', 'timer_ball', 'luxury_ball', 'ultra_ball', 'ancient_ultra_ball'
  // Deliberately omits master_ball from auto-pick so the bot never wastes a Master Ball!
])

const HEALING_ITEMS = Object.freeze([
  'potion', 'super_potion', 'hyper_potion', 'max_potion', 'full_restore',
  'revive', 'max_revive', 'full_heal', 'antidote', 'paralyze_heal',
  'awakening', 'burn_heal', 'ice_heal', 'ether', 'max_ether', 'elixir', 'max_elixir',
  'medicinal_brew', 'energy_root', 'heal_powder', 'revival_herb',
  'moomoo_milk', 'fresh_water', 'soda_pop', 'lemonade', 'remedy', 'fine_remedy', 'superb_remedy'
])

const APRICORN_ITEMS = Object.freeze([
  'red_apricorn', 'yellow_apricorn', 'green_apricorn', 'blue_apricorn',
  'pink_apricorn', 'black_apricorn', 'white_apricorn',
  'red_apricorn_seed', 'yellow_apricorn_seed', 'green_apricorn_seed', 'blue_apricorn_seed',
  'pink_apricorn_seed', 'black_apricorn_seed', 'white_apricorn_seed'
])

const EVOLUTION_ITEMS = Object.freeze([
  'fire_stone', 'water_stone', 'thunder_stone', 'leaf_stone', 'moon_stone',
  'sun_stone', 'shiny_stone', 'dusk_stone', 'dawn_stone', 'ice_stone', 'oval_stone',
  'link_cable', 'kings_rock', 'metal_coat', 'dragon_scale', 'upgrade', 'dubious_disc',
  'protector', 'electirizer', 'magmarizer', 'reaper_cloth', 'razor_claw', 'razor_fang',
  'prism_scale', 'sachet', 'whipped_dream', 'auspicious_armor', 'malicious_armor',
  'black_augurite', 'peat_block', 'sweet_apple', 'tart_apple', 'syrupy_apple',
  'cracked_pot', 'chipped_pot', 'unremarkable_teacup', 'masterpiece_teacup', 'metal_alloy'
])

const CANDY_ITEMS = Object.freeze([
  'rare_candy', 'exp_candy_xs', 'exp_candy_s', 'exp_candy_m', 'exp_candy_l', 'exp_candy_xl'
])

const COMMON_BERRIES = Object.freeze([
  'oran_berry', 'sitrus_berry', 'lum_berry', 'leppa_berry',
  'cheri_berry', 'chesto_berry', 'pecha_berry', 'rawst_berry', 'aspear_berry', 'persim_berry',
  'figy_berry', 'wiki_berry', 'mago_berry', 'aguav_berry', 'iapapa_berry',
  'razz_berry', 'bluk_berry', 'nanab_berry', 'wepear_berry', 'pinap_berry',
  'pomeg_berry', 'kelpsy_berry', 'qualot_berry', 'hondew_berry', 'grepa_berry', 'tamato_berry'
])

// NeoForge 1.21.1 core configuration-phase payload registrations (from NeoForge NetworkRegistry.java)
const NEOFORGE_CONFIG_CHANNELS = Object.freeze([
  { id: 'neoforge:frozen_registry_sync_start', version: '1', flow: 'CLIENTBOUND', optional: false },
  { id: 'neoforge:frozen_registry', version: '1', flow: 'CLIENTBOUND', optional: false },
  { id: 'neoforge:frozen_registry_sync_completed', version: '1', flow: null, optional: false },
  { id: 'neoforge:extensible_enum_data', version: '1', flow: 'CLIENTBOUND', optional: true },
  { id: 'neoforge:extensible_enum_ack', version: '1', flow: 'SERVERBOUND', optional: true },
  { id: 'neoforge:feature_flags', version: '1', flow: 'CLIENTBOUND', optional: true },
  { id: 'neoforge:feature_flags_ack', version: '1', flow: 'SERVERBOUND', optional: true },
  { id: 'neoforge:known_registry_data_maps', version: '1', flow: 'CLIENTBOUND', optional: true },
  { id: 'neoforge:known_registry_data_maps_reply', version: '1', flow: 'SERVERBOUND', optional: true },
  { id: 'neoforge:registry_data_map_sync', version: '1', flow: 'CLIENTBOUND', optional: true },
  { id: 'neoforge:config_file', version: '1', flow: 'CLIENTBOUND', optional: true }
])

// Core Cobblemon 1.8.4+1.21.1 play-phase channels (all registered with version '1.0.0'
// by CobblemonNeoForgeNetworkManager). Because Cobblemon registers ~180+ channels and
// adds new ones across minor releases, operators connecting to a live server should export
// the exact channel list via COBBLEMON_CHANNELS_PATH if channel negotiation rejects any
// newly added Cobblemon/addon channel.
const COBBLEMON_CORE_PLAY_CHANNELS = Object.freeze([
  // Key S2C spawn, party, battle, PC, settings channels
  { id: 'cobblemon:spawn_pokemon', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:spawn_pokeball', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:spawn_npc', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:initialize_party', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:set_party_pokemon', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:set_party_reference', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:open_pc', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:close_pc', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:initialize_pc', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:open_starter_ui', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_initialize', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_end', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_message', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_make_choice', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_queue_request', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_health_change', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_faint', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_capture_start', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_capture_shake', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:battle_capture_end', flow: 'CLIENTBOUND' },
  { id: 'cobblemon:server_settings', flow: 'CLIENTBOUND' },
  // Key C2S action channels
  { id: 'cobblemon:send_out_pokemon', flow: 'SERVERBOUND' },
  { id: 'cobblemon:battle_challenge', flow: 'SERVERBOUND' },
  { id: 'cobblemon:battle_select_actions', flow: 'SERVERBOUND' },
  { id: 'cobblemon:select_starter', flow: 'SERVERBOUND' },
  { id: 'cobblemon:request_starter_screen', flow: 'SERVERBOUND' },
  { id: 'cobblemon:swap_party_pokemon', flow: 'SERVERBOUND' },
  { id: 'cobblemon:move_pc_pokemon_to_party', flow: 'SERVERBOUND' },
  { id: 'cobblemon:move_party_pokemon_to_pc', flow: 'SERVERBOUND' },
  { id: 'cobblemon:unlink_player_from_pc', flow: 'SERVERBOUND' },
  { id: 'cobblemon:interact_pokemon', flow: 'SERVERBOUND' },
  { id: 'cobblemon:accept_evolution', flow: 'SERVERBOUND' }
])

function stripNamespace (name) {
  if (!name) return ''
  const s = String(name)
  const idx = s.indexOf(':')
  return idx >= 0 ? s.slice(idx + 1) : s
}

function getNamespace (name) {
  if (!name) return 'minecraft'
  const s = String(name)
  const idx = s.indexOf(':')
  return idx >= 0 ? s.slice(0, idx) : 'minecraft'
}

const POKEBALL_SET = new Set(POKEBALL_ITEMS)
const HEALING_SET = new Set(HEALING_ITEMS)
const APRICORN_SET = new Set(APRICORN_ITEMS)
const EVOLUTION_SET = new Set(EVOLUTION_ITEMS)
const CANDY_SET = new Set(CANDY_ITEMS)
const BERRY_SET = new Set(COMMON_BERRIES)

const STATION_BLOCK_KIND_MAP = new Map()
for (const [kind, ids] of Object.entries(STATION_BLOCKS)) {
  for (const id of ids) {
    STATION_BLOCK_KIND_MAP.set(id, kind)
    STATION_BLOCK_KIND_MAP.set(stripNamespace(id), kind)
  }
}
for (const id of EVOLUTION_STONE_ORE_BLOCKS) {
  STATION_BLOCK_KIND_MAP.set(id, 'evolution_ore')
  STATION_BLOCK_KIND_MAP.set(stripNamespace(id), 'evolution_ore')
}
for (const id of TUMBLESTONE_BLOCKS) {
  STATION_BLOCK_KIND_MAP.set(id, 'tumblestone')
  STATION_BLOCK_KIND_MAP.set(stripNamespace(id), 'tumblestone')
}

function classifyCobblemonItem (rawName) {
  if (!rawName) return null
  const ns = getNamespace(rawName)
  const base = stripNamespace(rawName).toLowerCase()
  if (POKEBALL_SET.has(base)) return 'pokeballs'
  if (HEALING_SET.has(base)) return 'healing'
  if (APRICORN_SET.has(base)) return 'apricorns'
  if (EVOLUTION_SET.has(base)) return 'evolution'
  if (CANDY_SET.has(base)) return 'candies'
  if (BERRY_SET.has(base) || (ns === 'cobblemon' && base.endsWith('_berry'))) return 'berries'
  if (ns === 'cobblemon') return 'other'
  return null
}

function classifyCobblemonBlock (rawName) {
  if (!rawName) return null
  const ns = getNamespace(rawName)
  const base = stripNamespace(rawName).toLowerCase()
  const direct = STATION_BLOCK_KIND_MAP.get(rawName.toLowerCase()) || STATION_BLOCK_KIND_MAP.get(base)
  if (direct) return direct
  if (ns === 'cobblemon' && base.endsWith('_berry')) return 'berry'
  if (ns === 'cobblemon' && base.endsWith('_apricorn')) return 'apricorn'
  return null
}

module.exports = {
  COBBLEMON_ENTITIES,
  STATION_BLOCKS,
  EVOLUTION_STONE_ORE_BLOCKS,
  TUMBLESTONE_BLOCKS,
  POKEBALL_ITEMS,
  POKEBALL_DEFAULT_ORDER,
  HEALING_ITEMS,
  APRICORN_ITEMS,
  EVOLUTION_ITEMS,
  CANDY_ITEMS,
  COMMON_BERRIES,
  NEOFORGE_CONFIG_CHANNELS,
  COBBLEMON_CORE_PLAY_CHANNELS,
  stripNamespace,
  getNamespace,
  classifyCobblemonItem,
  classifyCobblemonBlock
}
