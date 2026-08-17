import { useEffect, useState } from "react"

const chevron = Array.from({ length: 9 }, (_, index) => {
  const row = Math.floor(index / 3)
  const column = index % 3
  return (column + Math.abs(row - 1)) * 90
})

const ORBIT_ORDER = [0, 1, 2, 5, 8, 7, 6, 3]
const orbit = Array.from({ length: 9 }, (_, index) => {
  const orderIndex = ORBIT_ORDER.indexOf(index)
  return orderIndex === -1 ? null : orderIndex * 110
})

const PATTERNS = {
  Drive: { delays: chevron, duration: 650, round: false },
  Dots: { delays: chevron, duration: 650, round: true },
  Orbit: { delays: orbit, duration: 950, round: false },
} satisfies Record<
  string,
  { delays: (number | null)[]; duration: number; round: boolean }
>

type LoadingStateProps = {
  label?: string
  variant?: keyof typeof PATTERNS
}

function useElapsed() {
  const [elapsedMs, setElapsedMs] = useState(0)

  useEffect(() => {
    const startedAt = Date.now()
    const timer = window.setInterval(() => {
      setElapsedMs(Date.now() - startedAt)
    }, 100)

    return () => window.clearInterval(timer)
  }, [])

  const totalSeconds = elapsedMs / 1_000
  if (totalSeconds < 60) {
    return `${totalSeconds.toFixed(1)}s`
  }

  return `${Math.floor(totalSeconds / 60)}m ${(totalSeconds % 60).toFixed(1)}s`
}

export function LoadingState({
  label = "Generating",
  variant = "Drive",
}: LoadingStateProps) {
  const elapsed = useElapsed()
  const { delays, duration, round } = PATTERNS[variant]

  return (
    <div className="flex h-5 w-fit items-center gap-2.5 leading-5">
      <span
        aria-hidden="true"
        className="grid grid-cols-[repeat(3,4px)] gap-[1.5px]"
      >
        {delays.map((delay, index) => (
          <span
            className={`ousia-loading-state-cell size-1 bg-foreground ${round ? "rounded-full" : "rounded-[1px]"}`}
            key={index}
            style={{
              opacity: delay === null ? 0.07 : 0.15,
              animation:
                delay === null
                  ? "none"
                  : `ousia-pixel-on ${duration}ms ease-in-out ${delay}ms infinite`,
            }}
          />
        ))}
      </span>
      <span className="ousia-loading-state-label text-sm leading-5 font-medium">
        {label}
      </span>
      <span
        aria-hidden="true"
        className="font-mono text-xs leading-5 text-muted-foreground tabular-nums"
      >
        {elapsed}
      </span>
    </div>
  )
}
