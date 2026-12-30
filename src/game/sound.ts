import type { Lang, Line } from './announce'

/** Small Web Audio sound kit: door chime, horn, warnings and a motor hum. */
export class Sound {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private motorOsc: OscillatorNode | null = null
  private motorGain: GainNode | null = null
  private whineOsc: OscillatorNode | null = null
  private whineGain: GainNode | null = null
  private rumbleGain: GainNode | null = null
  muted = false

  start() {
    if (this.ctx) return void this.ctx.resume()
    const ctx = new AudioContext()
    this.ctx = ctx
    this.master = ctx.createGain()
    this.master.gain.value = this.muted ? 0 : 0.6
    this.master.connect(ctx.destination)

    this.motorOsc = ctx.createOscillator()
    this.motorOsc.type = 'sawtooth'
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 520
    this.motorGain = ctx.createGain()
    this.motorGain.gain.value = 0
    this.motorOsc.connect(filter).connect(this.motorGain).connect(this.master)
    this.motorOsc.start()

    // traction inverter whine: a pure tone that climbs with speed while powering or braking
    this.whineOsc = ctx.createOscillator()
    this.whineOsc.type = 'sine'
    this.whineGain = ctx.createGain()
    this.whineGain.gain.value = 0
    this.whineOsc.connect(this.whineGain).connect(this.master)
    this.whineOsc.start()

    // wheel/rail rumble: filtered noise that grows with speed
    const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
    const noise = ctx.createBufferSource()
    noise.buffer = buf
    noise.loop = true
    const lp = ctx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 260
    this.rumbleGain = ctx.createGain()
    this.rumbleGain.gain.value = 0
    noise.connect(lp).connect(this.rumbleGain).connect(this.master)
    noise.start()
  }

  setMuted(m: boolean) {
    this.muted = m
    if (m) this.hush()
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05)
  }

  private tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.2, at = 0) {
    if (!this.ctx || !this.master) return
    const t = this.ctx.currentTime + at
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = type
    osc.frequency.value = freq
    gain.gain.setValueAtTime(0, t)
    gain.gain.linearRampToValueAtTime(vol, t + 0.01)
    gain.gain.exponentialRampToValueAtTime(0.001, t + dur)
    osc.connect(gain).connect(this.master)
    osc.start(t)
    osc.stop(t + dur + 0.05)
  }

  chime() {
    this.tone(784, 0.6, 'sine', 0.18)
    this.tone(622, 0.9, 'sine', 0.18, 0.45)
  }

  /** Two-tone gong that precedes every on-board announcement */
  gong() {
    this.tone(659, 0.9, 'sine', 0.16)
    this.tone(523, 1.2, 'sine', 0.16, 0.5)
  }

  /** Rapid warning beeps while the doors close */
  doorBeeps() {
    for (let i = 0; i < 6; i++) this.tone(1760, 0.12, 'square', 0.035, i * 0.25)
  }

  /** Which languages the announcer uses */
  langs: Lang[] = ['kn', 'en']
  /** Called with each line as it starts being read out, and with null when the announcement ends */
  onCaption: ((line: Line | null) => void) | null = null
  private announceTimer = 0
  /** Counts announcements, so that an earlier one's timers leave a later one's captions alone */
  private round = 0

  /** Stops the announcement being made, and any about to be */
  private hush() {
    clearTimeout(this.announceTimer)
    this.round++
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel()
    this.onCaption?.(null)
  }

  /** Best installed voice for a language (Kannada: kn-IN, Tamil: ta-IN, Marathi: mr-IN, or a Hindi voice, which reads the same script; Hindi: hi-IN, Malayalam: ml-IN, Bengali: bn-IN; English: Indian English if present). */
  voiceFor(lang: Lang): SpeechSynthesisVoice | null {
    if (typeof speechSynthesis === 'undefined') return null
    const vs = speechSynthesis.getVoices()
    const l = (v: SpeechSynthesisVoice) => v.lang.toLowerCase().replace('_', '-')
    if (lang !== 'en') return vs.find((v) => l(v).startsWith(lang)) ?? (lang === 'mr' ? vs.find((v) => l(v).startsWith('hi')) : null) ?? null
    return vs.find((v) => l(v) === 'en-in') ?? vs.find((v) => l(v).startsWith('en')) ?? null
  }

  /** On-board announcement: gong, then each line read out in turn by a voice for its language. */
  announce(lines: Line[], delay = 1.2) {
    if (this.muted) return
    const chosen = lines.filter((l) => this.langs.includes(l.lang))
    if (!chosen.length) return
    this.gong()
    const synth = typeof speechSynthesis === 'undefined' ? null : speechSynthesis
    clearTimeout(this.announceTimer)
    this.announceTimer = window.setTimeout(() => {
      if (this.muted) return
      const round = ++this.round
      const caption = (line: Line | null, ms: number) => window.setTimeout(() => round === this.round && this.onCaption?.(line), ms)
      chosen.forEach((line, i) => {
        const voice = this.voiceFor(line.lang)
        // no voice for this language: still caption it, just don't read it out
        if (!synth || !voice) {
          caption(line, i * 3000)
          if (i === chosen.length - 1) caption(null, i * 3000 + 3500)
          return
        }
        const u = new SpeechSynthesisUtterance(line.text)
        u.voice = voice
        u.lang = voice.lang
        u.rate = line.lang !== 'en' ? 0.95 : 0.92
        u.volume = 0.9
        u.onstart = () => this.onCaption?.(line)
        if (i === chosen.length - 1) u.onend = u.onerror = () => caption(null, 1200)
        synth.speak(u)
      })
    }, delay * 1000)
  }

  beep() {
    this.tone(1400, 0.07, 'square', 0.04)
  }

  alarm() {
    for (let i = 0; i < 3; i++) this.tone(i % 2 ? 740 : 988, 0.18, 'square', 0.07, i * 0.2)
  }

  horn() {
    this.tone(277, 0.7, 'sawtooth', 0.07)
    this.tone(349, 0.7, 'sawtooth', 0.05)
  }

  motor(speed: number, powering: boolean, braking: boolean) {
    if (!this.ctx || !this.motorOsc || !this.motorGain) return
    const t = this.ctx.currentTime
    this.motorOsc.frequency.setTargetAtTime(28 + speed * 10, t, 0.1)
    let vol = 0
    if (powering) vol = 0.07
    else if (braking && speed > 0.5) vol = 0.035
    else if (speed > 0.5) vol = 0.018
    this.motorGain.gain.setTargetAtTime(vol, t, 0.15)
    if (this.whineOsc && this.whineGain && this.rumbleGain) {
      this.whineOsc.frequency.setTargetAtTime(180 + speed * 38, t, 0.1)
      const w = speed > 0.3 && (powering || braking) ? (powering ? 0.022 : 0.014) * Math.min(1, speed / 3) : 0
      this.whineGain.gain.setTargetAtTime(w, t, 0.2)
      this.rumbleGain.gain.setTargetAtTime(Math.min(0.12, speed * 0.006), t, 0.3)
    }
  }

  close() {
    this.hush()
    this.ctx?.close()
    this.ctx = null
  }
}
