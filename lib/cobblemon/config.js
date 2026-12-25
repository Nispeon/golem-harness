'use strict'

const fs = require('fs')
const path = require('path')

const PINNED_TARGET = Object.freeze({
  mcVersion: '1.21.1',
  neoforgeVersion: '21.1.265',
  neoforgeRange: '21.1.x (latest Maven release checked: 21.1.268)',
  cobblemonVersion: '1.8.4+1.21.1',
  cobblemonModrinthVersion: '1.8.4NF',
  cobblemonJar: 'Cobblemon-neoforge-1.8.4+1.21.1.jar',
  cobblemonProtocolVersion: '1.0.0',
  requiredDependencies: Object.freeze(['kotlinforforge'])
})

function parseBool (val, fallback = false) {
  if (val === undefined || val === null || val === '') return fallback
  const s = String(val).trim().toLowerCase()
  if (['1', 'true', 'yes', 'on'].includes(s)) return true
  if (['0', 'false', 'no', 'off'].includes(s)) return false
  return fallback
}

function parseIntClamped (val, fallback, min, max) {
  const n = parseInt(val, 10)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, n))
}

function loadCobblemonConfig (env = process.env, baseDir = process.cwd()) {
  const enabled = parseBool(env.COBBLEMON_ENABLED, false)
  const rawLoader = String(env.MOD_LOADER || (enabled ? 'neoforge' : 'vanilla')).trim().toLowerCase()
  const modLoader = ['vanilla', 'neoforge', 'fabric'].includes(rawLoader) ? rawLoader : (enabled ? 'neoforge' : 'vanilla')
  const authRaw = String(env.MC_AUTH || 'offline').trim().toLowerCase()
  const auth = ['offline', 'microsoft'].includes(authRaw) ? authRaw : 'offline'

  // When Cobblemon mode is enabled and MC_VERSION wasn't explicitly pinned (or is 'auto'),
  // default to pinned 1.21.1 unless user explicitly chose a version.
  const rawVersion = env.MC_VERSION
  let mcVersion
  if (!rawVersion) {
    mcVersion = enabled ? PINNED_TARGET.mcVersion : '1.21.8'
  } else {
    mcVersion = String(rawVersion).trim()
  }

  const resolveOptionalPath = (p) => {
    if (!p || !String(p).trim()) return null
    const trimmed = String(p).trim()
    return path.isAbsolute(trimmed) ? trimmed : path.resolve(baseDir, trimmed)
  }

  const registryPath = resolveOptionalPath(env.COBBLEMON_REGISTRY_PATH)
  const channelsPath = resolveOptionalPath(env.COBBLEMON_CHANNELS_PATH)

  return {
    enabled,
    modLoader,
    auth,
    mcVersion,
    protocolVersion: String(env.COBBLEMON_PROTOCOL_VERSION || PINNED_TARGET.cobblemonProtocolVersion).trim(),
    registryPath,
    registryPathExists: !!(registryPath && fs.existsSync(registryPath)),
    channelsPath,
    channelsPathExists: !!(channelsPath && fs.existsSync(channelsPath)),
    perceptionRadius: parseIntClamped(env.COBBLEMON_PERCEPTION_RADIUS, 32, 8, 64),
    stationRadius: parseIntClamped(env.COBBLEMON_STATION_RADIUS, 24, 6, 48),
    ballMaxRange: parseIntClamped(env.COBBLEMON_BALL_MAX_RANGE, 18, 4, 28),
    allowUnverifiedPackets: parseBool(env.COBBLEMON_ALLOW_UNVERIFIED_PACKETS, false),
    pinnedTarget: PINNED_TARGET
  }
}

module.exports = {
  PINNED_TARGET,
  parseBool,
  loadCobblemonConfig
}
