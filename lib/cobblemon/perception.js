'use strict'

const { classifyCobblemonBlock, classifyCobblemonItem, stripNamespace } = require('./catalog')

// Honest Cobblemon perception.
// Strictly preserves golem-harness's fair-play doctrine:
// - Never reports entities or blocks sealed behind walls / outside LOS (no x-ray).
// - Never reads or exposes hidden server-only Pokémon stats (no IVs, EVs, hidden ability/moves).
// - Reports ONLY cues a human player looking at the entity/block/chat can honestly observe:
//   species, visible nickname, visible nameplate level, visible shiny/alpha/battle stance cues,
//   ownership cue (wild vs owned), distance, compass bearing, and direct-sight status.

function extractTextFromComponent (comp) {
  if (comp === null || comp === undefined) return ''
  if (typeof comp === 'string') {
    const trimmed = comp.trim()
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try { return extractTextFromComponent(JSON.parse(trimmed)) } catch (e) { return trimmed }
    }
    return trimmed
  }
  if (typeof comp === 'object') {
    if (typeof comp.toString === 'function' && comp.toString !== Object.prototype.toString) {
      const s = comp.toString()
      if (s && s !== '[object Object]') return s
    }
    let out = ''
    if (typeof comp.text === 'string') out += comp.text
    if (typeof comp.translate === 'string' && !out) out += comp.translate
    if (comp.value && typeof comp.value === 'object') out += extractTextFromComponent(comp.value)
    if (Array.isArray(comp.extra)) out += comp.extra.map(extractTextFromComponent).join('')
    return out
  }
  return ''
}

function normalizeSpeciesName (raw) {
  if (!raw || typeof raw !== 'string') return null
  const s = raw.trim().toLowerCase()
  if (!s) return null
  const stripped = stripNamespace(s)
  if (!/^[a-z0-9_.-]+$/.test(stripped)) return null
  return stripped
}

/**
 * Extract ONLY player-visible cues from a Cobblemon PokemonEntity.
 * Handles both:
 *   (a) structured metadata objects (e.g. from bridge/tests or decoded metadata arrays)
 *   (b) raw mineflayer entity.metadata array where vanilla-serialized fields (SPECIES string,
 *       NICKNAME component, LABEL_LEVEL int, CAUGHT_BALL string, BATTLE_ID uuid, IS_ALPHA bool)
 *       may appear alongside custom nameplate text.
 */
function extractVisiblePokemonCues (entity, registryOverlay) {
  const resolved = registryOverlay ? registryOverlay.resolveEntityInfo(entity) : null
  const customName = extractTextFromComponent(entity.customName || (Array.isArray(entity.metadata) ? entity.metadata[2] : null))
  const cobbleData = (entity.cobblemon && typeof entity.cobblemon === 'object') ? entity.cobblemon : null

  let isPokemon = !!(resolved && resolved.isPokemon)
  let species = null
  let nickname = null
  let level = null
  let shiny = null
  let alpha = null
  let inBattle = false
  let ownership = 'unknown'

  // 1) Structured visible cues (e.g. decoded from SpawnPokemonPacket or entity metadata decoder)
  if (cobbleData) {
    if (cobbleData.species) {
      species = normalizeSpeciesName(cobbleData.species)
      isPokemon = true
    }
    if (cobbleData.nicknameVisible !== false && cobbleData.nickname) {
      nickname = String(cobbleData.nickname)
    }
    if (!cobbleData.hideLabel && Number.isInteger(cobbleData.level) && cobbleData.level > 0) {
      level = cobbleData.level
    }
    if (typeof cobbleData.shiny === 'boolean') shiny = cobbleData.shiny
    else if (Array.isArray(cobbleData.aspects)) shiny = cobbleData.aspects.includes('shiny')
    if (typeof cobbleData.alpha === 'boolean') alpha = cobbleData.alpha
    if (cobbleData.battleId || cobbleData.inBattle) inBattle = true
    if (cobbleData.ownership === 'wild' || cobbleData.ownership === 'owned') {
      ownership = cobbleData.ownership
    } else if (cobbleData.ownerUuid || cobbleData.caughtBall) {
      ownership = 'owned'
    } else if (cobbleData.ownerUuid === null && cobbleData.caughtBall === '') {
      ownership = 'wild'
    }
  }

  // 2) Scan raw mineflayer metadata array for vanilla-serialized Cobblemon fields:
  //    In Cobblemon PokemonEntity.kt, SPECIES is a resource string like 'cobblemon:pikachu',
  //    CAUGHT_BALL is like 'cobblemon:poke_ball' when owned (empty string when wild).
  if (Array.isArray(entity.metadata)) {
    for (let i = 15; i < entity.metadata.length; i++) {
      const val = entity.metadata[i]
      if (typeof val === 'string') {
        if (!species && /^cobblemon:[a-z0-9_]+$/.test(val) && !val.endsWith('_ball')) {
          species = stripNamespace(val)
          isPokemon = true
        } else if (val.startsWith('cobblemon:') && val.endsWith('_ball')) {
          ownership = 'owned'
          isPokemon = true
        }
      } else if (val && typeof val === 'object' && val.present === true && typeof val.value === 'string' && /^[0-9a-f-]{36}$/i.test(val.value)) {
        // Optional UUID (e.g. BATTLE_ID or OWNER_UUID)
        if (i >= 24 && i <= 29) inBattle = true
      }
    }
  }

  // 3) Visible nameplate parsing (e.g. "Lv.12 Pikachu", "★ Lv.5 Charmander", "Pikachu Lv. 7")
  if (customName) {
    const lvMatch = customName.match(/\bLv\.?\s*(\d{1,3})\b/i)
    if (lvMatch && level === null) level = parseInt(lvMatch[1], 10)
    if (/[★✦]|\bshiny\b/i.test(customName) && shiny === null) shiny = true
    if (/\balpha\b/i.test(customName) && alpha === null) alpha = true
    if (!species && isPokemon) {
      const cleaned = customName
        .replace(/[★✦]/g, '')
        .replace(/\bLv\.?\s*\d{1,3}\b/gi, '')
        .replace(/\b(shiny|alpha)\b/gi, '')
        .trim()
      if (cleaned) nickname = nickname || cleaned
    }
  }

  if (!isPokemon) return null

  return {
    entityId: entity.id,
    species: species || 'unknown',
    nickname,
    level,
    shiny,
    alpha,
    inBattle,
    ownership,
    displayLabel: [
      shiny ? 'shiny ' : '',
      alpha ? 'alpha ' : '',
      species || nickname || 'pokemon',
      level ? ` Lv.${level}` : '',
      inBattle ? ' [in-battle]' : '',
      ownership === 'owned' ? ' (owned)' : ownership === 'wild' ? ' (wild)' : ''
    ].join('').trim()
  }
}

function defaultRound (v) {
  if (!v) return null
  return { x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10, z: Math.round(v.z * 10) / 10 }
}

function defaultCompass (dx, dz) {
  if (Math.abs(dx) < 1e-6 && Math.abs(dz) < 1e-6) return '-'
  const ang = Math.atan2(dx, -dz) * 180 / Math.PI
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW']
  return dirs[(Math.round(((ang % 360) + 360) % 360 / 45)) % 8]
}

/**
 * Scan nearby Cobblemon Pokémon strictly gated by range + fairness perception.
 *
 * deps: { bot, registryOverlay, entityPerceptible, losClear, airFlood, compass, round }
 */
function scanVisiblePokemon (deps, options = {}) {
  const {
    bot,
    registryOverlay,
    entityPerceptible,
    losClear,
    airFlood,
    compass = defaultCompass,
    round = defaultRound
  } = deps

  if (!bot || !bot.entity || !bot.entity.position) return []
  const radius = Math.min(64, Math.max(1, Number(options.radius) || 32))
  const speciesFilter = options.species ? String(options.species).trim().toLowerCase() : null
  const wildOnly = !!options.wildOnly
  const requireDirectLos = !!options.requireDirectLos
  const bypassFairness = !!options.debugAll // explicit debug flag matching /entities?all=1

  const here = bot.entity.position
  const eyePos = typeof here.offset === 'function' ? here.offset(0, 1.62, 0) : { x: here.x, y: here.y + 1.62, z: here.z }
  const fill = (!bypassFairness && typeof airFlood === 'function')
    ? airFlood({ radius: Math.min(radius + 4, 34), cap: 15000 })
    : null

  const found = []
  for (const en of Object.values(bot.entities || {})) {
    if (!en || en === bot.entity || !en.position) continue
    const dist = typeof en.position.distanceTo === 'function'
      ? en.position.distanceTo(here)
      : Math.hypot(en.position.x - here.x, en.position.y - here.y, en.position.z - here.z)
    if (dist > radius) continue

    const cues = extractVisiblePokemonCues(en, registryOverlay)
    if (!cues) continue

    const targetCenter = typeof en.position.offset === 'function'
      ? en.position.offset(0, Math.min(1.0, (en.height || 1.0) * 0.6), 0)
      : { x: en.position.x, y: en.position.y + 0.6, z: en.position.z }

    const inDirectSight = typeof losClear === 'function' ? !!losClear(eyePos, targetCenter) : false
    if (!bypassFairness) {
      if (requireDirectLos) {
        if (!inDirectSight) continue
      } else {
        const perceptible = typeof entityPerceptible === 'function'
          ? !!entityPerceptible(en, fill)
          : inDirectSight
        if (!perceptible) continue
      }
    }

    if (speciesFilter) {
      const sp = (cues.species || '').toLowerCase()
      const nick = (cues.nickname || '').toLowerCase()
      if (!sp.includes(speciesFilter) && !nick.includes(speciesFilter)) continue
    }
    if (wildOnly && cues.ownership === 'owned') continue

    found.push({
      ...cues,
      pos: round(en.position),
      dist: +dist.toFixed(1),
      bearing: compass(en.position.x - here.x, en.position.z - here.z),
      inDirectSight
    })
  }

  found.sort((a, b) => a.dist - b.dist)
  return found.slice(0, Math.min(40, Math.max(1, Number(options.limit) || 30)))
}

/**
 * Scan nearby Cobblemon stations/blocks (healing machines, PCs, pastures, apricorns, berries,
 * evolution stone ores) using golem-harness's honest exposed + LOS / shared-air gate.
 */
function scanVisibleStations (deps, options = {}) {
  const {
    bot,
    registryOverlay,
    canSeeBlock,
    isExposed,
    touchesFill,
    airFlood,
    compass = defaultCompass
  } = deps

  if (!bot || !bot.entity || !bot.entity.position || typeof bot.blockAt !== 'function') return []
  const radius = Math.min(48, Math.max(1, Number(options.radius) || 24))
  const kindFilter = options.kind && options.kind !== 'all' ? String(options.kind).trim().toLowerCase() : null
  const allowSensed = !!options.sense
  const maxResults = Math.min(60, Math.max(1, Number(options.limit) || 30))

  const here = bot.entity.position
  const origin = {
    x: Math.floor(here.x),
    y: Math.floor(here.y),
    z: Math.floor(here.z)
  }

  // Prefer bot.findBlocks when Cobblemon block IDs are known; otherwise fall back to a
  // bounded local cube scan (capped at radius <= 16) so stateId-mapped blocks are still seen.
  const matchingIds = new Set()
  if (registryOverlay) {
    for (const [id, fullName] of registryOverlay.blockIdToName.entries()) {
      const k = classifyCobblemonBlock(fullName)
      if (k && (!kindFilter || k === kindFilter)) matchingIds.add(id)
    }
  }
  if (bot.registry && Array.isArray(bot.registry.blocksArray)) {
    for (const blk of bot.registry.blocksArray) {
      const k = classifyCobblemonBlock(blk.name)
      if (k && (!kindFilter || k === kindFilter)) matchingIds.add(blk.id)
    }
  }

  let candidatePositions = []
  if (matchingIds.size > 0 && typeof bot.findBlocks === 'function') {
    candidatePositions = bot.findBlocks({
      matching: Array.from(matchingIds),
      maxDistance: radius,
      count: 256
    }) || []
  } else {
    const scanR = Math.min(radius, 14)
    const { Vec3 } = require('vec3')
    for (let dx = -scanR; dx <= scanR; dx++) {
      for (let dy = -Math.min(scanR, 8); dy <= Math.min(scanR, 8); dy++) {
        for (let dz = -scanR; dz <= scanR; dz++) {
          const p = new Vec3(origin.x + dx, origin.y + dy, origin.z + dz)
          const b = bot.blockAt(p)
          if (!b) continue
          const info = registryOverlay ? registryOverlay.resolveBlockInfo(b) : { fullName: b.name, kind: classifyCobblemonBlock(b.name) }
          if (info && info.kind && (!kindFilter || info.kind === kindFilter)) {
            candidatePositions.push(p)
          }
        }
      }
    }
  }

  const fill = (allowSensed && typeof airFlood === 'function')
    ? airFlood({ radius: Math.min(radius + 2, 34), cap: 12000 })
    : null

  const results = []
  for (const p of candidatePositions) {
    const b = bot.blockAt(p)
    if (!b) continue
    const info = registryOverlay
      ? registryOverlay.resolveBlockInfo(b)
      : { fullName: b.name, shortName: stripNamespace(b.name), kind: classifyCobblemonBlock(b.name), properties: (b.getProperties && b.getProperties()) || {} }
    if (!info || !info.kind) continue
    if (kindFilter && info.kind !== kindFilter) continue

    const dist = Math.hypot((p.x + 0.5) - here.x, (p.y + 0.5) - here.y, (p.z + 0.5) - here.z)
    if (dist > radius) continue

    const inSight = typeof canSeeBlock === 'function' ? !!canSeeBlock(p, radius + 2) : false
    if (!inSight) {
      if (!allowSensed) continue
      const exposed = typeof isExposed === 'function' ? !!isExposed(p) : false
      const connected = (fill && typeof touchesFill === 'function') ? !!touchesFill(p, fill) : false
      if (!exposed || !connected) continue
    }

    const props = info.properties || {}
    const details = {}
    if (info.kind === 'apricorn' || info.kind === 'berry') {
      if (props.age !== undefined) {
        const ageNum = Number(props.age)
        details.age = ageNum
        details.ripe = info.kind === 'apricorn' ? ageNum >= 3 : ageNum >= 5
      } else {
        details.ripe = null
      }
    } else if (info.kind === 'healing_machine') {
      if (props.charge !== undefined) details.charge = Number(props.charge)
      if (props.charges !== undefined) details.charge = Number(props.charges)
    } else if (info.kind === 'pc' || info.kind === 'pasture') {
      if (props.on !== undefined) details.on = Boolean(props.on)
      if (props.part !== undefined) details.part = String(props.part)
    }

    results.push({
      kind: info.kind,
      name: info.fullName,
      shortName: info.shortName,
      pos: { x: p.x, y: p.y, z: p.z },
      dist: +dist.toFixed(1),
      bearing: compass((p.x + 0.5) - here.x, (p.z + 0.5) - here.z),
      inSight,
      ...(Object.keys(details).length ? { details } : {})
    })
  }

  results.sort((a, b) => a.dist - b.dist)
  return results.slice(0, maxResults)
}

/**
 * Categorize Cobblemon items currently carried in the bot's inventory.
 */
function summarizeCobblemonInventory (bot, registryOverlay) {
  const buckets = {
    pokeballs: [],
    healing: [],
    apricorns: [],
    berries: [],
    evolution: [],
    candies: [],
    other: []
  }
  const totals = {
    pokeballs: 0,
    healing: 0,
    apricorns: 0,
    berries: 0,
    evolution: 0,
    candies: 0,
    other: 0
  }

  const rawItems = (bot && bot.inventory && typeof bot.inventory.items === 'function')
    ? bot.inventory.items()
    : []

  for (const item of rawItems) {
    if (!item) continue
    const info = registryOverlay
      ? registryOverlay.resolveItemInfo(item)
      : { fullName: item.name, shortName: stripNamespace(item.name), category: classifyCobblemonItem(item.name), isCobblemon: classifyCobblemonItem(item.name) !== null }
    if (!info || !info.isCobblemon) continue
    const cat = info.category || 'other'
    if (!buckets[cat]) continue
    const count = Number(item.count) || 1
    buckets[cat].push({
      name: info.shortName,
      fullName: info.fullName,
      count,
      slot: item.slot
    })
    totals[cat] += count
  }

  return { buckets, totals }
}

/**
 * Tracks visible Cobblemon chat / system / actionbar messages (battle start/end, captures,
 * healing machine feedback, starter prompts, level-ups) without reading hidden server state.
 */
class CobblemonEventTracker {
  constructor ({ maxNotes = 50 } = {}) {
    this.maxNotes = maxNotes
    this.notes = []
    this.battle = {
      active: false,
      opponent: null,
      lastEvent: null,
      updatedAt: null
    }
    this.partyHints = []
  }

  observeMessage (rawMessage, position = 'chat') {
    const text = extractTextFromComponent(rawMessage).replace(/\s+/g, ' ').trim()
    if (!text) return null

    const now = Date.now()
    let kind = null
    let detail = null

    if (/\b(?:a wild|wild)\s+([A-Za-z0-9' .-]+?)\s+(?:appeared|challenged|wants to battle|attacked)/i.test(text)) {
      const m = text.match(/\b(?:a wild|wild)\s+([A-Za-z0-9' .-]+?)\s+(?:appeared|challenged|wants to battle|attacked)/i)
      kind = 'battle_start'
      detail = { opponent: m[1].trim() }
      this.battle = { active: true, opponent: m[1].trim(), lastEvent: text, updatedAt: now }
    } else if (/\b(?:you (?:won|lost|fled)|the battle (?:ended|has ended)|got away safely|blacked out|whited out)\b/i.test(text)) {
      kind = 'battle_end'
      this.battle = { active: false, opponent: null, lastEvent: text, updatedAt: now }
    } else if (/\b(?:you caught|captured)\s+([A-Za-z0-9' .-]+)/i.test(text)) {
      const m = text.match(/\b(?:you caught|captured)\s+([A-Za-z0-9' .-]+)/i)
      kind = 'capture_success'
      detail = { species: m[1].replace(/[!.]$/, '').trim() }
      this.battle = { active: false, opponent: null, lastEvent: text, updatedAt: now }
    } else if (/\b(?:broke free|escaped from the|ball missed|couldn't be caught)\b/i.test(text)) {
      kind = 'capture_failed'
    } else if (/\b(?:your pok[eé]mon (?:were|have been) healed|healing machine|healed your party)\b/i.test(text)) {
      kind = 'healed'
    } else if (/\b(?:choose your starter|select your starter|starter pok[eé]mon)\b/i.test(text)) {
      kind = 'starter_prompt'
    } else if (/\b(?:grew to level|reached level|fainted|is evolving|evolved into)\b/i.test(text)) {
      kind = 'pokemon_progress'
    } else if (/\b(?:sent out|go,|come back,|it's super effective|not very effective|critical hit)\b/i.test(text)) {
      kind = 'battle_turn'
      if (!this.battle.active) {
        this.battle = { active: true, opponent: this.battle.opponent, lastEvent: text, updatedAt: now }
      } else {
        this.battle.lastEvent = text
        this.battle.updatedAt = now
      }
    }

    if (!kind) return null
    const entry = { t: now, kind, position, text, ...(detail ? { detail } : {}) }
    this.notes.push(entry)
    if (this.notes.length > this.maxNotes) {
      this.notes.splice(0, this.notes.length - this.maxNotes)
    }
    return entry
  }

  getSnapshot () {
    return {
      battle: Object.assign({}, this.battle),
      recentNotes: this.notes.slice(-15)
    }
  }
}

/**
 * Lean, honest one-line Cobblemon addendum for /scene (only non-empty when something is present).
 */
function buildCobblemonSceneLine ({ pokemon = [], stations = [], gear = null, battle = null }) {
  const parts = []
  if (battle && battle.active) {
    parts.push(`IN BATTLE${battle.opponent ? ' vs ' + battle.opponent : ''}`)
  }
  if (pokemon.length) {
    const preview = pokemon.slice(0, 4).map(p => `${p.displayLabel} ${p.bearing} ~${Math.round(p.dist)}`).join(', ')
    const extra = pokemon.length > 4 ? ` (+${pokemon.length - 4} more)` : ''
    parts.push(`${pokemon.length} pokemon visible (${preview}${extra})`)
  }
  if (stations.length) {
    const seenKinds = []
    for (const s of stations) {
      if (seenKinds.length >= 3) break
      seenKinds.push(`${s.shortName} ${s.bearing} ~${Math.round(s.dist)}`)
    }
    parts.push(`stations: ${seenKinds.join(', ')}`)
  }
  if (gear && gear.totals && gear.totals.pokeballs > 0) {
    parts.push(`pokeballs: ${gear.totals.pokeballs}`)
  }
  return parts.length ? `Cobblemon: ${parts.join('; ')}. ` : ''
}

module.exports = {
  extractTextFromComponent,
  extractVisiblePokemonCues,
  scanVisiblePokemon,
  scanVisibleStations,
  summarizeCobblemonInventory,
  CobblemonEventTracker,
  buildCobblemonSceneLine
}
