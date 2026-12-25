'use strict'

// Zero-dependency binary codecs matching Minecraft 1.21.1 FriendlyByteBuf & NeoForge 1.21.1 StreamCodec.
// Wire layouts verified directly against neoforged/NeoForge@1.21.1 Java sources:
//   - CommonVersionPayload.java      (c:version)
//   - CommonRegisterPayload.java     (c:register)
//   - ModdedNetworkQueryPayload.java (neoforge:register)
//   - ModdedNetworkQueryComponent.java
//   - FrozenRegistrySyncStartPayload.java (neoforge:frozen_registry_sync_start)
//   - FrozenRegistryPayload.java + RegistrySnapshot.java (neoforge:frozen_registry)
//   - KnownRegistryDataMapsPayload.java + KnownRegistryDataMapsReplyPayload.java
//   - MinecraftRegisterPayload.java (minecraft:register, Dinnerbone null-separated UTF-8)
//   - Cobblemon SendOutPokemonPacket.kt (cobblemon:send_out_pokemon, U_BYTE slot)

const CONNECTION_PROTOCOL = Object.freeze({
  HANDSHAKING: 0,
  PLAY: 1,
  STATUS: 2,
  LOGIN: 3,
  CONFIGURATION: 4
})

const CONNECTION_PROTOCOL_BY_ORDINAL = Object.freeze([
  'HANDSHAKING',
  'PLAY',
  'STATUS',
  'LOGIN',
  'CONFIGURATION'
])

const PACKET_FLOW = Object.freeze({
  SERVERBOUND: 0,
  CLIENTBOUND: 1
})

const PACKET_FLOW_BY_ORDINAL = Object.freeze(['SERVERBOUND', 'CLIENTBOUND'])

class ByteReader {
  constructor (buf) {
    this.buf = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || [])
    this.offset = 0
  }

  remaining () {
    return this.buf.length - this.offset
  }

  readUInt8 () {
    if (this.remaining() < 1) throw new RangeError('Unexpected EOF reading uint8')
    return this.buf[this.offset++]
  }

  readBool () {
    return this.readUInt8() !== 0
  }

  readVarInt () {
    let result = 0
    let shift = 0
    for (let i = 0; i < 5; i++) {
      const b = this.readUInt8()
      result |= (b & 0x7f) << shift
      if ((b & 0x80) === 0) return result | 0
      shift += 7
    }
    throw new RangeError('VarInt exceeds 5 bytes')
  }

  readString (maxBytes = 32767 * 4) {
    const len = this.readVarInt()
    if (len < 0 || len > maxBytes) throw new RangeError(`Invalid string length: ${len}`)
    if (this.remaining() < len) throw new RangeError(`Unexpected EOF reading string of ${len} bytes`)
    const str = this.buf.toString('utf8', this.offset, this.offset + len)
    this.offset += len
    return str
  }

  readResourceLocation () {
    return this.readString(32767)
  }
}

class ByteWriter {
  constructor () {
    this.chunks = []
  }

  writeUInt8 (val) {
    this.chunks.push(Buffer.from([val & 0xff]))
    return this
  }

  writeBool (val) {
    return this.writeUInt8(val ? 1 : 0)
  }

  writeVarInt (val) {
    let v = val >>> 0
    const bytes = []
    do {
      let b = v & 0x7f
      v >>>= 7
      if (v !== 0) b |= 0x80
      bytes.push(b)
    } while (v !== 0)
    this.chunks.push(Buffer.from(bytes))
    return this
  }

  writeString (str) {
    const encoded = Buffer.from(String(str), 'utf8')
    this.writeVarInt(encoded.length)
    this.chunks.push(encoded)
    return this
  }

  writeResourceLocation (id) {
    return this.writeString(id)
  }

  toBuffer () {
    return Buffer.concat(this.chunks)
  }
}

// ---- Dinnerbone minecraft:register / minecraft:unregister ----
function encodeMinecraftRegister (channels) {
  const clean = (channels || []).map(String).filter(Boolean)
  if (!clean.length) return Buffer.alloc(0)
  return Buffer.from(clean.join('\0'), 'utf8')
}

function decodeMinecraftRegister (buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || [])
  if (!b.length) return []
  return b.toString('utf8').split('\0').filter(Boolean)
}

// ---- c:version (CommonVersionPayload) ----
function encodeCommonVersion (versions = [1]) {
  const w = new ByteWriter()
  w.writeVarInt(versions.length)
  for (const v of versions) w.writeVarInt(v)
  return w.toBuffer()
}

function decodeCommonVersion (buf) {
  const r = new ByteReader(buf)
  const count = r.readVarInt()
  const versions = []
  for (let i = 0; i < count; i++) versions.push(r.readVarInt())
  return { versions }
}

// ---- c:register (CommonRegisterPayload) ----
function encodeCommonRegister (version, protocolId, channels) {
  const w = new ByteWriter()
  w.writeVarInt(version)
  w.writeString(protocolId) // "play" or "configuration"
  const list = Array.from(new Set((channels || []).map(String)))
  w.writeVarInt(list.length)
  for (const ch of list) w.writeResourceLocation(ch)
  return w.toBuffer()
}

function decodeCommonRegister (buf) {
  const r = new ByteReader(buf)
  const version = r.readVarInt()
  const protocol = r.readString()
  const count = r.readVarInt()
  const channels = []
  for (let i = 0; i < count; i++) channels.push(r.readResourceLocation())
  return { version, protocol, channels }
}

// ---- neoforge:register (ModdedNetworkQueryPayload) ----
// queriesByProtocol: { CONFIGURATION: [{ id, version, flow, optional }], PLAY: [...] }
function encodeModdedNetworkQuery (queriesByProtocol) {
  const entries = Object.entries(queriesByProtocol || {}).filter(([, list]) => Array.isArray(list))
  const w = new ByteWriter()
  w.writeVarInt(entries.length)
  for (const [protoKey, components] of entries) {
    const ordinal = typeof protoKey === 'number' ? protoKey : CONNECTION_PROTOCOL[String(protoKey).toUpperCase()]
    if (ordinal === undefined) throw new Error(`Unknown ConnectionProtocol: ${protoKey}`)
    w.writeVarInt(ordinal)
    w.writeVarInt(components.length)
    for (const c of components) {
      w.writeResourceLocation(c.id)
      w.writeString(c.version != null ? String(c.version) : '1')
      if (c.flow === null || c.flow === undefined) {
        w.writeBool(false)
      } else {
        const flowOrd = typeof c.flow === 'number' ? c.flow : PACKET_FLOW[String(c.flow).toUpperCase()]
        if (flowOrd === undefined) throw new Error(`Unknown PacketFlow: ${c.flow}`)
        w.writeBool(true)
        w.writeVarInt(flowOrd)
      }
      w.writeBool(Boolean(c.optional))
    }
  }
  return w.toBuffer()
}

function decodeModdedNetworkQuery (buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || [])
  if (!b.length) return { queries: {} }
  const r = new ByteReader(b)
  const protoCount = r.readVarInt()
  const queries = {}
  for (let i = 0; i < protoCount; i++) {
    const ordinal = r.readVarInt()
    const protoName = CONNECTION_PROTOCOL_BY_ORDINAL[ordinal] || String(ordinal)
    const compCount = r.readVarInt()
    const comps = []
    for (let j = 0; j < compCount; j++) {
      const id = r.readResourceLocation()
      const version = r.readString()
      const hasFlow = r.readBool()
      const flow = hasFlow ? (PACKET_FLOW_BY_ORDINAL[r.readVarInt()] || null) : null
      const optional = r.readBool()
      comps.push({ id, version, flow, optional })
    }
    queries[protoName] = comps
  }
  return { queries }
}

// ---- neoforge:frozen_registry_sync_start ----
function decodeFrozenRegistrySyncStart (buf) {
  const r = new ByteReader(buf)
  const count = r.readVarInt()
  const registries = []
  for (let i = 0; i < count; i++) registries.push(r.readResourceLocation())
  return { registries }
}

// ---- neoforge:frozen_registry (FrozenRegistryPayload + RegistrySnapshot) ----
function encodeFrozenRegistryPayload (registryName, idsMap, aliasesMap = new Map()) {
  const w = new ByteWriter()
  w.writeResourceLocation(registryName)
  const ids = idsMap instanceof Map ? Array.from(idsMap.entries()) : Object.entries(idsMap || {})
  w.writeVarInt(ids.length)
  for (const [id, name] of ids) {
    w.writeVarInt(Number(id))
    w.writeResourceLocation(name)
  }
  const aliases = aliasesMap instanceof Map ? Array.from(aliasesMap.entries()) : Object.entries(aliasesMap || {})
  w.writeVarInt(aliases.length)
  for (const [from, to] of aliases) {
    w.writeResourceLocation(from)
    w.writeResourceLocation(to)
  }
  return w.toBuffer()
}

function decodeFrozenRegistryPayload (buf) {
  const r = new ByteReader(buf)
  const registryName = r.readResourceLocation()
  const idsCount = r.readVarInt()
  const ids = new Map()
  for (let i = 0; i < idsCount; i++) {
    const id = r.readVarInt()
    const loc = r.readResourceLocation()
    ids.set(id, loc)
  }
  const aliasesCount = r.remaining() > 0 ? r.readVarInt() : 0
  const aliases = new Map()
  for (let i = 0; i < aliasesCount; i++) {
    const from = r.readResourceLocation()
    const to = r.readResourceLocation()
    aliases.set(from, to)
  }
  return { registryName, ids, aliases }
}

// ---- neoforge:known_registry_data_maps & reply ----
function encodeKnownRegistryDataMaps (dataMapsByRegistry) {
  const entries = Object.entries(dataMapsByRegistry || {})
  const w = new ByteWriter()
  w.writeVarInt(entries.length)
  for (const [regKey, list] of entries) {
    w.writeResourceLocation(regKey)
    w.writeVarInt(list.length)
    for (const item of list) {
      w.writeResourceLocation(item.id)
      w.writeBool(Boolean(item.mandatory))
    }
  }
  return w.toBuffer()
}

function decodeKnownRegistryDataMaps (buf) {
  const r = new ByteReader(buf)
  const regCount = r.readVarInt()
  const dataMaps = {}
  for (let i = 0; i < regCount; i++) {
    const regKey = r.readResourceLocation()
    const count = r.readVarInt()
    const list = []
    for (let j = 0; j < count; j++) {
      const id = r.readResourceLocation()
      const mandatory = r.readBool()
      list.push({ id, mandatory })
    }
    dataMaps[regKey] = list
  }
  return { dataMaps }
}

function encodeKnownRegistryDataMapsReply (dataMapsByRegistry) {
  const entries = Object.entries(dataMapsByRegistry || {})
  const w = new ByteWriter()
  w.writeVarInt(entries.length)
  for (const [regKey, ids] of entries) {
    w.writeResourceLocation(regKey)
    w.writeVarInt(ids.length)
    for (const id of ids) {
      w.writeResourceLocation(typeof id === 'string' ? id : id.id)
    }
  }
  return w.toBuffer()
}

function decodeKnownRegistryDataMapsReply (buf) {
  const r = new ByteReader(buf)
  const regCount = r.readVarInt()
  const dataMaps = {}
  for (let i = 0; i < regCount; i++) {
    const regKey = r.readResourceLocation()
    const count = r.readVarInt()
    const ids = []
    for (let j = 0; j < count; j++) ids.push(r.readResourceLocation())
    dataMaps[regKey] = ids
  }
  return { dataMaps }
}

// ---- neoforge:modded_network_setup_failed (diagnostic best-effort extraction) ----
function decodeSetupFailedDiagnostic (buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || [])
  // ComponentSerialization.CODEC encodes NBT text components; extract readable UTF-8 fragments
  // alongside any leading count + ResourceLocation keys so logs stay actionable even without full NBT decode.
  const asciiRuns = b.toString('utf8').match(/[a-zA-Z0-9_.:/\- ]{4,}/g) || []
  return {
    byteLength: b.length,
    fragments: asciiRuns.slice(0, 20)
  }
}

// ---- Cobblemon C2S minimal verified codecs ----
// SendOutPokemonPacket.kt: buffer.writeSizedInt(IntSize.U_BYTE, slot)
function encodeSendOutPokemon (slot) {
  const n = Number(slot)
  if (!Number.isInteger(n) || n < 0 || n > 5) {
    throw new RangeError('Cobblemon party slot must be an integer 0..5')
  }
  return Buffer.from([n & 0xff])
}

module.exports = {
  CONNECTION_PROTOCOL,
  CONNECTION_PROTOCOL_BY_ORDINAL,
  PACKET_FLOW,
  PACKET_FLOW_BY_ORDINAL,
  ByteReader,
  ByteWriter,
  encodeMinecraftRegister,
  decodeMinecraftRegister,
  encodeCommonVersion,
  decodeCommonVersion,
  encodeCommonRegister,
  decodeCommonRegister,
  encodeModdedNetworkQuery,
  decodeModdedNetworkQuery,
  decodeFrozenRegistrySyncStart,
  encodeFrozenRegistryPayload,
  decodeFrozenRegistryPayload,
  encodeKnownRegistryDataMaps,
  decodeKnownRegistryDataMaps,
  encodeKnownRegistryDataMapsReply,
  decodeKnownRegistryDataMapsReply,
  decodeSetupFailedDiagnostic,
  encodeSendOutPokemon
}
