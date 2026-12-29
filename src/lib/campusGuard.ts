export type ChatRole = 'user' | 'assistant';

export interface ChatTurn {
  role: ChatRole;
  text: string;
}

export type SensitiveCategory =
  | 'aadhaar'
  | 'otp'
  | 'password'
  | 'bank_or_card'
  | 'upi_pin'
  | 'api_key';

export interface SensitiveCheckResult {
  hasSensitiveData: boolean;
  categories: SensitiveCategory[];
}

export const MAX_MESSAGE_LENGTH = 2000;
export const MAX_HISTORY_TURNS = 24;

export type StudentLanguage = 'hi' | 'hinglish' | 'en' | 'other';

const HINGLISH_HINT_RE =
  /\b(kya|kab|kaun|kaise|kitna|kitni|kitne|hai|hain|hu|hoon|mein|me|mera|meri|mere|tum|tumhara|mujhe|banao|batao|bata|karo|karna|chahiye|nahi|nhi|ka|ki|ke|aur|bhi|yaar|dost|bhai|bhaiyya|didi|de|do|wala|wali|wale|abhi|aaj|kal|parso|pehle|baad|milega|milta|lagega|time|fees|pucho|bhej|raha|rahi|gaya|gayi)\b/i;

const STRICT_HINGLISH_RE =
  /\b(kya|kab|kaun|kaise|kitna|kitni|kitne|hai|hain|hu|hoon|mein|mera|meri|mere|tum|tumhara|mujhe|banao|batao|bata|karo|karna|chahiye|nahi|nhi|ka|ki|ke|aur|bhi|yaar|dost|bhai|bhaiyya|didi|wala|wali|wale|abhi|aaj|kal|parso|pehle|baad|milega|milta|lagega|pucho|bhej|raha|rahi|gaya|gayi|kahan|kisko|apna|apni|apne|yeh|woh|iska|uska|sirf|mat|chalo|hoga|hogi|honge|milenge|bataye|batayein|bataiye|kripya|shukriya|dhanyawad|theek|thik|accha|achha|samajh|namaste|namaskar|haan|bahut|bohot|mast|badiya|badhiya|sahi|alvida)\b/i;

const DEVANAGARI_RE = /[\u0900-\u097F]/;
const OTHER_INDIC_SCRIPT_RE = /[\u0980-\u0D7F]/;

export function looksHinglish(text: string): boolean {
  const words = text.trim().split(/\s+/);
  if (words.length === 0) return false;
  return HINGLISH_HINT_RE.test(text);
}

/**
 * Classifies the student's question language/script for exact language matching
 * without misclassifying English words such as "time", "fees", "me", or "do".
 */
export function detectStudentLanguage(text: string): StudentLanguage {
  const trimmed = text.trim();
  if (!trimmed) return 'en';
  if (DEVANAGARI_RE.test(trimmed)) return 'hi';
  if (OTHER_INDIC_SCRIPT_RE.test(trimmed)) return 'other';
  if (STRICT_HINGLISH_RE.test(trimmed)) return 'hinglish';
  return 'en';
}

const NORMAL_CHAT_RE =
  /^(?:hi+|hello+|hey+|hlo+|yo|namaste|namaskar|hola|good\s+(?:morning|afternoon|evening|night)|gm|gn|thanks?(?:\s+you|\s+a\s+lot|\s+so\s+much)?|thank\s*you(?:\s+so\s+much|\s+very\s+much)?|thx|ty|shukriya|dhanyawad|ok+|okay+|okk+|k|kk|done|got\s+it|understood|noted|alright|all\s+right|sure|great|nice|cool|awesome|good|fine|perfect|sounds\s+good|no\s+worries|no\s+problem|np|welcome|you(?:'|’)re\s+welcome|bye+|goodbye|see\s+you|take\s+care|tc|theek\s+hai|thik\s+hai|accha|achha|achha\s+ji|sahi\s+hai|badiya|badhiya|mast|samajh\s+gaya|samajh\s+gayi|ho\s+gaya|chalo\s+bye|alvida|नमस्ते|नमस्कार|हैलो|हेलो|हाय|धन्यवाद|शुक्रिया|ठीक\s+है|अच्छा|ओके|हो\s+गया|समझ\s+गया|समझ\s+गई|बाय|अलविदा)(?:\s+(?:yaar|dost|bhai|bhaiyya|didi|ji|sir|maam|bro|buddy|campusgenie|hai|bohot|bahut|a\s+lot|so\s+much|everyone))?[\s!.।,👍🙏😊🙂✨]*$/i;

/**
 * Returns true for pure greetings, thanks, "ok", "done", and brief
 * acknowledgements that do not request any college facts.
 */
export function isNormalChatMessage(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > 60 || trimmed.includes('?')) return false;
  if (NORMAL_CHAT_RE.test(trimmed)) return true;

  const parts = trimmed
    .split(/\s*(?:[,!&।]+|\band\b|\baur\b)\s*/i)
    .map((p) => p.trim())
    .filter(Boolean);
  return parts.length > 1 && parts.length <= 2 && parts.every((part) => NORMAL_CHAT_RE.test(part));
}

/**
 * Checks whether a student message appears to share private credentials or IDs.
 * Never echoes the matched value in its return object.
 */
export function detectSensitiveInfo(input: string): SensitiveCheckResult {
  const categories = new Set<SensitiveCategory>();
  const text = input.trim();

  if (!text) {
    return { hasSensitiveData: false, categories: [] };
  }

  // Aadhaar-like 12-digit number (grouped 4-4-4 or continuous 12 digits)
  // Avoid flagging phone numbers (10 digits) unless preceded by aadhaar/aadhar/uid/आधार
  if (
    /\b[2-9]\d{3}[\s-]\d{4}[\s-]\d{4}\b/.test(text) ||
    /\b[2-9]\d{11}\b/.test(text) ||
    (/(?:\b(?:aadhaar|aadhar|adhaar|uidai)\b|आधार)/i.test(text) &&
      /\b\d{4}(?:[\s-]\d{4}){1,2}\b|\b\d{4,12}\b/.test(text))
  ) {
    categories.add('aadhaar');
  }

  // OTP shared in text (with digits near otp/ओटीपी keyword)
  if (
    /(?:\b(?:otp|one[\s-]?time[\s-]?pass(?:word|code)?)\b|ओटीपी)/i.test(text) &&
    /\b\d{4,8}\b/.test(text)
  ) {
    categories.add('otp');
  }

  // Password / passcode / MPIN sharing (English, Hinglish, or Hindi Devanagari)
  if (
    (/(?:\b(?:password|passwd|passcode|pwd)\b|पासवर्ड)\s*(?:is|hai|है|:|=|-)?\s*\S{3,}/i.test(
      text
    ) ||
      (/पासवर्ड/i.test(text) && /\S{4,}/.test(text.replace(/पासवर्ड|मेरा|है|क्या|कैसे|बताओ/g, '').trim()) && !/[?？]/.test(text))) &&
    !/\b(forgot|reset|change|where|how|kaise|bhool|nahi|kya)\b|कैसे|भूल|बदल/i.test(text)
  ) {
    categories.add('password');
  }

  // Explicit UPI PIN / ATM PIN / CVV sharing (avoid postal "pin code" / "पिन कोड")
  if (
    /(?:\b(?:upi[\s-]?pin|atm[\s-]?pin|mpin|cvv|cvc)\b|\bpin\b(?!\s*code\b)|यूपीआई\s*पिन|एटीएम\s*पिन|पिन(?!\s*कोड))/i.test(
      text
    ) &&
    /\b\d{3,6}\b/.test(text)
  ) {
    categories.add('upi_pin');
  }

  // Credit/debit card numbers (13-19 digits, spaced or dashed)
  if (/\b(?:\d[\s-]?){13,19}\b/.test(text)) {
    categories.add('bank_or_card');
  }

  // IFSC code (e.g., SBIN0001234)
  if (/\b[A-Z]{4}0[A-Z0-9]{6}\b/.test(text)) {
    categories.add('bank_or_card');
  }

  // Bank account number sharing (English, Hinglish, or Hindi)
  if (
    /(?:\b(?:account\s*(?:no|number|num|#)|a\/c\s*(?:no|number)?|bank\s*(?:account|details?))\b|बैंक\s*(?:अकाउंट|खाता)|खाता\s*(?:नंबर|संख्या))/i.test(
      text
    ) &&
    /\b\d{8,18}\b/.test(text)
  ) {
    categories.add('bank_or_card');
  }

  // API keys / access tokens pasted directly into chat
  if (
    /\b(?:AIza[0-9A-Za-z_-]{20,}|pcsk_[0-9A-Za-z_-]{20,}|sk-(?:proj-)?[A-Za-z0-9_-]{20,}|ghp_[A-Za-z0-9]{20,})\b/.test(
      text
    )
  ) {
    categories.add('api_key');
  }

  return {
    hasSensitiveData: categories.size > 0,
    categories: Array.from(categories),
  };
}

/**
 * Generates a polite refusal matching the student's language without repeating any sensitive input.
 */
export function buildPrivacyReply(userText: string): string {
  const lang = detectStudentLanguage(userText);
  if (lang === 'hi') {
    return 'कृपया अपनी निजी जानकारी जैसे पासवर्ड, ओटीपी, आधार नंबर, पिन या बैंक डिटेल्स चैट में शेयर न करें। आपकी सुरक्षा के लिए मैं यह जानकारी दोहराऊंगा नहीं। आप ABC College के कोर्स, परीक्षा, इवेंट्स, लाइब्रेरी, फीस या ट्रांसपोर्ट के बारे में पूछ सकते हैं!';
  }
  if (lang === 'hinglish') {
    return 'Please apni private information jaise password, OTP, Aadhaar number, ya bank details chat mein share mat karo. Main security ke liye ye details repeat nahi karunga. College courses, exams, events, library, fees ya transport ke baare mein pooch sakte ho!';
  }
  return 'Please do not share private information such as passwords, OTPs, Aadhaar numbers, or bank details in chat. For your safety, I will not repeat or store those details. Feel free to ask about ABC College courses, exams, events, library, fees, or transport instead!';
}

/**
 * Validates and sanitizes incoming conversation history from the client.
 * Drops malformed entries and enforces length & turn-count limits.
 */
export function sanitizeHistory(raw: unknown): ChatTurn[] {
  if (!Array.isArray(raw)) return [];

  const cleaned: ChatTurn[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const role = (item as { role?: unknown }).role;
    const text = (item as { text?: unknown }).text;

    if ((role !== 'user' && role !== 'assistant') || typeof text !== 'string') {
      continue;
    }

    const trimmed = text.trim();
    if (!trimmed) continue;

    // Never pass accidentally persisted sensitive user messages upstream
    if (role === 'user' && detectSensitiveInfo(trimmed).hasSensitiveData) {
      continue;
    }

    cleaned.push({
      role,
      text: trimmed.slice(0, MAX_MESSAGE_LENGTH),
    });
  }

  return cleaned.slice(-MAX_HISTORY_TURNS);
}

/**
 * Redacts the user's bubble locally when they accidentally paste private data,
 * so sensitive details never remain visible on screen.
 */
export function maskSensitivePlaceholder(userText: string): string {
  const lang = detectStudentLanguage(userText);
  if (lang === 'hi') {
    return '[सुरक्षा के लिए निजी जानकारी छिपा दी गई है]';
  }
  if (lang === 'hinglish') {
    return '[Private details hide kar diye gaye hain]';
  }
  return '[Private details hidden for your safety]';
}
