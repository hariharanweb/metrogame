import { CITY, STATIONS, terminusOf, type Dir, type Station, words } from './data'
import type { LocalLang } from './cities'

// On-board announcements, as each city's metro makes them: the city's language first (Kannada
// in Bengaluru, Tamil in Chennai, Marathi in Mumbai and Pune, Hindi in Delhi, Malayalam in Kochi, Bengali in Kolkata), then English.

export type Lang = LocalLang | 'en'
export interface Line {
  lang: Lang
  text: string
}
export type AnnounceKind = 'arrive' | 'closing' | 'depart' | 'approach' | 'bound'

/** Station names as the English announcer reads them (signage abbreviations spelled out). */
const spokenEn = (st: Station) =>
  st.name
    .replace('S.G.Palya (Suddagunte Palya)', 'Suddagunte Palya')
    .replace('N.S.Palya - J.P.Nagar', 'N S Palya, J P Nagar')
    .replace('Bilekahalli - I.I.M.B', 'Bilekahalli, I I M B')
    .replace('R.V. Road', 'R V Road')
    .replace('Dr. M.G.R.', 'Doctor M G R')
    .replace('AG-DMS', 'A G, D M S')
    .replace(/^LIC$/, 'L I C')
    .replace(/^KMC$/, 'K M C')
    .replace(/^CMBT$/, 'C M B T')
    .replace('PTC', 'P T C')
    .replace('SRMC', 'S R M C')
    .replace('St. Thomas', 'Saint Thomas')
    .replace('CSMI Airport - T', 'Chhatrapati Shivaji Maharaj International Airport, Terminal ')
    .replace('CSMT Metro', 'Chhatrapati Shivaji Maharaj Terminus Metro')
    .replace('JVLR', 'J V L R')
    .replace('Vikhroli EEH', 'Vikhroli, Eastern Express Highway')

/** The local board names use a dash between paired names; read it as a pause. */
const spokenLocal = (st: Station) => st.local.replace(' - ', ', ')

/** `station` is the stop concerned; for 'bound' it is ignored and the trip's terminus is used. */
export function announcement(kind: AnnounceKind, station: number, dir: Dir = 1): Line[] {
  return linesFor(kind, station, dir).map((l) => (l.lang === 'en' ? { ...l, text: words(l.text) } : l))
}

function linesFor(kind: AnnounceKind, station: number, dir: Dir): Line[] {
  const st = STATIONS[station]
  const say = CITY.say
  const lang = CITY.lang
  switch (kind) {
    case 'bound': {
      const end = STATIONS[terminusOf(dir)]
      return [
        { lang, text: say.bound(spokenLocal(end)) },
        { lang: 'en', text: `This train goes to ${spokenEn(end)}. Please board.` },
      ]
    }
    case 'depart':
      return [
        { lang, text: say.next(spokenLocal(st), st.localNote) },
        { lang: 'en', text: `Next station is ${spokenEn(st)}.${st.note ? ' ' + st.note + '.' : ''}` },
      ]
    case 'approach':
      return [
        { lang, text: say.approach(spokenLocal(st)) },
        { lang: 'en', text: `We are arriving at ${spokenEn(st)}.` },
      ]
    case 'arrive':
      return station === terminusOf(dir)
        ? [
            { lang, text: say.terminus(spokenLocal(st)) },
            { lang: 'en', text: `This is ${spokenEn(st)}. This train terminates here. Please alight.` },
          ]
        : [
            { lang, text: say.arrive(spokenLocal(st)) },
            { lang: 'en', text: `This is ${spokenEn(st)}. Doors will open on the left.` },
          ]
    case 'closing':
      return [
        { lang, text: say.closing },
        { lang: 'en', text: 'Doors are closing. Please stand clear of the doors.' },
      ]
  }
}
