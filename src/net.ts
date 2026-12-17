// Connection to the multiplayer server (server/index.js), shared by every page so that joining a
// train from the start screen keeps the same connection when the page rebuilds for that train's line.

import type { LineId } from './game/data'

export type CrewRole = 'driver' | 'codriver' | 'passenger'
export interface CrewMember {
  id: number
  name: string
  role: CrewRole
}
/** What the server told us when we boarded someone's train */
export interface Joined {
  train: string
  line: LineId
  seed: number
  role: 'codriver' | 'passenger'
  driver: string
  /** Everyone aboard when we joined */
  crew: CrewMember[]
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type NetMsg = { t: string; [k: string]: any }

/** Through the dev server's /mp proxy, so it works on whatever host and port the page came from */
const URL_ = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/mp`

let ws: WebSocket | null = null
let opening: Promise<WebSocket> | null = null
let handler: ((m: NetMsg) => void) | null = null
let joined: Joined | null = null

function open(): Promise<WebSocket> {
  if (ws && ws.readyState === WebSocket.OPEN) return Promise.resolve(ws)
  if (opening) return opening
  opening = new Promise((resolve, reject) => {
    const s = new WebSocket(URL_)
    const fail = () => {
      opening = null
      reject(new Error('The multiplayer server is not running'))
    }
    s.onerror = fail
    s.onopen = () => {
      opening = null
      ws = s
      s.onerror = null
      resolve(s)
    }
    s.onmessage = (e) => {
      let m: NetMsg
      try {
        m = JSON.parse(e.data)
      } catch {
        return
      }
      handler?.(m)
    }
    s.onclose = () => {
      if (ws === s) ws = null
      handler?.({ t: 'closed' })
    }
  })
  return opening
}

export const net = {
  get connected() {
    return !!ws && ws.readyState === WebSocket.OPEN
  },
  /** One listener at a time: the page that is showing */
  listen(fn: ((m: NetMsg) => void) | null) {
    handler = fn
  },
  send(m: NetMsg) {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m))
  },
  /** Start hosting our train. Resolves false if the server can't be reached (single player still works). */
  async host(train: string, line: LineId, seed: number, name: string): Promise<boolean> {
    try {
      await open()
    } catch {
      return false
    }
    net.send({ t: 'host', train, line, seed, name })
    return true
  },
  /** Ask to board a train by its number. Resolves with what the server said, or an error message. */
  async join(train: string, role: 'codriver' | 'passenger', name: string): Promise<Joined | string> {
    let s: WebSocket
    try {
      s = await open()
    } catch (e) {
      return (e as Error).message
    }
    return new Promise((resolve) => {
      const prev = handler
      const done = (r: Joined | string) => {
        clearTimeout(timer)
        handler = prev
        resolve(r)
      }
      const timer = setTimeout(() => done('No answer from the multiplayer server'), 5000)
      handler = (m) => {
        if (m.t === 'joined') done(m as unknown as Joined)
        else if (m.t === 'error') done(m.msg)
        else if (m.t === 'closed') done('Lost the connection to the multiplayer server')
      }
      s.send(JSON.stringify({ t: 'join', train, role, name }))
    })
  },
  leave() {
    net.send({ t: 'leave' })
  },
  /** Hand a train we just boarded to the page that is about to be built for it */
  setJoined(j: Joined | null) {
    joined = j
  },
  takeJoined(): Joined | null {
    const j = joined
    joined = null
    return j
  },
}
