'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const { CobblemonRegistryOverlay } = require('../lib/cobblemon/registry')
const { classifyCobblemonItem, classifyCobblemonBlock } = require('../lib/cobblemon/catalog')

test('catalog accurately classifies Cobblemon items and blocks without misclassifying vanilla items', () => {
  assert.equal(classifyCobblemonItem('cobblemon:poke_ball'), 'pokeballs')
  assert.equal(classifyCobblemonItem('ultra_ball'), 'pokeballs')
  assert.equal(classifyCobblemonItem('cobblemon:ancient_gigaton_ball'), 'pokeballs')
  assert.equal(classifyCobblemonItem('cobblemon:hyper_potion'), 'healing')
  assert.equal(classifyCobblemonItem('cobblemon:red_apricorn'), 'apricorns')
  assert.equal(classifyCobblemonItem('cobblemon:fire_stone'), 'evolution')
  assert.equal(classifyCobblemonItem('cobblemon:oran_berry'), 'berries')
  assert.equal(classifyCobblemonItem('cobblemon:rare_candy'), 'candies')
  assert.equal(classifyCobblemonItem('minecraft:diamond_sword'), null)
  assert.equal(classifyCobblemonItem('stone'), null)

  assert.equal(classifyCobblemonBlock('cobblemon:healing_machine'), 'healing_machine')
  assert.equal(classifyCobblemonBlock('cobblemon:pc'), 'pc')
  assert.equal(classifyCobblemonBlock('cobblemon:pasture'), 'pasture')
  assert.equal(classifyCobblemonBlock('cobblemon:red_apricorn'), 'apricorn')
  assert.equal(classifyCobblemonBlock('cobblemon:fire_stone_ore'), 'evolution_ore')
  assert.equal(classifyCobblemonBlock('minecraft:stone'), null)
})

test('registry overlay loads JSON file, injects into mineflayer registry safely, and rescues unknown entities', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-reg-'))
  const regFile = path.join(tmpDir, 'registry.json')
  fs.writeFileSync(regFile, JSON.stringify({
    entities: { '155': 'cobblemon:pokemon', '156': 'cobblemon:empty_pokeball' },
    blocks: { '1200': 'cobblemon:healing_machine', '1201': 'cobblemon:red_apricorn' },
    blockStates: {
      '27501': { name: 'cobblemon:red_apricorn', properties: { age: 3 }, boundingBox: 'empty', transparent: true },
      '27502': { name: 'cobblemon:healing_machine', properties: { charge: 6 } }
    },
    items: { '1500': 'cobblemon:poke_ball', '1501': 'cobblemon:super_potion' },
    channels: ['cobblemon:extra_channel']
  }))

  try {
    const overlay = new CobblemonRegistryOverlay()
    const stats = overlay.loadFromFile(regFile)
    assert.deepEqual(stats, { entities: 2, blocks: 2, blockStates: 2, items: 2, channels: 1 })

    // Mock mineflayer registry with existing vanilla IDs (must never be overwritten)
    const mockReg = {
      entities: { 1: { id: 1, name: 'cow', displayName: 'Cow', type: 'animal' } },
      entitiesByName: { cow: { id: 1, name: 'cow' } },
      entitiesArray: [{ id: 1, name: 'cow' }],
      items: { 1: { id: 1, name: 'stone', displayName: 'Stone' } },
      itemsByName: { stone: { id: 1, name: 'stone' } },
      itemsArray: [{ id: 1, name: 'stone' }],
      blocks: { 1: { id: 1, name: 'stone', displayName: 'Stone' } },
      blocksByName: { stone: { id: 1, name: 'stone' } },
      blocksArray: [{ id: 1, name: 'stone' }]
    }

    const applied = overlay.applyToMineflayerRegistry(mockReg)
    assert.deepEqual(applied, { entities: 2, items: 2, blocks: 2 })
    assert.equal(mockReg.entities[1].name, 'cow')
    assert.equal(mockReg.entities[155].name, 'cobblemon:pokemon')
    assert.equal(mockReg.items[1500].name, 'cobblemon:poke_ball')
    assert.equal(mockReg.blocks[1200].name, 'cobblemon:healing_machine')

    // Mineflayer creates unknown modded entities as name='unknown', type='other'
    const rawEntity = { id: 99, entityType: 155, name: 'unknown', displayName: 'unknown', type: 'other', kind: 'unknown' }
    overlay.enrichEntityInPlace(rawEntity)
    assert.equal(rawEntity.name, 'cobblemon:pokemon')
    assert.equal(rawEntity.type, 'mob')
    assert.equal(rawEntity.kind, 'pokemon')

    // Unknown item resolution via numeric item.type
    const itemInfo = overlay.resolveItemInfo({ type: 1500, name: 'unknown', count: 5 })
    assert.equal(itemInfo.fullName, 'cobblemon:poke_ball')
    assert.equal(itemInfo.category, 'pokeballs')

    // Block resolution via blockStateId
    const blkInfo = overlay.resolveBlockInfo({ type: 9999, stateId: 27501, name: 'unknown' })
    assert.equal(blkInfo.fullName, 'cobblemon:red_apricorn')
    assert.equal(blkInfo.kind, 'apricorn')
    assert.equal(blkInfo.properties.age, 3)

    // Fuzzy block name lookup
    assert.deepEqual(overlay.resolveBlockIdsByName('healing_machine'), [1200])
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
