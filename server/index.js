// Multiplayer relay for metro: a driver hosts their train under its train number (e.g. AB2204),
// and friends join that number as a co-driver or a passenger.
//
// The host's browser runs the simulation. The server only keeps track of who is on which train,
// passes the host's state on to everyone aboard, and passes co-drivers' controls back to the host.
//
//   npm run server            (listens on PORT, default 8787)
//
// Messages are JSON. Client → server:
//   { t: 'host', train, line, seed, name }      start hosting a train
//   { t: 'join', train, role, name }            board someone's train ('codriver' | 'passenger')
//   { t: 'leave' }                              stop hosting / get off
//   { t: 'state', ... }                         host only: relayed to everyone aboard as is
//   { t: 'input', a }                           co-driver only: relayed to the host
// Server → client:
//   { t: 'hosted', train } · { t: 'joined', train, line, seed, role, driver }
//   { t: 'crew', crew: [{ id, name, role }] }   to the host and everyone aboard, when it changes
//   { t: 'input', a, from }                     to the host
//   { t: 'ended', reason }                      to guests, when the host leaves
//   { t: 'error', msg }

import { WebSocketServer } from 'ws'

const PORT = Number(process.env.PORT) || 8787
const TRAIN_NO = /^[A-Z]{2}\d{4}$/
const LINES = new Set(['purple', 'green', 'yellow', 'pink', 'blue', 'orange', 'red', 'grey'])

/** train number → { host, line, seed, guests: Set<socket> } */
const trains = new Map()
let nextId = 1

const wss = new WebSocketServer({ port: PORT, maxPayload: 256 * 1024 })

const send = (ws, msg) => {
  if (ws.readyState === ws.OPEN) ws.send(typeof msg === 'string' ? msg : JSON.stringify(msg))
}
const cleanName = (n) => String(n ?? '').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 24) || 'Guest'

const crewOf = (tr) => [{ id: tr.host.id, name: tr.host.name, role: 'driver' }, ...[...tr.guests].map((g) => ({ id: g.id, name: g.name, role: g.role }))]

function crewUpdate(train) {
  const tr = trains.get(train)
  if (!tr) return
  const crew = crewOf(tr)
  const msg = JSON.stringify({ t: 'crew', crew })
  send(tr.host, msg)
  for (const g of tr.guests) send(g, msg)
}

/** Take a socket off whatever train it is on (as host or guest) */
function leave(ws, reason = 'The driver left the train') {
  if (!ws.train) return
  const tr = trains.get(ws.train)
  const train = ws.train
  ws.train = null
  if (!tr) return
  if (tr.host === ws) {
    trains.delete(train)
    for (const g of tr.guests) {
      g.train = null
      send(g, { t: 'ended', reason })
    }
    console.log(`[metro] ${train} closed`)
  } else {
    tr.guests.delete(ws)
    crewUpdate(train)
  }
}

wss.on('connection', (ws, req) => {
  ws.id = nextId++
  ws.train = null
  ws.isAlive = true
  ws.on('pong', () => (ws.isAlive = true))

  ws.on('message', (raw) => {
    let m
    try {
      m = JSON.parse(raw)
    } catch {
      return
    }
    switch (m.t) {
      case 'host': {
        const train = String(m.train ?? '').toUpperCase()
        if (!TRAIN_NO.test(train) || !LINES.has(m.line) || !Number.isInteger(m.seed)) return send(ws, { t: 'error', msg: 'Bad train' })
        leave(ws)
        const old = trains.get(train)
        if (old && old.host !== ws) return send(ws, { t: 'error', msg: `Train ${train} is already running` })
        ws.name = cleanName(m.name)
        ws.role = 'driver'
        ws.train = train
        trains.set(train, { host: ws, line: m.line, seed: m.seed, guests: new Set() })
        send(ws, { t: 'hosted', train })
        crewUpdate(train)
        console.log(`[metro] ${train} (${m.line}) hosted by ${ws.name} from ${req.socket.remoteAddress}`)
        break
      }
      case 'join': {
        const train = String(m.train ?? '').toUpperCase().replace(/\s+/g, '')
        const tr = trains.get(train)
        if (!tr) return send(ws, { t: 'error', msg: `No train ${train || '?'} is running right now` })
        if (tr.host === ws) return send(ws, { t: 'error', msg: "That's your own train" })
        const role = m.role === 'codriver' ? 'codriver' : 'passenger'
        if (role === 'codriver' && [...tr.guests].filter((g) => g.role === 'codriver').length >= 3)
          return send(ws, { t: 'error', msg: `Train ${train} already has a full cab` })
        leave(ws)
        ws.name = cleanName(m.name)
        ws.role = role
        ws.train = train
        tr.guests.add(ws)
        send(ws, { t: 'joined', train, line: tr.line, seed: tr.seed, role, driver: tr.host.name, crew: crewOf(tr) })
        crewUpdate(train)
        break
      }
      case 'leave':
        leave(ws)
        break
      case 'state': {
        const tr = ws.train && trains.get(ws.train)
        if (!tr || tr.host !== ws) return
        const s = raw.toString()
        for (const g of tr.guests) send(g, s)
        break
      }
      case 'input': {
        const tr = ws.train && trains.get(ws.train)
        if (!tr || ws.role !== 'codriver' || !tr.guests.has(ws) || typeof m.a !== 'string') return
        send(tr.host, { t: 'input', a: m.a.slice(0, 32), from: ws.name })
        break
      }
    }
  })

  ws.on('close', () => leave(ws))
})

// drop connections that stopped answering (a phone that went to sleep)
const beat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) {
      ws.terminate()
      continue
    }
    ws.isAlive = false
    ws.ping()
  }
}, 15000)
wss.on('close', () => clearInterval(beat))

console.log(`[metro] multiplayer server on ws://localhost:${PORT}`)
