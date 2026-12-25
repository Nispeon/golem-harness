'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const EventEmitter = require('node:events')
const express = require('express')
const { Vec3 } = require('vec3')

const { createCobblemonRuntime } = require('../lib/cobblemon')

async function withServer (app, fn) {
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const { port } = server.address()
  const getJson = async (urlPath) => {
    const res = await fetch(`http://127.0.0.1:${port}${urlPath}`)
    return res.json()
  }
  try {
    await fn(getJson)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
}

test('vanilla mode (COBBLEMON_ENABLED unset/false) remains completely inert and backwards compatible', async () => {
  const runtime = createCobblemonRuntime({ env: {}, logger: { log () {} } })
  assert.equal(runtime.config.enabled, false)
  assert.equal(runtime.config.modLoader, 'vanilla')
  assert.equal(runtime.config.mcVersion, '1.21.8')
  assert.equal(runtime.config.auth, 'offline')

  const mockClient = new EventEmitter()
  const mockBot = new EventEmitter()
  mockBot._client = mockClient
  runtime.attachClient(mockBot)
  assert.equal(runtime.handshake, null)
  assert.equal(mockClient.listenerCount('custom_payload'), 0)

  const sceneAdd = runtime.buildSceneAddendum({ bot: mockBot })
  assert.equal(sceneAdd.line, '')
  assert.equal(sceneAdd.data, null)

  const app = express()
  runtime.registerRoutes({
    app,
    ok: (res, d) => res.json({ ok: true, ...d }),
    err: (res, e) => res.json({ ok: false, error: e.message }),
    bot: mockBot,
    isReady: () => true,
    perceptionDeps: {},
    goals: {}
  })

  await withServer(app, async (getJson) => {
    const st = await getJson('/cobblemon/status')
    assert.equal(st.ok, true)
    assert.equal(st.enabled, false)

    const pok = await getJson('/cobblemon/pokemon')
    assert.equal(pok.ok, false)
    assert.equal(pok.code, 'COBBLEMON_DISABLED')

    const thr = await getJson('/cobblemon/throw_ball')
    assert.equal(thr.ok, false)
    assert.equal(thr.code, 'COBBLEMON_DISABLED')
  })
})

test('Cobblemon HTTP verbs enforce fairness, throw Pokéballs, interact with stations, and guard C2S packets', async () => {
  const runtime = createCobblemonRuntime({
    env: { COBBLEMON_ENABLED: 'true', MOD_LOADER: 'neoforge', MC_VERSION: '1.21.1' },
    logger: { log () {} }
  })
  assert.equal(runtime.config.enabled, true)
  assert.equal(runtime.config.mcVersion, '1.21.1')

  // Register test Cobblemon IDs in overlay
  runtime.registryOverlay.registerEntity(155, 'cobblemon:pokemon')
  runtime.registryOverlay.registerItem(1500, 'cobblemon:poke_ball')
  runtime.registryOverlay.registerItem(1501, 'cobblemon:master_ball')
  runtime.registryOverlay.registerBlock(1200, 'cobblemon:healing_machine')
  runtime.registryOverlay.registerBlock(1201, 'cobblemon:red_apricorn')
  runtime.registryOverlay.registerBlock(1202, 'cobblemon:pc')

  const actionsLog = []
  const sentPackets = []
  const mockClient = new EventEmitter()
  mockClient.state = 'configuration'
  mockClient.write = (name, packet) => sentPackets.push({ name, packet })

  const botEntity = { id: 1, position: new Vec3(0, 64, 0) }
  const wildEevee = {
    id: 20, entityType: 155, name: 'unknown', type: 'other', position: new Vec3(7, 64, 0), height: 0.8,
    cobblemon: { species: 'cobblemon:eevee', level: 9, ownership: 'wild' }
  }
  const ownedPikachu = {
    id: 21, entityType: 155, name: 'unknown', type: 'other', position: new Vec3(4, 64, 0), height: 0.8,
    cobblemon: { species: 'cobblemon:pikachu', level: 15, ownership: 'owned' }
  }
  const hiddenZubat = {
    id: 22, entityType: 155, name: 'unknown', type: 'other', position: new Vec3(-5, 64, 0), height: 0.8,
    cobblemon: { species: 'cobblemon:zubat', level: 6, ownership: 'wild' }
  }

  let invItems = [
    { type: 1500, name: 'unknown', count: 4, slot: 36 },
    { type: 1501, name: 'unknown', count: 1, slot: 37 }
  ]

  const blocksMap = new Map([
    ['2,64,0', { type: 1200, name: 'cobblemon:healing_machine', position: new Vec3(2, 64, 0), getProperties: () => ({ charge: 6 }) }],
    ['3,65,0', { type: 1201, name: 'cobblemon:red_apricorn', position: new Vec3(3, 65, 0), getProperties: () => ({ age: 1 }) }], // unripe
    ['4,65,0', { type: 1201, name: 'cobblemon:red_apricorn', position: new Vec3(4, 65, 0), getProperties: () => ({ age: 3 }) }], // ripe
    ['-3,64,0', { type: 1202, name: 'cobblemon:pc', position: new Vec3(-3, 64, 0), getProperties: () => ({ on: true }) }] // behind wall
  ])

  const mockBot = new EventEmitter()
  mockBot._client = mockClient
  mockBot.entity = botEntity
  mockBot.entities = { 1: botEntity, 20: wildEevee, 21: ownedPikachu, 22: hiddenZubat }
  mockBot.inventory = { items: () => invItems }
  mockBot.blockAt = (p) => blocksMap.get(`${p.x},${p.y},${p.z}`) || { type: 0, name: 'air', getProperties: () => ({}) }
  mockBot.findBlocks = () => [new Vec3(2, 64, 0), new Vec3(3, 65, 0), new Vec3(4, 65, 0), new Vec3(-3, 64, 0)]
  mockBot.equip = async (item, dest) => { actionsLog.push({ op: 'equip', type: item.type, dest }) }
  mockBot.lookAt = async (pt) => { actionsLog.push({ op: 'lookAt', x: pt.x, y: pt.y, z: pt.z }) }
  mockBot.waitForTicks = async () => {}
  mockBot.activateItem = () => {
    actionsLog.push({ op: 'activateItem' })
    invItems[0].count = Math.max(0, invItems[0].count - 1)
  }
  mockBot.deactivateItem = () => {}
  mockBot.activateBlock = async (blk) => { actionsLog.push({ op: 'activateBlock', name: blk.name }) }
  mockBot.pathfinder = { goto: async () => { actionsLog.push({ op: 'goto' }) } }

  runtime.attachClient(mockBot)
  mockBot.emit('entitySpawn', wildEevee)
  assert.equal(wildEevee.name, 'cobblemon:pokemon')

  const app = express()
  runtime.registerRoutes({
    app,
    ok: (res, d) => res.json({ ok: true, ...d }),
    err: (res, e) => res.json({ ok: false, error: e.message }),
    bot: mockBot,
    isReady: () => true,
    perceptionDeps: {
      entityPerceptible: (en) => en.position.x >= 0,
      losClear: (_from, to) => to.x >= 0,
      canSeeBlock: (p) => p.x >= 0,
      isExposed: () => true,
      touchesFill: () => true
    },
    goals: { GoalNear: class GoalNear { constructor (x, y, z, r) { Object.assign(this, { x, y, z, r }) } } }
  })

  await withServer(app, async (getJson) => {
    // 1) /cobblemon/pokemon hides behind-wall zubat
    const pok = await getJson('/cobblemon/pokemon')
    assert.equal(pok.ok, true)
    assert.equal(pok.count, 2)
    assert.ok(!pok.pokemon.some(p => p.species === 'zubat'))

    // 2) /cobblemon/throw_ball refuses behind-wall zubat
    const wallThrow = await getJson('/cobblemon/throw_ball?species=zubat')
    assert.equal(wallThrow.ok, false)
    assert.match(wallThrow.error, /clear line of sight/i)

    // 3) /cobblemon/throw_ball refuses owned pikachu
    const ownedThrow = await getJson('/cobblemon/throw_ball?species=pikachu')
    assert.equal(ownedThrow.ok, false)
    assert.match(ownedThrow.error, /owned/i)

    // 4) /cobblemon/throw_ball throws poke_ball at visible wild eevee
    const goodThrow = await getJson('/cobblemon/throw_ball?species=eevee')
    assert.equal(goodThrow.ok, true)
    assert.equal(goodThrow.threw, 'poke_ball')
    assert.equal(goodThrow.target.species, 'eevee')
    assert.ok(actionsLog.some(a => a.op === 'equip' && a.type === 1500))
    assert.ok(actionsLog.some(a => a.op === 'activateItem'))

    // 5) Auto-pick refuses wasting Master Ball when only Master Ball remains
    invItems = [{ type: 1501, name: 'unknown', count: 1, slot: 37 }]
    const masterGuard = await getJson('/cobblemon/throw_ball?species=eevee')
    assert.equal(masterGuard.ok, false)
    assert.match(masterGuard.error, /no usable/i)

    // 6) /cobblemon/interact activates visible healing_machine
    const heal = await getJson('/cobblemon/interact?kind=healing_machine')
    assert.equal(heal.ok, true)
    assert.equal(heal.kind, 'healing_machine')
    assert.ok(actionsLog.some(a => a.op === 'activateBlock' && a.name === 'cobblemon:healing_machine'))

    // 7) /cobblemon/interact refuses unripe apricorn by exact coords unless force=1
    const unripe = await getJson('/cobblemon/interact?x=3&y=65&z=0')
    assert.equal(unripe.ok, false)
    assert.match(unripe.error, /not ripe/i)

    // 8) /cobblemon/interact prefers ripe apricorn automatically when searching by kind=apricorn
    const ripe = await getJson('/cobblemon/interact?kind=apricorn')
    assert.equal(ripe.ok, true)
    assert.deepEqual(ripe.at, { x: 4, y: 65, z: 0 })

    // 9) /cobblemon/interact refuses PC sealed behind wall
    const hiddenPc = await getJson('/cobblemon/interact?x=-3&y=64&z=0')
    assert.equal(hiddenPc.ok, false)
    assert.match(hiddenPc.error, /line of sight/i)

    // 10) /cobblemon/send_out refuses cleanly before NeoForge channel negotiation
    const preSend = await getJson('/cobblemon/send_out?slot=0')
    assert.equal(preSend.ok, false)
    assert.equal(preSend.code, 'CHANNEL_NOT_NEGOTIATED')

    // Complete NeoForge channel negotiation -> /cobblemon/send_out now sends 1-byte C2S packet
    mockClient.emit('custom_payload', { channel: 'neoforge:register', data: Buffer.alloc(0) })
    mockClient.emit('custom_payload', { channel: 'neoforge:network', data: Buffer.from([0]) })
    const postSend = await getJson('/cobblemon/send_out?slot=1')
    assert.equal(postSend.ok, true)
    assert.equal(postSend.slot, 1)
    assert.equal(sentPackets.at(-1).packet.channel, 'cobblemon:send_out_pokemon')
    assert.deepEqual(Array.from(sentPackets.at(-1).packet.data), [1])

    // 11) /cobblemon/action returns honest UNWIRED_COBBLEMON_PACKET for battle_move / select_starter
    const battleAct = await getJson('/cobblemon/action?type=battle_move')
    assert.equal(battleAct.ok, false)
    assert.equal(battleAct.code, 'UNWIRED_COBBLEMON_PACKET')
    assert.equal(battleAct.requiredChannel, 'cobblemon:battle_select_actions')

    // 12) buildSceneAddendum uses internal registryOverlay cleanly when called from /scene
    const addendum = runtime.buildSceneAddendum({
      bot: mockBot,
      entityPerceptible: (en) => en.position.x >= 0,
      losClear: (_from, to) => to.x >= 0,
      canSeeBlock: (p) => p.x >= 0,
      isExposed: () => true,
      touchesFill: () => true
    })
    assert.match(addendum.line, /Cobblemon: 2 pokemon visible/)
    assert.equal(addendum.data.pokemon.length, 2)
  })
})
