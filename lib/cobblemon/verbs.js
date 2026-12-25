'use strict'

const { POKEBALL_DEFAULT_ORDER, POKEBALL_ITEMS, stripNamespace } = require('./catalog')
const { encodeSendOutPokemon } = require('./codec')
const {
  scanVisiblePokemon,
  scanVisibleStations,
  summarizeCobblemonInventory
} = require('./perception')

const POKEBALL_SET = new Set(POKEBALL_ITEMS)

// Cobblemon C2S actions whose wire codecs depend on complex/live-captured state
// (e.g. Showdown battle choice payloads, dynamic PC/starter UUIDs) and are explicitly
// refused with structured guidance rather than silently failing or risking server kicks.
const UNWIRED_COBBLEMON_ACTIONS = Object.freeze({
  battle_move: {
    channel: 'cobblemon:battle_select_actions',
    reason: 'Battle move selection requires live-captured Cobblemon BattleInitializePacket / BattleMakeChoicePacket Showdown request state and ShowdownActionResponse wire verification.'
  },
  battle_switch: {
    channel: 'cobblemon:battle_select_actions',
    reason: 'Battle switching requires live-captured Showdown battle request state and ShowdownActionResponse wire verification.'
  },
  battle_flee: {
    channel: 'cobblemon:battle_select_actions',
    reason: 'Fleeing a Cobblemon battle requires sending a verified Showdown pass/run BattleSelectActionsPacket with the active battle UUID.'
  },
  select_starter: {
    channel: 'cobblemon:select_starter',
    reason: 'Starter selection requires live verification of OpenStarterUIPacket and SelectStarterPacket category/starter strings against the target server.'
  },
  pc_move: {
    channel: 'cobblemon:move_pc_pokemon_to_party',
    reason: 'PC box transfers require live-decoded InitializePCPacket/SetPCPokemonPacket UUIDs and box coordinates.'
  }
})

function findPokeballInInventory (bot, registryOverlay, requestedBall) {
  const items = (bot && bot.inventory && typeof bot.inventory.items === 'function')
    ? bot.inventory.items()
    : []
  const resolved = items.map(item => {
    const info = registryOverlay ? registryOverlay.resolveItemInfo(item) : { shortName: stripNamespace(item.name), fullName: item.name }
    return { item, shortName: info.shortName.toLowerCase(), fullName: info.fullName.toLowerCase() }
  })

  if (requestedBall) {
    const want = stripNamespace(String(requestedBall)).toLowerCase()
    const exact = resolved.find(r => r.shortName === want || r.fullName === want)
    if (exact) return exact
    return resolved.find(r => POKEBALL_SET.has(r.shortName) && r.shortName.includes(want)) || null
  }

  for (const preferred of POKEBALL_DEFAULT_ORDER) {
    const hit = resolved.find(r => r.shortName === preferred)
    if (hit) return hit
  }
  return resolved.find(r => POKEBALL_SET.has(r.shortName) && r.shortName !== 'master_ball') || null
}

/**
 * Registers Cobblemon HTTP endpoints on the existing Express `app`, following
 * bot.js's exact GET + ok/err conventions.
 */
function registerCobblemonRoutes ({
  app,
  ok,
  err,
  getContext
}) {
  function requireCobblemonReady (res, { requireSpawn = true } = {}) {
    const ctx = getContext()
    if (!ctx.config.enabled) {
      res.json({
        ok: false,
        code: 'COBBLEMON_DISABLED',
        error: 'Cobblemon mode is disabled. Start with COBBLEMON_ENABLED=true (see docs/COBBLEMON.md).'
      })
      return null
    }
    if (requireSpawn && !ctx.isReady()) {
      err(res, new Error('bot not spawned yet'))
      return null
    }
    return ctx
  }

  // GET /cobblemon and GET /cobblemon/status
  const statusHandler = (req, res) => {
    try {
      const ctx = getContext()
      const ready = ctx.isReady()
      const base = {
        enabled: ctx.config.enabled,
        ready,
        modLoader: ctx.config.modLoader,
        mcVersion: ctx.config.mcVersion,
        auth: ctx.config.auth,
        pinnedTarget: ctx.config.pinnedTarget,
        handshake: ctx.handshake ? ctx.handshake.getStatus() : null,
        registry: ctx.registryOverlay ? ctx.registryOverlay.getSummary() : null,
        events: ctx.eventTracker ? ctx.eventTracker.getSnapshot() : null
      }
      if (ctx.config.enabled && ready) {
        base.gear = summarizeCobblemonInventory(ctx.bot, ctx.registryOverlay)
        base.visiblePokemon = scanVisiblePokemon(ctx.perceptionDeps, { radius: ctx.config.perceptionRadius, limit: 15 })
        base.visibleStations = scanVisibleStations(ctx.perceptionDeps, { radius: ctx.config.stationRadius, limit: 15 })
      }
      ok(res, base)
    } catch (e) { err(res, e) }
  }
  app.get('/cobblemon', statusHandler)
  app.get('/cobblemon/status', statusHandler)

  // GET /cobblemon/pokemon?radius=32&species=&wild=1&los=0&all=0
  app.get('/cobblemon/pokemon', (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const radius = Math.min(64, Math.max(1, parseInt(req.query.radius || String(ctx.config.perceptionRadius), 10)))
      const list = scanVisiblePokemon(ctx.perceptionDeps, {
        radius,
        species: req.query.species || null,
        wildOnly: req.query.wild === '1' || req.query.wild === 'true',
        requireDirectLos: req.query.los === '1' || req.query.los === 'true',
        debugAll: req.query.all === '1'
      })
      ok(res, {
        count: list.length,
        radius,
        fairnessGated: req.query.all !== '1',
        pokemon: list
      })
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/stations?radius=24&kind=all|healing_machine|pc|pasture|apricorn|berry&sense=0
  app.get('/cobblemon/stations', (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const radius = Math.min(48, Math.max(1, parseInt(req.query.radius || String(ctx.config.stationRadius), 10)))
      const kind = req.query.kind || 'all'
      const sense = req.query.sense === '1' || req.query.sense === 'true'
      const list = scanVisibleStations(ctx.perceptionDeps, { radius, kind, sense })
      ok(res, {
        count: list.length,
        radius,
        kind,
        sense,
        stations: list
      })
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/gear
  app.get('/cobblemon/gear', (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const gear = summarizeCobblemonInventory(ctx.bot, ctx.registryOverlay)
      ok(res, gear)
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/throw_ball?species=&entityId=&ball=&radius=18
  // Fair-play Pokéball throw: requires ball in inventory, target visible within range AND clear
  // eye-ray LOS (never throws through walls), refuses visibly owned Pokémon.
  app.get('/cobblemon/throw_ball', async (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const { bot, registryOverlay, config } = ctx

      const ballEntry = findPokeballInInventory(bot, registryOverlay, req.query.ball || null)
      if (!ballEntry) {
        return err(res, new Error(req.query.ball ? `no ${req.query.ball} in inventory` : 'no usable Pokéball in inventory'))
      }

      const maxRange = Math.min(config.ballMaxRange, Math.max(4, parseInt(req.query.radius || String(config.ballMaxRange), 10)))
      const visible = scanVisiblePokemon(ctx.perceptionDeps, {
        radius: maxRange,
        species: req.query.species || null,
        requireDirectLos: true
      })

      let chosen = null
      if (req.query.entityId !== undefined) {
        const wantId = parseInt(req.query.entityId, 10)
        chosen = visible.find(p => p.entityId === wantId) || null
      } else {
        chosen = visible.find(p => p.ownership !== 'owned') || visible[0] || null
      }

      if (!chosen) {
        return err(res, new Error(`no visible Pokemon in clear line of sight within ${maxRange} blocks`))
      }
      if (chosen.ownership === 'owned') {
        return err(res, new Error(`refusing: ${chosen.displayLabel} appears to be an owned Pokemon`))
      }

      const targetEntity = bot.entities && bot.entities[chosen.entityId]
      if (!targetEntity || !targetEntity.position) {
        return err(res, new Error('target Pokemon disappeared before throw'))
      }

      await bot.equip(ballEntry.item, 'hand')
      // Modest gravity hold-over matching bow/projectile arc: ~0.03 * dist blocks above body center
      const aimOffsetY = Math.min(1.5, ((targetEntity.height || 1.0) * 0.6) + chosen.dist * 0.03)
      const aimPoint = typeof targetEntity.position.offset === 'function'
        ? targetEntity.position.offset(0, aimOffsetY, 0)
        : { x: targetEntity.position.x, y: targetEntity.position.y + aimOffsetY, z: targetEntity.position.z }

      await bot.lookAt(aimPoint, true)
      if (typeof bot.waitForTicks === 'function') await bot.waitForTicks(2)
      bot.activateItem()
      if (typeof bot.deactivateItem === 'function') {
        setTimeout(() => { try { bot.deactivateItem() } catch (e) {} }, 120)
      }

      const afterGear = summarizeCobblemonInventory(bot, registryOverlay)
      ok(res, {
        threw: ballEntry.shortName,
        target: chosen,
        remainingBalls: afterGear.totals.pokeballs,
        note: 'Pokéball thrown — watch /cobblemon/status or /chatlog for capture or battle feedback'
      })
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/interact?kind=healing_machine|pc|pasture|apricorn|berry&x=&y=&z=&radius=20&force=0
  // Fair-play block interaction: LOS-gated, checks ripeness on apricorns, walks into reach, activates.
  app.get('/cobblemon/interact', async (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const { bot, registryOverlay, goals } = ctx
      const { Vec3 } = require('vec3')

      let targetPos = null
      let stationInfo = null
      const kind = req.query.kind ? String(req.query.kind).toLowerCase() : null

      if (req.query.x !== undefined && req.query.y !== undefined && req.query.z !== undefined) {
        const x = Math.floor(parseFloat(req.query.x))
        const y = Math.floor(parseFloat(req.query.y))
        const z = Math.floor(parseFloat(req.query.z))
        if (![x, y, z].every(Number.isFinite)) return err(res, new Error('invalid x, y, z'))
        if (!ctx.perceptionDeps.canSeeBlock({ x, y, z }, 20)) {
          return err(res, new Error('not in my line of sight — walk closer or clear the view first'))
        }
        targetPos = new Vec3(x, y, z)
      } else {
        if (!kind) return err(res, new Error('need kind= (healing_machine|pc|pasture|apricorn|berry) or x,y,z'))
        const radius = Math.min(32, Math.max(1, parseInt(req.query.radius || '20', 10)))
        const candidates = scanVisibleStations(ctx.perceptionDeps, { radius, kind })
        if (!candidates.length) return err(res, new Error(`no visible ${kind} within ${radius} blocks`))
        stationInfo = (kind === 'apricorn' && req.query.force !== '1')
          ? (candidates.find(c => !c.details || c.details.ripe !== false) || candidates[0])
          : candidates[0]
        targetPos = new Vec3(stationInfo.pos.x, stationInfo.pos.y, stationInfo.pos.z)
      }

      const blk = bot.blockAt(targetPos)
      if (!blk) return err(res, new Error('block not loaded'))
      const resolved = registryOverlay ? registryOverlay.resolveBlockInfo(blk) : { fullName: blk.name, shortName: stripNamespace(blk.name), kind, properties: (blk.getProperties && blk.getProperties()) || {} }

      if (resolved.kind === 'apricorn' && req.query.force !== '1') {
        const age = resolved.properties && resolved.properties.age !== undefined ? Number(resolved.properties.age) : null
        if (age !== null && age < 3) {
          return err(res, new Error(`apricorn at (${targetPos.x},${targetPos.y},${targetPos.z}) is not ripe yet (age ${age}/3); pass force=1 to interact anyway`))
        }
      }

      const center = targetPos.offset(0.5, 0.5, 0.5)
      if (bot.entity.position.distanceTo(center) > 3.5 && bot.pathfinder && goals) {
        await bot.pathfinder.goto(new goals.GoalNear(targetPos.x, targetPos.y, targetPos.z, 2))
      }
      await bot.lookAt(center, true)
      if (typeof bot.waitForTicks === 'function') await bot.waitForTicks(2)
      await bot.activateBlock(blk)

      const note = resolved.kind === 'pc'
        ? 'Activated PC block — Cobblemon opens a custom GUI (cobblemon:open_pc), not a vanilla chest window.'
        : resolved.kind === 'healing_machine'
          ? 'Activated Healing Machine — watch /cobblemon/status or /chatlog for heal confirmation.'
          : resolved.kind === 'apricorn'
            ? 'Harvested/interacted with apricorn — check /cobblemon/gear or /collect for drops.'
            : 'Activated Cobblemon block.'

      ok(res, {
        interacted: resolved.fullName,
        kind: resolved.kind || kind || 'block',
        at: { x: targetPos.x, y: targetPos.y, z: targetPos.z },
        properties: resolved.properties,
        note
      })
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/send_out?slot=0
  // Sends Cobblemon's verified 1-byte `cobblemon:send_out_pokemon` C2S payload ONLY when the
  // NeoForge handshake actually negotiated that channel.
  app.get('/cobblemon/send_out', (req, res) => {
    try {
      const ctx = requireCobblemonReady(res)
      if (!ctx) return
      const slot = parseInt(req.query.slot ?? '0', 10)
      if (!Number.isInteger(slot) || slot < 0 || slot > 5) {
        return err(res, new Error('slot must be an integer between 0 and 5'))
      }
      const payload = encodeSendOutPokemon(slot)
      const result = ctx.handshake.sendCobblemonPacket('cobblemon:send_out_pokemon', payload)
      if (!result.ok) return res.json(result)
      ok(res, {
        action: 'send_out',
        slot,
        channel: 'cobblemon:send_out_pokemon',
        note: 'Sent SendOutPokemonPacket (toggles send-out/recall for party slot).'
      })
    } catch (e) { err(res, e) }
  })

  // GET /cobblemon/action?type=battle_move|battle_switch|battle_flee|select_starter|pc_move
  // Honest capability router for Cobblemon custom-packet verbs not yet verified against a live server.
  app.get('/cobblemon/action', (req, res) => {
    try {
      const ctx = requireCobblemonReady(res, { requireSpawn: false })
      if (!ctx) return
      const type = String(req.query.type || '').trim().toLowerCase()
      if (!type) {
        return res.json({
          ok: false,
          code: 'ACTION_TYPE_REQUIRED',
          error: 'Specify type= (supported endpoints: /cobblemon/throw_ball, /cobblemon/interact, /cobblemon/send_out)',
          unwiredPacketActions: Object.keys(UNWIRED_COBBLEMON_ACTIONS)
        })
      }
      const unwired = UNWIRED_COBBLEMON_ACTIONS[type]
      if (unwired) {
        return res.json({
          ok: false,
          code: 'UNWIRED_COBBLEMON_PACKET',
          action: type,
          requiredChannel: unwired.channel,
          error: unwired.reason,
          supportedNow: ['/cobblemon/throw_ball', '/cobblemon/interact', '/cobblemon/send_out']
        })
      }
      return res.json({
        ok: false,
        code: 'UNKNOWN_COBBLEMON_ACTION',
        error: `Unknown Cobblemon action '${type}'.`,
        supportedNow: ['/cobblemon/throw_ball', '/cobblemon/interact', '/cobblemon/send_out'],
        unwiredPacketActions: Object.keys(UNWIRED_COBBLEMON_ACTIONS)
      })
    } catch (e) { err(res, e) }
  })
}

module.exports = {
  UNWIRED_COBBLEMON_ACTIONS,
  findPokeballInInventory,
  registerCobblemonRoutes
}
