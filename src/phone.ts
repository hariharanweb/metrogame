/**
 * A working smartphone for passengers: pull it out of your pocket while the train drives itself.
 * Lock screen, home screen and apps: Metro (live trip), Camera + Photos (shoot the 3D view),
 * Messages (people text back), Music (a small synth), Snake, Notes, Calculator and Settings.
 */

import { CITY, words as wording } from './game/data'

export interface Trip {
  line: string
  accent: string
  stations: { name: string; local: string }[]
  /** Station the train is heading for */
  next: number
  /** Station the train is standing at, if any */
  here: number | null
  /** Has the train already been through this station on this trip? */
  passed: (i: number) => boolean
  origin: string
  dest: string
  /** Seconds until the next station is due (null while at a platform) */
  eta: number | null
  kmh: number
  oos: boolean
}

interface App {
  id: string
  name: string
  icon: string
  bg: string
  open(root: HTMLElement): void
  tick?(dt: number): void
  close?(): void
  key?(e: KeyboardEvent): boolean
}

interface Note {
  app: string
  title: string
  body: string
  at: number
}

const esc = (t: string) => t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const hhmm = (d = new Date()) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
/** Stateless: phone data lives in memory for this tab only, never in browser storage */
const mem = new Map<string, unknown>()
const load = <T>(k: string, d: T): T => (mem.has(k) ? (mem.get(k) as T) : d)
const save = (k: string, v: unknown) => void mem.set(k, v)

const WALLPAPERS = [
  'linear-gradient(160deg, #3b0a45 0%, #b83280 55%, #f6ad55 100%)',
  'linear-gradient(170deg, #0f2027 0%, #203a43 50%, #2c5364 100%)',
  'linear-gradient(160deg, #134e5e 0%, #71b280 100%)',
  'radial-gradient(circle at 30% 20%, #ffd86f 0%, #fc6262 45%, #3d1a5b 100%)',
  'linear-gradient(180deg, #111 0%, #333 100%)',
]

export class Phone {
  readonly el: HTMLElement
  /** The ride-bar button: shows a badge for unread notifications */
  button: HTMLElement | null = null
  isOpen = false

  private screen: HTMLElement
  private body: HTMLElement
  private banner: HTMLElement
  private locked = true
  current: App | null = null
  private notes: Note[] = []
  private unread = 0
  private battery = 81
  private batT = 0
  private clockT = 0
  private bannerT = 0
  private wall = load('metro:phone:wall', 0)
  private dnd = load('metro:phone:dnd', false)
  private photos: string[] = load('metro:phone:photos', [])
  private apps: App[]
  private camFrame: ((src: HTMLCanvasElement) => void) | null = null
  private synth = new Synth()
  private chat: Chat
  private trip: () => Trip

  constructor(trip: () => Trip) {
    this.trip = trip
    this.el = document.createElement('div')
    this.el.className = 'phone'
    this.el.innerHTML = `
      <div class="ph-screen">
        <div class="ph-status"><b class="ph-time"></b><span class="ph-island"></span><span class="ph-sys"><i class="ph-net">▂▄▆</i> Metro Wi-Fi <i class="ph-bat"><em></em></i><small class="ph-batn"></small></span></div>
        <div class="ph-banner" hidden></div>
        <div class="ph-body"></div>
        <button class="ph-home" title="Home"></button>
      </div>`
    this.screen = this.el.querySelector('.ph-screen')!
    this.body = this.el.querySelector('.ph-body')!
    this.banner = this.el.querySelector('.ph-banner')!
    this.chat = new Chat(this, trip)

    this.apps = [
      { id: 'metro', name: 'Metro', icon: 'Ⓜ', bg: 'var(--line, #e5428c)', open: (r) => this.metroApp(r) },
      { id: 'camera', name: 'Camera', icon: '📷', bg: '#2b2f36', open: (r) => this.cameraApp(r), close: () => (this.camFrame = null) },
      { id: 'photos', name: 'Photos', icon: '🖼', bg: '#fff', open: (r) => this.photosApp(r) },
      { id: 'messages', name: 'Messages', icon: '💬', bg: '#34c759', open: (r) => this.chat.open(r), close: () => this.chat.close() },
      { id: 'music', name: 'Music', icon: '♫', bg: '#fa2d48', open: (r) => this.musicApp(r) },
      { id: 'snake', name: 'Snake', icon: '🐍', bg: '#1f3d1f', open: (r) => snakeApp(r, this) },
      { id: 'notes', name: 'Notes', icon: '📝', bg: '#ffd60a', open: (r) => this.notesApp(r) },
      { id: 'calc', name: 'Calculator', icon: '±', bg: '#ff9f0a', open: (r) => calcApp(r) },
      { id: 'settings', name: 'Settings', icon: '⚙', bg: '#8e8e93', open: (r) => this.settingsApp(r) },
    ]

    this.el.querySelector('.ph-home')!.addEventListener('click', () => (this.locked ? this.unlock() : this.home()))
    this.banner.addEventListener('click', () => {
      const n = this.notes[0]
      this.banner.hidden = true
      if (n && !this.locked) this.launch(n.app)
    })
    // keep typing inside the phone from steering the game
    for (const ev of ['keydown', 'keyup'] as const)
      this.el.addEventListener(ev, (e) => {
        const t = e.target as HTMLElement
        if (t.matches('input:not([type=checkbox]), textarea')) e.stopPropagation()
      })
    this.onKey = this.onKey.bind(this)
    window.addEventListener('keydown', this.onKey, true)
    this.lock()
    this.status()
  }

  // ---------- open / close ----------

  toggle(force = !this.isOpen) {
    this.isOpen = force
    this.el.classList.toggle('open', force)
    if (force) {
      this.unread = 0
      this.badge()
      if (this.locked) this.lock()
    } else {
      // pocketing the phone locks it, like a real one
      this.leave()
      this.lock()
    }
  }

  private onKey(e: KeyboardEvent) {
    const t = e.target as HTMLElement
    if (t.matches?.('input:not([type=checkbox]), textarea')) return
    if (e.ctrlKey || e.metaKey || e.altKey) return // the browser's own shortcuts
    const k = e.key.toLowerCase()
    if (k === 'n' && !e.repeat) {
      this.toggle()
      e.stopPropagation()
      return
    }
    if (!this.isOpen) return
    if (k === 'escape') {
      if (this.current) this.home()
      else this.toggle(false)
      e.stopPropagation()
      return
    }
    if (this.current?.key?.(e)) {
      e.preventDefault()
      e.stopPropagation()
    }
  }

  dispose() {
    window.removeEventListener('keydown', this.onKey, true)
    this.leave()
    this.chat.dispose()
    this.synth.stop()
    void this.synth.ctx?.close()
    this.el.remove()
  }

  // ---------- per-frame: clock, battery, live apps, camera ----------

  tick(dt: number, worldCanvas: HTMLCanvasElement) {
    this.clockT -= dt
    this.batT += dt
    if (this.batT > 75) {
      this.batT = 0
      this.battery = Math.max(5, this.battery - 1)
    }
    if (this.clockT <= 0) {
      this.clockT = 0.5
      this.status()
    }
    if (this.bannerT > 0 && (this.bannerT -= dt) <= 0) this.banner.hidden = true
    if (!this.isOpen) return
    this.current?.tick?.(dt)
    this.camFrame?.(worldCanvas)
  }

  private status() {
    const now = hhmm()
    this.el.querySelector('.ph-time')!.textContent = now
    this.el.querySelector<HTMLElement>('.ph-bat em')!.style.width = `${this.battery}%`
    this.el.querySelector('.ph-batn')!.textContent = `${this.battery}%`
    const big = this.body.querySelector('.ph-lock-time')
    if (big) big.textContent = now
    this.body.style.setProperty('--wall', WALLPAPERS[this.wall])
    this.screen.style.setProperty('--wall', WALLPAPERS[this.wall])
  }

  // ---------- notifications ----------

  notify(app: string, title: string, body: string) {
    this.notes.unshift({ app, title, body, at: Date.now() })
    this.notes.length = Math.min(this.notes.length, 6)
    if (this.dnd) return
    if (!this.isOpen) {
      this.unread++
      this.badge()
      return
    }
    if (this.locked) return this.lock() // re-draw the list on the lock screen
    if (this.current?.id === app) return
    const a = this.apps.find((x) => x.id === app)
    this.banner.innerHTML = `<span class="ph-ico" style="background:${a?.bg}">${a?.icon ?? ''}</span><div><b>${esc(title)}</b><p>${esc(body)}</p></div>`
    this.banner.hidden = false
    this.bannerT = 3.5
  }

  private badge() {
    if (!this.button) return
    this.button.dataset.badge = this.unread ? String(this.unread) : ''
    if (this.unread) {
      this.button.classList.remove('buzz')
      void this.button.offsetWidth
      this.button.classList.add('buzz')
    }
  }

  // ---------- screens ----------

  private leave() {
    this.current?.close?.()
    this.current = null
  }

  private lock() {
    this.leave()
    this.locked = true
    const d = new Date()
    const date = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })
    this.body.className = 'ph-body ph-lock'
    this.body.innerHTML = `
      <div class="ph-lock-date">${esc(date)}</div>
      <div class="ph-lock-time">${hhmm(d)}</div>
      <div class="ph-lock-notes">${this.notes
        .slice(0, 3)
        .map((n) => `<div class="ph-note"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></div>`)
        .join('')}</div>
      <div class="ph-lock-hint">Tap or swipe up to unlock</div>`
    this.body.onclick = null
    let y0 = 0
    this.body.onpointerdown = (e) => (y0 = e.clientY)
    this.body.onpointerup = (e) => {
      if (y0 - e.clientY > 30 || Math.abs(y0 - e.clientY) < 8) this.unlock()
    }
    this.status()
  }

  private unlock() {
    this.locked = false
    this.body.onpointerdown = this.body.onpointerup = null
    this.home()
  }

  home() {
    this.leave()
    if (this.locked) return
    this.body.className = 'ph-body ph-homescreen'
    this.body.innerHTML = `
      <div class="ph-widget" data-app="metro">
        <small>${wording('Next station').toUpperCase()} · <span class="w-line"></span></small>
        <b class="w-next"></b>
        <span class="w-eta"></span>
      </div>
      <div class="ph-grid">${this.apps
        .map((a) => `<button data-app="${a.id}"><span class="ph-ico" style="background:${a.bg}">${a.icon}</span>${a.name}</button>`)
        .join('')}</div>`
    this.body.onclick = (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-app]')?.dataset.app
      if (id) this.launch(id)
    }
    const widget = () => {
      const t = this.trip()
      const w = this.body.querySelector('.ph-widget')
      if (!w) return
      w.querySelector('.w-line')!.textContent = t.line.toUpperCase()
      w.querySelector('.w-next')!.textContent = t.oos ? 'Not in service' : t.stations[t.here ?? t.next].name
      w.querySelector('.w-eta')!.textContent = t.here !== null ? 'At the platform now' : t.eta === null ? '' : t.eta > 0 ? `in ${fmtEta(t.eta)} · ${Math.round(t.kmh)} km/h` : 'Arriving'
    }
    widget()
    let t = 0
    this.current = {
      id: 'home', name: '', icon: '', bg: '', open() {},
      tick: (dt) => {
        if ((t -= dt) <= 0) {
          t = 0.5
          widget()
        }
      },
    }
  }

  launch(id: string) {
    const app = this.apps.find((a) => a.id === id)
    if (!app || this.locked) return
    this.leave()
    this.body.onclick = null
    this.body.className = `ph-body ph-app ph-app-${id}`
    this.body.innerHTML = ''
    this.current = app
    app.open(this.body)
  }

  // ---------- Metro: the live trip ----------

  private metroApp(r: HTMLElement) {
    const t0 = this.trip()
    r.innerHTML = `
      <header class="ph-head"><b>${esc(CITY.brand)}</b><small>${esc(t0.line)}</small></header>
      <div class="m-now"><small class="m-cap"></small><b class="m-next"></b><span class="m-local"></span>
        <div class="m-stats"><div><small>ETA</small><b class="m-eta"></b></div><div><small>SPEED</small><b class="m-speed"></b></div><div><small>TO</small><b class="m-dest"></b></div></div>
      </div>
      <ol class="m-list">${t0.stations.map((s) => `<li><i></i><span>${esc(s.name)}<small>${esc(s.local)}</small></span></li>`).join('')}</ol>`
    const items = [...r.querySelectorAll<HTMLElement>('.m-list li')]
    let last = -1
    const draw = () => {
      const t = this.trip()
      const at = t.here ?? t.next
      r.querySelector('.m-cap')!.textContent = wording(t.oos ? 'This train is' : t.here !== null ? 'Now at' : 'Next station')
      r.querySelector('.m-next')!.textContent = t.oos ? 'Not in service' : t.stations[at].name
      r.querySelector('.m-local')!.textContent = t.oos ? '' : t.stations[at].local
      r.querySelector('.m-eta')!.textContent = t.here !== null ? 'Here' : t.eta === null ? '—' : t.eta > 0 ? fmtEta(t.eta) : 'Now'
      r.querySelector('.m-speed')!.textContent = `${Math.round(t.kmh)}`
      r.querySelector('.m-dest')!.textContent = t.dest
      items.forEach((li, i) => {
        const cls = t.passed(i) ? 'done' : i === at ? (t.here !== null ? 'here' : 'next') : ''
        if (li.className !== cls) li.className = cls
      })
      if (at !== last) {
        last = at
        const list = r.querySelector<HTMLElement>('.m-list')!
        if (items[at]) list.scrollTo({ top: items[at].offsetTop - list.clientHeight / 2, behavior: 'smooth' })
      }
    }
    draw()
    let k = 0
    this.current!.tick = (dt) => {
      if ((k -= dt) <= 0) {
        k = 0.25
        draw()
      }
    }
  }

  // ---------- Camera + Photos ----------

  private cameraApp(r: HTMLElement) {
    r.innerHTML = `
      <div class="cam-vf"><canvas></canvas><div class="cam-flash"></div><span class="cam-zoom">1×</span></div>
      <div class="cam-bar">
        <button class="cam-last" title="Photos"></button>
        <button class="cam-shutter" title="Take photo (Space)"></button>
        <button class="cam-zoomb" title="Zoom">1×</button>
      </div>`
    const vf = r.querySelector<HTMLCanvasElement>('.cam-vf canvas')!
    const ctx = vf.getContext('2d')!
    const last = r.querySelector<HTMLElement>('.cam-last')!
    const flash = r.querySelector<HTMLElement>('.cam-flash')!
    const zoomB = r.querySelector<HTMLElement>('.cam-zoomb')!
    const zoomL = r.querySelector<HTMLElement>('.cam-zoom')!
    const zooms = [1, 2, 3]
    let zi = 0
    const thumb = () => (last.style.backgroundImage = this.photos[0] ? `url(${this.photos[0]})` : '')
    thumb()
    const size = () => {
      const b = vf.getBoundingClientRect()
      vf.width = Math.round(b.width * 1.5)
      vf.height = Math.round(b.height * 1.5)
    }
    requestAnimationFrame(size)
    // the 3D view is drawn straight after the world renders, while its buffer is still valid
    this.camFrame = (src) => {
      if (!vf.width) return
      const z = zooms[zi]
      const ar = vf.width / vf.height
      let sw = src.width / z
      let sh = sw / ar
      if (sh > src.height / z) {
        sh = src.height / z
        sw = sh * ar
      }
      ctx.drawImage(src, (src.width - sw) / 2, (src.height - sh) / 2, sw, sh, 0, 0, vf.width, vf.height)
    }
    const shoot = () => {
      if (!vf.width) return
      const out = document.createElement('canvas')
      out.width = 360
      out.height = Math.round((360 * vf.height) / vf.width)
      const o = out.getContext('2d')!
      o.drawImage(vf, 0, 0, out.width, out.height)
      o.font = '600 11px ui-monospace, Menlo, monospace'
      o.fillStyle = 'rgba(255,255,255,.8)'
      const t = this.trip()
      o.fillText(`${hhmm()} · ${t.stations[t.here ?? t.next].name}`, 10, out.height - 10)
      this.photos.unshift(out.toDataURL('image/jpeg', 0.75))
      this.photos.length = Math.min(this.photos.length, 18)
      save('metro:phone:photos', this.photos)
      flash.classList.remove('on')
      void flash.offsetWidth
      flash.classList.add('on')
      this.synth.click()
      thumb()
    }
    r.querySelector('.cam-shutter')!.addEventListener('click', shoot)
    last.addEventListener('click', () => this.launch('photos'))
    zoomB.addEventListener('click', () => {
      zi = (zi + 1) % zooms.length
      zoomB.textContent = zoomL.textContent = `${zooms[zi]}×`
    })
    this.current!.key = (e) => {
      if (e.key === ' ' || e.key === 'Enter') {
        shoot()
        return true
      }
      return false
    }
  }

  private photosApp(r: HTMLElement) {
    const grid = () => {
      r.innerHTML = `<header class="ph-head"><b>Photos</b><small>${this.photos.length} photo${this.photos.length === 1 ? '' : 's'}</small></header>
        ${this.photos.length ? `<div class="ph-photos">${this.photos.map((p, i) => `<img src="${p}" data-i="${i}" alt="">`).join('')}</div>` : '<p class="ph-empty">No photos yet.<br>Open the Camera and shoot the view from the train.</p>'}`
      r.onclick = (e) => {
        const i = (e.target as HTMLElement).dataset.i
        if (i !== undefined) view(Number(i))
      }
    }
    const view = (i: number) => {
      r.innerHTML = `<div class="ph-viewer"><img src="${this.photos[i]}" alt=""><div class="ph-viewer-bar"><button data-v="back">‹ All photos</button><a data-v="save" download="metro-photo-${i + 1}.jpg" href="${this.photos[i]}">Save</a><button data-v="del">Delete</button></div></div>`
      r.onclick = (e) => {
        const v = (e.target as HTMLElement).dataset.v
        if (v === 'back') grid()
        else if (v === 'del') {
          this.photos.splice(i, 1)
          save('metro:phone:photos', this.photos)
          grid()
        }
      }
    }
    grid()
    this.current!.close = () => (r.onclick = null)
  }

  // ---------- Music ----------

  private musicApp(r: HTMLElement) {
    r.innerHTML = `
      <header class="ph-head"><b>Music</b><small>On this phone</small></header>
      <div class="mu-art"><span>♫</span></div>
      <b class="mu-title"></b><small class="mu-sub"></small>
      <div class="mu-prog"><i></i></div>
      <div class="mu-ctl"><button data-m="prev">⏮</button><button data-m="play" class="mu-play"></button><button data-m="next">⏭</button></div>
      <ol class="mu-list">${TRACKS.map((t, i) => `<li data-i="${i}">${esc(t.name)}<small>${esc(t.artist)}</small></li>`).join('')}</ol>`
    const draw = () => {
      const t = TRACKS[this.synth.track]
      r.querySelector('.mu-title')!.textContent = t.name
      r.querySelector('.mu-sub')!.textContent = t.artist
      r.querySelector('.mu-play')!.textContent = this.synth.playing ? '⏸' : '▶'
      r.querySelector<HTMLElement>('.mu-art')!.style.background = t.color
      r.querySelector('.mu-art')!.classList.toggle('spin', this.synth.playing)
      r.querySelectorAll('.mu-list li').forEach((li, i) => li.classList.toggle('on', i === this.synth.track))
    }
    r.onclick = (e) => {
      const el = e.target as HTMLElement
      const m = el.closest<HTMLElement>('[data-m]')?.dataset.m
      const li = el.closest<HTMLElement>('[data-i]')
      if (m === 'play') this.synth.playing ? this.synth.stop() : this.synth.play(this.synth.track)
      else if (m === 'next' || m === 'prev') this.synth.play((this.synth.track + (m === 'next' ? 1 : TRACKS.length - 1)) % TRACKS.length)
      else if (li) this.synth.play(Number(li.dataset.i))
      draw()
    }
    draw()
    const bar = r.querySelector<HTMLElement>('.mu-prog i')!
    this.current!.tick = () => (bar.style.width = `${(this.synth.progress() * 100).toFixed(1)}%`)
    this.current!.key = (e) => {
      if (e.key !== ' ') return false
      this.synth.playing ? this.synth.stop() : this.synth.play(this.synth.track)
      draw()
      return true
    }
    this.current!.close = () => (r.onclick = null)
  }

  // ---------- Notes ----------

  private notesApp(r: HTMLElement) {
    r.innerHTML = `<header class="ph-head"><b>Notes</b><small class="n-saved">Saved</small></header><textarea placeholder="Write something… (saved automatically)"></textarea>`
    const local = r.querySelector('textarea')!
    const saved = r.querySelector('.n-saved')!
    local.value = load('metro:phone:notes', '')
    let t = 0
    local.addEventListener('input', () => {
      saved.textContent = 'Editing…'
      clearTimeout(t)
      t = window.setTimeout(() => {
        save('metro:phone:notes', local.value)
        saved.textContent = 'Saved'
      }, 400)
    })
    local.focus()
    this.current!.close = () => {
      clearTimeout(t)
      save('metro:phone:notes', local.value)
    }
  }

  // ---------- Settings ----------

  private settingsApp(r: HTMLElement) {
    const draw = () => {
      r.innerHTML = `
        <header class="ph-head"><b>Settings</b></header>
        <div class="st-group"><small>WALLPAPER</small><div class="st-walls">${WALLPAPERS.map((w, i) => `<button data-w="${i}" class="${i === this.wall ? 'on' : ''}" style="background:${w}"></button>`).join('')}</div></div>
        <div class="st-group">
          <label class="st-row">Do Not Disturb<input type="checkbox" data-s="dnd" ${this.dnd ? 'checked' : ''}></label>
          <div class="st-row">Wi-Fi<span>${esc(CITY.brand)} Free Wi-Fi</span></div>
          <div class="st-row">Battery<span>${this.battery}%</span></div>
        </div>
        <div class="st-group">
          <button class="st-row st-danger" data-s="photos">Delete all photos (${this.photos.length})</button>
          <button class="st-row st-danger" data-s="chats">Clear messages</button>
        </div>
        <p class="ph-empty">MetroPhone · press <b>N</b> to put it away</p>`
    }
    r.onclick = (e) => {
      const el = e.target as HTMLElement
      const w = el.closest<HTMLElement>('[data-w]')?.dataset.w
      const s = el.dataset.s
      if (w !== undefined) {
        this.wall = Number(w)
        save('metro:phone:wall', this.wall)
        this.status()
      } else if (s === 'dnd') {
        this.dnd = (el as HTMLInputElement).checked
        save('metro:phone:dnd', this.dnd)
        return
      } else if (s === 'photos') {
        this.photos = []
        save('metro:phone:photos', this.photos)
      } else if (s === 'chats') this.chat.clear()
      else return
      draw()
    }
    draw()
    this.current!.close = () => (r.onclick = null)
  }

  /** Trip events from the game: arrivals, departures, the end of the line */
  event(e: 'arrive' | 'depart' | 'terminus') {
    const t = this.trip()
    if (e === 'arrive' && t.here !== null) this.notify('metro', CITY.brand, `Now at ${t.stations[t.here].name}`)
    this.chat.event(e)
  }

  click() {
    this.synth.click()
  }
}

const fmtEta = (t: number) => {
  const s = Math.round(t)
  return s >= 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s} s`
}

// ====================================================================
// Messages: two people who text you during the ride, and reply to you
// ====================================================================

interface Msg {
  me: boolean
  text: string
  at: string
}

const CONTACTS = [
  { id: 'amma', name: 'Amma', avatar: '👩🏽' },
  { id: 'ravi', name: 'Ravi', avatar: '🧑🏽‍💻' },
]

class Chat {
  private threads: Record<string, Msg[]> = load('metro:phone:msgs', { amma: [], ravi: [] })
  private openId: string | null = null
  private root: HTMLElement | null = null
  private timers: number[] = []
  private typing = new Set<string>()
  private sent = new Set<string>()
  private departs = 0

  private phone: Phone
  private trip: () => Trip

  constructor(phone: Phone, trip: () => Trip) {
    this.phone = phone
    this.trip = trip
  }

  open(r: HTMLElement) {
    this.root = r
    this.openId ? this.thread(this.openId) : this.list()
  }

  close() {
    this.root = null
  }

  clear() {
    this.threads = { amma: [], ravi: [] }
    save('metro:phone:msgs', this.threads)
  }

  private list() {
    const r = this.root
    if (!r) return
    this.openId = null
    r.innerHTML = `<header class="ph-head"><b>Messages</b></header><ul class="ch-list">${CONTACTS.map((c) => {
      const m = this.threads[c.id]?.at(-1)
      return `<li data-c="${c.id}"><span class="ch-av">${c.avatar}</span><div><b>${c.name}</b><small>${m ? esc((m.me ? 'You: ' : '') + m.text) : 'Say hello'}</small></div><time>${m?.at ?? ''}</time></li>`
    }).join('')}</ul>`
    r.onclick = (e) => {
      const id = (e.target as HTMLElement).closest<HTMLElement>('[data-c]')?.dataset.c
      if (id) this.thread(id)
    }
  }

  private thread(id: string) {
    const r = this.root
    if (!r) return
    this.openId = id
    const c = CONTACTS.find((x) => x.id === id)!
    r.innerHTML = `
      <header class="ph-head ch-head"><button class="ch-back">‹</button><span class="ch-av">${c.avatar}</span><b>${c.name}</b></header>
      <div class="ch-msgs"></div>
      <form class="ch-form"><input placeholder="iMessage" autocomplete="off"><button>↑</button></form>`
    r.onclick = (e) => {
      if ((e.target as HTMLElement).closest('.ch-back')) this.list()
    }
    const form = r.querySelector('form')!
    const input = form.querySelector('input')!
    form.addEventListener('submit', (e) => {
      e.preventDefault()
      const text = input.value.trim()
      if (!text) return
      input.value = ''
      this.push(id, true, text)
      this.reply(id, text)
    })
    this.draw()
    input.focus()
  }

  private draw() {
    const box = this.root?.querySelector('.ch-msgs')
    if (!box || !this.openId) return
    const msgs = this.threads[this.openId] ?? []
    box.innerHTML =
      msgs.map((m) => `<div class="ch-m ${m.me ? 'me' : ''}">${esc(m.text)}</div>`).join('') +
      (this.typing.has(this.openId) ? '<div class="ch-m typing"><i></i><i></i><i></i></div>' : '')
    box.scrollTop = box.scrollHeight
  }

  private push(id: string, me: boolean, text: string) {
    ;(this.threads[id] ??= []).push({ me, text, at: hhmm() })
    this.threads[id] = this.threads[id].slice(-60)
    save('metro:phone:msgs', this.threads)
    if (this.openId === id && this.root) this.draw()
    else if (this.root && !this.openId) this.list()
    if (!me) {
      const c = CONTACTS.find((x) => x.id === id)!
      if (!(this.root && this.openId === id)) this.phone.notify('messages', c.name, text)
      else this.phone.click()
    }
  }

  /** The other person types for a moment, then answers */
  private say(id: string, text: string, delay = 1200) {
    this.timers.push(
      window.setTimeout(() => {
        this.typing.add(id)
        this.draw()
        this.timers.push(
          window.setTimeout(() => {
            this.typing.delete(id)
            this.push(id, false, text)
          }, 900 + text.length * 35),
        )
      }, delay),
    )
  }

  private reply(id: string, text: string) {
    const t = this.trip()
    const where = t.stations[t.here ?? t.next].name
    const s = text.toLowerCase()
    const pick = (a: string[]) => a[Math.floor(Math.random() * a.length)]
    const words = s.split(/[^a-z0-9\u0080-\uffff]+/)
    const has = (...w: string[]) => w.some((x) => words.includes(x) || (x.length > 3 && s.includes(x)))
    let out: string
    if (id === 'amma') {
      if (has('hi', 'hello', 'hey', 'namaskara')) out = pick(['Hi kanna 😊 Are you on the metro?', 'Hello! Did you eat something?'])
      else if (has('where', 'station', 'reach', 'near')) out = `Ok. Message me when you reach ${t.dest}. Don't sleep and miss your stop!`
      else if (has('late', 'delay', 'slow')) out = pick(['Again late? Ok ok, be careful.', 'No problem, I will keep the food warm.'])
      else if (has('food', 'eat', 'dinner', 'lunch', 'hungry')) out = pick(['Dosa and chutney ready at home 😋', "Bisi bele bath today. Come fast before it's cold!"])
      else if (has('seat', 'crowd', 'rush', 'stand')) out = 'Hold the handle properly if you are standing!'
      else if (has('ok', 'k', 'yes', 'sure', 'thanks', 'thank')) out = pick(['👍', 'Ok 🙂', 'Good.'])
      else if (has('love', '❤')) out = '❤️❤️'
      else out = pick([`Where are you now? ${where}?`, 'Ok. Keep your bag in front of you.', 'Call me once you get down.', 'Hmm. Is the metro crowded?'])
    } else {
      if (has('hi', 'hello', 'hey', 'yo', 'sup')) out = pick(['yo! where you at', 'heyy bro'])
      else if (has('where', 'station', 'reach', 'near')) out = `cool, ${where}? you'll be here in no time 🚇`
      else if (has('late', 'delay')) out = pick(['bro always late 😂', "it's fine, I'll get the tickets"])
      else if (has('movie', 'film', 'ticket', 'show')) out = pick(['7 pm show, I booked F row 🍿', 'popcorn on you this time'])
      else if (has('food', 'eat', 'hungry')) out = 'darshini near the station after? idli vada 🤤'
      else if (has('ok', 'k', 'yes', 'sure', 'cool', 'fine')) out = pick(['👍', 'sorted', 'done'])
      else if (has('lol', 'haha', '😂')) out = '😂😂'
      else out = pick(['haha nice', wording('send a pic from the train'), 'ok see you soon', 'metro >>> traffic, no?'])
    }
    this.say(id, out)
  }

  event(e: 'arrive' | 'depart' | 'terminus') {
    const t = this.trip()
    const once = (key: string, id: string, text: string, delay: number) => {
      if (this.sent.has(key)) return
      this.sent.add(key)
      this.say(id, text, delay)
    }
    if (e === 'depart') {
      this.departs++
      once('seat', 'amma', 'Did you get a seat? 🙂', 4000)
      if (this.departs === 3) once('movie', 'ravi', `bro reached ${t.dest} side? movie at 7, don't be late 🎬`, 2500)
      if (this.departs === 5) once('pic', 'ravi', wording('send a pic from the train 📸'), 2000)
    } else if (e === 'terminus') {
      this.sent.delete('reached')
      once('reached', 'amma', `Reached ${t.stations[t.here ?? t.next].name}?`, 3000)
    }
  }

  dispose() {
    this.timers.forEach(clearTimeout)
  }
}

// ====================================================================
// Snake
// ====================================================================

function snakeApp(r: HTMLElement, phone: Phone) {
  const N = 16
  r.innerHTML = `
    <header class="ph-head"><b>Snake</b><small class="sn-score"></small></header>
    <canvas class="sn-board" width="${N * 16}" height="${N * 16}"></canvas>
    <p class="sn-msg"></p>
    <div class="sn-pad"><button data-d="0,-1">▲</button><button data-d="-1,0">◀</button><button data-d="0,1">▼</button><button data-d="1,0">▶</button></div>`
  const cv = r.querySelector('canvas')!
  const ctx = cv.getContext('2d')!
  const scoreEl = r.querySelector('.sn-score')!
  const msg = r.querySelector('.sn-msg')!
  let best = load('metro:phone:snake', 0)
  let snake: [number, number][] = []
  let dir: [number, number] = [1, 0]
  let queue: [number, number][] = []
  let food: [number, number] = [0, 0]
  let acc = 0
  let state: 'ready' | 'play' | 'over' = 'ready'
  const reset = () => {
    snake = [[5, 8], [4, 8], [3, 8]]
    dir = [1, 0]
    queue = []
    place()
  }
  const place = () => {
    do food = [Math.floor(Math.random() * N), Math.floor(Math.random() * N)]
    while (snake.some(([x, y]) => x === food[0] && y === food[1]))
  }
  const steer = (d: [number, number]) => {
    if (state !== 'play') {
      reset()
      state = 'play'
    }
    const lastDir = queue.at(-1) ?? dir
    if (d[0] === -lastDir[0] && d[1] === -lastDir[1]) return
    if (queue.length < 3) queue.push(d)
  }
  const draw = () => {
    ctx.fillStyle = '#9bbc0f'
    ctx.fillRect(0, 0, cv.width, cv.height)
    ctx.fillStyle = '#306230'
    ctx.fillRect(food[0] * 16 + 4, food[1] * 16 + 4, 8, 8)
    ctx.fillStyle = '#0f380f'
    snake.forEach(([x, y]) => ctx.fillRect(x * 16 + 1, y * 16 + 1, 14, 14))
    scoreEl.textContent = `${Math.max(0, snake.length - 3)} · best ${best}`
    msg.textContent = state === 'ready' ? 'Arrow keys / WASD / the pad to start' : state === 'over' ? 'Game over · press a direction to play again' : ''
  }
  reset()
  draw()
  r.querySelector('.sn-pad')!.addEventListener('pointerdown', (e) => {
    const d = (e.target as HTMLElement).dataset.d
    if (d) steer(d.split(',').map(Number) as [number, number])
  })
  // swipe on the board
  let p0: { x: number; y: number } | null = null
  cv.addEventListener('pointerdown', (e) => (p0 = { x: e.clientX, y: e.clientY }))
  cv.addEventListener('pointerup', (e) => {
    if (!p0) return
    const dx = e.clientX - p0.x
    const dy = e.clientY - p0.y
    p0 = null
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 12) return
    steer(Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, Math.sign(dy)])
  })
  const keys: Record<string, [number, number]> = { arrowup: [0, -1], w: [0, -1], arrowdown: [0, 1], s: [0, 1], arrowleft: [-1, 0], a: [-1, 0], arrowright: [1, 0], d: [1, 0] }
  const app = phone.current!
  app.key = (e) => {
    const d = keys[e.key.toLowerCase()]
    if (!d) return false
    steer(d)
    return true
  }
  app.tick = (dt) => {
    if (state !== 'play') return
    acc += dt
    const speed = Math.max(0.06, 0.14 - (snake.length - 3) * 0.003)
    if (acc < speed) return
    acc = 0
    dir = queue.shift() ?? dir
    const head: [number, number] = [snake[0][0] + dir[0], snake[0][1] + dir[1]]
    // the tail's end moves out of the way, unless the snake is about to grow
    const eats = head[0] === food[0] && head[1] === food[1]
    const body = eats ? snake : snake.slice(0, -1)
    if (head[0] < 0 || head[1] < 0 || head[0] >= N || head[1] >= N || body.some(([x, y]) => x === head[0] && y === head[1])) {
      state = 'over'
      best = Math.max(best, snake.length - 3)
      save('metro:phone:snake', best)
      draw()
      return
    }
    snake.unshift(head)
    if (eats) {
      place()
      phone.click()
    } else snake.pop()
    draw()
  }
}

// ====================================================================
// Calculator
// ====================================================================

function calcApp(r: HTMLElement) {
  r.innerHTML = `<div class="ca-disp">0</div><div class="ca-keys">${['C', '±', '%', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', '.', '=']
    .map((k) => `<button data-k="${k}" class="${'÷×−+='.includes(k) ? 'op' : 'C±%'.includes(k) ? 'fn' : ''}${k === '0' ? ' zero' : ''}">${k}</button>`)
    .join('')}</div>`
  const disp = r.querySelector('.ca-disp')!
  let cur = '0'
  let acc: number | null = null
  let op: string | null = null
  let fresh = true
  /** Long numbers are rounded to fit, without the zeros left at the end of a fraction */
  const show = (v: string) => {
    if (v.length > 10 && v !== 'Error') {
      const [m, e] = Number(v).toPrecision(8).split('e')
      v = (m.includes('.') ? m.replace(/\.?0+$/, '') : m) + (e ? `e${e}` : '')
    }
    disp.textContent = v
  }
  const calc = (a: number, b: number, o: string) => (o === '+' ? a + b : o === '−' ? a - b : o === '×' ? a * b : b === 0 ? NaN : a / b)
  const fmt = (n: number) => (Number.isFinite(n) ? String(Math.round(n * 1e10) / 1e10) : 'Error')
  r.querySelector('.ca-keys')!.addEventListener('click', (e) => {
    const k = (e.target as HTMLElement).dataset.k
    if (!k) return
    if (/[0-9]/.test(k)) {
      cur = fresh || cur === '0' ? k : cur + k
      fresh = false
    } else if (k === '.') {
      if (fresh) cur = '0'
      if (!cur.includes('.')) cur += '.'
      fresh = false
    } else if (k === 'C') {
      cur = '0'
      acc = op = null
      fresh = true
    } else if (k === '±') cur = fmt(-Number(cur))
    else if (k === '%') cur = fmt(Number(cur) / 100)
    else {
      if (op && acc !== null && !fresh) cur = fmt(calc(acc, Number(cur), op))
      acc = Number(cur)
      op = k === '=' ? null : k
      fresh = true
    }
    r.querySelectorAll('.ca-keys .op').forEach((b) => b.classList.toggle('on', b.textContent === op && fresh))
    show(cur)
  })
}

// ====================================================================
// Music: a tiny WebAudio synth playing a few original loops
// ====================================================================

interface Track {
  name: string
  artist: string
  color: string
  bpm: number
  /** MIDI notes per eighth, 0 = rest */
  lead: number[]
  /** MIDI notes per quarter */
  bass: number[]
}

const TRACKS: Track[] = [
  {
    name: 'Purple Line Dreams', artist: 'The Platform Gap', color: 'linear-gradient(135deg,#7d2a91,#e5428c)', bpm: 104,
    lead: [72, 0, 76, 79, 0, 76, 74, 72, 69, 0, 72, 74, 0, 72, 69, 67, 72, 0, 76, 79, 81, 79, 76, 74, 72, 0, 74, 72, 0, 0, 0, 0],
    bass: [48, 48, 45, 45, 41, 41, 43, 43, 48, 48, 45, 45, 41, 43, 48, 48],
  },
  {
    name: 'Mind the Gap', artist: 'Doors Closing', color: 'linear-gradient(135deg,#0f766e,#84cc16)', bpm: 128,
    lead: [67, 67, 0, 70, 0, 72, 0, 67, 0, 65, 67, 0, 63, 0, 62, 0, 67, 67, 0, 70, 0, 72, 75, 0, 74, 0, 72, 70, 0, 67, 0, 0],
    bass: [43, 43, 43, 43, 39, 39, 41, 41, 43, 43, 43, 43, 39, 41, 43, 43],
  },
  {
    name: 'Evening Rush', artist: 'Silk Board Ensemble', color: 'linear-gradient(135deg,#f59e0b,#ef4444)', bpm: 92,
    lead: [76, 0, 0, 74, 72, 0, 74, 0, 76, 0, 79, 0, 76, 74, 0, 0, 72, 0, 0, 71, 69, 0, 71, 0, 72, 0, 74, 0, 71, 0, 0, 0],
    bass: [45, 45, 52, 52, 41, 41, 48, 48, 43, 43, 50, 50, 40, 40, 47, 47],
  },
]

class Synth {
  ctx: AudioContext | null = null
  track = 0
  playing = false
  private out: GainNode | null = null
  private timer = 0
  private step = 0
  private next = 0
  private started = 0

  private ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext()
      this.out = this.ctx.createGain()
      this.out.gain.value = 0.35
      this.out.connect(this.ctx.destination)
    }
    void this.ctx.resume()
    return this.ctx
  }

  private note(midi: number, t: number, len: number, type: OscillatorType, vol: number) {
    const ctx = this.ctx!
    const o = ctx.createOscillator()
    const g = ctx.createGain()
    o.type = type
    o.frequency.value = 440 * 2 ** ((midi - 69) / 12)
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(vol, t + 0.01)
    g.gain.exponentialRampToValueAtTime(0.0008, t + len)
    o.connect(g).connect(this.out!)
    o.start(t)
    o.stop(t + len + 0.02)
  }

  play(i: number) {
    this.stop()
    const ctx = this.ensure()
    this.track = i
    this.playing = true
    this.step = 0
    this.next = this.started = ctx.currentTime + 0.05
    this.timer = window.setInterval(() => this.schedule(), 25)
  }

  private schedule() {
    const ctx = this.ctx!
    const t = TRACKS[this.track]
    const eighth = 60 / t.bpm / 2
    // a tab in the background is woken too rarely: skip what it missed instead of playing it all at once
    const missed = Math.ceil((ctx.currentTime - this.next) / eighth)
    if (missed > 0) {
      this.step += missed
      this.next += missed * eighth
    }
    while (this.next < ctx.currentTime + 0.12) {
      const n = t.lead[this.step % t.lead.length]
      if (n) this.note(n, this.next, eighth * 0.9, 'square', 0.07)
      if (this.step % 2 === 0) {
        const b = t.bass[(this.step / 2) % t.bass.length]
        this.note(b, this.next, eighth * 1.8, 'triangle', 0.18)
      }
      if (this.step % 4 === 2) this.note(96, this.next, 0.03, 'square', 0.02) // hi-hat tick
      this.step++
      this.next += eighth
    }
  }

  progress() {
    if (!this.playing || !this.ctx) return 0
    const t = TRACKS[this.track]
    const loop = t.lead.length * (60 / t.bpm / 2)
    return (((this.ctx.currentTime - this.started) % loop) + loop) % loop / loop
  }

  stop() {
    clearInterval(this.timer)
    this.playing = false
  }

  /** A soft tick: shutter, snake food, message received */
  click() {
    const ctx = this.ensure()
    this.note(88, ctx.currentTime, 0.05, 'sine', 0.08)
  }
}
