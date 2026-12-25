'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { Vec3 } = require('vec3')

const { CobblemonRegistryOverlay } = require('../lib/cobblemon/registry')
const {
  extractVisiblePokemonCues,
  scanVisiblePokemon,
  scanVisibleStations,
  summarizeCobblemonInventory,
  CobblemonEventTracker,
  buildCobblemonSceneLine
} = require('../lib/cobblemon/perception')

test('extractVisiblePokemonCues reports only player-visible cues and NEVER exposes hidden server stats (IVs/EVs/nature/moves)', () => {
  const overlay = new CobblemonRegistryOverlay()
  overlay.registerEntity(155, 'cobblemon:pokemon')

  const entity = {
    id: 42,
    entityType: 155,
    name: 'unknown',
    type: 'other',
    customName: JSON.stringify({ text: '★ Lv.12 Pikachu' }),
    cobblemon: {
      species: 'cobblemon:pikachu',
      level: 12,
      aspects: ['shiny', 'male'],
      ownership: 'wild',
      // Deliberately inject sensitive/hidden fields that MUST NOT leak to perception!
      ivs: { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 },
      evs: { spe: 252 },
      nature: 'timid',
      ability: 'lightning_rod',
      moves: ['thunderbolt', 'quick_attack']
    }
  }

  const cues = extractVisiblePokemonCues(entity, overlay)
  assert.equal(cues.species, 'pikachu')
  assert.equal(cues.level, 12)
  assert.equal(cues.shiny, true)
  assert.equal(cues.ownership, 'wild')
  assert.equal('ivs' in cues, false)
  assert.equal('evs' in cues, false)
  assert.equal('nature' in cues, false)
  assert.equal('ability' in cues, false)
  assert.equal('moves' in cues, false)
})

test('scanVisiblePokemon enforces range and LOS/fairness gates (no x-ray behind walls)', () => {
  const overlay = new CobblemonRegistryOverlay()
  overlay.registerEntity(155, 'cobblemon:pokemon')

  const botEntity = { id: 1, position: new Vec3(0, 64, 0) }
  const visibleWild = {
    id: 10,
    entityType: 155,
    position: new Vec3(8, 64, 0),
    height: 0.9,
    cobblemon: { species: 'cobblemon:wooloo', level: 5, ownership: 'wild' }
  }
  const behindWall = {
    id: 11,
    entityType: 155,
    position: new Vec3(-6, 64, 0),
    height: 1.0,
    cobblemon: { species: 'cobblemon:gastly', level: 14, ownership: 'wild' }
  }
  const tooFar = {
    id: 12,
    entityType: 155,
    position: new Vec3(50, 64, 0),
    height: 1.0,
    cobblemon: { species: 'cobblemon:pidgey', level: 8, ownership: 'wild' }
  }

  const bot = {
    entity: botEntity,
    entities: { 1: botEntity, 10: visibleWild, 11: behindWall, 12: tooFar }
  }

  // Wall blocks negative X
  const losClear = (from, to) => to.x >= 0
  const entityPerceptible = (en) => en.position.x >= 0

  const list = scanVisiblePokemon({ bot, registryOverlay: overlay, entityPerceptible, losClear }, { radius: 32 })
  assert.equal(list.length, 1)
  assert.equal(list[0].species, 'wooloo')
  assert.equal(list[0].bearing, 'E')
  assert.equal(list[0].dist, 8)
  assert.equal(list[0].inDirectSight, true)
})

test('scanVisibleStations enforces LOS gate and detects healing machines, PCs, and apricorn ripeness', () => {
  const overlay = new CobblemonRegistryOverlay()
  overlay.registerBlock(1200, 'cobblemon:healing_machine')
  overlay.registerBlock(1201, 'cobblemon:red_apricorn')
  overlay.registerBlock(1202, 'cobblemon:pc')

  const world = new Map([
    ['4,64,0', { type: 1200, name: 'cobblemon:healing_machine', getProperties: () => ({ charge: 6 }) }],
    ['6,65,0', { type: 1201, name: 'cobblemon:red_apricorn', getProperties: () => ({ age: 3 }) }],
    ['-5,64,0', { type: 1202, name: 'cobblemon:pc', getProperties: () => ({ on: true, part: 'bottom' }) }] // sealed behind wall!
  ])

  const bot = {
    entity: { position: new Vec3(0, 64, 0) },
    blockAt: (p) => world.get(`${p.x},${p.y},${p.z}`) || { type: 0, name: 'air', getProperties: () => ({}) },
    findBlocks: () => [new Vec3(4, 64, 0), new Vec3(6, 65, 0), new Vec3(-5, 64, 0)]
  }

  const canSeeBlock = (p) => p.x >= 0 // negative X sealed behind wall
  const stations = scanVisibleStations({ bot, registryOverlay: overlay, canSeeBlock }, { radius: 24 })

  assert.equal(stations.length, 2)
  assert.equal(stations[0].kind, 'healing_machine')
  assert.equal(stations[0].details.charge, 6)
  assert.equal(stations[1].kind, 'apricorn')
  assert.equal(stations[1].details.ripe, true)
})

test('summarizeCobblemonInventory, CobblemonEventTracker, and buildCobblemonSceneLine work together cleanly', () => {
  const overlay = new CobblemonRegistryOverlay()
  overlay.registerItem(1500, 'cobblemon:poke_ball')
  overlay.registerItem(1501, 'cobblemon:super_potion')
  overlay.registerItem(1502, 'cobblemon:red_apricorn')

  const bot = {
    inventory: {
      items: () => [
        { type: 1500, name: 'unknown', count: 12, slot: 36 },
        { type: 1501, name: 'unknown', count: 3, slot: 37 },
        { type: 1502, name: 'unknown', count: 5, slot: 38 },
        { type: 1, name: 'cobblestone', count: 64, slot: 39 }
      ]
    }
  }

  const gear = summarizeCobblemonInventory(bot, overlay)
  assert.equal(gear.totals.pokeballs, 12)
  assert.equal(gear.totals.healing, 3)
  assert.equal(gear.totals.apricorns, 5)

  const tracker = new CobblemonEventTracker()
  const e1 = tracker.observeMessage('A wild Pikachu appeared!', 'system')
  assert.equal(e1.kind, 'battle_start')
  assert.equal(tracker.getSnapshot().battle.active, true)
  assert.equal(tracker.getSnapshot().battle.opponent, 'Pikachu')

  const line = buildCobblemonSceneLine({
    pokemon: [{ displayLabel: 'pikachu Lv.7 (wild)', bearing: 'NE', dist: 9.2 }],
    stations: [{ shortName: 'healing_machine', bearing: 'N', dist: 5.1 }],
    gear,
    battle: tracker.getSnapshot().battle
  })
  assert.match(line, /IN BATTLE vs Pikachu/)
  assert.match(line, /1 pokemon visible/)
  assert.match(line, /healing_machine/)
  assert.match(line, /pokeballs: 12/)

  const e2 = tracker.observeMessage('You caught Pikachu!', 'system')
  assert.equal(e2.kind, 'capture_success')
  assert.equal(tracker.getSnapshot().battle.active, false)
})
