import { STATIONS, terminusOf, type Dir, type Station } from './data'

// On-board announcements, Namma Metro style: Kannada first, then English.

export type Lang = 'kn' | 'en'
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

/** The Kannada board names use a dash between paired names; read it as a pause. */
const spokenKn = (st: Station) => st.kn.replace(' - ', ', ')

/** `station` is the stop concerned; for 'bound' it is ignored and the trip's terminus is used. */
export function announcement(kind: AnnounceKind, station: number, dir: Dir = 1): Line[] {
  const st = STATIONS[station]
  switch (kind) {
    case 'bound': {
      const end = STATIONS[terminusOf(dir)]
      return [
        { lang: 'kn', text: `ಈ ರೈಲು ${spokenKn(end)} ಕಡೆಗೆ ಹೋಗುತ್ತದೆ. ದಯವಿಟ್ಟು ಹತ್ತಿ.` },
        { lang: 'en', text: `This train goes to ${spokenEn(end)}. Please board.` },
      ]
    }
    case 'depart':
      return [
        { lang: 'kn', text: `ಮುಂದಿನ ನಿಲ್ದಾಣ ${spokenKn(st)}.${st.knNote ? ' ' + st.knNote + '.' : ''}` },
        { lang: 'en', text: `Next station is ${spokenEn(st)}.${st.note ? ' ' + st.note + '.' : ''}` },
      ]
    case 'approach':
      return [
        { lang: 'kn', text: `ನಾವು ${spokenKn(st)} ನಿಲ್ದಾಣವನ್ನು ತಲುಪುತ್ತಿದ್ದೇವೆ.` },
        { lang: 'en', text: `We are arriving at ${spokenEn(st)}.` },
      ]
    case 'arrive':
      return station === terminusOf(dir)
        ? [
            { lang: 'kn', text: `ಇದು ${spokenKn(st)} ನಿಲ್ದಾಣ. ಈ ರೈಲು ಇಲ್ಲಿಗೆ ಕೊನೆಗೊಳ್ಳುತ್ತದೆ. ದಯವಿಟ್ಟು ಇಳಿಯಿರಿ.` },
            { lang: 'en', text: `This is ${spokenEn(st)}. This train terminates here. Please alight.` },
          ]
        : [
            { lang: 'kn', text: `ಇದು ${spokenKn(st)} ನಿಲ್ದಾಣ. ಬಾಗಿಲುಗಳು ಎಡಬದಿಗೆ ತೆರೆಯಲಿವೆ.` },
            { lang: 'en', text: `This is ${spokenEn(st)}. Doors will open on the left.` },
          ]
    case 'closing':
      return [
        { lang: 'kn', text: 'ಬಾಗಿಲುಗಳು ಮುಚ್ಚುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬಾಗಿಲುಗಳಿಂದ ದೂರ ನಿಲ್ಲಿ.' },
        { lang: 'en', text: 'Doors are closing. Please stand clear of the doors.' },
      ]
  }
}
