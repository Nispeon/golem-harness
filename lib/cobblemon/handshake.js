'use strict'

const fs = require('fs')
const {
  NEOFORGE_CONFIG_CHANNELS,
  COBBLEMON_CORE_PLAY_CHANNELS
} = require('./catalog')
const {
  encodeCommonVersion,
  decodeCommonVersion,
  encodeCommonRegister,
  decodeCommonRegister,
  encodeModdedNetworkQuery,
  decodeFrozenRegistrySyncStart,
  decodeFrozenRegistryPayload,
  decodeKnownRegistryDataMaps,
  encodeKnownRegistryDataMapsReply,
  decodeSetupFailedDiagnostic
} = require('./codec')

/**
 * Installs a NeoForge 1.21.1 configuration-phase & play-phase custom_payload adapter
 * onto a `minecraft-protocol` client (`bot._client`).
 *
 * Strictly inert unless `config.modLoader === 'neoforge'`.
 */
function createNeoForgeHandshake ({ client, config, registryOverlay, logger = console }) {
  const state = {
    enabled: config.modLoader === 'neoforge',
    loader: config.modLoader,
    phase: 'init',
    negotiated: false,
    commonVersionAgreed: null,
    serverPlayChannels: new Set(),
    advertisedPlayChannels: new Set(),
    advertisedConfigChannels: new Set(),
    frozenRegistriesExpected: [],
    frozenRegistriesSynced: {},
    setupFailures: [],
    cobblemonPayloadsSeen: {},
    events: []
  }

  function recordEvent (kind, detail = null) {
    state.events.push({ t: Date.now(), kind, ...(detail ? { detail } : {}) })
    if (state.events.length > 60) state.events.splice(0, state.events.length - 60)
  }

  function buildChannelCatalog () {
    const configChannels = NEOFORGE_CONFIG_CHANNELS.map(c => ({ ...c }))
    const playChannels = COBBLEMON_CORE_PLAY_CHANNELS.map(c => ({
      id: c.id,
      version: config.protocolVersion || '1.0.0',
      flow: c.flow || null,
      optional: false
    }))

    const mergeExtra = (list) => {
      if (!Array.isArray(list)) return
      for (const item of list) {
        if (!item) continue
        const entry = typeof item === 'string'
          ? { id: item, version: config.protocolVersion || '1.0.0', flow: null, optional: false, protocol: 'PLAY' }
          : {
              id: item.id,
              version: item.version || config.protocolVersion || '1.0.0',
              flow: item.flow !== undefined ? item.flow : null,
              optional: Boolean(item.optional),
              protocol: String(item.protocol || 'PLAY').toUpperCase()
            }
        if (!entry.id) continue
        const target = entry.protocol === 'CONFIGURATION' ? configChannels : playChannels
        if (!target.some(x => x.id === entry.id)) {
          target.push({ id: entry.id, version: entry.version, flow: entry.flow, optional: entry.optional })
        }
      }
    }

    if (registryOverlay && Array.isArray(registryOverlay.extraChannels)) {
      mergeExtra(registryOverlay.extraChannels)
    }

    if (config.channelsPath && fs.existsSync(config.channelsPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(config.channelsPath, 'utf8'))
        const list = Array.isArray(parsed) ? parsed : (parsed.channels || [])
        mergeExtra(list)
        recordEvent('channels_file_loaded', { path: config.channelsPath, count: list.length })
      } catch (e) {
        logger.log('[cobblemon] failed to load COBBLEMON_CHANNELS_PATH:', e.message)
        recordEvent('channels_file_error', { error: e.message })
      }
    }

    return { CONFIGURATION: configChannels, PLAY: playChannels }
  }

  function writeCustomPayload (channel, dataBuffer) {
    client.write('custom_payload', {
      channel,
      data: Buffer.isBuffer(dataBuffer) ? dataBuffer : Buffer.from(dataBuffer || [])
    })
  }

  function handleCustomPayload (packet) {
    if (!packet || !packet.channel) return
    const channel = String(packet.channel)
    const rawData = Buffer.isBuffer(packet.data) ? packet.data : Buffer.from(packet.data || [])
    const clientState = client.state || state.phase

    // Track Cobblemon S2C payloads cleanly without crashing on unparsed binary payloads.
    if (channel.startsWith('cobblemon:')) {
      state.cobblemonPayloadsSeen[channel] = (state.cobblemonPayloadsSeen[channel] || 0) + 1
      return
    }

    // NeoForge 1.21.1 configuration-phase handshake & registry sync
    try {
      if (channel === 'c:version') {
        const decoded = decodeCommonVersion(rawData)
        const agreed = decoded.versions.includes(1) ? 1 : (decoded.versions[0] || 1)
        state.commonVersionAgreed = agreed
        state.phase = 'configuration'
        writeCustomPayload('c:version', encodeCommonVersion([agreed]))
        recordEvent('c:version', { serverVersions: decoded.versions, reply: [agreed] })
        return
      }

      if (channel === 'c:register') {
        const decoded = decodeCommonRegister(rawData)
        for (const ch of decoded.channels) state.serverPlayChannels.add(ch)
        const catalog = buildChannelCatalog()
        const replyChannels = catalog.PLAY.map(c => c.id)
        for (const ch of replyChannels) state.advertisedPlayChannels.add(ch)
        writeCustomPayload('c:register', encodeCommonRegister(1, decoded.protocol || 'play', replyChannels))
        recordEvent('c:register', { serverCount: decoded.channels.length, replyCount: replyChannels.length })
        return
      }

      if (channel === 'neoforge:register') {
        state.phase = 'configuration'
        const catalog = buildChannelCatalog()
        for (const c of catalog.CONFIGURATION) state.advertisedConfigChannels.add(c.id)
        for (const c of catalog.PLAY) state.advertisedPlayChannels.add(c.id)
        writeCustomPayload('neoforge:register', encodeModdedNetworkQuery(catalog))
        recordEvent('neoforge:register', {
          configChannels: catalog.CONFIGURATION.length,
          playChannels: catalog.PLAY.length
        })
        return
      }

      if (channel === 'neoforge:network') {
        state.negotiated = true
        recordEvent('neoforge:network', { byteLength: rawData.length })
        return
      }

      if (channel === 'neoforge:modded_network_setup_failed') {
        const diag = decodeSetupFailedDiagnostic(rawData)
        state.negotiated = false
        state.setupFailures.push(diag)
        recordEvent('neoforge:modded_network_setup_failed', diag)
        logger.log('[cobblemon] NeoForge channel negotiation failed:', JSON.stringify(diag.fragments))
        return
      }

      if (channel === 'neoforge:frozen_registry_sync_start') {
        const decoded = decodeFrozenRegistrySyncStart(rawData)
        state.frozenRegistriesExpected = decoded.registries
        recordEvent('neoforge:frozen_registry_sync_start', { count: decoded.registries.length })
        return
      }

      if (channel === 'neoforge:frozen_registry') {
        const decoded = decodeFrozenRegistryPayload(rawData)
        const applied = registryOverlay
          ? registryOverlay.applyFrozenRegistry(decoded.registryName, decoded.ids)
          : { applied: 0 }
        state.frozenRegistriesSynced[decoded.registryName] = {
          totalEntries: decoded.ids.size,
          moddedApplied: applied.applied
        }
        recordEvent('neoforge:frozen_registry', {
          registry: decoded.registryName,
          total: decoded.ids.size,
          moddedApplied: applied.applied
        })
        return
      }

      if (channel === 'neoforge:frozen_registry_sync_completed') {
        writeCustomPayload('neoforge:frozen_registry_sync_completed', Buffer.alloc(0))
        recordEvent('neoforge:frozen_registry_sync_completed', { ackSent: true })
        return
      }

      if (channel === 'neoforge:extensible_enum_data') {
        writeCustomPayload('neoforge:extensible_enum_ack', Buffer.alloc(0))
        recordEvent('neoforge:extensible_enum_ack', { ackSent: true })
        return
      }

      if (channel === 'neoforge:feature_flags') {
        writeCustomPayload('neoforge:feature_flags_ack', Buffer.alloc(0))
        recordEvent('neoforge:feature_flags_ack', { ackSent: true })
        return
      }

      if (channel === 'neoforge:known_registry_data_maps') {
        const decoded = decodeKnownRegistryDataMaps(rawData)
        const reply = {}
        for (const [regKey, list] of Object.entries(decoded.dataMaps)) {
          reply[regKey] = list.map(entry => entry.id)
        }
        writeCustomPayload('neoforge:known_registry_data_maps_reply', encodeKnownRegistryDataMapsReply(reply))
        recordEvent('neoforge:known_registry_data_maps_reply', { registries: Object.keys(reply).length })
        return
      }

      if (channel.startsWith('neoforge:') && clientState === 'configuration') {
        recordEvent('neoforge_unhandled_config_payload', { channel, byteLength: rawData.length })
      }
    } catch (e) {
      recordEvent('handshake_error', { channel, error: e.message })
      logger.log(`[cobblemon] error handling ${channel}:`, e.message)
    }
  }

  function install () {
    if (!state.enabled || !client || typeof client.on !== 'function') return false
    client.on('custom_payload', handleCustomPayload)
    client.on('finish_configuration', () => {
      state.phase = 'play'
      recordEvent('finish_configuration')
    })
    return true
  }

  function canSendChannel (channel) {
    if (!state.enabled) return false
    if (config.allowUnverifiedPackets) return true
    return state.negotiated && state.advertisedPlayChannels.has(channel)
  }

  function sendCobblemonPacket (channel, payloadBuffer) {
    if (!state.enabled) {
      return { ok: false, code: 'MOD_LOADER_NOT_NEOFORGE', error: 'Cobblemon custom packets require MOD_LOADER=neoforge' }
    }
    if (!canSendChannel(channel)) {
      return {
        ok: false,
        code: 'CHANNEL_NOT_NEGOTIATED',
        requiredChannel: channel,
        error: `Channel ${channel} was not negotiated during NeoForge handshake (negotiated=${state.negotiated}). Live server channel verification is required before sending this C2S packet.`,
        hint: 'Connect to a NeoForge + Cobblemon server that completes neoforge:network negotiation, or supply an exact server channel dump via COBBLEMON_CHANNELS_PATH.'
      }
    }
    writeCustomPayload(channel, payloadBuffer)
    recordEvent('c2s_sent', { channel, byteLength: payloadBuffer.length })
    return { ok: true, sent: true, channel, byteLength: payloadBuffer.length }
  }

  function getStatus () {
    return {
      enabled: state.enabled,
      loader: state.loader,
      phase: state.phase,
      negotiated: state.negotiated,
      commonVersionAgreed: state.commonVersionAgreed,
      advertisedConfigChannels: state.advertisedConfigChannels.size,
      advertisedPlayChannels: state.advertisedPlayChannels.size,
      serverPlayChannels: state.serverPlayChannels.size,
      frozenRegistriesExpected: state.frozenRegistriesExpected,
      frozenRegistriesSynced: state.frozenRegistriesSynced,
      setupFailures: state.setupFailures,
      cobblemonPayloadsSeen: state.cobblemonPayloadsSeen,
      recentEvents: state.events.slice(-15)
    }
  }

  return {
    install,
    handleCustomPayload,
    canSendChannel,
    sendCobblemonPacket,
    getStatus
  }
}

module.exports = {
  createNeoForgeHandshake
}
