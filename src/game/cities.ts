// The two cities in the game: everything that differs between Namma Metro (Bengaluru) and
// Chennai Metro, apart from the lines themselves: the language on the boards and in the
// announcements, the operator's name, and the trains it runs.

export type City = 'blr' | 'chn' | 'chs'
/** The city's own language, shown above the English (BCP 47 code, also used to pick a voice) */
export type LocalLang = 'kn' | 'ta'

export interface CityInfo {
  id: City
  name: string
  /** The city it serves: networks in the same city share interchanges (Chennai Metro and the suburban lines) */
  area: string
  /** What the operator calls itself to passengers */
  brand: string
  lang: LocalLang
  /** The language's name in its own script, and a one-letter short form, for the language button */
  langName: string
  langShort: string
  /** CSS font stack for the local script */
  font: string
  /** Coaches per train */
  cars: number
  /**
   * Which trains: BMRCL's silver BEML sets with line-coloured bands, CMRL's blue-nosed Alstom sets,
   * or Southern Railway's suburban EMUs (white with violet bands)
   */
  train: 'bmrcl' | 'cmrl' | 'emu'
  /** Words on the signs and screens, in the local language */
  text: {
    platform: string
    /** "towards X", and the word alone for the column heading on the train indicator */
    towards: (station: string) => string
    towardsWord: string
    time: string
    welcome: string
    mindGap: string
    emergencyStop: string
    wayOut: string
    customerCare: string
    outOfService: string
    thisStation: string
    nextStation: string
    thankYou: string
    /** The word that follows a line's colour in its name ("ನೇರಳೆ ಮಾರ್ಗ", "நீல வழித்தடம்") */
    lineWord: string
    /** "Change here for the X line" / "for the X and Y lines", given the colour words */
    changeFor: (colours: string[]) => string
  }
  /** The on-board announcements in the local language */
  say: {
    bound: (end: string) => string
    next: (station: string, note?: string) => string
    approach: (station: string) => string
    arrive: (station: string) => string
    terminus: (station: string) => string
    closing: string
  }
}

const CITY_LIST: Omit<Record<City, CityInfo>, 'chs'> = {
  blr: {
    id: 'blr',
    name: 'Bengaluru',
    area: 'Bengaluru',
    brand: 'Namma Metro',
    lang: 'kn',
    langName: 'ಕನ್ನಡ',
    langShort: 'ಕ',
    font: "'Noto Sans Kannada', 'Kannada Sangam MN', system-ui, sans-serif",
    cars: 6,
    train: 'bmrcl',
    text: {
      platform: 'ಪ್ಲಾಟ್‌ಫಾರ್ಮ್',
      towards: (s) => `${s} ಕಡೆಗೆ`,
      towardsWord: 'ಕಡೆಗೆ',
      time: 'ಸಮಯ',
      welcome: 'ಬೆಂಗಳೂರು ಮೆಟ್ರೋ - ನಮ್ಮ ಮೆಟ್ರೋಗೆ ಸ್ವಾಗತ',
      mindGap: 'ದಯಮಾಡಿ ಅಂತರವನ್ನು ಗಮನಿಸಿ',
      emergencyStop: 'ತುರ್ತು ರೈಲು ನಿಲುಗಡೆ',
      wayOut: 'ನಿರ್ಗಮನ',
      customerCare: 'ಗ್ರಾಹಕ ಸೇವೆ',
      outOfService: 'ಸೇವೆಯಲ್ಲಿಲ್ಲ',
      thisStation: 'ಈ ನಿಲ್ದಾಣ',
      nextStation: 'ಮುಂದಿನ ನಿಲ್ದಾಣ',
      thankYou: 'ಧನ್ಯವಾದಗಳು',
      lineWord: ' ಮಾರ್ಗ',
      changeFor: (c) => (c.length === 1 ? `${c[0]} ಮಾರ್ಗಕ್ಕೆ ಇಲ್ಲಿ ಬದಲಾಯಿಸಿ` : `${c.join(' ಮತ್ತು ')} ಮಾರ್ಗಗಳಿಗೆ ಇಲ್ಲಿ ಬದಲಾಯಿಸಿ`),
    },
    say: {
      bound: (end) => `ಈ ರೈಲು ${end} ಕಡೆಗೆ ಹೋಗುತ್ತದೆ. ದಯವಿಟ್ಟು ಹತ್ತಿ.`,
      next: (st, note) => `ಮುಂದಿನ ನಿಲ್ದಾಣ ${st}.${note ? ' ' + note + '.' : ''}`,
      approach: (st) => `ನಾವು ${st} ನಿಲ್ದಾಣವನ್ನು ತಲುಪುತ್ತಿದ್ದೇವೆ.`,
      arrive: (st) => `ಇದು ${st} ನಿಲ್ದಾಣ. ಬಾಗಿಲುಗಳು ಎಡಬದಿಗೆ ತೆರೆಯಲಿವೆ.`,
      terminus: (st) => `ಇದು ${st} ನಿಲ್ದಾಣ. ಈ ರೈಲು ಇಲ್ಲಿಗೆ ಕೊನೆಗೊಳ್ಳುತ್ತದೆ. ದಯವಿಟ್ಟು ಇಳಿಯಿರಿ.`,
      closing: 'ಬಾಗಿಲುಗಳು ಮುಚ್ಚುತ್ತಿವೆ. ದಯವಿಟ್ಟು ಬಾಗಿಲುಗಳಿಂದ ದೂರ ನಿಲ್ಲಿ.',
    },
  },
  chn: {
    id: 'chn',
    name: 'Chennai',
    area: 'Chennai',
    brand: 'Chennai Metro',
    lang: 'ta',
    langName: 'தமிழ்',
    langShort: 'த',
    font: "'Noto Sans Tamil', 'Tamil Sangam MN', system-ui, sans-serif",
    cars: 4,
    train: 'cmrl',
    text: {
      platform: 'நடைமேடை',
      towards: (s) => `${s} நோக்கி`,
      towardsWord: 'நோக்கி',
      time: 'நேரம்',
      welcome: 'சென்னை மெட்ரோ ரயில் உங்களை வரவேற்கிறது',
      mindGap: 'இடைவெளியைக் கவனிக்கவும்',
      emergencyStop: 'அவசர ரயில் நிறுத்தம்',
      wayOut: 'வெளியேறும் வழி',
      customerCare: 'வாடிக்கையாளர் சேவை',
      outOfService: 'சேவையில் இல்லை',
      thisStation: 'இந்த நிலையம்',
      nextStation: 'அடுத்த நிலையம்',
      thankYou: 'நன்றி',
      lineWord: ' வழித்தடம்',
      changeFor: (c) => (c.length === 1 ? `${c[0]} வழித்தடத்திற்கு இங்கே மாறவும்` : `${c.join(' மற்றும் ')} வழித்தடங்களுக்கு இங்கே மாறவும்`),
    },
    say: {
      bound: (end) => `இந்த ரயில் ${end} வரை செல்லும். தயவுசெய்து ஏறவும்.`,
      next: (st, note) => `அடுத்த நிலையம் ${st}.${note ? ' ' + note + '.' : ''}`,
      approach: (st) => `நாம் ${st} நிலையத்தை நெருங்குகிறோம்.`,
      arrive: (st) => `இது ${st} நிலையம். கதவுகள் இடதுபுறம் திறக்கும்.`,
      terminus: (st) => `இது ${st} நிலையம். இந்த ரயில் இங்கே நிறைவடைகிறது. தயவுசெய்து இறங்கவும்.`,
      closing: 'கதவுகள் மூடப்படுகின்றன. தயவுசெய்து கதவுகளிலிருந்து விலகி நிற்கவும்.',
    },
  },
}

/** Chennai's suburban railway: Tamil like the metro, but Southern Railway's EMUs and their own welcome */
const CHS: CityInfo = {
  ...CITY_LIST.chn,
  id: 'chs',
  name: 'Chennai Suburban',
  brand: 'Chennai Suburban',
  cars: 6,
  train: 'emu',
  text: { ...CITY_LIST.chn.text, welcome: 'சென்னை புறநகர் ரயில் உங்களை வரவேற்கிறது' },
}

export const CITIES: Record<City, CityInfo> = { ...CITY_LIST, chs: CHS }
