'use strict'

const fs = require('fs')
const {
  COBBLEMON_ENTITIES,
  classifyCobblemonBlock,
  classifyCobblemonItem,
  stripNamespace,
  getNamespace
} = require('./catalog')

const COBBLEMON_ENTITY_META_BY_ID = new Map(COBBLEMON_ENTITIES.map(e => [e.id, e]))

class CobblemonRegistryOverlay {
  constructor ({ logger = console } = {}) {
    this.logger = logger
    // Numeric runtime ID -> full resource location (e.g. 142 -> 'cobblemon:pokemon')
    this.entityIdToName = new Map()
    this.entityNameToId = new Map()
    this.blockIdToName = new Map()
    this.blockNameToId = new Map()
    this.itemIdToName = new Map()
    this.itemNameToId = new Map()
    // Optional server-exported blockStateId -> { name, properties, boundingBox, transparent }
    this.blockStatesById = new Map()
    this.blockStateIdsByName = new Map()
    this.extraChannels = []
    this.sources = []
  }

  _registerPair (idToName, nameToId, rawId, rawName) {
    const id = Number(rawId)
    if (!Number.isInteger(id) || id < 0 || !rawName) return false
    const full = String(rawName).includes(':') ? String(rawName) : `cobblemon:${rawName}`
    idToName.set(id, full)
    nameToId.set(full, id)
    const bare = stripNamespace(full)
    if (!nameToId.has(bare)) nameToId.set(bare, id)
    return true
  }

  registerEntity (id, name) {
    return this._registerPair(this.entityIdToName, this.entityNameToId, id, name)
  }

  registerBlock (id, name) {
    return this._registerPair(this.blockIdToName, this.blockNameToId, id, name)
  }

  registerItem (id, name) {
    return this._registerPair(this.itemIdToName, this.itemNameToId, id, name)
  }

  registerBlockState (stateId, entry) {
    const id = Number(stateId)
    if (!Number.isInteger(id) || id < 0 || !entry) return false
    const rawName = typeof entry === 'string' ? entry : entry.name
    if (!rawName) return false
    const full = rawName.includes(':') ? rawName : `cobblemon:${rawName}`
    const normalized = {
      stateId: id,
      name: full,
      shortName: stripNamespace(full),
      properties: (typeof entry === 'object' && entry.properties && typeof entry.properties === 'object') ? entry.properties : {},
      boundingBox: (typeof entry === 'object' && entry.boundingBox) ? entry.boundingBox : 'block',
      transparent: (typeof entry === 'object' && typeof entry.transparent === 'boolean') ? entry.transparent : false
    }
    this.blockStatesById.set(id, normalized)
    if (!this.blockStateIdsByName.has(full)) this.blockStateIdsByName.set(full, [])
    this.blockStateIdsByName.get(full).push(id)
    if (!this.blockStateIdsByName.has(normalized.shortName)) this.blockStateIdsByName.set(normalized.shortName, [])
    this.blockStateIdsByName.get(normalized.shortName).push(id)
    return true
  }

  /**
   * Ingest a NeoForge 1.21.1 `neoforge:frozen_registry` snapshot received during configuration.
   * Only records non-vanilla entries (plus any cobblemon:* entry) to avoid colliding with vanilla tables.
   */
  applyFrozenRegistry (registryName, idsMap) {
    if (!registryName || !idsMap) return { registryName, applied: 0 }
    const entries = idsMap instanceof Map ? Array.from(idsMap.entries()) : Object.entries(idsMap)
    let applied = 0
    for (const [rawId, rawName] of entries) {
      const name = String(rawName)
      if (getNamespace(name) === 'minecraft') continue
      if (registryName === 'minecraft:entity_type') {
        if (this.registerEntity(rawId, name)) applied++
      } else if (registryName === 'minecraft:block') {
        if (this.registerBlock(rawId, name)) applied++
      } else if (registryName === 'minecraft:item') {
        if (this.registerItem(rawId, name)) applied++
      }
    }
    if (applied > 0) {
      this.sources.push(`frozen:${registryName}(${applied})`)
    }
    return { registryName, applied }
  }

  /**
   * Load an optional server-exported registry overlay JSON file.
   * Accepted formats:
   * {
   *   entities: { "142": "cobblemon:pokemon" } | [{ id, name }],
   *   blocks: { "1100": "cobblemon:healing_machine" },
   *   blockStates: { "27001": { name: "cobblemon:red_apricorn", properties: { age: 3 } } },
   *   items: { "1400": "cobblemon:poke_ball" },
   *   channels: [{ id: "cobblemon:...", version: "1.0.0", flow: "CLIENTBOUND" }]
   * }
   */
  loadFromObject (data, sourceLabel = 'object') {
    if (!data || typeof data !== 'object') return { entities: 0, blocks: 0, blockStates: 0, items: 0, channels: 0 }
    let entities = 0; let blocks = 0; let blockStates = 0; let items = 0; let channels = 0

    const ingestMapOrList = (section, fn) => {
      let count = 0
      if (!section) return 0
      if (Array.isArray(section)) {
        for (const row of section) {
          if (row && fn(row.id, row.name || row.resourceLocation)) count++
        }
      } else if (typeof section === 'object') {
        for (const [id, name] of Object.entries(section)) {
          if (fn(id, name)) count++
        }
      }
      return count
    }

    entities = ingestMapOrList(data.entities || data.entityTypes || data['minecraft:entity_type'], (id, name) => this.registerEntity(id, name))
    blocks = ingestMapOrList(data.blocks || data['minecraft:block'], (id, name) => this.registerBlock(id, name))
    items = ingestMapOrList(data.items || data['minecraft:item'], (id, name) => this.registerItem(id, name))

    if (data.blockStates && typeof data.blockStates === 'object') {
      if (Array.isArray(data.blockStates)) {
        for (const row of data.blockStates) {
          if (row && this.registerBlockState(row.stateId ?? row.id, row)) blockStates++
        }
      } else {
        for (const [sid, entry] of Object.entries(data.blockStates)) {
          if (this.registerBlockState(sid, entry)) blockStates++
        }
      }
    }

    if (Array.isArray(data.channels)) {
      for (const ch of data.channels) {
        if (typeof ch === 'string') {
          this.extraChannels.push({ id: ch })
          channels++
        } else if (ch && ch.id) {
          this.extraChannels.push(ch)
          channels++
        }
      }
    }

    this.sources.push(`${sourceLabel}(e:${entities},b:${blocks},bs:${blockStates},i:${items})`)
    return { entities, blocks, blockStates, items, channels }
  }

  loadFromFile (filePath) {
    if (!filePath) return null
    const raw = fs.readFileSync(filePath, 'utf8')
    const parsed = JSON.parse(raw)
    return this.loadFromObject(parsed, `file:${filePath}`)
  }

  /**
   * Inject mapped modded entities/items/blocks into a mineflayer `bot.registry` or `mcData`
   * object without ever overwriting existing vanilla entries.
   */
  applyToMineflayerRegistry (registry) {
    if (!registry || typeof registry !== 'object') return { entities: 0, items: 0, blocks: 0 }
    let addedEntities = 0; let addedItems = 0; let addedBlocks = 0

    if (registry.entities && registry.entitiesByName) {
      for (const [id, fullName] of this.entityIdToName.entries()) {
        if (registry.entities[id]) continue
        const meta = COBBLEMON_ENTITY_META_BY_ID.get(fullName)
        const shortName = stripNamespace(fullName)
        const entry = {
          id,
          internalId: id,
          name: fullName,
          displayName: meta ? meta.displayName : shortName,
          width: meta ? meta.width : 0.8,
          height: meta ? meta.height : 1.0,
          type: meta ? meta.type : 'mob',
          category: meta ? meta.category : 'modded'
        }
        registry.entities[id] = entry
        if (!registry.entitiesByName[fullName]) registry.entitiesByName[fullName] = entry
        if (!registry.entitiesByName[shortName]) registry.entitiesByName[shortName] = entry
        if (Array.isArray(registry.entitiesArray)) registry.entitiesArray.push(entry)
        addedEntities++
      }
    }

    if (registry.items && registry.itemsByName) {
      for (const [id, fullName] of this.itemIdToName.entries()) {
        if (registry.items[id]) continue
        const shortName = stripNamespace(fullName)
        const entry = {
          id,
          name: fullName,
          displayName: shortName.replace(/_/g, ' '),
          stackSize: 64
        }
        registry.items[id] = entry
        if (!registry.itemsByName[fullName]) registry.itemsByName[fullName] = entry
        if (!registry.itemsByName[shortName]) registry.itemsByName[shortName] = entry
        if (Array.isArray(registry.itemsArray)) registry.itemsArray.push(entry)
        addedItems++
      }
    }

    if (registry.blocks && registry.blocksByName) {
      for (const [id, fullName] of this.blockIdToName.entries()) {
        if (registry.blocks[id]) continue
        const shortName = stripNamespace(fullName)
        const entry = {
          id,
          name: fullName,
          displayName: shortName.replace(/_/g, ' '),
          hardness: 1.5,
          diggable: true,
          boundingBox: 'block',
          transparent: false
        }
        registry.blocks[id] = entry
        if (!registry.blocksByName[fullName]) registry.blocksByName[fullName] = entry
        if (!registry.blocksByName[shortName]) registry.blocksByName[shortName] = entry
        if (Array.isArray(registry.blocksArray)) registry.blocksArray.push(entry)
        addedBlocks++
      }
    }

    return { entities: addedEntities, items: addedItems, blocks: addedBlocks }
  }

  resolveEntityInfo (entity) {
    if (!entity) return null
    const numericType = entity.entityType ?? entity.mobType
    const mapped = numericType !== undefined ? this.entityIdToName.get(Number(numericType)) : null
    const rawName = mapped || entity.name || entity.displayName || 'unknown'
    const fullName = rawName.includes(':') ? rawName : (mapped || rawName)
    const ns = getNamespace(fullName)
    const shortName = stripNamespace(fullName)
    const catalogMeta = COBBLEMON_ENTITY_META_BY_ID.get(fullName) || COBBLEMON_ENTITY_META_BY_ID.get(`cobblemon:${shortName}`)
    return {
      fullName,
      shortName,
      namespace: ns,
      isCobblemon: ns === 'cobblemon' || !!catalogMeta,
      isPokemon: fullName === 'cobblemon:pokemon' || shortName === 'pokemon',
      resolved: !!mapped || (entity.name && entity.name !== 'unknown'),
      meta: catalogMeta || null
    }
  }

  /**
   * Patch a spawned mineflayer Entity in-place if its numeric entityType belongs to a
   * mapped Cobblemon/modded entity (mineflayer snapshots entitiesArray at plugin load time,
   * leaving modded entities as name='unknown', type='other').
   */
  enrichEntityInPlace (entity) {
    if (!entity) return entity
    const info = this.resolveEntityInfo(entity)
    if (!info || !info.resolved) return entity
    if (entity.name === 'unknown' || entity.type === 'other') {
      entity.name = info.fullName
      entity.displayName = info.meta ? info.meta.displayName : info.shortName
      entity.type = info.meta ? info.meta.type : 'mob'
      entity.kind = info.meta ? info.meta.category : 'modded'
      if (info.meta) {
        entity.height = info.meta.height
        entity.width = info.meta.width
      }
    }
    return entity
  }

  resolveItemInfo (item) {
    if (!item) return null
    const mapped = item.type !== undefined ? this.itemIdToName.get(Number(item.type)) : null
    const rawName = (item.name && item.name !== 'unknown') ? item.name : (mapped || 'unknown')
    const fullName = mapped || rawName
    const shortName = stripNamespace(fullName)
    const category = classifyCobblemonItem(fullName)
    return {
      type: item.type,
      fullName,
      shortName,
      namespace: getNamespace(fullName),
      category,
      isCobblemon: category !== null || getNamespace(fullName) === 'cobblemon',
      resolved: fullName !== 'unknown'
    }
  }

  resolveBlockInfo (block) {
    if (!block) return null
    const stateEntry = block.stateId !== undefined ? this.blockStatesById.get(Number(block.stateId)) : null
    const mappedById = block.type !== undefined ? this.blockIdToName.get(Number(block.type)) : null
    const rawName = (block.name && block.name !== 'unknown') ? block.name : (stateEntry ? stateEntry.name : (mappedById || 'unknown'))
    const fullName = stateEntry ? stateEntry.name : (mappedById || rawName)
    const shortName = stripNamespace(fullName)
    let properties = {}
    try {
      if (typeof block.getProperties === 'function') properties = block.getProperties() || {}
    } catch (e) {}
    if (stateEntry && stateEntry.properties) {
      properties = Object.assign({}, stateEntry.properties, properties)
    }
    const kind = classifyCobblemonBlock(fullName)
    return {
      fullName,
      shortName,
      namespace: getNamespace(fullName),
      kind,
      isCobblemon: kind !== null || getNamespace(fullName) === 'cobblemon',
      properties,
      resolved: fullName !== 'unknown'
    }
  }

  resolveBlockIdsByName (queryName) {
    if (!queryName) return []
    const q = String(queryName).toLowerCase()
    const exact = this.blockNameToId.get(q) ?? this.blockNameToId.get(`cobblemon:${stripNamespace(q)}`)
    if (exact !== undefined) return [exact]
    const out = []
    for (const [id, fullName] of this.blockIdToName.entries()) {
      if (fullName.toLowerCase().includes(q) || stripNamespace(fullName).toLowerCase().includes(q)) {
        out.push(id)
      }
    }
    return out
  }

  getSummary () {
    return {
      entitiesMapped: this.entityIdToName.size,
      blocksMapped: this.blockIdToName.size,
      blockStatesMapped: this.blockStatesById.size,
      itemsMapped: this.itemIdToName.size,
      extraChannels: this.extraChannels.length,
      sources: this.sources.slice(-20)
    }
  }
}

module.exports = {
  CobblemonRegistryOverlay
}
