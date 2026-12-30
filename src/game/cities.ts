// The cities in the game: everything that differs between Namma Metro (Bengaluru), Chennai Metro,
// Mumbai Metro, Pune Metro, Delhi Metro, Kochi Metro and the Water Metros, apart from the lines themselves: the language on the boards and in the
// announcements, the operator's name, and the trains it runs.

export type City = 'blr' | 'chn' | 'chs' | 'cmo' | 'mum' | 'mno' | 'mbs' | 'del' | 'koc' | 'kwm' | 'mwm' | 'ggn' | 'kol' | 'pun' | 'vnd'
/** The city's own language, shown above the English (BCP 47 code, also used to pick a voice) */
export type LocalLang = 'kn' | 'ta' | 'mr' | 'hi' | 'ml' | 'bn'

export interface CityInfo {
  id: City
  name: string
  /** The city it serves: networks in the same city share interchanges (Chennai Metro and the suburban lines, Mumbai Metro, the Monorail and the suburban lines) */
  area: string
  /** What the operator calls itself to passengers */
  brand: string
  /** Shown under the name on the start screen's city switch, in place of the brand */
  tagline?: string
  lang: LocalLang
  /** The language's name in its own script, and a one-letter short form, for the language button */
  langName: string
  /** The language's name in English */
  langEn: string
  langShort: string
  /** CSS font stack for the local script */
  font: string
  /** Coaches per train (a line may run shorter ones: Line.cars) */
  cars: number
  /**
   * Which trains: BMRCL's silver BEML sets with line-coloured bands, CMRL's blue-nosed Alstom sets,
   * Kochi's teal-nosed ones,
   * the suburban EMUs (white with violet bands in Chennai, white and purple with a yellow front in Mumbai), Mumbai's stainless sets with the
   * nose and stripes in the line's colour, Delhi's steel sets with a band in the line's colour, the monorails' straddle-beam trains, each in one of the city's bright colours,
   * the Water Metros' electric boats, Gurugram's short silver and blue sets, or Kolkata's
   * blue and silver sets with a red band (steel and green on the Green Line), or Pune's black-faced aluminium sets
   * edged in the line's colour (magenta ones on the Pink Line), or the long-nosed Vande Bharat Express
   */
  train: 'bmrcl' | 'cmrl' | 'emu' | 'mumbai' | 'mono' | 'dmrc' | 'kmrl' | 'boat' | 'rmg' | 'kolkata' | 'pune' | 'vande'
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

const CITY_LIST: Omit<Record<City, CityInfo>, 'chs' | 'cmo' | 'mno' | 'mbs' | 'kwm' | 'mwm' | 'ggn' | 'pun' | 'vnd'> = {
  blr: {
    id: 'blr',
    name: 'Bengaluru',
    area: 'Bengaluru',
    brand: 'Namma Metro',
    lang: 'kn',
    langName: 'ಕನ್ನಡ',
    langEn: 'Kannada',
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
    langEn: 'Tamil',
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
  mum: {
    id: 'mum',
    name: 'Mumbai',
    area: 'Mumbai',
    brand: 'Mumbai Metro',
    lang: 'mr',
    langName: 'मराठी',
    langEn: 'Marathi',
    langShort: 'म',
    font: "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Devanagari Sangam MN', system-ui, sans-serif",
    cars: 6,
    train: 'mumbai',
    text: {
      platform: 'फलाट',
      towards: (s) => `${s} कडे`,
      towardsWord: 'कडे',
      time: 'वेळ',
      welcome: 'मुंबई मेट्रोमध्ये आपले स्वागत आहे',
      mindGap: 'कृपया अंतराकडे लक्ष द्या',
      emergencyStop: 'आपत्कालीन ट्रेन थांबा',
      wayOut: 'बाहेर जाण्याचा मार्ग',
      customerCare: 'ग्राहक सेवा',
      outOfService: 'सेवेत नाही',
      thisStation: 'हे स्थानक',
      nextStation: 'पुढील स्थानक',
      thankYou: 'धन्यवाद',
      lineWord: ' मार्गिका',
      changeFor: (colours) => {
        // before a postposition the colour word inflects: पिवळी → पिवळ्या, निळी → निळ्या, हिरवी → हिरव्या, जांभळी → जांभळ्या
        const c = colours.map((w) => w.replace(/^(पिवळ|निळ|हिरव|जांभळ)ी/, '$1्या'))
        return c.length === 1 ? `${c[0]} मार्गिकेसाठी येथे बदला` : `${c.join(' आणि ')} मार्गिकांसाठी येथे बदला`
      },
    },
    say: {
      bound: (end) => `ही ट्रेन ${end} पर्यंत जाईल. कृपया आत या.`,
      next: (st, note) => `पुढील स्थानक ${st}.${note ? ' ' + note + '.' : ''}`,
      approach: (st) => `आपण ${st} स्थानकावर पोहोचत आहोत.`,
      arrive: (st) => `हे ${st} स्थानक आहे. दरवाजे डाव्या बाजूला उघडतील.`,
      terminus: (st) => `हे ${st} स्थानक आहे. ही ट्रेन येथे समाप्त होत आहे. कृपया उतरा.`,
      closing: 'दरवाजे बंद होत आहेत. कृपया दरवाजांपासून दूर उभे राहा.',
    },
  },
  del: {
    id: 'del',
    name: 'Delhi',
    area: 'Delhi',
    brand: 'Delhi Metro',
    lang: 'hi',
    langName: 'हिन्दी',
    langEn: 'Hindi',
    langShort: 'हि',
    font: "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Devanagari Sangam MN', system-ui, sans-serif",
    cars: 6,
    train: 'dmrc',
    text: {
      platform: 'प्लेटफॉर्म',
      towards: (s) => `${s} की ओर`,
      towardsWord: 'की ओर',
      time: 'समय',
      welcome: 'दिल्ली मेट्रो में आपका स्वागत है',
      mindGap: 'कृपया दूरी का ध्यान रखें',
      emergencyStop: 'आपातकालीन ट्रेन स्टॉप',
      wayOut: 'निकास',
      customerCare: 'ग्राहक सेवा',
      outOfService: 'सेवा में नहीं',
      thisStation: 'यह स्टेशन',
      nextStation: 'अगला स्टेशन',
      thankYou: 'धन्यवाद',
      lineWord: ' लाइन',
      changeFor: (c) => (c.length === 1 ? `${c[0]} लाइन के लिए यहाँ बदलें` : `${c.join(' और ')} लाइनों के लिए यहाँ बदलें`),
    },
    say: {
      bound: (end) => `यह ट्रेन ${end} तक जाएगी। कृपया सवार हों।`,
      next: (st, note) => `अगला स्टेशन ${st} है।${note ? ' ' + note + '।' : ''}`,
      approach: (st) => `हम ${st} स्टेशन पहुँच रहे हैं।`,
      arrive: (st) => `यह ${st} स्टेशन है। दरवाज़े बाईं ओर खुलेंगे।`,
      terminus: (st) => `यह ${st} स्टेशन है। यह ट्रेन यहीं समाप्त होती है। कृपया उतर जाएँ।`,
      closing: 'दरवाज़े बंद हो रहे हैं। कृपया दरवाज़ों से हटकर खड़े हों।',
    },
  },
  kol: {
    id: 'kol',
    name: 'Kolkata',
    area: 'Kolkata',
    brand: 'Kolkata Metro',
    lang: 'bn',
    langName: 'বাংলা',
    langEn: 'Bengali',
    langShort: 'বা',
    font: "'Noto Sans Bengali', 'Kohinoor Bangla', 'Bangla Sangam MN', system-ui, sans-serif",
    cars: 6,
    train: 'kolkata',
    text: {
      platform: 'প্ল্যাটফর্ম',
      towards: (s) => `${s} অভিমুখে`,
      towardsWord: 'অভিমুখে',
      time: 'সময়',
      welcome: 'কলকাতা মেট্রোয় আপনাকে স্বাগত',
      mindGap: 'ট্রেন ও প্ল্যাটফর্মের মাঝের ফাঁক খেয়াল রাখুন',
      emergencyStop: 'জরুরি ট্রেন স্টপ',
      wayOut: 'প্রস্থান',
      customerCare: 'যাত্রী সহায়তা',
      outOfService: 'পরিষেবায় নেই',
      thisStation: 'এই স্টেশন',
      nextStation: 'পরবর্তী স্টেশন',
      thankYou: 'ধন্যবাদ',
      lineWord: ' লাইন',
      changeFor: (c) => (c.length === 1 ? `${c[0]} লাইনের জন্য এখানে বদল করুন` : `${c.join(' ও ')} লাইনের জন্য এখানে বদল করুন`),
    },
    say: {
      bound: (end) => `এই ট্রেন ${end} পর্যন্ত যাবে। অনুগ্রহ করে ট্রেনে উঠুন।`,
      next: (st, note) => `পরবর্তী স্টেশন ${st}।${note ? ' ' + note + '।' : ''}`,
      approach: (st) => `আমরা ${st} স্টেশনে পৌঁছচ্ছি।`,
      arrive: (st) => `এটি ${st} স্টেশন। দরজা বাঁ দিকে খুলবে।`,
      terminus: (st) => `এটি ${st} স্টেশন। এই ট্রেনের যাত্রা এখানেই শেষ। অনুগ্রহ করে নেমে যান।`,
      closing: 'দরজা বন্ধ হচ্ছে। অনুগ্রহ করে দরজা থেকে সরে দাঁড়ান।',
    },
  },
  koc: {
    id: 'koc',
    name: 'Kochi',
    area: 'Kochi',
    brand: 'Kochi Metro',
    lang: 'ml',
    langName: 'മലയാളം',
    langEn: 'Malayalam',
    langShort: 'മ',
    font: "'Noto Sans Malayalam', 'Malayalam Sangam MN', system-ui, sans-serif",
    cars: 3,
    train: 'kmrl',
    text: {
      platform: 'പ്ലാറ്റ്ഫോം',
      towards: (s) => `${s} ഭാഗത്തേക്ക്`,
      towardsWord: 'ഭാഗത്തേക്ക്',
      time: 'സമയം',
      welcome: 'കൊച്ചി മെട്രോയിലേക്ക് സ്വാഗതം',
      mindGap: 'ദയവായി വിടവ് ശ്രദ്ധിക്കുക',
      emergencyStop: 'അടിയന്തര ട്രെയിൻ സ്റ്റോപ്പ്',
      wayOut: 'പുറത്തേക്ക്',
      customerCare: 'കസ്റ്റമർ കെയർ',
      outOfService: 'സർവീസിലില്ല',
      thisStation: 'ഈ സ്റ്റേഷൻ',
      nextStation: 'അടുത്ത സ്റ്റേഷൻ',
      thankYou: 'നന്ദി',
      lineWord: ' ലൈൻ',
      changeFor: (c) => (c.length === 1 ? `${c[0]} ലൈനിലേക്ക് ഇവിടെ മാറുക` : `${c.join(', ')} ലൈനുകളിലേക്ക് ഇവിടെ മാറുക`),
    },
    say: {
      bound: (end) => `ഈ ട്രെയിൻ ${end} വരെ പോകും. ദയവായി കയറുക.`,
      next: (st, note) => `അടുത്ത സ്റ്റേഷൻ ${st}.${note ? ' ' + note + '.' : ''}`,
      approach: (st) => `നമ്മൾ ${st} സ്റ്റേഷനിൽ എത്തുകയാണ്.`,
      arrive: (st) => `ഇത് ${st} സ്റ്റേഷനാണ്. വാതിലുകൾ ഇടതുവശത്ത് തുറക്കും.`,
      terminus: (st) => `ഇത് ${st} സ്റ്റേഷനാണ്. ഈ ട്രെയിൻ ഇവിടെ യാത്ര അവസാനിപ്പിക്കുന്നു. ദയവായി ഇറങ്ങുക.`,
      closing: 'വാതിലുകൾ അടയുന്നു. ദയവായി വാതിലുകളിൽ നിന്ന് മാറി നിൽക്കുക.',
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

/** The Chennai Monorail: planned from 2006, dropped for the metro and never built. Tamil, on straddle-beam trains */
const CMO: CityInfo = {
  ...CITY_LIST.chn,
  id: 'cmo',
  name: 'Chennai Monorail',
  brand: 'Chennai Monorail',
  tagline: 'Planned, never built',
  // the plan was for four short coaches: two car bodies, each painted as a pair, as in Mumbai
  cars: 2,
  train: 'mono',
  text: { ...CITY_LIST.chn.text, welcome: 'சென்னை மோனோரெயில் உங்களை வரவேற்கிறது' },
}

/** The Mumbai Monorail: Marathi like the metro, but short trains astride a concrete beam */
const MNO: CityInfo = {
  ...CITY_LIST.mum,
  id: 'mno',
  name: 'Mumbai Monorail',
  brand: 'Mumbai Monorail',
  // a real train is four 11 m coaches (44.8 m); here two car bodies, each painted as a pair of them
  cars: 2,
  train: 'mono',
  text: { ...CITY_LIST.mum.text, welcome: 'मुंबई मोनोरेलमध्ये आपले स्वागत आहे' },
}

/** Mumbai's suburban railway, the locals. Real trains have 12 or 15 coaches; the platforms here are built for 6 */
const MBS: CityInfo = {
  ...CITY_LIST.mum,
  id: 'mbs',
  name: 'Mumbai Suburban',
  brand: 'Mumbai Suburban',
  cars: 6,
  train: 'emu',
  text: { ...CITY_LIST.mum.text, welcome: 'मुंबई उपनगरीय रेल्वेमध्ये आपले स्वागत आहे' },
}

/** Kochi Water Metro: the metro's sister network of electric ferries on the backwaters. Its stops are terminals, its trains boats */
const KWM: CityInfo = {
  ...CITY_LIST.koc,
  id: 'kwm',
  name: 'Kochi Water Metro',
  brand: 'Kochi Water Metro',
  tagline: 'Electric boats',
  cars: 1,
  train: 'boat',
  text: {
    ...CITY_LIST.koc.text,
    welcome: 'കൊച്ചി വാട്ടർ മെട്രോയിലേക്ക് സ്വാഗതം',
    thisStation: 'ഈ ടെർമിനൽ',
    nextStation: 'അടുത്ത ടെർമിനൽ',
    lineWord: ' റൂട്ട്',
    changeFor: (c) => (c.length === 1 ? `${c[0]} റൂട്ടിലേക്ക് ഇവിടെ മാറുക` : `${c.join(', ')} റൂട്ടുകളിലേക്ക് ഇവിടെ മാറുക`),
  },
  say: {
    bound: (end) => `ഈ ബോട്ട് ${end} വരെ പോകും. ദയവായി കയറുക.`,
    next: (st, note) => `അടുത്ത ടെർമിനൽ ${st}.${note ? ' ' + note + '.' : ''}`,
    approach: (st) => `നമ്മൾ ${st} ടെർമിനലിൽ എത്തുകയാണ്.`,
    arrive: (st) => `ഇത് ${st} ടെർമിനലാണ്. വാതിലുകൾ ഇടതുവശത്ത് തുറക്കും.`,
    terminus: (st) => `ഇത് ${st} ടെർമിനലാണ്. ഈ ബോട്ട് ഇവിടെ യാത്ര അവസാനിപ്പിക്കുന്നു. ദയവായി ഇറങ്ങുക.`,
    closing: CITY_LIST.koc.say.closing,
  },
}

/** Mumbai Water Metro: planned with Kochi's as its model, its first phase due in 2029. Marathi, on faster boats */
const MWM: CityInfo = {
  ...CITY_LIST.mum,
  id: 'mwm',
  name: 'Mumbai Water Metro',
  brand: 'Mumbai Water Metro',
  tagline: 'Planned for 2029',
  cars: 1,
  train: 'boat',
  text: {
    ...CITY_LIST.mum.text,
    welcome: 'मुंबई वॉटर मेट्रोमध्ये आपले स्वागत आहे',
    thisStation: 'हे टर्मिनल',
    nextStation: 'पुढील टर्मिनल',
    lineWord: ' मार्ग',
    changeFor: (c) => (c.length === 1 ? `${c[0]} मार्गासाठी येथे बदला` : `${c.slice(0, -1).join(', ')} आणि ${c[c.length - 1]} मार्गांसाठी येथे बदला`),
  },
  say: {
    bound: (end) => `ही बोट ${end} पर्यंत जाईल. कृपया आत या.`,
    next: (st, note) => `पुढील टर्मिनल ${st}.${note ? ' ' + note + '.' : ''}`,
    approach: (st) => `आपण ${st} टर्मिनलवर पोहोचत आहोत.`,
    arrive: (st) => `हे ${st} टर्मिनल आहे. दरवाजे डाव्या बाजूला उघडतील.`,
    terminus: (st) => `हे ${st} टर्मिनल आहे. ही बोट येथे समाप्त होत आहे. कृपया उतरा.`,
    closing: CITY_LIST.mum.say.closing,
  },
}

/** Gurugram Metro: Delhi's neighbour, joined to its Yellow Line at two stations. Hindi, on 3-coach trains fed by a third rail */
const GGN: CityInfo = {
  ...CITY_LIST.del,
  id: 'ggn',
  name: 'Gurugram',
  brand: 'Gurugram Metro',
  cars: 3,
  train: 'rmg',
  text: { ...CITY_LIST.del.text, welcome: 'गुरुग्राम मेट्रो में आपका स्वागत है' },
}

/** Pune Metro: Marathi, on 3-coach trains */
const PUN: CityInfo = {
  ...CITY_LIST.mum,
  id: 'pun',
  name: 'Pune',
  area: 'Pune',
  brand: 'Pune Metro',
  cars: 3,
  train: 'pune',
  text: { ...CITY_LIST.mum.text, welcome: 'पुणे मेट्रोमध्ये आपले स्वागत आहे' },
}

/** The Vande Bharat Express: Indian Railways' fast day trains (and three night ones). Hindi, on 6 of the real trains' 8, 16 or 20 coaches */
const VND: CityInfo = {
  ...CITY_LIST.del,
  id: 'vnd',
  name: 'Vande Bharat',
  area: 'Indian Railways',
  brand: 'Indian Railways',
  tagline: 'Expresses across India',
  cars: 6,
  train: 'vande',
  text: { ...CITY_LIST.del.text, welcome: 'वंदे भारत एक्सप्रेस में आपका स्वागत है' },
}

export const CITIES: Record<City, CityInfo> = { blr: CITY_LIST.blr, chn: CITY_LIST.chn, chs: CHS, cmo: CMO, mum: CITY_LIST.mum, mno: MNO, mbs: MBS, pun: PUN, del: CITY_LIST.del, kol: CITY_LIST.kol, koc: CITY_LIST.koc, kwm: KWM, mwm: MWM, ggn: GGN, vnd: VND }
