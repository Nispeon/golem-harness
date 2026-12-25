'use strict'

const { loadCobblemonConfig, PINNED_TARGET } = require('./config')
const { CobblemonRegistryOverlay } = require('./registry')
const { createNeoForgeHandshake } = require('./handshake')
const {
  CobblemonEventTracker,
  scanVisiblePokemon,
  scanVisibleStations,
  summarizeCobblemonInventory,
  buildCobblemonSceneLine
} = require('./perception')
const { registerCobblemonRoutes } = require('./verbs')

/**
 * Top-level Cobblemon integration facade used by bot.js.
 * Keeps vanilla mode completely untouched when COBBLEMON_ENABLED is false.
 */
function createCobblemonRuntime ({ env = process.env, baseDir = process.cwd(), logger = console } = {}) {
  const config = loadCobblemonConfig(env, baseDir)
  const registryOverlay = new CobblemonRegistryOverlay({ logger })
  const eventTracker = new CobblemonEventTracker()
  let handshake = null

  if (config.enabled && config.registryPath) {
    try {
      const loaded = registryOverlay.loadFromFile(config.registryPath)
      logger.log('[cobblemon] loaded registry overlay:', JSON.stringify(loaded))
    } catch (e) {
      logger.log('[cobblemon] failed to load COBBLEMON_REGISTRY_PATH:', e.message)
    }
  }

  function attachClient (bot) {
    if (!config.enabled) return
    if (config.modLoader === 'neoforge' && bot && bot._client) {
      handshake = createNeoForgeHandshake({
        client: bot._client,
        config,
        registryOverlay,
        logger
      })
      handshake.install()
      logger.log(`[cobblemon] NeoForge handshake adapter armed (target MC ${config.mcVersion}, Cobblemon ${PINNED_TARGET.cobblemonVersion})`)
    }

    // Enrich modded entities as they spawn so mineflayer's `name='unknown', type='other'`
    // becomes `cobblemon:pokemon` / `mob` whenever mapped by frozen registry or overlay.
    if (bot && typeof bot.on === 'function') {
      bot.on('entitySpawn', (entity) => {
        try { registryOverlay.enrichEntityInPlace(entity) } catch (e) {}
      })
      bot.on('entityUpdate', (entity) => {
        try { registryOverlay.enrichEntityInPlace(entity) } catch (e) {}
      })
      bot.on('message', (jsonMsg, position) => {
        try { eventTracker.observeMessage(jsonMsg, position || 'chat') } catch (e) {}
      })
    }
  }

  function onSpawn (bot, mcData) {
    if (!config.enabled) return
    try {
      const regApplied = registryOverlay.applyToMineflayerRegistry(bot.registry)
      const dataApplied = mcData ? registryOverlay.applyToMineflayerRegistry(mcData) : null
      for (const en of Object.values(bot.entities || {})) {
        registryOverlay.enrichEntityInPlace(en)
      }
      logger.log(`[cobblemon] spawn overlay applied (bot.registry: ${JSON.stringify(regApplied)}, mcData: ${JSON.stringify(dataApplied)})`)
    } catch (e) {
      logger.log('[cobblemon] spawn overlay warning:', e.message)
    }
  }

  function buildSceneAddendum (perceptionDeps) {
    if (!config.enabled) return { line: '', data: null }
    try {
      const deps = Object.assign({}, perceptionDeps, { registryOverlay })
      const pokemon = scanVisiblePokemon(deps, { radius: config.perceptionRadius, limit: 10 })
      const stations = scanVisibleStations(deps, { radius: config.stationRadius, limit: 10 })
      const gear = summarizeCobblemonInventory(deps.bot, registryOverlay)
      const battle = eventTracker.getSnapshot().battle
      const line = buildCobblemonSceneLine({ pokemon, stations, gear, battle })
      return {
        line,
        data: { pokemon, stations, gearTotals: gear.totals, battle }
      }
    } catch (e) {
      return { line: '', data: null }
    }
  }

  return {
    config,
    registryOverlay,
    eventTracker,
    get handshake () { return handshake },
    attachClient,
    onSpawn,
    buildSceneAddendum,
    registerRoutes ({ app, ok, err, bot, isReady, perceptionDeps, goals }) {
      registerCobblemonRoutes({
        app,
        ok,
        err,
        getContext: () => ({
          config,
          registryOverlay,
          eventTracker,
          handshake,
          bot,
          isReady,
          perceptionDeps: Object.assign({}, perceptionDeps, { bot, registryOverlay }),
          goals
        })
      })
    }
  }
}

module.exports = {
  createCobblemonRuntime,
  loadCobblemonConfig,
  PINNED_TARGET
}
