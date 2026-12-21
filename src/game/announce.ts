import { STATIONS, terminusOf, type Dir, type Station } from './data'

// On-board announcements, Chennai Metro style: Tamil first, then English.

export type Lang = 'ta' | 'en'
export interface Line {
  lang: Lang
  text: string
}
export type AnnounceKind = 'arrive' | 'closing' | 'depart' | 'approach' | 'bound'

/** Station names as the English announcer reads them (signage abbreviations spelled out). */
const spokenEn = (st: Station) =>
  st.name
    .replace('Dr. M.G.R.', 'Doctor M G R')
    .replace('AG-DMS', 'A G, D M S')
    .replace(/^LIC$/, 'L I C')
    .replace(/^KMC$/, 'K M C')
    .replace(/^CMBT$/, 'C M B T')
    .replace('PTC', 'P T C')
    .replace('St. Thomas', 'Saint Thomas')

/** The Tamil board names use a dash between paired names; read it as a pause. */
const spokenTa = (st: Station) => st.ta.replace(' - ', ', ')

/** `station` is the stop concerned; for 'bound' it is ignored and the trip's terminus is used. */
export function announcement(kind: AnnounceKind, station: number, dir: Dir = 1): Line[] {
  const st = STATIONS[station]
  switch (kind) {
    case 'bound': {
      const end = STATIONS[terminusOf(dir)]
      return [
        { lang: 'ta', text: `இந்த ரயில் ${spokenTa(end)} வரை செல்லும். தயவுசெய்து ஏறவும்.` },
        { lang: 'en', text: `This train goes to ${spokenEn(end)}. Please board.` },
      ]
    }
    case 'depart':
      return [
        { lang: 'ta', text: `அடுத்த நிலையம் ${spokenTa(st)}.${st.taNote ? ' ' + st.taNote + '.' : ''}` },
        { lang: 'en', text: `Next station is ${spokenEn(st)}.${st.note ? ' ' + st.note + '.' : ''}` },
      ]
    case 'approach':
      return [
        { lang: 'ta', text: `நாம் ${spokenTa(st)} நிலையத்தை நெருங்குகிறோம்.` },
        { lang: 'en', text: `We are arriving at ${spokenEn(st)}.` },
      ]
    case 'arrive':
      return station === terminusOf(dir)
        ? [
            { lang: 'ta', text: `இது ${spokenTa(st)} நிலையம். இந்த ரயில் இங்கே நிறைவடைகிறது. தயவுசெய்து இறங்கவும்.` },
            { lang: 'en', text: `This is ${spokenEn(st)}. This train terminates here. Please alight.` },
          ]
        : [
            { lang: 'ta', text: `இது ${spokenTa(st)} நிலையம். கதவுகள் இடதுபுறம் திறக்கும்.` },
            { lang: 'en', text: `This is ${spokenEn(st)}. Doors will open on the left.` },
          ]
    case 'closing':
      return [
        { lang: 'ta', text: 'கதவுகள் மூடப்படுகின்றன. தயவுசெய்து கதவுகளிலிருந்து விலகி நிற்கவும்.' },
        { lang: 'en', text: 'Doors are closing. Please stand clear of the doors.' },
      ]
  }
}
