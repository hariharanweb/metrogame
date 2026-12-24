import { ALIGN_TOLERANCE, LINE } from './data'
import { distToStop, leverOf, lineLimit, nextLimit, nextSignal, setBrake, setLever, toggleDoors, type Game } from './engine'

// Automatic Train Operation for passenger mode: drives the train through the same controls a
// driver has (knob, BRAKE, doors), so the physics, signals and announcements are all the real thing.

export interface Ato {
  /** seconds since boarding finished at the current platform */
  wait: number
}

export const newAto = (): Ato => ({ wait: 0 })

/** Deceleration the ATO plans with: below the 1.0 m/s² service brake, so it always has margin. */
const PLAN_DECEL = 0.7
/** Seconds the doors stay open after the last passenger is aboard */
const DOOR_HOLD = 2.5

export function autoDrive(g: Game, ato: Ato, dt: number) {
  if (g.atp) return

  // at a platform: hold the brake, close the doors once everyone is aboard
  if (g.dwell) {
    setLever(g, 'N')
    setBrake(g, true)
    if (g.dwell.done && g.doors === 'open') {
      ato.wait += dt
      if (ato.wait > DOOR_HOLD) {
        ato.wait = 0
        toggleDoors(g)
      }
    }
    return
  }
  if (g.doors !== 'closed') return

  const err = -distToStop(g) // + = past the mark
  const v = Math.abs(g.v)

  // stopped: open up if aligned, otherwise set off (or back up after an overshoot)
  if (g.v === 0 && Math.abs(err) <= ALIGN_TOLERANCE && Math.abs(err) < 1.5) {
    setLever(g, 'N')
    setBrake(g, true)
    toggleDoors(g)
    return
  }
  if (err > 1.5 && (g.reverse || g.v === 0)) {
    // overshot: creep back in reverse to the mark
    if (leverOf(g) !== 'R') setLever(g, 'R')
    setBrake(g, err < 1.5 + v * 1.2)
    return
  }
  if (g.reverse) {
    if (g.v !== 0) return setBrake(g, true)
    setLever(g, 'N')
  }

  // target speed: line limit, the next restriction, and a braking curve to the stop or a red signal
  let d = -err
  const sig = nextSignal(g)
  if (sig?.red) d = Math.min(d, sig.dist - 12)
  const curve = (dist: number) => Math.sqrt(2 * PLAN_DECEL * Math.max(0, dist))
  let vt = (lineLimit(g) - (LINE.water ? 1 : 3)) / 3.6
  const nl = nextLimit(g)
  if (nl) vt = Math.min(vt, Math.hypot((nl.kmh - 3) / 3.6, curve(nl.dist - 5)))
  // allow for the ~1 s it takes the brake to build up
  vt = Math.min(vt, curve(d - 0.4 - v * 0.8))

  if (d <= 0.3 || v > vt + 0.15) {
    setLever(g, 'N')
    setBrake(g, true)
  } else if (v < vt - (LINE.water ? 0.2 : 0.8)) {
    setBrake(g, false)
    setLever(g, vt - v > 3 ? 'S' : 'D')
  } else {
    setBrake(g, false)
    setLever(g, 'N')
  }
}
