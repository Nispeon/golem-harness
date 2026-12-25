'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const EventEmitter = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const codec = require('../lib/cobblemon/codec')
const { CobblemonRegistryOverlay } = require('../lib/cobblemon/registry')
const { createNeoForgeHandshake } = require('../lib/cobblemon/handshake')
const { loadCobblemonConfig } = require('../lib/cobblemon/config')

test('codec round-trips c:version, c:register, neoforge:register, frozen_registry, data_maps, and minecraft:register', () => {
  const cv = codec.decodeCommonVersion(codec.encodeCommonVersion([1, 2]))
  assert.deepEqual(cv.versions, [1, 2])

  const cr = codec.decodeCommonRegister(codec.encodeCommonRegister(1, 'play', ['cobblemon:send_out_pokemon', 'cobblemon:spawn_pokemon']))
  assert.equal(cr.version, 1)
  assert.equal(cr.protocol, 'play')
  assert.deepEqual(cr.channels.sort(), ['cobblemon:send_out_pokemon', 'cobblemon:spawn_pokemon'])

  const qBuf = codec.encodeModdedNetworkQuery({
    CONFIGURATION: [{ id: 'neoforge:frozen_registry', version: '1', flow: 'CLIENTBOUND', optional: false }],
    PLAY: [{ id: 'cobblemon:send_out_pokemon', version: '1.0.0', flow: 'SERVERBOUND', optional: false }]
  })
  const decodedQ = codec.decodeModdedNetworkQuery(qBuf)
  assert.equal(decodedQ.queries.CONFIGURATION.length, 1)
  assert.equal(decodedQ.queries.CONFIGURATION[0].id, 'neoforge:frozen_registry')
  assert.equal(decodedQ.queries.CONFIGURATION[0].flow, 'CLIENTBOUND')
  assert.equal(decodedQ.queries.PLAY[0].id, 'cobblemon:send_out_pokemon')
  assert.equal(decodedQ.queries.PLAY[0].version, '1.0.0')
  assert.equal(decodedQ.queries.PLAY[0].flow, 'SERVERBOUND')

  const frBuf = codec.encodeFrozenRegistryPayload(
    'minecraft:entity_type',
    new Map([[1, 'minecraft:pig'], [142, 'cobblemon:pokemon'], [143, 'cobblemon:empty_pokeball']]),
    new Map([['cobblemon:old_pokemon', 'cobblemon:pokemon']])
  )
  const fr = codec.decodeFrozenRegistryPayload(frBuf)
  assert.equal(fr.registryName, 'minecraft:entity_type')
  assert.equal(fr.ids.get(142), 'cobblemon:pokemon')
  assert.equal(fr.aliases.get('cobblemon:old_pokemon'), 'cobblemon:pokemon')

  const dmBuf = codec.encodeKnownRegistryDataMaps({
    'minecraft:item': [{ id: 'neoforge:furnace_fuels', mandatory: false }]
  })
  const dm = codec.decodeKnownRegistryDataMaps(dmBuf)
  assert.equal(dm.dataMaps['minecraft:item'][0].id, 'neoforge:furnace_fuels')

  const dmReply = codec.decodeKnownRegistryDataMapsReply(
    codec.encodeKnownRegistryDataMapsReply({ 'minecraft:item': ['neoforge:furnace_fuels'] })
  )
  assert.deepEqual(dmReply.dataMaps['minecraft:item'], ['neoforge:furnace_fuels'])

  const mcReg = codec.decodeMinecraftRegister(codec.encodeMinecraftRegister(['minecraft:brand', 'cobblemon:spawn_pokemon']))
  assert.deepEqual(mcReg, ['minecraft:brand', 'cobblemon:spawn_pokemon'])

  const sendOut = codec.encodeSendOutPokemon(3)
  assert.deepEqual(Array.from(sendOut), [3])
  assert.throws(() => codec.encodeSendOutPokemon(6), RangeError)
  assert.throws(() => codec.encodeSendOutPokemon(-1), RangeError)
})

test('NeoForge 1.21.1 configuration handshake negotiates channels, syncs frozen registries, and ACKs config tasks', () => {
  const client = new EventEmitter()
  client.state = 'configuration'
  const sent = []
  client.write = (name, packet) => sent.push({ name, packet })

  const overlay = new CobblemonRegistryOverlay()
  const config = loadCobblemonConfig({ COBBLEMON_ENABLED: 'true', MOD_LOADER: 'neoforge', MC_VERSION: '1.21.1' })
  const handshake = createNeoForgeHandshake({ client, config, registryOverlay: overlay, logger: { log () {} } })
  assert.equal(handshake.install(), true)

  // Before negotiation, sending a Cobblemon C2S packet must be refused honestly
  const blocked = handshake.sendCobblemonPacket('cobblemon:send_out_pokemon', codec.encodeSendOutPokemon(0))
  assert.equal(blocked.ok, false)
  assert.equal(blocked.code, 'CHANNEL_NOT_NEGOTIATED')

  // 1) Server sends c:version [1]
  client.emit('custom_payload', { channel: 'c:version', data: codec.encodeCommonVersion([1]) })
  assert.equal(sent.at(-1).packet.channel, 'c:version')
  assert.deepEqual(codec.decodeCommonVersion(sent.at(-1).packet.data).versions, [1])

  // 2) Server sends neoforge:register query (empty)
  client.emit('custom_payload', { channel: 'neoforge:register', data: Buffer.alloc(0) })
  const regReply = sent.at(-1).packet
  assert.equal(regReply.channel, 'neoforge:register')
  const decodedReply = codec.decodeModdedNetworkQuery(regReply.data)
  assert.ok(decodedReply.queries.CONFIGURATION.some(c => c.id === 'neoforge:frozen_registry'))
  assert.ok(decodedReply.queries.PLAY.some(c => c.id === 'cobblemon:send_out_pokemon' && c.version === '1.0.0'))

  // 3) Server confirms neoforge:network
  client.emit('custom_payload', { channel: 'neoforge:network', data: Buffer.from([0]) })
  assert.equal(handshake.getStatus().negotiated, true)

  // 4) Server sends frozen registries (entity_type, block, item) + sync_completed
  client.emit('custom_payload', {
    channel: 'neoforge:frozen_registry',
    data: codec.encodeFrozenRegistryPayload('minecraft:entity_type', new Map([
      [1, 'minecraft:cow'],
      [150, 'cobblemon:pokemon'],
      [151, 'cobblemon:empty_pokeball']
    ]))
  })
  client.emit('custom_payload', {
    channel: 'neoforge:frozen_registry',
    data: codec.encodeFrozenRegistryPayload('minecraft:item', new Map([
      [1400, 'cobblemon:poke_ball'],
      [1401, 'cobblemon:great_ball']
    ]))
  })
  client.emit('custom_payload', { channel: 'neoforge:frozen_registry_sync_completed', data: Buffer.alloc(0) })
  assert.equal(sent.at(-1).packet.channel, 'neoforge:frozen_registry_sync_completed')

  // 5) Server sends extensible enum + feature flags + known data maps
  client.emit('custom_payload', { channel: 'neoforge:extensible_enum_data', data: Buffer.from([0]) })
  assert.equal(sent.at(-1).packet.channel, 'neoforge:extensible_enum_ack')

  client.emit('custom_payload', { channel: 'neoforge:feature_flags', data: Buffer.from([0]) })
  assert.equal(sent.at(-1).packet.channel, 'neoforge:feature_flags_ack')

  client.emit('custom_payload', {
    channel: 'neoforge:known_registry_data_maps',
    data: codec.encodeKnownRegistryDataMaps({ 'minecraft:item': [{ id: 'neoforge:compostables', mandatory: true }] })
  })
  assert.equal(sent.at(-1).packet.channel, 'neoforge:known_registry_data_maps_reply')
  const mapReply = codec.decodeKnownRegistryDataMapsReply(sent.at(-1).packet.data)
  assert.deepEqual(mapReply.dataMaps['minecraft:item'], ['neoforge:compostables'])

  // 6) Configuration finishes -> play phase
  client.state = 'play'
  client.emit('finish_configuration', {})
  assert.equal(handshake.getStatus().phase, 'play')

  // Registry overlay must now know live numeric IDs from frozen sync (ignoring vanilla cow)
  assert.equal(overlay.entityIdToName.get(150), 'cobblemon:pokemon')
  assert.equal(overlay.entityIdToName.get(1), undefined)
  assert.equal(overlay.itemIdToName.get(1400), 'cobblemon:poke_ball')

  // Play-phase Cobblemon S2C payloads are safely counted without crashing
  client.emit('custom_payload', { channel: 'cobblemon:spawn_pokemon', data: Buffer.from([1, 2, 3]) })
  assert.equal(handshake.getStatus().cobblemonPayloadsSeen['cobblemon:spawn_pokemon'], 1)

  // Negotiated C2S packet now succeeds
  const okSend = handshake.sendCobblemonPacket('cobblemon:send_out_pokemon', codec.encodeSendOutPokemon(2))
  assert.equal(okSend.ok, true)
  assert.equal(sent.at(-1).packet.channel, 'cobblemon:send_out_pokemon')
  assert.deepEqual(Array.from(sent.at(-1).packet.data), [2])
})

test('NeoForge handshake records setup failure diagnostics and loads extra channels from COBBLEMON_CHANNELS_PATH', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'golem-cobblemon-'))
  const chFile = path.join(tmpDir, 'channels.json')
  fs.writeFileSync(chFile, JSON.stringify({
    channels: [{ id: 'cobblemon:custom_addon_sync', version: '1.0.0', flow: 'CLIENTBOUND' }]
  }))

  try {
    const client = new EventEmitter()
    const sent = []
    client.write = (name, packet) => sent.push({ name, packet })

    const config = loadCobblemonConfig({
      COBBLEMON_ENABLED: 'true',
      MOD_LOADER: 'neoforge',
      COBBLEMON_CHANNELS_PATH: chFile
    })
    const handshake = createNeoForgeHandshake({ client, config, registryOverlay: new CobblemonRegistryOverlay(), logger: { log () {} } })
    handshake.install()

    client.emit('custom_payload', { channel: 'neoforge:register', data: Buffer.alloc(0) })
    const decoded = codec.decodeModdedNetworkQuery(sent.at(-1).packet.data)
    assert.ok(decoded.queries.PLAY.some(c => c.id === 'cobblemon:custom_addon_sync'))

    client.emit('custom_payload', {
      channel: 'neoforge:modded_network_setup_failed',
      data: Buffer.from('cobblemon:missing_channel version mismatch 1.0.0', 'utf8')
    })
    const st = handshake.getStatus()
    assert.equal(st.negotiated, false)
    assert.equal(st.setupFailures.length, 1)
    assert.ok(st.setupFailures[0].fragments.some(f => f.includes('cobblemon:missing_channel')))
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
})
