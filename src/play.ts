import { CITY, LINE, LINE_MAX, OOS_MAX, PLATFORM_FROM, words, linesOf, STATIONS, depotSites, interchanges, originOf, setLine, stopMark, terminusOf, tunnels, type Dir, type LineId } from './game/data'
import {
  LEVER,
  effectiveNotch,
  leverOf,
  setBrake,
  setLever,
  stepLever,
  distToStop,
  emergency,
  isAligned,
  kmh,
  newGame,
  setOutOfService,
  speedLimit,
  nextLimit,
  nextSignal,
  toggleDoors,
  say,
  update,
  type Game,
} from './game/engine'
import { CAM_LABELS, World3D } from './game/world3d'
import type { Quality } from './game/light'
import { Sound } from './game/sound'
import { announcement, type Lang } from './game/announce'
import { autoDrive, newAto } from './game/ato'
import { Phone } from './phone'
import { CITIES, type City } from './game/cities'
import { LINES } from './game/data'

/** Degrees between knob positions; N points straight up, D/R to the right, S/EB to the left. */
const KNOB_STEP = 48

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export type Role = 'driver' | 'passenger'

export function renderPlay(app: HTMLElement, role: Role = 'driver', line: LineId = 'pink'): () => void {
  const passenger = role === 'passenger'
  setLine(line) // before anything reads the stations
  /** The line's depots, and a line about them for the start screen */
  const depots = depotSites()
  /** Yards are only built where the line is above ground (as in World3D) */
  const inOpen = (d: (typeof depots)[number]) =>
    !tunnels().some((t) => t.from < Math.max(d.ramp, d.to) + 300 && t.to > Math.min(d.ramp, d.from) - 300)
  const vb = LINE.vande
  const depotNote = vb
    ? `<p class="ov-depots">🚄 Trains <b>${vb.numbers}</b>: ${vb.km} km, ${vb.coaches} coaches, up to ${vb.kmh} km/h${vb.look === 'sleeper' ? ', overnight' : ''}. Here the run is shortened to ${Math.round(STATIONS[STATIONS.length - 1].x / 1000)} km and the train to 6 coaches; the stops and top speed are the real ones.</p>`
    : LINE.water
    ? `<p class="ov-depots">🔋 ${CITY.id === 'mwm' ? 'Planned, not yet built: the first phase is due by 2029. Route lengths and boats are estimates. Top speed here 20 knots (37 km/h).' : 'Battery-electric boats for 100 passengers, built at Cochin Shipyard. Top speed 10 knots (19 km/h).'}</p>`
    : depots.length
    ? `<p class="ov-depots">🏭 ${depots.length > 1 ? 'Depots' : 'Depot'}: ${depots.map((d) => `<b>${esc(d.name.replace(/ (Depot|Car Shed)$/, ''))}</b> (by ${esc(d.near)})`).join(' · ')}.${depots.some(inOpen) ? ' Look out for the yard beside the line.' : ''}</p>`
    : LINE.depots.length
    ? `<p class="ov-depots">🏭 Trains come from ${LINE.depots.map((d) => `<b>${esc(d.name)}</b>`).join(' and ')}, on another line.</p>`
    : `<p class="ov-depots">🏭 ${CITY.train === 'emu' ? 'This line has no car shed of its own.' : "This line's depot is still to be decided."}</p>`
  /** Our train's seed picks its number: random for a train we drive */
  const seed = passenger ? 1 : 1000 + Math.floor(Math.random() * 900000)
  // arriving from another line at an interchange: board the waiting train there, not at the start
  const xfer = takeTransfer(line, role)
  document.title = passenger ? `Ride the ${LINE.name} · metro` : `${LINE.name} Driver · metro`
  // long lines get shorter runs of arrows between stations so the whole route fits
  const chevN = STATIONS.length > 20 ? 1 : STATIONS.length > 8 ? 2 : 5
  /** Links to play the other lines, the city first: changing the route rebuilds the page for that line */
  const pickLine = (l: (typeof LINES)[LineId]) =>
    `<a href="#/${passenger ? 'ride' : 'play'}/${l.id}" class="${l.id === LINE.id ? 'on' : ''}" style="--c:${l.accent}"><i></i>${esc(l.name)}<small>${esc(l.stations[0].name)} – ${esc(l.stations[l.stations.length - 1].name)}</small></a>`
  /** One of the Vande Bharat services, found by typing any station it calls at, or its number */
  const pickVande = (l: (typeof LINES)[LineId]) =>
    `<a href="#/${passenger ? 'ride' : 'play'}/${l.id}" class="${l.id === LINE.id ? 'on' : ''}" style="--c:${l.accent}" data-find="${esc(`${l.name} ${l.vande!.numbers} ${l.stations.map((s) => `${s.name} ${s.local}`).join(' ')}`.toLowerCase())}"><i></i>${esc(l.name.replace(' Vande Bharat', ''))}<small>${l.vande!.numbers} · ${l.vande!.km} km</small></a>`
  const linePicker = `<div class="city-pick">${(Object.keys(CITIES) as City[])
    .map((c) => `<a href="#/${passenger ? 'ride' : 'play'}/${linesOf(c)[0].id}" class="${c === CITY.id ? 'on' : ''}"><b>${esc(CITIES[c].name)}</b><small>${esc(CITIES[c].tagline ?? CITIES[c].brand)}</small></a>`)
    .join('')}</div>${vb ? `<input class="line-find" type="search" placeholder="Find a train: station or number" aria-label="Find a train by station or number" autocomplete="off">` : ''}<div class="line-pick${vb ? ' many' : ''}">${linesOf(CITY.id).map(vb ? pickVande : pickLine).join('')}</div>`
  /** A phone-sized screen: shorter labels on the buttons */
  const small = matchMedia('(max-width: 560px), (max-height: 480px)')
  /** A touch-first device: prompts name the buttons instead of the keys. iPads count even with a
   *  Pencil, keyboard or trackpad (any-pointer: fine), and iPadOS Safari calls itself a Mac. */
  const iPad = navigator.maxTouchPoints > 1 && /iPad|Macintosh/.test(navigator.userAgent)
  const touch = iPad || (matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches)

  app.innerHTML = `
<div class="game${passenger ? ' passenger' : ''}${touch ? ' touch' : ''}" style="--line:${LINE.accent};--line-soft:${LINE.soft};--line-ink:${LINE.ink};--livery:${LINE.livery}">
  <canvas class="world"></canvas>

  <header class="pis">
    <div class="pis-top">
      <div class="pis-name"><span class="pis-cap" id="hud-cap">${words("Next station")}</span><b class="local" id="hud-local"></b><b id="hud-next"></b></div>
      <div class="pis-box"><span class="pill">${words("Source Station")}</span><b id="hud-src"></b></div>
      <div class="pis-box"><span class="pill">${words("Destination station")}</span><b id="hud-dest"></b></div>
      <div class="pis-meta"><span id="hud-clock">00:00</span><span id="hud-due"></span></div>
    </div>
    <div class="route${STATIONS.length > 8 ? ' long' : ''}${STATIONS.length > 20 ? ' xlong' : ''}${STATIONS.length > 8 && STATIONS.filter((s) => s.note).length > 5 ? ' busy' : ''}" id="hud-route">
      <span class="route-logo">${CITY.id === 'blr' ? 'namma<b>metro</b>' : esc(CITY.brand)}</span>
      ${STATIONS.map(
        (s, i) =>
          `${i ? '<span class="chev" data-seg="' + i + '">' + '<i>‹</i>'.repeat(chevN) + '</span>' : ''}<span class="stop${s.note ? ' xfer' : ''}" data-st="${i}"><i></i><em>${esc(s.name)}</em>${s.note ? `<small>${esc(s.note)}</small>` : ''}</span>`,
      ).join('')}
      <span class="route-clock" id="hud-clock2"></span>
      <span class="route-train" id="hud-train" title="Your train">
        <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
          <!-- front-view metro badge: white disc, grey track shadow, purple-framed cab with black mask -->
          <circle cx="32" cy="32" r="31" fill="#ffffff" stroke="#c9cdd2" stroke-width="1.5"/>
          <ellipse cx="32" cy="35" rx="20" ry="23" fill="#97a6b0"/>
          <rect x="15" y="44" width="34" height="9" rx="3" fill="#5d6d79"/>
          <path d="M19 9 H45 a6 6 0 0 1 6 6 V43 a5 5 0 0 1 -5 5 H18 a5 5 0 0 1 -5 -5 V15 a6 6 0 0 1 6 -6 Z" fill="#7d2a91"/>
          <path d="M20 16 C26 14 38 14 44 16 a3 3 0 0 1 3 3 V41 a3 3 0 0 1 -3 3 H20 a3 3 0 0 1 -3 -3 V19 a3 3 0 0 1 3 -3 Z" fill="#232326"/>
          <rect x="29" y="10.5" width="6" height="3" rx="0.6" fill="#f2582c"/>
          <rect x="27" y="16.5" width="10" height="4" rx="0.6" fill="#3d4a52"/>
          <rect x="19" y="22" width="26" height="12.5" rx="1.6" fill="#9a9a9a"/>
          <path d="M19 33 L45 24 V34.5 H19 Z" fill="#8e8e8e"/>
          <circle cx="21" cy="39.5" r="2.2" fill="#d4dadf" stroke="#111" stroke-width="0.8"/>
          <circle cx="25.5" cy="39.5" r="1.2" fill="#ffffff"/>
          <circle cx="43" cy="39.5" r="2.2" fill="#d4dadf" stroke="#111" stroke-width="0.8"/>
          <circle cx="38.5" cy="39.5" r="1.2" fill="#ffffff"/>
          <g fill="none" stroke="#d9748f" stroke-width="0.9">
            <ellipse cx="32" cy="39.5" rx="2.6" ry="1.1" transform="rotate(-50 32 39.5)"/>
            <ellipse cx="32" cy="39.5" rx="2.6" ry="1.1" transform="rotate(50 32 39.5)"/>
          </g>
        </svg>
      </span>
    </div>
  </header>

  <div class="caption" id="caption" hidden></div>
  <div class="toasts" id="toasts"></div>
  <div class="prompt" id="prompt"></div>
  <div class="drv-tools" id="drv-tools">
    <button data-tool="xfer" class="drv-xfer" id="drv-xfer" title="Change lines (T)" hidden></button>
    <button data-tool="lang" id="drv-lang" title="Announcement language (L)">🔊</button>
    <button data-tool="pause" title="Pause (P)">❚❚<span class="lbl"> Pause</span></button>
  </div>

  <footer class="console">
    <div class="panel speedo-wrap"><canvas id="speedo" width="300" height="300"></canvas></div>

    <div class="panel screen" id="dmi">
      <div class="row train-no"><span>${LINE.water ? 'BOAT' : 'TRAIN'} <b id="hud-trainno"></b></span></div>
      <div class="lbl" id="hud-stoplbl">STOP AT</div>
      <div class="big" id="hud-stopname"></div>
      <div class="dist"><span id="hud-dist">—</span></div>
      <div class="bar"><span id="hud-bar"></span></div>
      <div class="row"><span>LIMIT <b id="hud-limit">80</b></span><span id="hud-nextlimit"></span></div>
    </div>

    <div class="panel knob" id="hud-notches">
      ${LEVER.map((l, i) => `<span data-n="${l}" style="--a:${(i - 2) * KNOB_STEP}deg">${l}</span>`).join('')}
      <div class="knob-dial" id="knob-dial"><i></i></div>
    </div>

    <div class="panel lamps">
      <span class="lamp" id="lamp-doors">DOORS</span>
      <span class="lamp" id="lamp-signal">SIGNAL</span>
      <span class="lamp" id="lamp-brake">BRAKE</span>
      <span class="lamp" id="lamp-atp">ATP</span>
      <span class="lamp" id="lamp-rev">REV</span>
      <span class="lamp" id="lamp-sound">SOUND</span>
    </div>

    <div class="panel screen score">
      <div class="lbl">SCORE</div><div class="big" id="hud-score">0</div>
      <div class="lbl">PASSENGERS</div><div class="mid" id="hud-pax">0</div>
    </div>

    <div class="panel buttons">
      <button data-hold="brake" class="brake" title="Hold to brake (B)">BRAKE</button>
      <button data-act="oos" class="oos x" title="Out of service: no stops, no points, up to 150 km/h (O)">OUT OF SERVICE</button>
      <button data-act="up" title="Knob up: N → D → S (↑ / W)">▲<span class="nw"> Knob</span></button>
      <button data-act="down" title="Knob down: S → D → N (↓ / S)">▼<span class="nw"> Knob</span></button>
      <button data-act="doors" class="doors" title="Doors (Space)">Doors</button>
      <button data-act="eb" class="eb" title="Emergency brake (E)">EB</button>
      <button data-act="rev" class="x" title="Reverser (R)">Rev</button>
      <button data-act="horn" class="x" title="Horn (H)">Horn</button>
      <button data-act="wiper" class="wiper x" title="Wipers on / off (V)">Wiper</button>
      <button data-act="lights" class="lights on x" title="Headlights and cab lights on / off (G)">Lights</button>
      <button data-act="cam" class="cam x" title="Change camera (C)">Cam<span class="nw">era</span></button>
      <button data-hold="left" class="look" title="Rotate view left (hold A)">⟲ Rotate</button>
      <button data-hold="right" class="look" title="Rotate view right (hold D)">Rotate ⟳</button>
      <button data-act="center" class="look wide" title="Face forward (F / double-click)">Forward</button>
      <button data-act="more" class="more" title="More controls: out of service, reverser, horn, wipers, lights, camera" aria-expanded="false">⋯ More</button>
    </div>
  </footer>

  <footer class="ride-bar" id="ride-bar">
    <button data-ride="cam" title="Change view (C)">👁<span class="lbl"> View</span></button>
    <button data-ride="lang" title="Announcement language (L)" id="ride-lang"></button>
    <button data-ride="sound" title="Sound on/off (M)" id="ride-sound"></button>
    <button data-ride="center" class="look" title="Look ahead (F / double-click)">↺ Look ahead</button>
    <button data-ride="pause" title="Pause (P)">❚❚<span class="lbl"> Pause</span></button>
    <button data-ride="xfer" class="ride-xfer" id="ride-xfer" title="Change lines (T)" hidden></button>
    <button data-ride="alight" class="ride-alight" id="ride-alight" title="Get off at this station (G)" hidden></button>
    <button data-ride="phone" class="ride-phone" title="Take out your phone (N)">📱<span class="lbl"> Phone</span></button>
    <span class="ride-hint">Drag to look around · scroll to zoom · N for your phone · G to get off</span>
    <span class="ride-hint touch">Drag to look around · pinch to zoom · double-tap to look ahead</span>
  </footer>

  <div class="fade" id="fade"></div>
  <div class="overlay" id="overlay"></div>
</div>`

  const $ = <T extends HTMLElement = HTMLElement>(sel: string) => app.querySelector<T>(sel)!
  const canvas = $<HTMLCanvasElement>('canvas.world')
  const speedo = $<HTMLCanvasElement>('#speedo')
  const sctx = speedo.getContext('2d')!
  const pis = $('.pis')
  const consoleEl = passenger ? $('#ride-bar') : $('.console')
  const overlay = $('#overlay')
  const toasts = $('#toasts')
  const prompt = $('#prompt')
  const fade = $('#fade')
  const drvTools = $('#drv-tools')

  let g: Game = newGame(xfer ? { station: xfer.station, dir: xfer.dir } : undefined)
  /** Where (and when) the passenger got on, for the summary when they get off */
  let boarded = { station: g.dwell!.station, trip: g.trip, time: g.time }
  /** High adds contact shading and sharper shadows; phones and tablets start on low */
  let graphics: Quality = prefs.graphics ?? (touch ? 'low' : 'high')
  const world = new World3D(canvas, speedLimit, { passenger, seed, quality: graphics })
  const graphicsLabel = () => `Graphics: ${graphics === 'high' ? 'High' : 'Low (faster)'}`
  function setGraphics(q: Quality) {
    graphics = q
    world.setQuality(q)
  }
  $('#hud-trainno').textContent = world.trainNo
  /** The passenger's phone: what it knows about the trip comes from here */
  const phone = passenger
    ? new Phone(() => {
        const here = g.dwell ? g.dwell.station : null
        const at = pos(here ?? g.target)
        return {
          line: LINE.name,
          accent: LINE.accent,
          stations: STATIONS,
          next: g.target,
          here,
          passed: (i: number) => pos(i) < at,
          origin: STATIONS[originOf(g.dir)].name,
          dest: STATIONS[terminusOf(g.dir)].name,
          eta: here !== null ? null : Math.max(0, g.due - g.time),
          kmh: Math.abs(kmh(g)),
          oos: g.oos,
        }
      })
    : null
  let ato = newAto()

  // drag (mouse or one finger) to look around in the cab, or to orbit the train from outside;
  // wheel or two-finger pinch zooms; double-click / double-tap faces forward again
  const pts = new Map<number, { x: number; y: number }>()
  const spread = () => {
    const [a, b] = [...pts.values()]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }
  let pinch = 0
  let lastTap = { t: 0, x: 0, y: 0 }
  canvas.addEventListener('pointerdown', (e) => {
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    canvas.setPointerCapture(e.pointerId)
    if (pts.size === 2) pinch = spread()
    if (e.pointerType === 'mouse') return
    // double-tap: two quick taps close together
    const now = performance.now()
    if (now - lastTap.t < 320 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) {
      world.recenter()
      lastTap.t = 0
    } else lastTap = { t: now, x: e.clientX, y: e.clientY }
  })
  canvas.addEventListener('dblclick', () => world.recenter())
  canvas.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId)
    if (!p) return
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    p.x = e.clientX
    p.y = e.clientY
    if (pts.size === 1) world.look(dx, dy)
    else if (pts.size === 2) {
      const d = spread()
      if (pinch) world.zoom((pinch - d) * 2.5) // fingers apart zooms in, like the wheel scrolling up
      pinch = d
    }
  })
  const endDrag = (e: PointerEvent) => {
    pts.delete(e.pointerId)
    pinch = pts.size === 2 ? spread() : 0
  }
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault()
    world.zoom(e.deltaY)
  }, { passive: false })
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  const sound = new Sound()
  let mode: 'start' | 'running' | 'paused' | 'ended' = 'start'
  let raf = 0
  let last = performance.now()
  let beepT = 0
  let endT = 0
  /** The trip whose summary has been shown (one per trip) */
  let endShown = 0
  let W = 0
  let H = 0
  let dpr = 1
  /** Share of the screen's full resolution the 3D view is drawn at, set by how fast this computer is */
  let detail = 1

  function resize() {
    dpr = Math.min(2, window.devicePixelRatio || 1) * detail
    W = window.innerWidth
    H = window.innerHeight
    world.resize(W, H, dpr)
  }
  resize()

  // ---------- overlay screens ----------

  // the search box over the Vande Bharat's trains: every word typed has to be in a train's name, number or stops
  overlay.addEventListener('input', (e) => {
    if (!(e.target instanceof HTMLInputElement) || !e.target.classList.contains('line-find')) return
    const want = e.target.value.toLowerCase().split(/\s+/).filter(Boolean)
    for (const a of overlay.querySelectorAll<HTMLElement>('.line-pick a')) a.hidden = !want.every((t) => a.dataset.find!.includes(t))
  })
  function showStart() {
    mode = 'start'
    overlay.hidden = false
    if (passenger) {
      overlay.innerHTML = words(`
      <div class="ov-card">
        <div class="ov-badge">${esc(LINE.name)} · Passenger</div>
        <h1>Ride ${esc(CITY.brand)}</h1>
        ${linePicker}
        <p class="ov-sub">Take a seat on the ${esc(LINE.name)} from <b>${esc(STATIONS[0].name)}</b> to <b>${esc(STATIONS[terminusOf(1)].name)}</b> and back.
        The train drives itself (ATO): sit back, look out of the window and listen to the announcements.</p>
        ${LINE.status ? `<p class="ov-depots">🚧 ${esc(LINE.status)}</p>` : ''}
        ${depotNote}
        <div class="touch-help">
          <div><b>Drag</b> to look around · <b>Pinch</b> to zoom · <b>Double-tap</b> to look ahead</div>
          <div>Use the buttons along the bottom: <b>View</b>, language, sound, <b>Pause</b> and your <b>📱 Phone</b></div>
        </div>
        <div class="keys">
          <div><b>Drag</b> to look around · <b>Scroll</b> to zoom · <b>Double-click</b> / <kbd>F</kbd> to look ahead</div>
          <div><kbd>A</kbd><kbd>D</kbd> Turn your head (hold)</div>
          <div><kbd>C</kbd> Change view: inside the coach / chase / side</div>
          <div><kbd>L</kbd> Announcements: ${CITY.langName} + English / ${CITY.langName} / English</div>
          <div><kbd>M</kbd> Mute &nbsp; <kbd>P</kbd> Pause</div>
          <div><kbd>N</kbd> Take out your phone: live trip, camera, messages, music, games</div>
        </div>
        <button class="primary" data-ov="start">Board the train</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
      return
    }
    overlay.innerHTML = words(`
      <div class="ov-card">
        <div class="ov-badge">${esc(LINE.name)}</div>
        <h1>${esc(CITY.brand)} Driver</h1>
        ${linePicker}
        ${LINE.status ? `<p class="ov-depots">🚧 ${esc(LINE.status)}</p>` : ''}
        ${depotNote}
        <p class="ov-sub">Take the train from <b>${esc(STATIONS[0].name)}</b> to <b>${esc(STATIONS[terminusOf(1)].name)}</b>, change ends and drive it back.
        ${LINE.water ? `Come alongside on the mark at every terminal, keep to ${LINE_MAX} km/h and stay on schedule.` : 'Stop on the mark at every platform, keep under the speed limits, obey signals and stay on schedule.'}</p>
        <div class="touch-help">
          <div><b>Hold BRAKE</b> to brake · <b>▲ / ▼ Knob</b> or turn the dial: N → D (drive) → S (speed)</div>
          <div><b>Doors</b> at the stop mark · <b>EB</b> emergency brake · <b>Rev</b> to back up when stopped</div>
          <div><b>Drag</b> to look around · <b>Pinch</b> to zoom · <b>Double-tap</b> to face forward</div>
          <div><b>❚❚ Pause</b> and the announcement language are at the top right</div>
        </div>
        <div class="keys">
          <div><kbd>B</kbd> Hold to brake (or hold the BRAKE button)</div>
          <div><kbd>↑</kbd><kbd>W</kbd> Knob up: N → D (drive) → S (speed)</div>
          <div><kbd>↓</kbd><kbd>S</kbd> Knob down: S → D → N</div>
          <div><kbd>Space</kbd> Open / close doors</div>
          <div><kbd>E</kbd> Emergency brake</div>
          <div><kbd>R</kbd> Knob to R / back to N (when stopped)</div>
          <div><kbd>O</kbd> Out of service: no stops, no points, up to ${OOS_MAX} km/h</div>
          <div><kbd>C</kbd> Change camera</div>
          <div><kbd>A</kbd><kbd>D</kbd> Rotate view (hold) · <kbd>F</kbd> face forward</div>
          <div><b>Drag</b> to look around / orbit the train · <b>Scroll</b> to zoom · <b>Double-click</b> to reset</div>
          <div><kbd>H</kbd> Horn &nbsp; <kbd>M</kbd> Mute &nbsp; <kbd>P</kbd> Pause</div>
          <div><kbd>V</kbd> Wipers on / off &nbsp; <kbd>G</kbd> Lights on / off</div>
          <div><kbd>L</kbd> Announcements: ${CITY.langName} + English / ${CITY.langName} / English</div>
        </div>
        <p class="ov-tip">You're in the driver's seat — ${touch ? 'drag' : 'hold <b>A</b>/<b>D</b> or drag'} to rotate the view. Tip: watch the <b>STOP AT</b> distance and hold <b>BRAKE</b> when the BRAKE lamp lights up.</p>
        <button class="primary" data-ov="start">Start driving</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
  }

  function showPause() {
    mode = 'paused'
    overlay.hidden = false
    overlay.innerHTML = words(`
      <div class="ov-card">
        <h1>Paused</h1>
        <button class="primary" data-ov="resume">Resume</button>
        <button class="secondary" data-ov="restart">${passenger ? 'Start the journey again' : 'Restart run'}</button>
        <button class="secondary" data-ov="graphics">${graphicsLabel()}</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
  }

  /** Trip summary at a terminus. The game carries on: the train changes ends and runs back. */
  function showEnd() {
    mode = 'ended'
    endShown = g.trip
    const here = STATIONS[terminusOf(g.dir)].name
    const back = STATIONS[originOf(g.dir)].name
    // this trip only: the clock and the score run on from one trip to the next
    const tripStops = Math.abs(terminusOf(g.dir) - g.tripFrom.station)
    const tripTime = g.time - g.tripFrom.time
    const tripScore = g.score - g.tripFrom.score
    if (passenger) {
      overlay.hidden = false
      overlay.innerHTML = words(`
      <div class="ov-card">
        <div class="ov-badge">Arrived at ${esc(here)}</div>
        <h1>${CITY.text.thankYou} · Thank you</h1>
        <p class="ov-sub">Thank you for travelling with ${esc(CITY.brand)}. Journey time ${fmtTime(tripTime)} over ${tripStops} stop${tripStops === 1 ? '' : 's'}.</p>
        <button class="primary" data-ov="resume">Stay on board · ride back to ${esc(back)}</button>
        <button class="secondary" data-ov="restart">Ride again from the start</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
      return
    }
    const max = tripStops * 400
    const stars = tripScore >= max * 0.8 ? 3 : tripScore >= max * 0.5 ? 2 : tripScore >= max * 0.2 ? 1 : 0
    const rows = g.results
      .map((r) => {
        const time = r.missed ? '—' : Math.abs(r.timeDelta) <= 5 ? 'on time' : `${Math.abs(Math.round(r.timeDelta))} s ${r.timeDelta > 0 ? 'late' : 'early'}`
        const stop = r.missed ? 'Missed' : `${r.grade} (${Math.abs(r.error).toFixed(1)} m)`
        const pts = r.accPts + r.timePts - r.penalties
        return `<tr><td>${esc(r.station)}</td><td>${stop}</td><td>${time}</td><td class="${pts >= 0 ? 'pos' : 'neg'}">${pts >= 0 ? '+' : ''}${pts}</td></tr>`
      })
      .join('')
    overlay.hidden = false
    overlay.innerHTML = words(`
      <div class="ov-card wide">
        <div class="ov-badge">Trip ${g.trip} · arrived at ${esc(here)}</div>
        <div class="stars">${'★'.repeat(stars)}<span>${'★'.repeat(3 - stars)}</span></div>
        <h1>${tripScore} points</h1>
        <p class="ov-sub">${g.trip > 1 ? `${g.score} points in all · ` : ''}${g.passengers} passengers carried · journey time ${fmtTime(tripTime)}</p>
        <table class="results"><thead><tr><th>Station</th><th>Stop</th><th>Timing</th><th>Points</th></tr></thead><tbody>${rows}</tbody></table>
        <button class="primary" data-ov="resume">Change ends · drive back to ${esc(back)}</button>
        <button class="secondary" data-ov="restart">Restart from ${esc(STATIONS[0].name)}</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
  }

  function start() {
    sound.start()
    checkLocalVoice()
    overlay.hidden = true
    mode = 'running'
  }

  function restart() {
    g = newGame()
    ato = newAto()
    endT = 0
    endShown = 0
    boarded = { station: g.dwell!.station, trip: g.trip, time: g.time }
    start()
  }

  // ---------- getting off at any station (passengers) ----------

  /** The station the passenger can get off at right now: the train is standing there with its doors open */
  function alightHere(): number | null {
    if (!passenger || mode !== 'running' || !g.dwell || g.oos || g.doors === 'closed') return null
    const i = g.dwell.station
    // not where you've only just got on
    if (i === boarded.station && g.trip === boarded.trip) return null
    return i
  }

  function showAlight() {
    const i = alightHere()
    if (i === null) return
    mode = 'paused'
    const here = STATIONS[i].name
    const from = STATIONS[boarded.station].name
    // out to the end of the first trip, any whole trips since, then from where this one started
    const trips = g.trip - boarded.trip
    const firstEnd = terminusOf(trips % 2 ? (-g.dir as Dir) : g.dir)
    const stops = trips ? Math.abs(firstEnd - boarded.station) + (trips - 1) * (STATIONS.length - 1) + Math.abs(i - originOf(g.dir)) : Math.abs(i - boarded.station)
    const dirs = ([1, -1] as Dir[]).filter((d) => (d > 0 ? i < STATIONS.length - 1 : i > 0))
    const xfers = interchanges(i)
    overlay.hidden = false
    overlay.innerHTML = words(`
      <div class="ov-card">
        <div class="ov-badge">Got off at ${esc(here)}</div>
        <h1>${CITY.text.thankYou} · Thank you</h1>
        <p class="ov-sub">You rode the ${esc(LINE.name)} ${stops} stop${stops === 1 ? '' : 's'} from <b>${esc(from)}</b> to <b>${esc(here)}</b> in ${fmtTime(g.time - boarded.time)}. Where next?</p>
        <div class="xfer-opts">${dirs
          .map((d) => {
            const end = STATIONS[d > 0 ? STATIONS.length - 1 : 0]
            const next = STATIONS[i + d]
            return `<button class="xfer-opt" data-ov="board:${i}:${d}" style="--c:${LINE.accent};--ci:${LINE.ink}"><b>${esc(LINE.name)}</b><span>next train towards ${esc(end.name)}</span><small>next: ${esc(next.name)}</small></button>`
          })
          .join('')}${xfers
          .flatMap(({ line: l, station: j }) =>
            ([1, -1] as Dir[])
              .filter((d) => (d > 0 ? j < l.stations.length - 1 : j > 0))
              .map((d) => {
                const end = l.stations[d > 0 ? l.stations.length - 1 : 0]
                return `<button class="xfer-opt" data-ov="xfer:${l.id}:${j}:${d}" style="--c:${l.accent};--ci:${l.ink}"><b>${esc(l.name)}</b><span>towards ${esc(end.name)}</span><small>next: ${esc(l.stations[j + d].name)}</small></button>`
              }),
          )
          .join('')}</div>
        <button class="secondary" data-ov="resume">Stay on this train</button>
        <button class="secondary" data-ov="restart">Ride again from ${esc(STATIONS[0].name)}</button>
        <a href="#/${passenger ? 'play' : 'ride'}/${line}" class="ov-link">${passenger ? 'Drive the train instead →' : 'Ride as a passenger instead →'}</a>
      </div>`)
  }

  /** Wait on the platform for the next train in direction d and board it */
  function boardAt(i: number, d: Dir) {
    g = newGame({ station: i, dir: d })
    ato = newAto()
    endT = 0
    endShown = 0
    boarded = { station: i, trip: g.trip, time: g.time }
    fade.classList.remove('on')
    void fade.offsetWidth
    fade.classList.add('on')
    start()
    say(g, `Boarded at ${STATIONS[i].name} · towards ${STATIONS[terminusOf(d)].name}`, 'good')
    sound.announce(announcement('bound', i, d), 1.5)
    phone?.notify('metro', CITY.brand, `Welcome aboard · towards ${STATIONS[terminusOf(d)].name}`)
  }

  overlay.addEventListener('click', (e) => {
    const act = (e.target as HTMLElement).closest<HTMLElement>('[data-ov]')?.dataset.ov
    if (act === 'start' || act === 'resume') start()
    else if (act === 'restart') restart()
    else if (act === 'graphics') {
      setGraphics(graphics === 'high' ? 'low' : 'high')
      prefs.graphics = graphics
      overlay.querySelector('[data-ov="graphics"]')!.textContent = graphicsLabel()
    }
    else if (act?.startsWith('xfer:')) changeLine(act)
    else if (act?.startsWith('board:')) {
      const [, i, d] = act.split(':')
      boardAt(Number(i), Number(d) as Dir)
    }
  })

  // ---------- controls ----------

  function act(a: string) {
    if (mode !== 'running') return
    if (a === 'up') stepLever(g, 1)
    else if (a === 'down') stepLever(g, -1)
    else if (a === 'doors') {
      // at the terminus, show the trip summary before the train changes ends
      if (g.finished && endShown !== g.trip && g.doors === 'open') showEnd()
      else toggleDoors(g)
    }
    else if (a === 'eb') emergency(g)
    else if (a === 'oos') setOutOfService(g, !g.oos)
    else if (a === 'rev') setLever(g, leverOf(g) === 'R' ? 'N' : 'R')
    else if (a === 'horn') sound.horn()
    else if (a === 'wiper') {
      world.wipersOn = !world.wipersOn
      say(g, world.wipersOn ? 'Wipers on' : 'Wipers off', 'info')
    } else if (a === 'lights') {
      world.lightsOn = !world.lightsOn
      say(g, world.lightsOn ? 'Lights on' : 'Lights off', 'info')
    }
    else if (a === 'cam') say(g, CAM_LABELS[world.cycleCamera()], 'info')
    else if (a === 'center') world.recenter()
  }

  $('.buttons').addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-act]')
    if (!b) return
    e.preventDefault()
    if (b.dataset.act === 'more') {
      // small screens show only the main controls; the rest fold away behind this
      const open = consoleEl.classList.toggle('more')
      b.setAttribute('aria-expanded', String(open))
      b.textContent = open ? '✕ Less' : '⋯ More'
      return
    }
    act(b.dataset.act!)
  })
  $('#lamp-sound').addEventListener('click', () => sound.setMuted(!sound.muted))
  $('#drv-tools').addEventListener('click', (e) => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-tool]')?.dataset.tool
    if (mode !== 'running') return
    if (a === 'pause') showPause()
    else if (a === 'lang') cycleLangs()
    else if (a === 'xfer') showTransfer()
  })

  // ---------- passenger bar ----------
  const rideLang = $('#ride-lang')
  const rideSound = $('#ride-sound')
  function rideAct(a: string) {
    if (a === 'pause') return mode === 'running' ? showPause() : undefined
    if (mode !== 'running') return
    if (a === 'cam') {
      const cam = world.cycleCamera()
      rideView.textContent = CAM_LABELS[cam]
      rideView.hidden = false
      clearTimeout(rideViewT)
      rideViewT = window.setTimeout(() => (rideView.hidden = true), 1800)
    } else if (a === 'lang') cycleLangs()
    else if (a === 'sound') sound.setMuted(!sound.muted)
    else if (a === 'center') world.recenter()
    else if (a === 'phone') phone?.toggle()
    else if (a === 'xfer') showTransfer()
    else if (a === 'alight') showAlight()
  }
  const rideView = document.createElement('div')
  rideView.className = 'ride-view'
  rideView.hidden = true
  app.querySelector('.game')!.append(rideView)
  if (phone) {
    app.querySelector('.game')!.append(phone.el)
    phone.button = $('.ride-phone')
  }
  let rideViewT = 0

  // ---------- FPS counter (F2 hides / shows it) ----------
  const fpsEl = document.createElement('div')
  fpsEl.className = 'fps'
  fpsEl.hidden = prefs.fpsHidden ?? touch // no FPS readout on phones unless asked for (F2)
  app.querySelector('.game')!.append(fpsEl)
  let fpsFrames = 0
  let fpsT = 0
  let fpsLast = performance.now()
  let slowT = 0
  let smoothT = 0
  /** Finest detail worth trying: lowered when going back up to it turned out too slow */
  let detailMax = 1
  let raisedAt = -Infinity
  /** Draws fewer pixels while frames are slow, and more again once they have been smooth for a while */
  function adaptDetail(fps: number): boolean {
    const full = Math.min(2, window.devicePixelRatio || 1)
    // never below one pixel per point, or three quarters of one on low graphics
    const least = Math.min(1, (graphics === 'high' ? 1 : 0.75) / full)
    const now = performance.now()
    let next = detail
    if (fps < 45) {
      smoothT = 0
      if (now - raisedAt < 5000) detailMax = Math.max(least, detail * 0.85)
      next = Math.max(least, detail * (fps < 25 ? 0.7 : 0.85))
    } else if (fps > 56) {
      smoothT += fpsT
      if (smoothT > 6000) {
        smoothT = 0
        next = Math.min(detailMax, detail / 0.85)
        if (next > detail) raisedAt = now
      }
    } else smoothT = 0
    if (Math.abs(next - detail) < 0.01) return false
    const down = next < detail
    detail = next
    resize()
    return down
  }
  function tickFps(now: number) {
    fpsFrames++
    fpsT = now - fpsLast
    if (fpsT < 500) return
    const fps = (fpsFrames * 1000) / fpsT
    const coarser = fpsT < 1500 ? adaptDetail(fps) : false
    // still too slow at the coarsest detail, and nobody has chosen: drop to low graphics
    if (!coarser && graphics === 'high' && prefs.graphics === null && fpsT < 1500) {
      slowT = fps < 28 ? slowT + fpsT : 0
      if (slowT > 1200) {
        setGraphics('low')
        prefs.graphics = 'low'
        const button = overlay.querySelector('[data-ov="graphics"]')
        if (button) button.textContent = graphicsLabel()
        say(g, 'Graphics set to low to keep things smooth (change it in Pause)', 'info')
      }
    }
    fpsEl.textContent = `${Math.round(fps)} FPS · ${(fpsT / fpsFrames).toFixed(1)} ms`
    fpsEl.dataset.level = fps >= 50 ? 'good' : fps >= 30 ? 'ok' : 'bad'
    fpsFrames = 0
    fpsLast = now
  }
  function onFpsKey(e: KeyboardEvent) {
    if (e.key !== 'F2') return
    fpsEl.hidden = !fpsEl.hidden
    prefs.fpsHidden = fpsEl.hidden
  }
  window.addEventListener('keydown', onFpsKey)
  $('#ride-bar').addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-ride]')
    if (b) rideAct(b.dataset.ride!)
  })

  // ---------- announcements: local language + English, captioned ----------
  const caption = $('#caption')
  sound.onCaption = (line) => {
    caption.hidden = !line
    if (!line) return
    caption.textContent = line.text
    caption.className = `caption ${line.lang}`
  }
  const LANG_MODES: { langs: Lang[]; label: string; short: string }[] = [
    { langs: [CITY.lang, 'en'], label: `${CITY.langName} + English`, short: `${CITY.langShort} + En` },
    { langs: [CITY.lang], label: `${CITY.langName} only`, short: CITY.langName },
    { langs: ['en'], label: 'English only', short: 'En' },
  ]
  let langMode = prefs.announce
  sound.langs = LANG_MODES[langMode].langs
  function cycleLangs() {
    langMode = (langMode + 1) % LANG_MODES.length
    sound.langs = LANG_MODES[langMode].langs
    prefs.announce = langMode
    say(g, `Announcements: ${LANG_MODES[langMode].label}`, 'info')
  }
  // let the driver know once if the system has no voice for the local language (captions still show)
  let knChecked = false
  const langEn = CITY.langEn
  const checkLocalVoice = () => {
    if (knChecked || typeof speechSynthesis === 'undefined' || !speechSynthesis.getVoices().length) return
    knChecked = true
    if (!sound.voiceFor(CITY.lang)) say(g, `No ${langEn} voice on this device: ${langEn} announcements are shown as captions`, 'warn')
  }
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.addEventListener('voiceschanged', checkLocalVoice)

  // ---------- BRAKE: applied only while held ----------
  const brakeBtn = $('[data-hold="brake"]')
  const brake = (on: boolean) => setBrake(g, on)
  const lever = (l: (typeof LEVER)[number]) => setLever(g, l)
  brakeBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    brakeBtn.setPointerCapture(e.pointerId)
    if (mode === 'running') brake(true)
  })
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) brakeBtn.addEventListener(ev, () => brake(false))
  const onBrakeKey = (e: KeyboardEvent) => {
    if (passenger || e.key.toLowerCase() !== 'b' || typing(e)) return
    brake(e.type === 'keydown' && mode === 'running' && !shortcut(e))
  }
  /** Keys let go while another window has the keyboard are never reported: let go of everything */
  const releaseBrake = () => {
    brake(false)
    held.clear()
    applyTurn()
  }
  window.addEventListener('keydown', onBrakeKey)
  window.addEventListener('keyup', onBrakeKey)
  window.addEventListener('blur', releaseBrake)

  // ---------- notch knob: click or drag to turn ----------
  const knob = $('#hud-notches')
  function knobTo(e: PointerEvent) {
    if (mode !== 'running') return
    const r = knob.getBoundingClientRect()
    const deg = (Math.atan2(e.clientX - (r.left + r.width / 2), -(e.clientY - (r.top + r.height / 2))) * 180) / Math.PI
    if (Math.abs(deg) > 140) return // below the knob, S and EB would be a hair's breadth apart
    const i = Math.max(0, Math.min(LEVER.length - 1, Math.round(deg / KNOB_STEP) + 2))
    if (LEVER[i] !== leverOf(g)) lever(LEVER[i])
  }
  knob.addEventListener('pointerdown', (e) => {
    e.preventDefault()
    knob.setPointerCapture(e.pointerId)
    knobTo(e)
  })
  knob.addEventListener('pointermove', (e) => {
    if (knob.hasPointerCapture(e.pointerId)) knobTo(e)
  })

  function onKey(e: KeyboardEvent) {
    if (typing(e) || shortcut(e)) return
    const k = e.key.toLowerCase()
    // a button or link chosen with Tab on an overlay: let the key press it
    if ((k === 'enter' || k === ' ') && !overlay.hidden && (e.target as HTMLElement | null)?.closest?.('.overlay a, .overlay button')) return
    if (['arrowup', 'arrowdown', ' ', 'spacebar'].includes(k)) e.preventDefault()
    if (e.repeat) return
    if (mode === 'start') {
      if (k === 'enter' || k === ' ') start()
      return
    }
    if (k === 'p' || k === 'escape') {
      if (mode === 'running') showPause()
      else if (mode === 'paused') start()
      return
    }
    if (k === 'm') return sound.setMuted(!sound.muted)
    if (k === 'l') return cycleLangs()
    if (k === 't') return showTransfer()
    if (passenger) {
      if (k === 'c') rideAct('cam')
      else if (k === 'f') world.recenter()
      else if (k === 'g') showAlight()
      return
    }
    const map: Record<string, string> = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', ' ': 'doors', e: 'eb', r: 'rev', h: 'horn', v: 'wiper', g: 'lights', c: 'cam', f: 'center', o: 'oos' }
    if (map[k]) act(map[k])
  }
  // hold A / D (or Q / ← → with Shift) or the Rotate buttons to turn your head
  const held = new Set<string>()
  const applyTurn = () => world.turn((held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0))
  const turnKeys: Record<string, string> = { a: 'left', q: 'left', d: 'right' }
  function onTurnDown(e: KeyboardEvent) {
    if (typing(e) || shortcut(e)) return
    const dir = turnKeys[e.key.toLowerCase()]
    if (!dir || mode !== 'running') return
    held.add(dir)
    applyTurn()
  }
  function onTurnUp(e: KeyboardEvent) {
    if (e.key === 'Meta') return releaseBrake() // macOS doesn't report other keys let go while ⌘ is down
    const dir = turnKeys[e.key.toLowerCase()]
    if (!dir) return
    held.delete(dir)
    applyTurn()
  }
  window.addEventListener('keydown', onTurnDown)
  window.addEventListener('keyup', onTurnUp)
  const btns = $('.buttons')
  btns.addEventListener('pointerdown', (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-hold]')
    if (!b) return
    held.add(b.dataset.hold!)
    applyTurn()
    b.setPointerCapture(e.pointerId)
  })
  const release = (e: PointerEvent) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-hold]')
    if (!b) return
    held.delete(b.dataset.hold!)
    applyTurn()
  }
  btns.addEventListener('pointerup', release)
  btns.addEventListener('pointercancel', release)

  window.addEventListener('keydown', onKey)
  window.addEventListener('resize', resize)

  // ---------- HUD ----------

  const el = {
    next: $('#hud-next'),
    local: $('#hud-local'),
    cap: $('#hud-cap'),
    clock: $('#hud-clock'),
    clock2: $('#hud-clock2'),
    due: $('#hud-due'),
    stopName: $('#hud-stopname'),
    dist: $('#hud-dist'),
    bar: $('#hud-bar'),
    limit: $('#hud-limit'),
    nextLimit: $('#hud-nextlimit'),
    stopLbl: $('#hud-stoplbl'),
    src: $('#hud-src'),
    dest: $('#hud-dest'),
    score: $('#hud-score'),
    pax: $('#hud-pax'),
    doors: $('#lamp-doors'),
    signal: $('#lamp-signal'),
    brake: $('#lamp-brake'),
    atp: $('#lamp-atp'),
    rev: $('#lamp-rev'),
    snd: $('#lamp-sound'),
  }
  const stops = [...app.querySelectorAll<HTMLElement>('.route .stop')]
  const routeEl = $('#hud-route')
  const trainIcon = $('#hud-train')
  /** Centre of a station dot, in px from the route display's left edge */
  const dotX = (i: number, r: DOMRect) => {
    const d = stops[i].querySelector('i')!.getBoundingClientRect()
    return d.left + d.width / 2 - r.left
  }
  const chevs = [...app.querySelectorAll<HTMLElement>('.route .chev')]
  const notchEls = [...app.querySelectorAll<HTMLElement>('#hud-notches span')]
  const knobDial = $('#knob-dial')
  const oosBtn = $('[data-act="oos"]')
  const wiperBtn = $('[data-act="wiper"]')
  const lightsBtn = $('[data-act="lights"]')
  const cache = new Map<HTMLElement, string>()
  const text = (e: HTMLElement, t: string) => {
    if (cache.get(e) !== t) {
      cache.set(e, t)
      e.textContent = t
    }
  }
  const lamp = (e: HTMLElement, cls: string) => {
    const c = `lamp ${cls}`
    if (e.className !== c) e.className = c
  }
  let toastSig = ''

  /** Position of a station in the order this trip visits them */
  const pos = (i: number) => (g.dir > 0 ? i : STATIONS.length - 1 - i)

  function hud() {
    const st = STATIONS[g.target]
    const dist = distToStop(g)
    const speed = kmh(g)
    const lim = speedLimit(g)
    const term = terminusOf(g.dir)

    const shown = g.dwell ? STATIONS[g.dwell.station] : st
    if (g.oos) {
      text(el.cap, words('This train is'))
      text(el.local, CITY.text.outOfService)
      text(el.next, 'Out of service')
    } else {
      text(el.cap, words(g.dwell ? 'This station' : 'Next station'))
      text(el.local, shown.local)
      text(el.next, shown.name)
    }
    text(el.src, STATIONS[originOf(g.dir)].name)
    text(el.dest, g.oos ? 'Out of service' : STATIONS[term].name)
    oosBtn.classList.toggle('on', g.oos)
    wiperBtn.classList.toggle('on', world.wipersOn)
    lightsBtn.classList.toggle('on', world.lightsOn)
    routeEl.classList.toggle('down', g.dir < 0)
    text(el.clock, fmtTime(g.time))
    const now = new Date()
    text(el.clock2, `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`)
    if (g.oos) text(el.due, 'Not in service')
    else if (g.dwell || mode === 'start') text(el.due, g.dwell?.station === originOf(g.dir) ? 'Departure' : 'At platform')
    else {
      const rem = Math.round(g.due - g.time)
      text(el.due, rem >= 0 ? `Due in ${rem} s` : `${-rem} s late`)
    }
    el.due.className = !g.oos && !g.dwell && g.time > g.due + 5 ? 'late' : ''

    const at = pos(g.target)
    stops.forEach((s, i) => {
      const cls = `stop${pos(i) < at ? ' done' : ''}${i === g.target && g.dwell?.station !== originOf(g.dir) ? ' next' : ''}${g.dwell && i === g.dwell.station ? ' here' : ''}`
      if (s.className !== cls) s.className = cls
    })
    chevs.forEach((c, j) => {
      // chevron j lies between stations j and j+1; it's behind us once we're past its far end
      const far = pos(g.dir > 0 ? j + 1 : j)
      const cls = `chev${far < at || (g.dwell && far <= pos(g.dwell.station)) ? ' done' : ''}`
      if (c.className !== cls) c.className = cls
    })
    // train symbol rides along the arrows: at the platform while dwelling, else between the two stations
    {
      const r = routeEl.getBoundingClientRect()
      let px: number
      if (g.dwell) px = dotX(g.dwell.station, r)
      else {
        const a = Math.max(0, Math.min(STATIONS.length - 1, g.target - g.dir))
        const xa = stopMark(a, g.dir)
        const span = stopMark(g.target, g.dir) - xa
        const f = span !== 0 ? Math.max(0, Math.min(1, (g.x - xa) / span)) : 1
        px = dotX(a, r) + (dotX(g.target, r) - dotX(a, r)) * f
      }
      trainIcon.style.transform = `translateX(${px.toFixed(1)}px) translateX(-50%)`
      trainIcon.classList.toggle('moving', g.v !== 0)
    }

    text(el.stopLbl, g.oos ? 'NON-STOP TO' : 'STOP AT')
    if (g.oos) {
      // out of service the screen counts down to the terminus, where the train changes ends
      const dt = (stopMark(term, g.dir) - g.x) * g.dir
      text(el.stopName, STATIONS[term].name)
      text(el.dist, `${dt < 30 ? dt.toFixed(1) : Math.round(dt)} m`)
      el.bar.style.width = `${Math.max(0, Math.min(100, (1 - dt / 1000) * 100))}%`
    } else text(el.stopName, st.name)
    if (g.oos) {
      /* shown above */
    } else if (g.dwell) {
      text(el.dist, LINE.water ? 'AT JETTY' : 'AT PLATFORM')
      el.bar.style.width = '100%'
    } else {
      text(el.dist, dist >= 0 ? `${dist < 30 ? dist.toFixed(1) : Math.round(dist)} m` : `OVERSHOT ${(-dist).toFixed(1)} m`)
      el.bar.style.width = `${Math.max(0, Math.min(100, (1 - dist / 400) * 100))}%`
    }
    el.dist.className = !g.dwell && Math.abs(dist) <= 0.5 && g.v === 0 ? 'perfect' : dist < 0 ? 'neg' : ''
    text(el.limit, String(lim))
    const nl = nextLimit(g)
    text(el.nextLimit, nl ? `→ ${nl.kmh} in ${Math.round(nl.dist)} m` : '')

    text(el.score, g.oos ? `${g.score} · OOS` : String(g.score))
    text(el.pax, String(g.passengers))

    const lever = leverOf(g)
    const knobState = { EB: 'eb', R: 'rev', N: '', D: 'power', S: 'speed' }[lever] + (g.brake && lever !== 'EB' ? ' braking' : '')
    brakeBtn.classList.toggle('held', g.brake)
    notchEls.forEach((n) => {
      const cls = n.dataset.n === lever ? `on ${knobState}` : ''
      if (n.className !== cls) n.className = cls
    })
    const knobCls = `panel knob ${knobState}`
    if (knob.className !== knobCls) knob.className = knobCls
    knobDial.style.setProperty('--rot', `${(LEVER.indexOf(lever) - 2) * KNOB_STEP}deg`)

    lamp(el.doors, g.doors === 'closed' ? 'green' : 'amber blink')
    text(el.doors, g.doors === 'closed' ? 'DOORS SHUT' : 'DOORS OPEN')
    const sig = nextSignal(g)
    lamp(el.signal, sig ? (sig.red ? 'red' : 'green') : '')
    // service brake 1.0 m/s², plus the distance covered while it builds up (jerk-limited)
    const stopDist = (g.v * g.v) / 2 + g.v * 0.65
    const brakeDist = g.oos ? (stopMark(term, g.dir) - g.x) * g.dir : dist
    const brakeNow = !g.dwell && g.v > 1 && brakeDist > -2 && stopDist >= brakeDist - 12
    lamp(el.brake, brakeNow ? 'amber blink' : '')
    lamp(el.atp, g.atp ? 'red blink' : g.overspeed ? 'amber' : '')
    lamp(el.rev, g.reverse ? 'amber' : '')
    lamp(el.snd, sound.muted ? '' : 'green')

    // toasts
    const sig2 = g.msgs.map((m) => m.id).join(',')
    if (sig2 !== toastSig) {
      toastSig = sig2
      toasts.innerHTML = g.msgs.map((m) => `<div class="toast ${m.kind}" data-id="${m.id}">${esc(m.text)}</div>`).join('')
    }
    toasts.querySelectorAll<HTMLElement>('.toast').forEach((t) => {
      const m = g.msgs.find((x) => x.id === Number(t.dataset.id))
      if (m) t.style.opacity = String(Math.min(1, (4 - m.age) / 0.6))
    })

    {
      const x = transferHere()
      const label = x.length ? `🔀 Change to ${xferNames(x)}` : ''
      text(rideXfer, label)
      rideXfer.hidden = !label || mode !== 'running'
      if (x[0]) rideXfer.style.setProperty('--x', x[0].line.accent)
      text(drvXfer, x.length ? `⇄ ${xferNames(x)}` : '')
      drvXfer.hidden = passenger || !x.length
      if (x[0]) drvXfer.style.setProperty('--x', x[0].line.accent)
      text(drvLang, `🔊 ${small.matches ? LANG_MODES[langMode].short : LANG_MODES[langMode].label}`)
      const off = alightHere()
      text(rideAlight, off === null ? '' : `🚶 Get off at ${STATIONS[off].name}`)
      rideAlight.hidden = off === null
    }
    if (passenger) {
      text(rideLang, `🔊 ${small.matches ? LANG_MODES[langMode].short : LANG_MODES[langMode].label}`)
      text(rideSound, small.matches ? (sound.muted ? '🔇' : '🔈') : sound.muted ? '🔇 Sound off' : '🔈 Sound on')
    }
    text(prompt, passenger ? '' : promptText(speed))
    prompt.hidden = !prompt.textContent

    drawSpeedo(sctx, speed, lim, g.overspeed, LINE.water ? (g.oos ? OOS_MAX + 5 : LINE_MAX + 6) : g.oos ? OOS_MAX + 10 : LINE.vande ? LINE_MAX + 20 : 90)
  }

  function promptText(speed: number): string {
    return words(promptFor(speed))
  }

  function promptFor(speed: number): string {
    if (mode !== 'running') return ''
    if (g.atp) return `${g.atp} — emergency stop`
    if (g.dwell?.done && g.dwell.station === terminusOf(g.dir) && g.doors !== 'closed')
      return `${touch ? 'Tap DOORS' : 'Press SPACE'} to close the doors — the train changes ends for ${STATIONS[originOf(g.dir)].name}`
    if (g.dwell && transferHere().length && g.doors !== 'closed')
      return `${g.dwell.done ? `Close the doors (${touch ? 'DOORS' : 'SPACE'}) to go on` : 'Passengers boarding…'} · ${touch ? 'tap ⇄ at the top' : 'press T'} to change to ${transferHere().length > 2 ? '' : 'the '}${xferNames(transferHere())}`
    if (g.dwell) {
      if (!g.dwell.done) return g.dwell.station === originOf(g.dir) ? 'Passengers boarding… get ready' : 'Passengers boarding…'
      if (g.doors === 'open') return touch ? 'Tap DOORS to close the doors' : 'Press SPACE to close the doors'
      return ''
    }
    const sig = nextSignal(g)
    if (sig?.red && sig.dist < 350) return speed > 0 ? 'Red signal ahead — stop before it' : 'Waiting for the signal to clear…'
    if (g.oos) {
      const left = (stopMark(terminusOf(g.dir), g.dir) - g.x) * g.dir
      if (g.v === 0 && Math.abs(left) <= 40 && effectiveNotch(g) <= 0) return 'Changing ends…'
      if (g.v === 0 && Math.abs(left) <= 40) return 'Turn the knob to N to change ends'
      if (g.v === 0 && g.notch <= 0) return 'Out of service — turn the knob to D or S'
      return ''
    }
    if (g.v === 0 && g.doors === 'closed') {
      const err = -distToStop(g)
      if (isAligned(g)) return touch ? 'Tap DOORS to open the doors' : 'Press SPACE to open the doors'
      if (err > 0 && err < 60) return `Overshot by ${err.toFixed(1)} m — stop, turn to R and back up`
      if (err < 0 && err > PLATFORM_FROM - 30) return `Move forward ${(-err).toFixed(1)} m to the stop mark`
      if (g.notch <= 0) return touch ? 'Turn the knob to D (▲ Knob) to drive' : 'Turn the knob to D (↑ or W) to drive'
    }
    return ''
  }

  // ---------- loop ----------

  function frame(now: number) {
    tickFps(now)
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000))
    last = now

    if (mode === 'running') {
      if (passenger) autoDrive(g, ato, dt)
      const wasX = g.x
      update(g, dt)
      // passing the junction where a depot's ramp leaves the line
      for (const d of depots) if (inOpen(d) && (wasX - d.ramp) * (g.x - d.ramp) < 0) say(g, `Passing ${d.name} · ${d.local}`, 'info')
      const R = LINE.river
      if (R && wasX !== g.x && [R.from, R.to].some((b) => (wasX - b) * (g.x - b) < 0) && g.x > R.from === g.x < R.to) say(g, `Under ${R.name} · ${R.local}`, 'info')
      handleEvents(g.events)
      g.events.length = 0
      if (g.overspeed) {
        beepT -= dt
        if (beepT <= 0) {
          sound.beep()
          beepT = 0.45
        }
      }
      if (g.finished && endShown !== g.trip) {
        endT += dt
        if (endT > 3) showEnd()
      }
    }
    finishFrame(dt)
  }

  function handleEvents(events: readonly string[]) {
      for (const e of events) {
        if (e === 'horn') sound.horn()
        if (e === 'chime') sound.chime()
        else if (e === 'arrive') {
          sound.chime()
          sound.announce(announcement('arrive', g.dwell?.station ?? g.target, g.dir), 1.6)
          phone?.event('arrive')
          if (g.dwell?.station === terminusOf(g.dir)) phone?.event('terminus')
        } else if (e === 'closing') {
          sound.doorBeeps()
          sound.announce(announcement('closing', g.target, g.dir), 0.2)
        } else if (e === 'depart') {
          sound.announce(announcement('depart', g.target, g.dir), 3)
          phone?.event('depart')
        }
        else if (e === 'approach') sound.announce(announcement('approach', g.target, g.dir))
        else if (e === 'uturn') {
          // the driver walks through to the other cab: a short fade covers the move
          fade.classList.remove('on')
          void fade.offsetWidth
          fade.classList.add('on')
          endT = 0
          if (!g.oos) sound.announce(announcement('bound', g.target, g.dir), 2)
        }
        else if (e === 'atp') sound.alarm()
        else if (e === 'signal') sound.beep()
      }
  }

  function finishFrame(dt: number) {
    const effNotch = effectiveNotch(g)
    sound.motor(mode === 'running' ? Math.abs(g.v) : 0, mode === 'running' && effNotch > 0 && g.doors === 'closed', effNotch < 0)

    const topH = pis.getBoundingClientRect().height
    const botH = consoleEl.getBoundingClientRect().height
    prompt.style.bottom = `${botH + 18}px`
    // phones: messages drop below the tools at the top right, captions sit just above the console
    toasts.style.top = `${topH + (small.matches && !passenger ? 54 : 12)}px`
    if (small.matches) {
      caption.style.top = 'auto'
      caption.style.bottom = `${botH + (passenger ? 14 : 66)}px`
    } else {
      caption.style.top = `${topH + 64}px`
      caption.style.bottom = 'auto'
    }
    drvTools.style.top = `${topH + 10}px`
    world.render(g, mode === 'paused' ? 0 : dt, topH, passenger ? botH : 0)
    if (phone) {
      phone.el.style.bottom = `${botH + 14}px`
      phone.el.style.maxHeight = `calc(100% - ${topH + botH + 28}px)`
      phone.tick(dt, canvas) // right after the render, so the camera can read the 3D view
    }
    hud()
    raf = requestAnimationFrame(frame)
  }

  // ---------- changing lines at an interchange ----------
  const rideXfer = $('#ride-xfer')
  const drvXfer = $('#drv-xfer')
  const drvLang = $('#drv-lang')
  const rideAlight = $('#ride-alight')

  /** Lines you can change to right now: only while the train stands at an interchange platform */
  function transferHere() {
    return g.dwell && !g.oos && mode === 'running' ? interchanges(g.dwell.station) : []
  }

  function showTransfer() {
    const opts = transferHere()
    if (!opts.length || !g.dwell) return
    mode = 'paused'
    const here = STATIONS[g.dwell.station].name
    overlay.hidden = false
    overlay.innerHTML = `
      <div class="ov-card">
        <div class="ov-badge">Interchange · ${esc(here)}</div>
        <h1>Change lines</h1>
        <p class="ov-sub">${passenger ? 'Walk across' : `Hand this ${LINE.water ? 'boat' : 'train'} over and walk across`} to the other line's platform at <b>${esc(here)}</b>. Which ${LINE.water || opts.some((o) => o.line.water) ? 'service' : 'train'} do you want to take?</p>
        <div class="xfer-opts">${opts
          .map(({ line: l, station: j }) => {
            const dirs = ([1, -1] as Dir[]).filter((d) => (d > 0 ? j < l.stations.length - 1 : j > 0))
            return dirs
              .map((d) => {
                const end = l.stations[d > 0 ? l.stations.length - 1 : 0]
                const next = l.stations[j + d]
                return `<button class="xfer-opt" data-ov="xfer:${l.id}:${j}:${d}" style="--c:${l.accent};--ci:${l.ink}"><b>${esc(l.name)}</b><span>towards ${esc(end.name)}</span><small>next: ${esc(next.name)}</small></button>`
              })
              .join('')
          })
          .join('')}</div>
        <button class="secondary" data-ov="resume">Stay on the ${esc(LINE.name)}</button>
      </div>`
  }

  function changeLine(act: string) {
    const [, id, j, d] = act.split(':')
    pendingTransfer = { line: id as LineId, role, station: Number(j), dir: Number(d) as Dir, from: LINE.name, phone: phone?.isOpen ?? false }
    fade.classList.remove('on')
    void fade.offsetWidth
    fade.classList.add('on')
    location.hash = `#/${passenger ? 'ride' : 'play'}/${id}`
  }

  if (xfer) {
    // straight onto the platform of the new line: no start screen
    start()
    fade.classList.add('on')
    say(g, `Changed from the ${xfer.from} at ${STATIONS[xfer.station].name}`, 'good')
    sound.announce(announcement('bound', xfer.station, g.dir), 1.5)
    if (xfer.phone) phone?.toggle(true)
    phone?.notify('metro', CITY.brand, `Welcome to the ${LINE.name} · towards ${STATIONS[terminusOf(g.dir)].name}`)
  } else showStart()
  raf = requestAnimationFrame(frame)

  return () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('keydown', onKey)
    window.removeEventListener('keydown', onFpsKey)
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.removeEventListener('voiceschanged', checkLocalVoice)
    sound.onCaption = null
    window.removeEventListener('keydown', onBrakeKey)
    window.removeEventListener('keyup', onBrakeKey)
    window.removeEventListener('blur', releaseBrake)
    window.removeEventListener('keydown', onTurnDown)
    window.removeEventListener('keyup', onTurnUp)
    window.removeEventListener('resize', resize)
    sound.close()
    phone?.dispose()
    world.dispose()
  }
}

interface Transfer {
  line: LineId
  role: Role
  station: number
  dir: Dir
  from: string
  phone?: boolean
}

/** Stateless: nothing is written to browser storage. Settings and line changes live in memory until the tab reloads. */
/** `announce` is which of the language modes: local + English, local, English */
const prefs: { fpsHidden: boolean | null; announce: number; graphics: Quality | null } = { fpsHidden: null, announce: 0, graphics: null }
let pendingTransfer: Transfer | null = null

/** A line change handed over from the previous page, if it was for this line and role */
function takeTransfer(line: LineId, role: Role): Transfer | null {
  const t = pendingTransfer
  pendingTransfer = null
  const n = LINES[line].stations.length
  if (!t || t.line !== line || t.role !== role || !(t.station >= 0 && t.station < n)) return null
  if ((t.dir > 0 && t.station >= n - 1) || (t.dir < 0 && t.station <= 0) || Math.abs(t.dir) !== 1) return null
  return t
}

/** The lines you can change to, by name; at a hub with more than two, just how many (the dialog lists them) */
const xferNames = (x: { line: { name: string } }[]) => (x.length > 2 ? `${x.length} other lines` : x.map((o) => o.line.name).join(' / '))

/** Typing into a text box (the phone's notes or messages) mustn't drive the train */
function typing(e: KeyboardEvent) {
  return !!(e.target as HTMLElement | null)?.matches?.('input:not([type=checkbox]), textarea')
}

/** Ctrl / ⌘ / Alt with a key is for the browser (⌘R, ⌘C), not the train */
const shortcut = (e: KeyboardEvent) => e.ctrlKey || e.metaKey || e.altKey

function fmtTime(s: number) {
  const m = Math.floor(s / 60)
  const sec = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function drawSpeedo(ctx: CanvasRenderingContext2D, speed: number, limit: number, over: boolean, MAX = 90) {
  const S = ctx.canvas.width
  ctx.setTransform(S / 150, 0, 0, S / 150, 0, 0)
  ctx.clearRect(0, 0, 150, 150)
  ctx.translate(75, 75)
  const a0 = Math.PI * 0.75
  const a1 = Math.PI * 2.25
  const ang = (v: number) => a0 + (Math.min(v, MAX) / MAX) * (a1 - a0)

  // HUD face: smoked glass with a thin glowing rim, so the world shows through
  ctx.fillStyle = 'rgba(6, 12, 18, 0.45)'
  ctx.beginPath()
  ctx.arc(0, 0, 72, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = 'rgba(120, 230, 255, 0.55)'
  ctx.lineWidth = 1.5
  ctx.shadowColor = 'rgba(120, 230, 255, 0.8)'
  ctx.shadowBlur = 6
  ctx.stroke()
  ctx.shadowBlur = 0
  // speed sweep: a glowing arc from zero up to the current speed
  ctx.strokeStyle = over ? 'rgba(255, 107, 107, 0.85)' : 'rgba(125, 252, 156, 0.8)'
  ctx.lineWidth = 4
  ctx.shadowColor = ctx.strokeStyle
  ctx.shadowBlur = 8
  ctx.beginPath()
  ctx.arc(0, 0, 66, a0, ang(speed))
  ctx.stroke()
  ctx.shadowBlur = 0

  ctx.strokeStyle = '#e5484d'
  ctx.lineWidth = 6
  ctx.beginPath()
  ctx.arc(0, 0, 58, ang(limit), ang(MAX))
  ctx.stroke()

  ctx.strokeStyle = 'rgba(189, 243, 255, 0.8)'
  const step = MAX > 100 ? 10 : 5
  for (let v = 0; v <= MAX; v += step) {
    const a = ang(v)
    const r0 = v % (step * 2) ? 55 : 50
    ctx.lineWidth = v % (step * 2) ? 1 : 2
    ctx.beginPath()
    ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0)
    ctx.lineTo(Math.cos(a) * 61, Math.sin(a) * 61)
    ctx.stroke()
  }
  ctx.fillStyle = '#bdf3ff'
  ctx.font = '600 10px system-ui, sans-serif'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  for (let v = 0; v <= MAX; v += MAX > 100 ? 40 : 20) {
    const a = ang(v)
    ctx.fillText(String(v), Math.cos(a) * 40, Math.sin(a) * 40)
  }

  const a = ang(speed)
  ctx.strokeStyle = '#ffb347'
  ctx.lineWidth = 3
  ctx.lineCap = 'round'
  ctx.shadowColor = '#ffb347'
  ctx.shadowBlur = 6
  ctx.beginPath()
  ctx.moveTo(-Math.cos(a) * 8, -Math.sin(a) * 8)
  ctx.lineTo(Math.cos(a) * 56, Math.sin(a) * 56)
  ctx.stroke()
  ctx.fillStyle = '#ffb347'
  ctx.beginPath()
  ctx.arc(0, 0, 5, 0, Math.PI * 2)
  ctx.fill()
  ctx.shadowBlur = 0

  ctx.fillStyle = over ? '#ff6b6b' : '#7dfc9c'
  ctx.font = '700 20px ui-monospace, Menlo, monospace'
  ctx.fillText(String(Math.round(speed)), 0, 30)
  ctx.fillStyle = '#8a929c'
  ctx.font = '600 8px system-ui, sans-serif'
  ctx.fillText('km/h', 0, 45)
}
