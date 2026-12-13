// src/Knot.jsx — The animated entity that replaces the static orb.
// Like NUS's Knot: a living character with state-based body changes,
// sleep/breath idle, brightness adaptation, size control, and gestures.
import React, { useState, useEffect, useRef } from 'react'

const STATES = {
  idle: { color: '#658efd', label: '', speed: 1 },
  listening: { color: '#ef4444', label: 'Listening', speed: 2.5 },
  working: { color: '#84adfc', label: 'Working', speed: 1.8 },
  thinking: { color: '#b59afc', label: 'Thinking', speed: 1.2 },
  reading: { color: '#658efd', label: 'Reading', speed: 1.5 },
  speaking: { color: '#9265fa', label: 'Speaking', speed: 1.6 },
  done: { color: '#22c55e', label: 'Done', speed: 1 },
  error: { color: '#ef4444', label: 'Error', speed: 0.5 },
  sleeping: { color: '#3a3a3a', label: '', speed: 0.3 },
}

export function Knot({ state = 'idle', size = 48, onStateChange, compact = false }) {
  const [idleTime, setIdleTime] = useState(0)
  const [brightness, setBrightness] = useState(0.1)
  const [actualState, setActualState] = useState(state)
  const rafRef = useRef()
  const lastActivity = useRef(Date.now())
  const frameRef = useRef(0)

  // Track idle time → sleep after 90s (like NUS)
  useEffect(() => {
    lastActivity.current = Date.now()
    const interval = setInterval(() => {
      const idle = Date.now() - lastActivity.current
      setIdleTime(idle)
      if (idle > 90000 && actualState !== 'sleeping') {
        setActualState('sleeping')
      }
    }, 1000)
    return () => clearInterval(interval)
  }, [actualState])

  // Wake on state change
  useEffect(() => {
    if (state !== 'idle' && state !== 'sleeping') {
      lastActivity.current = Date.now()
      setActualState(state)
    } else if (state === 'idle' && idleTime < 90000) {
      setActualState('idle')
    }
  }, [state])

  // Read screen brightness behind the knot (like NUS)
  // Samples a small patch and adjusts edge/shadow.
  useEffect(() => {
    const checkBrightness = () => {
      try {
        // In Electron, we could use desktopCapturer. In browser, use
        // the average luminance of the viewport background.
        const bg = getComputedStyle(document.body).backgroundColor
        const match = bg.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/)
        if (match) {
          const [, r, g, b] = match.map(Number)
          setBrightness((r * 0.299 + g * 0.587 + b * 0.114) / 255)
        }
      } catch {}
    }
    checkBrightness()
    const interval = setInterval(checkBrightness, 1500)
    return () => clearInterval(interval)
  }, [])

  const cfg = STATES[actualState] || STATES.idle
  const s = compact ? size * 0.75 : size
  const isDark = brightness < 0.3

  // Edge color adapts to screen brightness (like NUS "stays clean on white")
  const edgeColor = isDark ? cfg.color : `rgba(255,255,255,0.9)`
  const shadowColor = isDark ? cfg.color : 'rgba(0,0,0,0.3)'

  // Animation: breathing (idle/sleeping), pulsing (working), rapid (listening)
  const breathScale = actualState === 'sleeping'
    ? 0.92 + Math.sin(frameRef.current * 0.02 * cfg.speed) * 0.04
    : actualState === 'idle'
      ? 1 + Math.sin(frameRef.current * 0.03 * cfg.speed) * 0.06
      : actualState === 'listening'
        ? 1 + Math.sin(frameRef.current * 0.15 * cfg.speed) * 0.12
        : actualState === 'speaking'
          ? 1 + Math.sin(frameRef.current * 0.1 * cfg.speed) * 0.08
          : actualState === 'working' || actualState === 'thinking'
            ? 1 + Math.sin(frameRef.current * 0.08 * cfg.speed) * 0.05
            : 1 + Math.sin(frameRef.current * 0.03) * 0.03

  // Animate frame
  useEffect(() => {
    let mounted = true
    const animate = () => {
      if (!mounted) return
      frameRef.current += 1
      rafRef.current = requestAnimationFrame(animate)
    }
    rafRef.current = requestAnimationFrame(animate)
    return () => {
      mounted = false
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  // Rotation: gentle sway when idle, spin when working
  const rotation = actualState === 'working'
    ? (frameRef.current * 0.5 * cfg.speed) % 360
    : actualState === 'thinking'
      ? Math.sin(frameRef.current * 0.02) * 15
      : actualState === 'sleeping'
        ? 0
        : Math.sin(frameRef.current * 0.01) * 5

  return (
    <div
      className={'knot-entity' + (compact ? ' compact' : '')}
      style={{
        width: s,
        height: s,
        position: 'relative',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
      aria-label={cfg.label || 'GalileoX'}
    >
      <svg
        width={s}
        height={s}
        viewBox="0 0 100 100"
        style={{
          transform: `scale(${breathScale}) rotate(${rotation}deg)`,
          filter: `drop-shadow(0 2px 8px ${shadowColor})`,
          transition: 'filter 0.3s ease',
        }}
      >
        <defs>
          <radialGradient id={`knot-grad-${actualState}`} cx="40%" cy="35%">
            <stop offset="0%" stopColor={cfg.color} stopOpacity="0.95" />
            <stop offset="60%" stopColor={cfg.color} stopOpacity="0.7" />
            <stop offset="100%" stopColor={cfg.color} stopOpacity="0.4" />
          </radialGradient>
          <filter id="knot-glow">
            <feGaussianBlur stdDeviation="2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Outer ring — pulsing halo */}
        {(actualState === 'listening' || actualState === 'speaking' || actualState === 'working') && (
          <circle
            cx="50" cy="50" r="44"
            fill="none"
            stroke={cfg.color}
            strokeWidth="1.5"
            opacity={0.3 + Math.sin(frameRef.current * 0.1) * 0.2}
            className="knot-halo"
          />
        )}

        {/* Main body — the knot shape (interlocking loops) */}
        <g filter="url(#knot-glow)">
          {/* Outer loop */}
          <path
            d="M 50 20 C 70 20, 80 35, 75 50 C 70 65, 55 70, 50 60 C 45 50, 35 55, 30 45 C 25 35, 30 20, 50 20 Z"
            fill={`url(#knot-grad-${actualState})`}
            stroke={edgeColor}
            strokeWidth="1.5"
          />
          {/* Inner loop (the "knot" crossing) */}
          <path
            d="M 45 35 C 55 30, 60 40, 55 48 C 50 56, 42 52, 42 45 C 42 40, 42 37, 45 35 Z"
            fill={cfg.color}
            fillOpacity="0.6"
            stroke={edgeColor}
            strokeWidth="0.8"
          />
          {/* Center dot */}
          <circle
            cx="50" cy="45" r="3"
            fill={actualState === 'error' ? '#fff' : isDark ? '#fff' : '#0a0a0a'}
            opacity={actualState === 'sleeping' ? 0.3 : 0.8}
          />
        </g>

        {/* Strand/loose end — reaches out when pointing */}
        {(actualState === 'reading' || actualState === 'done') && (
          <path
            d="M 70 50 Q 85 45, 90 30"
            fill="none"
            stroke={cfg.color}
            strokeWidth="1.5"
            strokeLinecap="round"
            opacity="0.6"
            className="knot-strand"
          />
        )}

        {/* Error indicator */}
        {actualState === 'error' && (
          <text x="50" y="80" textAnchor="middle" fontSize="20" fill={cfg.color}>!</text>
        )}

        {/* Done checkmark */}
        {actualState === 'done' && (
          <path
            d="M 42 48 L 48 54 L 58 40"
            fill="none"
            stroke={cfg.color}
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
      </svg>

      {/* State label (shown when not idle/sleeping) */}
      {cfg.label && !compact && (
        <span className="knot-label" style={{ color: cfg.color }}>
          {cfg.label}
        </span>
      )}
    </div>
  )
}

export { STATES as KNOT_STATES }
