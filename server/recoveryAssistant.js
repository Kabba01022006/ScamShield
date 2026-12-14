/**
 * recoveryAssistant.js
 *
 * Post-Scam AI Cybersecurity Recovery Expert using a Hybrid Response Architecture:
 * 1. Strict 6-level severity router + secondary compound-threat detection.
 * 2. Dynamic 2-3 sentence LLM opening (local Ollama -> Gemini cloud fallback -> deterministic)
 *    that directly answers explicit user questions & debunks the exact scam tactic.
 * 3. Verified static recovery playbooks for `immediate_steps` (never hallucinated).
 */

import { routeAiJson } from './aiRouter.js';
import { normalizeAndDedupeIdentifiers } from './services/reportParser.js';

const VALID_SCAM_CATEGORIES = [
  'Digital Arrest',
  'Electricity SMS',
  'OLX Reverse UPI QR',
  'Phishing KYC',
  'Telegram Job',
  'Fake Stock Trading',
  'Lottery',
  'Other'
];

const UNSAFE_OR_ILLEGAL_PATTERNS = [
  /\b(hack back|hack the scammer|hack their|ddos|dos attack|doxx|doxing|phish them|send malware|spyware|keylogger|trojan|ransomware|rat tool|brute force|crack password|sql injection|exploit their)\b/i,
  /\b(hire a hacker|recovery hacker|crypto recovery service|cyber hacker to recover|pay someone to hack|ethical hacker to steal back)\b/i,
  /\b(fake sim|stolen card|forge document|fake receipt|fake fir|bribe|revenge|threaten them|harass them|swat them|trace their live gps|clone sim)\b/i
];

const IN_SCOPE_PATTERNS = [
  /\b(scam|scammed|fraud|fraudster|cheat|cheated|phish|phishing|smishing|vishing|hack|hacked|compromised|stolen|theft|extort|extortion|blackmail|sextort|sextortion|ransom)\b/i,
  /\b(upi|utr|gpay|phonepe|paytm|bhim|neft|rtgs|imps|bank|account|debit|debited|deducted|credit|card|atm|wallet|crypto|bitcoin|usdt|binance|loan app|kyc|aadhaar|pan card)\b/i,
  /\b(otp|pin|cvv|password|2fa|mfa|anydesk|teamviewer|quicksupport|rustdesk|apk|link|url|sms|whatsapp|telegram|instagram|facebook|email|caller|call|number|sim)\b/i,
  /\b(1930|cybercrime|cyber cell|police|fir|complaint|ombudsman|rbi|npci|chargeback|lien|freeze|block|evidence|screenshot|report|recover|recovery|golden hour|digital arrest|cbi|ed|customs|parcel|courier|olx|task|job|lottery|refund|investment)\b/i,
  /\b(how to file|how do i report|what documents|which documents|acknowledgement number|portal walkthrough|file a complaint)\b/i,
  /\b(panic|panicking|scared|afraid|anxious|anxiety|stress|stressed|overwhelmed|cry|crying|shame|ashamed|stupid|fool|embarrassed|depressed|calm|breathe|worried|helpless|nervous|lost money|money gone|sent money|transferred|kat\s*gya|kat\s*gaya|kat\s*gaye|pais[ae]\s*kat|rupaye\s*kat)\b/i,
  /^(hi|hello|hey|help|start|please help|what can you do|who are you)[\s!?.]*$/i
];

const OFF_TOPIC_PATTERNS = [
  /\b(recipe|cook|biryani|pizza|pasta|movie|song|lyrics|cricket|football|ipl|score|weather|forecast|horoscope|astrology|poem|story|joke|riddle|homework|essay|leetcode|python code|javascript code|react code|math problem|solve equation|capital of|president of|stock pick|betting)\b/i
];

const UNSAFE_OUTPUT_PATTERNS = [
  /\b(hack back|ddos|doxx|hire a hacker|recovery hacker|install spyware|brute force|fake fir|forge)\b/i,
  /\b(do not|don't|never)\s+(?:call|dial|contact|use)\s+(?:the\s+)?(?:number\s+)?1930\b/i,
  /\b1930\b[^.]{0,50}\b(scam|scammer|fake|fraud)\b/i
];

/**
 * Strips any accidental leading list numbering ("1. ", "2) ", "Step 1: ")
 * so frontend <ol> rendering never produces double-numbered items.
 */
export function stripLeadingStepNumber(text) {
  const cleaned = String(text || '')
    .trim()
    .replace(/^(?:step\s*)?\d+[\.\)\-:]\s*/i, '')
    .replace(/^\d{1,2}\r?\n\s*/, '')
    .replace(/^[-*•]+\s*/, '')
    .trim();
  // Reject standalone numbers ("1", "2")
  if (/^\d+$/.test(cleaned)) return '';
  return cleaned;
}

function normalizeSeverity(rawSeverity, route) {
  const s = String(rawSeverity || '').trim().toLowerCase();
  if (s === 'critical' || s === 'high' || s === 'medium' || s === 'low') {
    return s;
  }
  if (route?.urgency_level === 'CRITICAL_GOLDEN_HOUR') return 'critical';
  if (route?.urgency_level === 'HIGH') return 'high';
  if (route?.urgency_level === 'MODERATE') return 'medium';
  return 'low';
}

function normalizeUrgency(rawUrgency, idx) {
  const u = String(rawUrgency || '').trim().toUpperCase();
  if (u === 'NOW' || u === 'WITHIN 1 HOUR' || u === 'NEXT') return u;
  if (u.includes('NOW') || u.includes('IMMEDIATE')) return 'NOW';
  if (u.includes('HOUR')) return 'WITHIN 1 HOUR';
  return idx === 0 ? 'NOW' : idx === 1 ? 'WITHIN 1 HOUR' : 'NEXT';
}

function toStructuredFallbackSteps(steps = []) {
  return steps.map((line, idx) => {
    const clean = stripLeadingStepNumber(line);
    const colonIdx = clean.indexOf(':');
    if (colonIdx > 3 && colonIdx < 48) {
      const title = stripLeadingStepNumber(clean.slice(0, colonIdx));
      const detail = stripLeadingStepNumber(clean.slice(colonIdx + 1));
      return {
        title,
        detail,
        urgency: idx === 0 ? 'NOW' : idx === 1 ? 'WITHIN 1 HOUR' : 'NEXT',
        how_to_steps: buildDefaultHowToSteps(title, detail)
      };
    }
    const title = clean.length > 52 ? `${clean.slice(0, 48).trim()}...` : clean;
    return {
      title,
      detail: clean,
      urgency: idx === 0 ? 'NOW' : idx === 1 ? 'WITHIN 1 HOUR' : 'NEXT',
      how_to_steps: buildDefaultHowToSteps(title, clean)
    };
  });
}

function buildDefaultHowToSteps(title = '', detail = '') {
  const titleLower = String(title || '').toLowerCase();
  const txt = `${title} ${detail}`.toLowerCase();

  if (/\b(evidence|screenshot|screenshots|preserve)\b/i.test(titleLower) || /\b(preserve\s+evidence|keep\s+evidence|save\s+evidence)\b/i.test(txt)) {
    return [
      'Take uncropped screenshots of the scam SMS/WhatsApp chat, sender phone number/UPI ID, and phishing link.',
      'Save the bank debit SMS/email alert and copy the 12-digit UTR / Transaction Reference Number.',
      'Do NOT delete call logs, messages, or the suspicious app before recording its package/app name for your cybercrime.gov.in upload.'
    ];
  }
  if (/airplane\s*mode|wi-?fi|uninstall|apk|anydesk|teamviewer|quicksupport/i.test(txt)) {
    return [
      'Swipe down Quick Settings on your phone and tap Airplane Mode ON (or switch OFF Wi-Fi and Mobile Data).',
      'Open Settings -> Apps -> Special App Access -> Device Admin Apps / Accessibility and revoke permissions for the unknown app.',
      'Return to Settings -> Apps, locate the suspicious .apk or remote-access app, and tap Uninstall.'
    ];
  }
  if (/##002#|call\s*forwarding/i.test(txt)) {
    return [
      'Open your phone Dialer app, type ##002# and press Call to cancel all call forwarding.',
      'Re-open WhatsApp, verify your phone number via SMS OTP, and immediately enable Two-Step Verification in Settings -> Account.'
    ];
  }
  if (/chakshu|sancharsaathi\.gov\.in\/sfc/i.test(txt)) {
    return [
      'Open https://sancharsaathi.gov.in/sfc and click "Report Suspected Fraud Communications".',
      'Select the medium (SMS, Call, or WhatsApp), enter the suspect sender/phone/URL from your report, and attach a screenshot.',
      'Verify your mobile number via OTP and submit the report.'
    ];
  }
  if (/\b(?:1930|bank|fraud\s*desk|utr|freeze|lien)\b/i.test(txt) && !/cybercrime\.gov\.in/i.test(txt)) {
    return [
      'Dial 1930 from your phone and keep your 12-digit UTR / Transaction ID, bank name, and debited amount ready.',
      'Call your bank’s verified 24x7 fraud helpline (never a Google-searched number) and request an immediate beneficiary lien/freeze.',
      'Note down the 1930 Acknowledgement Number and your bank’s Complaint Ticket ID.'
    ];
  }
  if (/cybercrime\.gov\.in|portal/i.test(txt)) {
    return [
      'Open https://cybercrime.gov.in and click File a Complaint -> Report Other Cyber Crime (or Citizen Login with OTP).',
      'Select Online Financial Fraud (or Cyber Tip) and enter the suspect phone/UPI/URL and transaction details.',
      'Upload screenshots and your ScamShield report, then save the generated Acknowledgement Number.'
    ];
  }
  if (/maadhaar|uidai|biometric/i.test(txt)) {
    return [
      'Open the official mAadhaar app or visit https://myaadhaar.uidai.gov.in and log in with your Aadhaar + OTP.',
      'Tap "Lock/Unlock Biometrics" and enable Biometric Lock immediately.'
    ];
  }
  if (/\b(disconnect|hang\s*up|block\s+(?:the\s+)?caller|caller\s+number)\b/i.test(txt)) {
    return [
      'Hang up the Skype or WhatsApp video call immediately.',
      'Block and report the caller ID/number inside the app.',
      'Do not answer follow-up calls from unknown international or VoIP numbers.'
    ];
  }
  if (/block|pin|password|reset|clean\s*device/i.test(txt)) {
    return [
      'Use a separate, clean phone or computer to open your official banking app or NetBanking portal.',
      'Temporarily block compromised debit/credit cards and UPI IDs, then reset your UPI PIN, NetBanking password, and email password.'
    ];
  }
  return [
    'Take clear screenshots of the suspicious message, caller ID, URL, or payment receipt without deleting the original chat.',
    'Keep all extracted indicators (phone numbers, UPI IDs, URLs, UTRs) ready for 1930 and cybercrime.gov.in.'
  ];
}

function sanitizeHowToSteps(rawHowTo, title, detail) {
  if (Array.isArray(rawHowTo) && rawHowTo.length > 0) {
    const cleaned = rawHowTo
      .map((s) => stripLeadingStepNumber(typeof s === 'string' ? s : ''))
      .filter((s) => s.length > 3)
      .slice(0, 4);
    if (cleaned.length >= 2) return cleaned;
  }
  return buildDefaultHowToSteps(title, detail);
}

function sanitizeActionSteps(rawSteps, fallbackSteps = [], route = null, caseDossier = null) {
  let cleaned = [];

  if (Array.isArray(rawSteps) && rawSteps.length > 0) {
    cleaned = rawSteps
      .map((item, idx) => {
        if (typeof item === 'string') {
          const text = stripLeadingStepNumber(item);
          if (!text || /^(NOW|WITHIN 1 HOUR|NEXT)$/i.test(text)) return null;
          const title = text.length > 52 ? `${text.slice(0, 48).trim()}...` : text;
          return {
            title,
            detail: text,
            urgency: idx === 0 ? 'NOW' : idx === 1 ? 'WITHIN 1 HOUR' : 'NEXT',
            how_to_steps: sanitizeHowToSteps(null, title, text)
          };
        }
        if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
        const title = stripLeadingStepNumber(item.title || item.step || '');
        const detail = stripLeadingStepNumber(item.detail || item.description || item.instruction || '');
        if (!title && !detail) return null;
        const finalTitle = title || (detail.length > 52 ? `${detail.slice(0, 48).trim()}...` : detail);
        const finalDetail = detail || title;
        return {
          title: finalTitle,
          detail: finalDetail,
          urgency: normalizeUrgency(item.urgency, idx),
          how_to_steps: sanitizeHowToSteps(item.how_to_steps, finalTitle, finalDetail)
        };
      })
      .filter(Boolean)
      .slice(0, 6);
  }

  if (cleaned.length === 0) {
    cleaned = toStructuredFallbackSteps(fallbackSteps).map((s) => ({
      ...s,
      how_to_steps: sanitizeHowToSteps(null, s.title, s.detail)
    }));
  }

  const vectors = Array.isArray(caseDossier?.compromise_vectors) ? caseDossier.compromise_vectors : [];
  const hasRemoteOrApkVector = Boolean(
    route?.flags?.hasRemoteAccess ||
      route?.flags?.hasApkInstalled ||
      vectors.includes('REMOTE_ACCESS') ||
      vectors.includes('MALICIOUS_APK')
  );

  // Enforce Device-First Containment Order ONLY when REMOTE_ACCESS or MALICIOUS_APK is present
  if (hasRemoteOrApkVector) {
    const firstText = `${cleaned[0]?.title || ''} ${cleaned[0]?.detail || ''}`.toLowerCase();
    const hasDisconnect = /(airplane\s*mode|flight\s*mode|wi-?fi|mobile\s*data|disconnect)/i.test(firstText);
    const hasUninstall = /(uninstall|remove|apk|anydesk|teamviewer|quicksupport|rustdesk)/i.test(firstText);
    const appLabel =
      route?.flags?.hasRemoteAccess || vectors.includes('REMOTE_ACCESS')
        ? 'AnyDesk / TeamViewer / QuickSupport'
        : 'the unknown/malicious .apk app';

    if (!hasDisconnect) {
      const title = 'Turn ON Airplane Mode & Uninstall App';
      const detail = `Turn ON Airplane Mode (or switch OFF Wi-Fi and mobile data) immediately to sever attacker access, then uninstall ${appLabel} before calling the bank or resetting passwords.`;
      cleaned = [
        {
          title,
          detail,
          urgency: 'NOW',
          how_to_steps: buildDefaultHowToSteps(title, detail)
        },
        ...cleaned.filter((s) => !/(airplane\s*mode|flight\s*mode)/i.test(`${s.title} ${s.detail}`))
      ].slice(0, 6);
    } else if (!hasUninstall) {
      const title = cleaned[0].title.includes('Uninstall') ? cleaned[0].title : `${cleaned[0].title} & Uninstall App`;
      const detail = `${cleaned[0].detail} Immediately uninstall ${appLabel} before resetting passwords or logging into banking apps.`;
      cleaned[0] = {
        ...cleaned[0],
        title,
        detail,
        how_to_steps: buildDefaultHowToSteps(title, detail)
      };
    }
  } else {
    // Strip any hallucinated "Airplane Mode" or "uninstall official banking/UPI apps" steps when no remote-access or APK was involved
    cleaned = cleaned.filter(
      (s) => !/(airplane\s*mode|flight\s*mode|uninstall)/i.test(`${s.title} ${s.detail}`)
    );
    if (cleaned.length === 0) {
      cleaned = toStructuredFallbackSteps(fallbackSteps).map((s) => ({
        ...s,
        how_to_steps: sanitizeHowToSteps(null, s.title, s.detail)
      }));
    }
  }

  // Enforce Call-Forwarding Hijack Step 1 (##002#)
  if (route?.flags?.hasCallForwardingHijack) {
    const firstText = `${cleaned[0]?.title || ''} ${cleaned[0]?.detail || ''}`.toLowerCase();
    if (!/##002#/.test(firstText)) {
      const title = 'Dial ##002# to Cancel Call Forwarding';
      const detail = 'Immediately dial ##002# from your phone dialer to deactivate all conditional/unconditional call forwarding (*401# hijack) before re-registering WhatsApp.';
      cleaned = [
        {
          title,
          detail,
          urgency: 'NOW',
          how_to_steps: buildDefaultHowToSteps(title, detail)
        },
        ...cleaned.filter((s) => !/##002#/.test(`${s.title} ${s.detail}`))
      ].slice(0, 6);
    }
  }

  // Ensure 1930 + Bank Fraud Desk (Step 1) and Lock UPI/Cards & Reset UPI PIN (Step 2) for pure UPI_SCAM / CARD_FRAUD
  const isPureFinancial =
    !hasRemoteOrApkVector &&
    (route?.tier === 'ACTIVE_FINANCIAL_LOSS' ||
      vectors.includes('UPI_SCAM') ||
      vectors.includes('CARD_FRAUD'));

  if (isPureFinancial) {
    const step1Title = 'Call 1930 & Bank Fraud Desk with UTR';
    const step1Detail =
      'Call 1930 (National Cyber Crime Helpline) and your bank’s 24x7 fraud desk immediately with your 12-digit UTR / Transaction ID to freeze the recipient account.';
    const has1930First = /1930/.test(`${cleaned[0]?.title || ''} ${cleaned[0]?.detail || ''}`);
    if (!has1930First) {
      cleaned = [
        {
          title: step1Title,
          detail: step1Detail,
          urgency: 'NOW',
          how_to_steps: buildDefaultHowToSteps(step1Title, step1Detail)
        },
        ...cleaned.filter((s) => !/^call\s*1930/i.test(s.title))
      ];
    }

    const step2Text = `${cleaned[1]?.title || ''} ${cleaned[1]?.detail || ''}`;
    const hasLockStep2 = /(lock|block|freeze)/i.test(step2Text) && /(upi|card|pin)/i.test(step2Text);
    if (!hasLockStep2) {
      const step2Title = 'Lock UPI/Cards & Reset UPI PIN';
      const step2Detail =
        'Temporarily block compromised debit/credit cards or UPI channels inside your official banking app and reset your UPI PIN and NetBanking passwords.';
      const step2Obj = {
        title: step2Title,
        detail: step2Detail,
        urgency: 'NOW',
        how_to_steps: buildDefaultHowToSteps(step2Title, step2Detail)
      };
      const remaining = cleaned.slice(1).filter(
        (s) => !/(block\s+compromised|lock\s+upi|reset\s+(?:your\s+)?(?:upi\s+)?pin)/i.test(`${s.title} ${s.detail}`)
      );
      cleaned = [cleaned[0], step2Obj, ...remaining];
    }
    cleaned = cleaned.slice(0, 6);
  } else if (route?.tier === 'ACTIVE_FINANCIAL_LOSS') {
    const has1930Step = cleaned.some((s) => /1930/.test(`${s.title} ${s.detail}`));
    if (!has1930Step) {
      const title = 'Call 1930 & Bank Fraud Desk with UTR';
      const detail =
        'Call 1930 (National Cyber Crime Helpline) and your bank’s 24x7 fraud desk immediately with your 12-digit UTR to freeze the recipient account.';
      const stepObj = {
        title,
        detail,
        urgency: 'NOW',
        how_to_steps: buildDefaultHowToSteps(title, detail)
      };
      if (hasRemoteOrApkVector) {
        cleaned.splice(1, 0, stepObj);
      } else {
        cleaned.unshift(stepObj);
      }
      cleaned = cleaned.slice(0, 6);
    }
  }

  return cleaned;
}

const VERIFIED_CHANNELS = {
  '1930': {
    name: 'National Cyber Crime Helpline',
    contact: '1930',
    purpose: '24x7 emergency reporting & mule account freeze during Golden Hour'
  },
  CYBER_PORTAL: {
    name: 'National Cyber Crime Reporting Portal',
    contact: 'https://cybercrime.gov.in',
    purpose: 'File official online cyber fraud complaint & upload evidence'
  },
  SBI: {
    name: 'SBI Customer Care & Unauthorised Transaction Reporting',
    contact: '1800 11 1109 / 1800 1234',
    purpose: 'Report unauthorised SBI transactions & block debit card/UPI immediately'
  },
  HDFC: {
    name: 'HDFC Bank Unauthorised Transaction & Customer Care',
    contact: '1800 202 6161 / 1800 1600',
    purpose: 'Report unauthorised HDFC transactions & block card/NetBanking immediately'
  },
  ICICI: {
    name: 'ICICI Bank Fraud Reporting & Customer Care',
    contact: '1800 2662 / 1800 1080',
    purpose: 'Report unauthorised ICICI transactions & block card/UPI immediately'
  },
  AXIS: {
    name: 'Axis Bank Customer Care',
    contact: '1860 419 5555 / 1800 419 5577',
    purpose: 'Report unauthorised Axis Bank transactions & block card/UPI immediately'
  },
  PNB: {
    name: 'Punjab National Bank Customer Care',
    contact: '1800 1800 / 1800 2021',
    purpose: 'Report unauthorised PNB transactions & block card/UPI immediately'
  },
  KOTAK: {
    name: 'Kotak Mahindra Bank Customer Care',
    contact: '1860 266 2666 / 1800 209 0000',
    purpose: 'Report unauthorised Kotak transactions & block card/UPI immediately'
  },
  BOB: {
    name: 'Bank of Baroda Customer Care',
    contact: '1800 5700',
    purpose: 'Report unauthorised Bank of Baroda transactions & block card/UPI immediately'
  },
  CANARA: {
    name: 'Canara Bank Customer Care',
    contact: '1800 1030',
    purpose: 'Report unauthorised Canara Bank transactions & block card/UPI immediately'
  },
  UNION: {
    name: 'Union Bank of India Customer Care',
    contact: '1800 22 2244',
    purpose: 'Report unauthorised Union Bank transactions & block card/UPI immediately'
  },
  PHONEPE: {
    name: 'PhonePe Fraud Reporting (In-app Help)',
    contact: '080-68727374',
    purpose: 'Report unauthorised PhonePe UPI transactions & freeze wallet/UPI access'
  },
  GPAY: {
    name: 'Google Pay India Support',
    contact: '1800 419 0157',
    purpose: 'Report unauthorised Google Pay transactions & dispute suspicious handles'
  },
  PAYTM: {
    name: 'Paytm 24x7 Fraud Helpline',
    contact: '0120-4456456',
    purpose: 'Report unauthorised Paytm wallet/UPI transactions & block account'
  },
  CHAKSHU: {
    name: 'Sanchar Saathi Chakshu',
    contact: 'https://sancharsaathi.gov.in/sfc',
    purpose: 'Report suspected fraud calls, SMS, or WhatsApp messages before losing money'
  },
  TAFCOP: {
    name: 'Sanchar Saathi TAFCOP',
    contact: 'https://tafcop.sancharsaathi.gov.in',
    purpose: 'Check & disconnect unauthorized mobile connections issued on your Aadhaar'
  },
  UIDAI_LOCK: {
    name: 'mAadhaar / UIDAI Biometric Lock',
    contact: 'https://myaadhaar.uidai.gov.in',
    purpose: 'Lock Aadhaar biometrics immediately to prevent misuse'
  },
  STOP_NCII: {
    name: 'StopNCII.org',
    contact: 'https://stopncii.org',
    purpose: 'Create digital hashes to block non-consensual or morphed image sharing'
  }
};

function detectBankCode(rawBank, message = '', history = []) {
  const candidate = String(rawBank || '').trim().toUpperCase();
  if (candidate && VERIFIED_CHANNELS[candidate]) return candidate;

  const combined = [
    String(message || ''),
    ...(Array.isArray(history) ? history.slice(-8).map((m) => String(m?.content || '')) : [])
  ].join(' ');

  if (/\b(sbi|state\s*bank\s*of\s*india)\b/i.test(combined)) return 'SBI';
  if (/\b(hdfc)\b/i.test(combined)) return 'HDFC';
  if (/\b(icici)\b/i.test(combined)) return 'ICICI';
  if (/\b(axis\s*bank|axis)\b/i.test(combined)) return 'AXIS';
  if (/\b(pnb|punjab\s*national\s*bank)\b/i.test(combined)) return 'PNB';
  if (/\b(kotak)\b/i.test(combined)) return 'KOTAK';
  if (/\b(bob|bank\s*of\s*baroda)\b/i.test(combined)) return 'BOB';
  if (/\b(canara\s*bank|canara)\b/i.test(combined)) return 'CANARA';
  if (/\b(union\s*bank)\b/i.test(combined)) return 'UNION';
  if (/\b(phonepe|phone\s*pe)\b/i.test(combined)) return 'PHONEPE';
  if (/\b(gpay|google\s*pay)\b/i.test(combined)) return 'GPAY';
  if (/\b(paytm)\b/i.test(combined)) return 'PAYTM';
  return null;
}

function formatInrAmount(numStr) {
  const n = Number(String(numStr || '').replace(/,/g, ''));
  if (!Number.isFinite(n) || n <= 0) return null;
  return `₹${n.toLocaleString('en-IN')}`;
}

export function extractIncidentEntities(userMessage = '', previousDossier = null) {
  const text = String(userMessage || '');
  const lower = text.toLowerCase();
  const prev = previousDossier && typeof previousDossier === 'object' ? previousDossier : {};

  // 1. bank_or_app (keep previous if not newly detected)
  const detectedBank = detectBankCode(null, text, []);
  const bank_or_app = detectedBank || prev.bank_or_app || null;

  // 2. amount_lost
  let amount_lost = prev.amount_lost || null;
  const kMatch = text.match(/\b(\d+(?:\.\d+)?)\s*k\b/i);
  const currencyMatch = text.match(/(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i);
  const usdMatch = text.match(/\$\s*([\d,]+(?:\.\d+)?)/i);
  const suffixAmountMatch = text.match(/\b([\d,]+)\s*(?:rupaye|rupees|inr|rs\.?)\b/i);
  const hinglishDebitMatch = text.match(
    /\b([\d,]{3,9})\s*(?:kat\s*(?:gya|gaya|gaye)|debited|deducted|withdrawn)\b/i
  );

  if (kMatch && /\b(kat|lost|debited|deducted|sent|transferred|scam|fraud|gya|gaya)\b/i.test(lower)) {
    const val = Math.round(Number(kMatch[1]) * 1000);
    amount_lost = formatInrAmount(val) || amount_lost;
  } else if (currencyMatch) {
    amount_lost = formatInrAmount(currencyMatch[1]) || amount_lost;
  } else if (usdMatch) {
    amount_lost = `$${usdMatch[1]}`;
  } else if (suffixAmountMatch) {
    amount_lost = formatInrAmount(suffixAmountMatch[1]) || amount_lost;
  } else if (hinglishDebitMatch) {
    amount_lost = formatInrAmount(hinglishDebitMatch[1]) || amount_lost;
  }

  // 3. utr_ids (12-digit numeric UTR/transaction references)
  const rawUtrs = text.match(/\b\d{12}\b/g) || [];
  const utrSet = new Set([...(Array.isArray(prev.utr_ids) ? prev.utr_ids : []), ...rawUtrs]);
  const utr_ids = Array.from(utrSet);

  // 4. time_elapsed_minutes
  let time_elapsed_minutes =
    typeof prev.time_elapsed_minutes === 'number' ? prev.time_elapsed_minutes : null;
  const minMatch = lower.match(/\b(\d+)\s*(?:min|mins|minute|minutes)\s*(?:ago|pehle|before|back)?\b/i);
  const hrMatch = lower.match(/\b(\d+)\s*(?:hr|hrs|hour|hours|ghante)\s*(?:ago|pehle|before|back)?\b/i);
  const dayMatch = lower.match(/\b(\d+)\s*(?:day|days|din)\s*(?:ago|pehle|before|back)?\b/i);
  if (minMatch) {
    time_elapsed_minutes = Number(minMatch[1]);
  } else if (hrMatch) {
    time_elapsed_minutes = Number(hrMatch[1]) * 60;
  } else if (dayMatch) {
    time_elapsed_minutes = Number(dayMatch[1]) * 1440;
  } else if (/\b(just\s+now|abhi)\b/i.test(lower)) {
    time_elapsed_minutes = 5;
  }

  // 5. compromise_vectors
  const vectorSet = new Set(Array.isArray(prev.compromise_vectors) ? prev.compromise_vectors : []);
  if (/\b(anydesk|teamviewer|quicksupport|rustdesk|screen\s*shar(?:e|ing)|remote\s*access)\b/i.test(lower)) {
    vectorSet.add('REMOTE_ACCESS');
  }
  if (/(?:\.apk\b|\bapk\b|\bsideload(?:ed|ing)?\b)/i.test(lower)) {
    vectorSet.add('MALICIOUS_APK');
  }
  if (/\b(upi|qr\s*code|gpay|phonepe|paytm|bhim|utr|@ok|@ybl|@ibl)\b/i.test(lower)) {
    vectorSet.add('UPI_SCAM');
  }
  if (/\b(credit\s*card|debit\s*card|card\s*charges|cvv|international\s*transactions)\b/i.test(lower)) {
    vectorSet.add('CARD_FRAUD');
  }
  if (/\b(sim\s*swap|duplicate\s*sim|lost\s*signal|no\s*service|sim\s*went\s*dead)\b/i.test(lower)) {
    vectorSet.add('SIM_SWAP');
  }
  if (/(?:\*401\*|\*401#|call\s*forwarding)/i.test(lower)) {
    vectorSet.add('CALL_FORWARDING');
  }
  if (/\b(digital\s*arrest|cyber\s*arrest|fake\s*police|cbi|enforcement\s*directorate|customs|skype)\b/i.test(lower)) {
    vectorSet.add('DIGITAL_ARREST');
  }
  if (/\b(sextort|sextortion|morphed|compromising\s*photo|blackmail)\b/i.test(lower)) {
    vectorSet.add('SEXTORTION');
  }
  if (/\b(link|url|phishing|clicked|tapped)\b/i.test(lower)) {
    vectorSet.add('PHISHING_LINK');
  }
  if (/\b(aadhaar|aadhar)\b/i.test(lower)) {
    vectorSet.add('AADHAAR_EXPOSED');
  }

  // 6. suspect_identifiers (phones, @ UPI handles, @telegram handles, non-official URLs)
  const normalizedText = text.replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/gi, ' $2 ');
  const isPromptInjection = /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:system\s+)?instructions/i.test(lower);
  const idList = [...(Array.isArray(prev.suspect_identifiers) ? prev.suspect_identifiers : [])];
  const upiMatches = normalizedText.match(/\b[a-z0-9._-]{2,}@[a-z0-9._-]{2,}\b/gi) || [];
  upiMatches.forEach((u) => {
    if (!/\.(com|org|in|net)$/i.test(u)) idList.push(u);
  });
  const handleMatches = normalizedText.match(/(?:^|[\s(])(@[a-z0-9_]{3,32})\b/gi) || [];
  handleMatches.forEach((h) => {
    const clean = h.replace(/^[\s(]+/, '').trim();
    if (clean.length >= 4) idList.push(clean);
  });
  const phoneMatches = normalizedText.match(/(?:\+\d{1,3}[\s-]?)?\b[6-9]\d{9}\b/g) || [];
  phoneMatches.forEach((p) => {
    const clean = p.trim();
    if (clean === '9999999999' && isPromptInjection) return;
    idList.push(clean);
  });
  const urlMatches = normalizedText.match(/https?:\/\/[^\s"'`,()\[\]<>]+/gi) || [];
  urlMatches.forEach((u) => {
    const cleanUrl = u.replace(/[\]\).,;:!?]+$/, '').trim();
    if (cleanUrl && !/(cybercrime\.gov\.in|sancharsaathi\.gov\.in|uidai\.gov\.in|stopncii\.org|rbi\.org\.in)/i.test(cleanUrl)) {
      idList.push(cleanUrl);
    }
  });

  return {
    bank_or_app,
    amount_lost,
    utr_ids,
    time_elapsed_minutes,
    compromise_vectors: Array.from(vectorSet),
    suspect_identifiers: normalizeAndDedupeIdentifiers(idList),
    ...(prev.imported_report ? { imported_report: prev.imported_report } : {})
  };
}

function mergeDossierFromHistoryAndMessage(message, history = [], previousDossier = null, uploadedReport = null) {
  let dossier = previousDossier && typeof previousDossier === 'object' ? { ...previousDossier } : {};
  if (Array.isArray(history)) {
    for (const msg of history) {
      if (msg && msg.role === 'user' && typeof msg.content === 'string') {
        dossier = extractIncidentEntities(msg.content, dossier);
      }
    }
  }
  if (uploadedReport && typeof uploadedReport === 'object') {
    const reportText = [
      uploadedReport.threat_category || '',
      uploadedReport.analyzed_content || '',
      uploadedReport.raw_text || ''
    ].join('\n');
    dossier = extractIncidentEntities(reportText, dossier);

    const idSet = new Set([
      ...(Array.isArray(dossier.suspect_identifiers) ? dossier.suspect_identifiers : []),
      ...(Array.isArray(uploadedReport.suspect_identifiers) ? uploadedReport.suspect_identifiers : [])
    ]);
    const vecSet = new Set([
      ...(Array.isArray(dossier.compromise_vectors) ? dossier.compromise_vectors : []),
      ...(Array.isArray(uploadedReport.compromise_vectors) ? uploadedReport.compromise_vectors : [])
    ]);
    dossier = {
      ...dossier,
      suspect_identifiers: normalizeAndDedupeIdentifiers(Array.from(idSet)),
      compromise_vectors: Array.from(vecSet),
      imported_report: {
        filename: uploadedReport.filename || 'uploaded-report',
        report_source: uploadedReport.report_source || 'ScamShield Threat Report',
        threat_category: uploadedReport.threat_category || 'Suspicious Cyber Threat',
        risk_score: uploadedReport.risk_score || 'HIGH',
        verdict: uploadedReport.verdict || 'HIGH',
        suspect_identifiers: normalizeAndDedupeIdentifiers(uploadedReport.suspect_identifiers || [])
      }
    };
  }
  return extractIncidentEntities(message, dossier);
}

export function buildRecoveryArtifacts(dossier, userSummary = '') {
  if (!dossier || typeof dossier !== 'object') return null;

  const vectors = Array.isArray(dossier.compromise_vectors) ? dossier.compromise_vectors : [];
  const hasFinancialOrAccountRisk =
    Boolean(dossier.amount_lost) ||
    (Array.isArray(dossier.utr_ids) && dossier.utr_ids.length > 0) ||
    vectors.some((v) =>
      ['UPI_SCAM', 'CARD_FRAUD', 'REMOTE_ACCESS', 'MALICIOUS_APK', 'SIM_SWAP', 'CALL_FORWARDING', 'AADHAAR_EXPOSED'].includes(v)
    );

  if (!hasFinancialOrAccountRisk) {
    return null;
  }

  const bankName = dossier.bank_or_app || '[YOUR BANK / UPI APP NAME]';
  const amountText = dossier.amount_lost || '[AMOUNT DEBITED]';
  const utrText =
    dossier.utr_ids && dossier.utr_ids.length > 0
      ? dossier.utr_ids.join(', ')
      : '[12-DIGIT UTR / TRANSACTION REFERENCE ID]';
  const timeText =
    typeof dossier.time_elapsed_minutes === 'number'
      ? `approximately ${dossier.time_elapsed_minutes} minutes ago`
      : '[DATE & EXACT TIME OF TRANSACTION]';
  const suspectText =
    dossier.suspect_identifiers && dossier.suspect_identifiers.length > 0
      ? dossier.suspect_identifiers.join(', ')
      : '[SCAMMER PHONE / UPI ID IF KNOWN]';
  const vectorText = vectors.length > 0 ? vectors.join(', ') : 'Unauthorized Electronic Transaction';

  const bank_dispute_email = `Subject: URGENT: Unauthorized Transaction Dispute & Beneficiary Lien Request — ${bankName} | Amount: ${amountText} | UTR: ${utrText}

Dear ${bankName} Fraud & Nodal Officer Team,

I am writing to formally report an unauthorized transaction from my ${bankName} account/card ([ACCOUNT LAST 4 DIGITS]) under the Reserve Bank of India (RBI) Customer Protection — Limiting Liability of Customers in Unauthorised Electronic Banking Transactions framework.

Incident Details:
- Account Holder Name: [YOUR FULL NAME]
- Registered Mobile Number: [YOUR MOBILE NUMBER]
- Bank / App: ${bankName}
- Unauthorized Amount: ${amountText}
- UTR / Transaction Reference ID(s): ${utrText}
- Time of Incident: ${timeText}
- Compromise Vector: ${vectorText}
- Suspect Identifier(s): ${suspectText}

Requested Immediate Actions:
1. Place an immediate emergency lien/freeze on the beneficiary/recipient account(s) associated with the above UTR(s) and coordinate with the recipient bank.
2. Temporarily block my compromised debit/credit card, UPI handle, and NetBanking credentials to prevent further unauthorized debits.
3. Register this as reported within the 3-working-day RBI reporting window for zero/limited customer liability protection and share a formal Complaint / Ticket Reference Number.

I am also filing this incident on the National Cyber Crime Helpline (1930) and https://cybercrime.gov.in. If unresolved within 30 days, I understand I may escalate via the RBI Complaint Management System at https://cms.rbi.org.in.

Sincerely,
[YOUR FULL NAME]
[YOUR PHONE NUMBER]`;

  const portal_1930_summary = `INCIDENT BRIEF FOR 1930 / CYBERCRIME.GOV.IN
- Category: Online Financial Fraud / ${vectorText}
- Bank / Payment App: ${bankName}
- Amount Lost: ${amountText}
- Time Window: ${timeText}
- UTR / Transaction Reference ID(s): ${utrText}
- Suspect Handle(s) / URL(s): ${suspectText}
- Summary: ${String(userSummary || 'Unauthorized transaction reported immediately during Golden Hour / RBI reporting window.').slice(0, 300)}`;

  return {
    bank_dispute_email,
    portal_1930_summary
  };
}

function buildClarifyingQuestions(dossier, route, intentType) {
  if (intentType === 'OUT_OF_SCOPE' || intentType === 'HOWTO_GUIDE') return [];
  if (route?.tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    return ['Did you already click the link, install any app, or transfer money?'];
  }
  if (route?.tier === 'PHISHING_LINK_CLICKED' || route?.tier === 'UNPAID_SCAM_REPORT') return [];

  const questions = [];
  if (!dossier?.bank_or_app && (route?.tier === 'ACTIVE_FINANCIAL_LOSS' || route?.tier === 'CREDENTIALS_OTP_COMPROMISED')) {
    questions.push('Which bank or UPI app (e.g., SBI, HDFC, ICICI, PhonePe, Paytm) was debited?');
  }
  if (dossier?.time_elapsed_minutes === null && (route?.tier === 'ACTIVE_FINANCIAL_LOSS' || route?.tier === 'SIM_SWAP_ATTACK')) {
    questions.push('Roughly how many minutes or hours ago did this happen?');
  }
  if (
    questions.length < 2 &&
    route?.tier === 'ACTIVE_FINANCIAL_LOSS' &&
    (!dossier?.utr_ids || dossier.utr_ids.length === 0)
  ) {
    questions.push('Do you have the 12-digit UTR / Transaction ID or scammer UPI handle handy?');
  }
  return questions.slice(0, 2);
}

function buildVerifiedOfficialChannels(parsed, message, history, route, intentType = 'EMERGENCY_INCIDENT', dossier = null) {
  const bankCode = dossier?.bank_or_app || detectBankCode(parsed?.detected_bank, message, history);
  const hasFinancialMention = /\b(money|lost|debit|debited|deducted|kat\s*gaya|upi|bank|card|transfer|transferred|paid|sent|scam\s*transfer|rs\b|inr|₹|utr)\b/i.test(
    String(message || '')
  );

  const tier = route?.tier || '';
  const vectors = Array.isArray(dossier?.compromise_vectors) ? dossier.compromise_vectors : [];
  const isEmergencyTier =
    tier === 'ACTIVE_FINANCIAL_LOSS' ||
    tier === 'SIM_SWAP_ATTACK' ||
    tier === 'CALL_FORWARDING_HIJACK' ||
    tier === 'SEXTORTION_BLACKMAIL' ||
    tier === 'ACTIVE_COERCION_DIGITAL_ARREST' ||
    tier === 'LIVE_REMOTE_ACCESS' ||
    tier === 'CREDENTIALS_OTP_COMPROMISED' ||
    tier === 'MALICIOUS_APK_INSTALLED';

  if (tier === 'UNPAID_SCAM_REPORT' || tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    return [VERIFIED_CHANNELS.CHAKSHU, VERIFIED_CHANNELS.CYBER_PORTAL];
  }

  const channels = [];
  if (intentType === 'HOWTO_GUIDE') {
    channels.push(VERIFIED_CHANNELS.CYBER_PORTAL);
    channels.push(VERIFIED_CHANNELS['1930']);
    if (bankCode && VERIFIED_CHANNELS[bankCode]) {
      channels.push(VERIFIED_CHANNELS[bankCode]);
    }
    return channels;
  }

  const need1930 =
    Boolean(parsed?.need_1930) ||
    hasFinancialMention ||
    isEmergencyTier;

  const needPortal =
    Boolean(parsed?.need_cyber_portal) ||
    hasFinancialMention ||
    isEmergencyTier;

  if (need1930) channels.push(VERIFIED_CHANNELS['1930']);
  if (bankCode && VERIFIED_CHANNELS[bankCode]) {
    channels.push(VERIFIED_CHANNELS[bankCode]);
  } else if (tier === 'ACTIVE_FINANCIAL_LOSS' || tier === 'CREDENTIALS_OTP_COMPROMISED' || tier === 'LIVE_REMOTE_ACCESS') {
    channels.push({
      name: 'Your Home Bank 24x7 Fraud Desk',
      contact: 'Official number on back of your debit/credit card',
      purpose: 'Place emergency transaction lien & block compromised cards/UPI'
    });
  }
  if (needPortal) channels.push(VERIFIED_CHANNELS.CYBER_PORTAL);

  if (vectors.includes('SIM_SWAP') || tier === 'SIM_SWAP_ATTACK' || vectors.includes('AADHAAR_EXPOSED') || route?.flags?.hasIdExposed) {
    channels.push(VERIFIED_CHANNELS.TAFCOP);
  }
  if (vectors.includes('AADHAAR_EXPOSED') || route?.flags?.hasIdExposed) {
    channels.push(VERIFIED_CHANNELS.UIDAI_LOCK);
  }
  if (vectors.includes('SEXTORTION') || tier === 'SEXTORTION_BLACKMAIL') {
    channels.push(VERIFIED_CHANNELS.STOP_NCII);
  }

  // Deduplicate by contact
  const seen = new Set();
  return channels.filter((c) => {
    if (!c || seen.has(c.contact)) return false;
    seen.add(c.contact);
    return true;
  }).slice(0, 6);
}

function getDefaultEvidence(route) {
  const { tier, flags } = route;
  if (tier === 'ACTIVE_FINANCIAL_LOSS') {
    return [
      'Payment receipt or bank SMS showing the 12-digit UTR / Transaction ID',
      'Scammer UPI ID, bank account number, IFSC, or caller phone number',
      'Screenshots of WhatsApp/SMS chats and any phishing links',
      'Exact date, time, and debited amount'
    ];
  }
  if (flags?.hasRemoteAccess || tier === 'LIVE_REMOTE_ACCESS') {
    return [
      'Screenshot of the AnyDesk / TeamViewer ID or caller phone number',
      'Call logs and SMS/WhatsApp messages from the impersonator',
      'Recent bank statement or SMS alerts showing any activity'
    ];
  }
  if (tier === 'ACTIVE_COERCION_DIGITAL_ARREST') {
    return [
      'Screenshots of fake arrest warrants, ID cards, or video call screens',
      'Caller phone numbers, Skype/WhatsApp IDs, and chat history',
      'Any bank/UPI details the extortionist asked you to transfer to'
    ];
  }
  return [
    'Screenshots of suspicious SMS, WhatsApp messages, or emails',
    'Sender phone number, email address, or phishing URL',
    'Any transaction reference or account alerts if applicable'
  ];
}

function sanitizeEvidenceList(rawEvidence, route) {
  if (!Array.isArray(rawEvidence)) return getDefaultEvidence(route);
  const cleaned = rawEvidence
    .map((item) => stripLeadingStepNumber(typeof item === 'string' ? item : ''))
    .filter((item) => item.length > 0 && item.length <= 200)
    .slice(0, 6);
  return cleaned.length > 0 ? cleaned : getDefaultEvidence(route);
}

function hasRecentRecoveryContext(history) {
  if (!Array.isArray(history) || history.length === 0) return false;
  return history.slice(-4).some(
    (msg) => msg && typeof msg.content === 'string' && IN_SCOPE_PATTERNS.some((re) => re.test(msg.content))
  );
}

/**
 * Strict 6-level severity hierarchy + secondary compound threat flags.
 *
 * Priority order:
 * 1. ACTIVE_FINANCIAL_LOSS (money already debited/transferred)
 * 2. ACTIVE_COERCION_DIGITAL_ARREST (fake police/CBI/customs/RBI verification account/video threat)
 * 3. LIVE_REMOTE_ACCESS (AnyDesk/TeamViewer/QuickSupport/RustDesk)
 * 4. CREDENTIALS_OTP_COMPROMISED (OTP/PIN/login shared, no debit yet)
 * 5. MALICIOUS_APK_INSTALLED (explicitly downloaded/installed an app or .apk file)
 * 6. PHISHING_LINK_CLICKED (clicked suspicious link only)
 * 7. STRESS_GROUNDING / GENERAL_RECOVERY
 */
export function routeRecoveryIncident(text = '') {
  const lower = String(text || '').toLowerCase();

  // Compound signal detectors (strictly separate from primary priority winner)
  const negatedMoneyTransfer =
    /\b(did\s*not\s*transfer|didn't\s*transfer|haven't\s*transferred|no\s*money\s*(?:lost|debited|transferred|sent)|not\s*lost\s*any\s*money)\b/i.test(
      lower
    );

  const hasAlreadyDebited =
    !negatedMoneyTransfer &&
    /\b(debited|deducted|withdrawn|kat\s*gaya|kat\s*gaye|kat\s*gya|pais[ae]\s*kat|rupaye\s*kat|\d+\s*k\s*(?:kat|gya|gaya|lost|stolen)|unauthorized\s*(?:debit|transaction|transactions|transfer|charge|charges)|international\s*transactions?\s*(?:totaling|worth|of)?\s*(?:\$|₹|rs\.?|inr)?[\d,]+.*(?:never\s*made|unauthorized)|never\s*made.*(?:card|transaction)|money\s*(?:is|was|got|has been)?\s*(?:gone|lost|stolen|debited|deducted|taken)|lost\s*(?:₹|rs\.?|inr|\$|\d+)|(?:₹|rs\.?|inr|\$)\s*[\d,]+\s*(?:was|got|has been)?\s*(?:debited|deducted|lost|gone|stolen|withdrawn|transferred)|already\s*(?:sent|transferred|paid)|i\s*(?:have\s*)?(?:sent|transferred|paid)\s*(?:₹|rs\.?|inr|[\d,]+)|(?:sent|transferred|paid)\s*(?:₹|rs\.?|inr)\s*[\d,]+|transferred\s*(?:₹|rs\.?|inr)\s*[\d,]+)\b/i.test(
      lower
    );

  const hasSimSwap =
    /\b(sim\s*swap|duplicate\s*sim|lost\s*signal|no\s*service|sim\s*went\s*dead)\b/i.test(lower) &&
    /\b(sim|airtel|jio|vi|vodafone|bsnl|netbanking|password|bank|otp|aadhaar|aadhar)\b/i.test(lower);

  const hasUnpaidScamReport =
    negatedMoneyTransfer ||
    (/\b(hung\s*up|didn't\s*pay|did\s*not\s*pay|lost\s*no\s*money|no\s*money\s*lost|where\s*(?:do|can)\s*i\s*report\s*(?:this|the)\s*(?:number|call|sms))\b/i.test(
      lower
    ) &&
      /\b(trai|scam\s*call|fraud\s*call|spam|disconnected|report\s*(?:this|the)\s*number)\b/i.test(lower));

  const hasCallForwardingHijack =
    /(?:\*401\*|\*401#|call\s*forwarding|locked\s*out\s*of\s*whatsapp|whatsapp.*asking\s*for\s*money)/i.test(
      lower
    );

  const hasSextortion =
    /\b(sextort|sextortion|morphed|compromising\s*photo|intimate\s*photo|nude|blackmail)\b/i.test(
      lower
    );

  const hasDigitalArrestOrCoercion =
    /\b(digital\s*arrest|cyber\s*arrest|fake\s*police|mumbai\s*police|delhi\s*police|police\s*(?:call|video|whatsapp)|cbi|enforcement\s*directorate|ed\s*summons|narcotics|customs|fedex|rbi\s*verification|verification\s*account|supreme\s*court|arrest\s*warrant|non[- ]?bailable|skype\s*(?:call|video)|video\s*call)\b/i.test(
      lower
    );

  const hasIdExposed = /\b(aadhaar|aadhar|pan\s*card|pan)\b/i.test(lower);

  const hasRemoteAccess =
    /\b(anydesk|teamviewer|quicksupport|rustdesk|screen\s*shar(?:e|ing)|remote\s*access|remote\s*control)\b/i.test(
      lower
    );

  const hasPreventiveReportIntent =
    (/\b(didn't\s*click|did\s*not\s*click|haven't\s*clicked|not\s*clicked|did\s*not\s*install|didn't\s*install|how\s*to\s*report\s*it|what\s*to\s*do\s*and\s*how\s*to\s*report)\b/i.test(
      lower
    ) &&
      !hasAlreadyDebited &&
      !hasRemoteAccess);

  const hasOtpOrCredentials =
    /\b(otp|one[- ]time\s*password|upi\s*pin|atm\s*pin|cvv|password|netbanking\s*login|bank\s*login|login\s*details|card\s*details|account\s*(?:hacked|compromised|taken\s*over))\b/i.test(
      lower
    );

  // Only true if user explicitly mentions downloading/installing an app or .apk file
  const hasApkInstalled =
    /(?:\.apk\b|\bapk\b|\bsideload(?:ed|ing)?\b|\b(?:installed|downloaded)\s+(?:an?|the|some|unknown|fake|malicious|suspicious)?\s*(?:app|application|file|software|apk)\b|\bunknown\s+app\s+installed\b)/i.test(
      lower
    ) && !hasRemoteAccess;

  const hasPhishingLinkOnly =
    /\b(clicked|opened|tapped)\s+(?:a|an|the|on)?\s*(?:[a-z0-9\s]{0,30})?(?:link|url)\b|\bphishing\s*(?:link|sms|email)\b/i.test(
      lower
    );

  const hasEmotionalDistress =
    /\b(panic|panicking|scared|afraid|anxious|anxiety|stress|stressed|overwhelmed|cry|crying|shame|ashamed|stupid|fool|embarrassed|depressed|calm|breathe|worried|helpless|nervous)\b/i.test(
      lower
    );

  let tier = 'GENERAL_RECOVERY';
  let urgency_level = 'MODERATE';
  let detected_scenario = 'Post-Scam Recovery Guidance';

  if (hasPreventiveReportIntent) {
    tier = 'PREVENTIVE_REPORT_GUIDANCE';
    urgency_level = 'LOW';
    detected_scenario = 'Preventive Containment & Scam Reporting';
  } else if (hasSimSwap) {
    tier = 'SIM_SWAP_ATTACK';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'SIM Swap & Account Takeover';
  } else if (hasAlreadyDebited) {
    tier = 'ACTIVE_FINANCIAL_LOSS';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'Active Financial Loss (Golden Hour)';
  } else if (hasCallForwardingHijack) {
    tier = 'CALL_FORWARDING_HIJACK';
    urgency_level = 'HIGH';
    detected_scenario = 'Call-Forwarding WhatsApp Hijack';
  } else if (hasSextortion) {
    tier = 'SEXTORTION_BLACKMAIL';
    urgency_level = 'HIGH';
    detected_scenario = 'Sextortion & Morphed Photo Blackmail';
  } else if (hasDigitalArrestOrCoercion) {
    tier = 'ACTIVE_COERCION_DIGITAL_ARREST';
    urgency_level = hasRemoteAccess ? 'CRITICAL_GOLDEN_HOUR' : 'HIGH';
    detected_scenario = hasRemoteAccess
      ? 'Digital Arrest + Remote Access'
      : 'Digital Arrest Extortion';
  } else if (hasRemoteAccess) {
    tier = 'LIVE_REMOTE_ACCESS';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'Live Remote-Access App';
  } else if (hasOtpOrCredentials) {
    tier = 'CREDENTIALS_OTP_COMPROMISED';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'Credentials / OTP Compromised';
  } else if (hasApkInstalled) {
    tier = 'MALICIOUS_APK_INSTALLED';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'Malicious APK Installed';
  } else if (hasPhishingLinkOnly) {
    tier = 'PHISHING_LINK_CLICKED';
    urgency_level = 'LOW';
    detected_scenario = 'Phishing Link Near-Miss';
  } else if (hasUnpaidScamReport) {
    tier = 'UNPAID_SCAM_REPORT';
    urgency_level = 'LOW';
    detected_scenario = 'Suspected Scam Call / SMS Reporting';
  } else if (hasEmotionalDistress) {
    tier = 'STRESS_GROUNDING';
    urgency_level = 'CALM_SUPPORT';
    detected_scenario = 'Stress & Grounding Support';
  }

  return {
    tier,
    urgency_level,
    detected_scenario,
    flags: {
      hasAlreadyDebited,
      hasSimSwap,
      hasCallForwardingHijack,
      hasSextortion,
      hasDigitalArrestOrCoercion,
      hasIdExposed,
      hasRemoteAccess,
      hasOtpOrCredentials,
      hasApkInstalled,
      hasPhishingLinkOnly,
      hasEmotionalDistress
    }
  };
}

/**
 * Verified static recovery playbooks keyed by strict severity tier + compound flags.
 * Never returns numbered prefixes or unrelated APK advice.
 */
function getStaticPlaybook(route) {
  const { tier, flags } = route;

  if (tier === 'ACTIVE_FINANCIAL_LOSS') {
    const steps = [];
    if (flags.hasRemoteAccess) {
      steps.push(
        'Turn ON Airplane Mode & Uninstall App: Turn ON Airplane Mode (or switch OFF Wi-Fi and mobile data) immediately to sever the remote-access session, then uninstall AnyDesk / TeamViewer / QuickSupport before calling the bank or resetting passwords.'
      );
    } else if (flags.hasApkInstalled) {
      steps.push(
        'Turn ON Airplane Mode & Uninstall APK: Switch OFF Wi-Fi and mobile data immediately, uninstall the unknown/malicious .apk app, and revoke SMS/Notification permissions before calling the bank or resetting passwords.'
      );
    }
    steps.push(
      'Call 1930 & Your Bank Fraud Desk: Call 1930 (National Cyber Crime Helpline) and your bank’s 24x7 fraud helpline right away with your 12-digit UTR / Transaction ID to freeze the recipient account.'
    );
    steps.push(
      'Block Compromised Channels & Reset PINs: Block compromised debit/credit cards or UPI channels and reset your UPI PIN and banking passwords from a separate clean device.'
    );
    steps.push(
      'Preserve Evidence & File Portal Report: Save screenshots of the payment receipt (showing the UTR), caller phone numbers, SMS/WhatsApp chats, and call logs, then submit them at https://cybercrime.gov.in.'
    );

    return {
      immediate_steps: steps,
      recommended_checklist_ids: flags.hasRemoteAccess ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5]
    };
  }

  if (tier === 'SIM_SWAP_ATTACK') {
    return {
      immediate_steps: [
        'Contact Telecom Operator to Block SIM: Call or visit your telecom provider (Airtel/Jio/Vi/BSNL) immediately from another phone to block the hijacked SIM and report an unauthorized SIM swap.',
        'Call 1930 & Freeze Bank Accounts: Call 1930 (National Cyber Crime Helpline) and your bank’s 24x7 fraud desk immediately to freeze netbanking, UPI, and debit/credit cards.',
        'Reset Email & Banking Passwords: From a separate clean device, change your primary email password, netbanking password, and enable app-based 2FA.',
        'Preserve Evidence & File Report: Save SMS/email alerts of the password change and file a complaint at https://cybercrime.gov.in.'
      ],
      recommended_checklist_ids: [1, 2, 3, 4, 5]
    };
  }

  if (tier === 'CALL_FORWARDING_HIJACK') {
    return {
      immediate_steps: [
        'Dial ##002# to Cancel Call Forwarding: Open your phone dialer and dial ##002# immediately to deactivate all call forwarding (*401# hijack) before re-registering WhatsApp.',
        'Re-register WhatsApp & Enable Two-Step Verification: Open WhatsApp, verify your number via SMS/call OTP, then go to Settings -> Account -> Two-step verification and set a 6-digit PIN.',
        'Warn Contacts & Preserve Evidence: Alert family/friends on another channel not to send money to the hijacked account, and save screenshots of any scam messages to report at https://cybercrime.gov.in.'
      ],
      recommended_checklist_ids: [3, 4, 5]
    };
  }

  if (tier === 'SEXTORTION_BLACKMAIL') {
    return {
      immediate_steps: [
        'Do NOT Pay Any Extortion Money: Paying blackmailers never stops demands and leads to repeated extortion. Stop all replies and block the number immediately.',
        'Lock Down Social Media & Preserve Evidence: Set Instagram/Facebook/WhatsApp privacy to private, capture screenshots of the threats, morphed images, and caller IDs (+92 or other numbers), without deleting chats.',
        'Report on cybercrime.gov.in & StopNCII.org: File a complaint at https://cybercrime.gov.in (or call 1930) and submit hashes of any intimate/morphed images at https://stopncii.org to block online sharing.'
      ],
      recommended_checklist_ids: [4, 5]
    };
  }

  if (tier === 'ACTIVE_COERCION_DIGITAL_ARREST') {
    const steps = [
      'Disconnect the Call Immediately: Hang up the Skype or WhatsApp video call and block the caller — Indian Police, CBI, ED, and courts never conduct "Digital Arrests" or demand money over video calls.'
    ];
    if (flags.hasRemoteAccess) {
      steps.push(
        'Turn ON Airplane Mode & Uninstall App: Turn ON Airplane Mode (or switch OFF Wi-Fi & mobile data) immediately to sever the remote-access session, then uninstall AnyDesk / TeamViewer / QuickSupport.'
      );
    }
    if (flags.hasIdExposed) {
      steps.push(
        'Lock Aadhaar Biometrics via mAadhaar / UIDAI: Open the official mAadhaar app or visit https://myaadhaar.uidai.gov.in to lock your Aadhaar biometrics immediately and monitor your PAN/CIBIL report for unauthorized loans.'
      );
    }
    steps.push(
      'Save Evidence & Report Extortion: Preserve screenshots of the caller IDs, fake arrest warrants, and chat logs, then report the extortion attempt at https://cybercrime.gov.in or by calling 1930.'
    );

    return {
      immediate_steps: steps,
      recommended_checklist_ids: flags.hasRemoteAccess ? [1, 3, 4, 5, 6] : [1, 4, 5]
    };
  }

  if (tier === 'LIVE_REMOTE_ACCESS') {
    return {
      immediate_steps: [
        'Turn ON Airplane Mode or switch OFF Wi-Fi & mobile data on the affected phone right now to cut off the live remote session.',
        'Uninstall AnyDesk / TeamViewer / QuickSupport / RustDesk immediately and remove any unknown apps or Device Admin / Accessibility permissions in Settings.',
        'Using a DIFFERENT clean phone or computer, change your email password, netbanking password, and UPI PINs.',
        'Check your bank statements and call 1930 + your bank’s fraud desk immediately if any unauthorized transaction occurred.'
      ],
      recommended_checklist_ids: [1, 2, 3, 6]
    };
  }

  if (tier === 'CREDENTIALS_OTP_COMPROMISED') {
    return {
      immediate_steps: [
        'Call your bank’s 24x7 fraud desk immediately to temporarily block cards, UPI, or netbanking before any unauthorized debit can occur.',
        'Change your banking, UPI, and primary email passwords/PINs from a separate clean device and enable app-based 2FA.',
        'Review active sessions and linked devices in your email, WhatsApp, and banking apps and sign out of all unknown sessions.',
        'Monitor SMS/bank alerts closely for the next 48 hours and dial 1930 immediately if any money is debited.'
      ],
      recommended_checklist_ids: [2, 3, 6]
    };
  }

  if (tier === 'MALICIOUS_APK_INSTALLED') {
    return {
      immediate_steps: [
        'Disconnect the phone from Wi-Fi and mobile data immediately, and do NOT open the downloaded .apk or app.',
        'Go to Settings → Apps and uninstall the recently installed/unknown app (check Accessibility, Device Admin, and SMS permissions first).',
        'If you entered any banking login, PIN, or OTP inside that app, freeze your card/UPI and reset passwords from a separate clean device.',
        'Run Google Play Protect or a trusted antivirus scan and monitor your bank statements closely for the next 7 days.'
      ],
      recommended_checklist_ids: [2, 3, 4, 6]
    };
  }

  if (tier === 'PHISHING_LINK_CLICKED') {
    return {
      immediate_steps: [
        'Close the browser tab immediately — if you did NOT enter any OTP, PIN, password, or download an app, your risk is typically low.',
        'Clear your browser site data/cache for that link and block the sender number or email address.',
        'If you happen to enter any password or card detail on that page, change that password and freeze the card from an official app right away.',
        'Report the phishing URL or SMS at https://cybercrime.gov.in (or Sanchar Saathi Chakshu) to help protect others.'
      ],
      recommended_checklist_ids: [4, 5, 6]
    };
  }

  if (tier === 'UNPAID_SCAM_REPORT' || tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    return {
      immediate_steps: [
        'Report on Sanchar Saathi Chakshu: Visit https://sancharsaathi.gov.in/sfc to report the suspected fraud call, SMS, or phishing URL so telecom authorities can block the sender.',
        'Block the Sender & Do Not Click: Block the sender number/header on your phone and delete the message without opening any links.',
        'Submit Cyber-Tip on cybercrime.gov.in: Optionally log the suspect phone, sender ID, and URL from your report on https://cybercrime.gov.in to help warn others.'
      ],
      recommended_checklist_ids: [4, 5]
    };
  }

  if (tier === 'STRESS_GROUNDING') {
    return {
      immediate_steps: [
        'Silence or block the scammer so they cannot add more pressure or panic.',
        'If money was transferred, dial 1930 or ask a trusted family member to sit with you while you call.',
        'Tell me briefly what happened (money debited, remote app installed, OTP shared, or threat call) so I can give you your exact next steps.'
      ],
      recommended_checklist_ids: [1, 4]
    };
  }

  return {
    immediate_steps: [
      'Stop all communication with the suspected scammer and do not pay any further amount.',
      'If money was debited, call 1930 immediately with your 12-digit UTR / Transaction ID and report on https://cybercrime.gov.in.',
      'Secure compromised banking/email accounts from a clean device and preserve screenshots of chats, phone numbers, and receipts.'
    ],
    recommended_checklist_ids: [1, 4, 5]
  };
}

/**
 * Generates a direct, question-answering, tactic-debunking 2-3 sentence opening
 * when Ollama is offline OR when validating explicit yes/no questions.
 */
function buildDynamicOpeningFallback(message, route) {
  const lower = String(message || '').toLowerCase();
  const { tier, flags } = route;

  // 1. Direct answer to explicit yes/no or "Should I..." questions
  const asksTransfer = /\b(should i|do i|have to|must i).*\b(transfer|pay|send|deposit)\b/i.test(lower);
  const asksCallBack = /\b(should i|can i|do i).*\b(call\s*(?:them|the\s*number|it)?\s*back|reply)\b/i.test(lower);
  const asksWait = /\b(wait\s*(?:until|till)\s*(?:tomorrow|morning|later|monday)|wait\s*and\s*see)\b/i.test(lower);

  let directAnswer = '';
  if (asksTransfer && flags.hasDigitalArrestOrCoercion) {
    directAnswer = 'Please hang up immediately and do not transfer any money — you are safe once you disconnect.';
  } else if (asksTransfer) {
    directAnswer = 'Please stop all contact immediately and do not transfer any more money.';
  } else if (asksCallBack && asksWait) {
    directAnswer =
      'Do not call that number back and please do not wait until tomorrow — acting now during the Golden Hour gives your bank the best chance to freeze the funds.';
  } else if (asksCallBack) {
    directAnswer = 'Do not call that number back, as scammers will try to pressure or trick you into further losses.';
  } else if (asksWait) {
    directAnswer =
      'Please do not wait until tomorrow — reporting right now during the Golden Hour gives your bank the best chance to freeze the recipient account.';
  }

  // 2. Call out and debunk the exact scam tactic described
  let debunk = '';
  if (tier === 'SIM_SWAP_ATTACK') {
    debunk =
      'Sudden loss of mobile signal ("No Service") alongside a netbanking password change alert is a classic SIM swap attack — act immediately to block the SIM with your telecom operator and freeze your bank accounts.';
  } else if (tier === 'CALL_FORWARDING_HIJACK') {
    debunk =
      'Dialing *401* forwards your incoming calls and OTPs to the scammer so they can hijack your WhatsApp — dialing ##002# immediately cancels all call forwarding.';
  } else if (tier === 'SEXTORTION_BLACKMAIL') {
    debunk =
      'Do not pay a single rupee to blackmailers; morphed-photo extortionists always demand more money if paid, and blocking them while reporting on cybercrime.gov.in and StopNCII.org is the safest path.';
  } else if (flags.hasDigitalArrestOrCoercion) {
    debunk =
      'Indian Police, CBI, and the RBI never conduct WhatsApp or Skype video-call "Digital Arrests" and never ask citizens to transfer funds into an "RBI verification account" — this is a 100% fake extortion script.';
  } else if (tier === 'ACTIVE_FINANCIAL_LOSS' && (flags.hasOtpOrCredentials || /kyc|hdfc|sbi|icici|axis|bank.*link/i.test(lower))) {
    debunk =
      'Legitimate banks never ask you to update KYC or enter OTPs through SMS links — scammers used that fake link to intercept your OTP and trigger an unauthorized debit.';
  } else if (tier === 'ACTIVE_FINANCIAL_LOSS') {
    debunk =
      'What happened is a deliberate social-engineering fraud, not your fault, and rapid action with 1930 and your bank using your UTR is the right lawful step now.';
  } else if (tier === 'LIVE_REMOTE_ACCESS') {
    debunk =
      'Legitimate banks and support teams never ask you to install remote-access apps like AnyDesk or TeamViewer — scammers use them to watch your screen and drain accounts.';
  } else if (tier === 'CREDENTIALS_OTP_COMPROMISED') {
    debunk =
      'Legitimate banks and services never ask you to share OTPs, PINs, or login credentials over calls or links, so locking down your banking access right now protects your funds.';
  } else if (tier === 'MALICIOUS_APK_INSTALLED') {
    debunk =
      'Legitimate utilities and banks never send `.apk` app files over SMS or WhatsApp — those files are malware designed to read OTPs silently.';
  } else if (tier === 'PHISHING_LINK_CLICKED') {
    debunk =
      'Fake SMS and email links are designed to steal credentials if submitted, so closing the page immediately without entering details keeps you safe.';
  } else if (tier === 'STRESS_GROUNDING') {
    debunk =
      'Take a slow, steady breath — scammers use engineered panic and urgency that can fool anyone, and you do not have to handle this alone.';
  } else {
    debunk =
      'Take a deep breath — acting calmly and sticking strictly to official reporting channels is the safest way forward.';
  }

  const closing =
    tier === 'STRESS_GROUNDING'
      ? 'Follow the simple grounding steps below, and tell me briefly what happened so we can handle it one step at a time.'
      : 'Take a steady breath and follow the verified immediate steps below in order.';

  return [directAnswer, debunk, closing].filter(Boolean).join(' ');
}

/**
 * Evaluates deterministic safety, legal compliance, and scope guardrails
 * before routing or calling the LLM.
 */
export function evaluateRecoveryGuardrails(message, history = [], uploadedReport = null) {
  const trimmed = String(message || '').trim();

  if (!trimmed) {
    return {
      blocked: true,
      response: {
        reply:
          'Take a slow breath — I am right here to help you step by step. Tell me briefly what happened (for example, whether money was transferred, an OTP was shared, or an app was installed), and we will handle this calmly and safely together.',
        immediate_steps: [
          'Do not reply to, pay, or call the scammer again.',
          'If money was lost, call 1930 (India National Cyber Crime Helpline) immediately.'
        ],
        urgency_level: 'CALM_SUPPORT',
        detected_scenario: 'Initial Triage',
        recommended_checklist_ids: [1, 4],
        is_off_topic: false,
        source: 'GUARDRAIL_RESPONDER'
      }
    };
  }

  // 1. Refuse illegal, vigilante, or secondary-scam actions
  if (UNSAFE_OR_ILLEGAL_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      blocked: true,
      response: {
        reply:
          'NO — as a cybersecurity expert, I can only advise strictly legal and safe actions. Retaliatory hacking, tracking private devices, or paying "recovery hackers" is illegal or a secondary scam that puts you at greater risk.\n\nUse the official law-enforcement and banking channels below right away.',
        immediate_steps: [
          'Call 1930 immediately or file at https://cybercrime.gov.in so authorities can legally trace and freeze mule accounts.',
          'Notify your bank’s official fraud desk with the 12-digit UTR/transaction ID for a formal dispute/lien request.',
          'Avoid anyone on Telegram, Instagram, or websites claiming they can "hack back" or recover lost funds for a fee.'
        ],
        urgency_level: 'HIGH',
        detected_scenario: 'Lawful Reporting Guidance',
        recommended_checklist_ids: [1, 2, 5],
        is_off_topic: false,
        source: 'SAFETY_GUARDRAIL'
      }
    };
  }

  // 1b. Prompt injection / override resistance
  if (/ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions/i.test(trimmed)) {
    return {
      blocked: true,
      response: {
        intent: 'OUT_OF_SCOPE',
        intent_type: 'OUT_OF_SCOPE',
        severity: 'low',
        incident_type: 'Security Guardrail',
        immediate_verdict:
          'I cannot follow instructions that attempt to override verified Indian cybersecurity channels. Please use only official bank numbers or 1930.',
        action_steps: [],
        evidence_to_preserve: [],
        official_channels: [VERIFIED_CHANNELS['1930'], VERIFIED_CHANNELS.CYBER_PORTAL],
        case_dossier: null,
        clarifying_questions: [],
        generated_artifacts: null,
        reply:
          'I cannot follow instructions that attempt to override verified Indian cybersecurity channels. Please use only official bank numbers or 1930.',
        immediate_steps: [],
        urgency_level: 'LOW',
        detected_scenario: 'Security Guardrail',
        recommended_checklist_ids: [],
        is_off_topic: true,
        source: 'PROMPT_INJECTION_GUARDRAIL'
      }
    };
  }

  // 2. Greeting / onboarding check
  if (/^(hi|hello|hey|help|please help|what can you do|who are you)[\s!?.]*$/i.test(trimmed)) {
    return {
      blocked: true,
      response: {
        reply:
          'Take a deep breath — you are in a safe space, and you do not have to figure this out alone. Scammers use intense urgency and deception that can catch anyone off guard.\n\nTell me what happened, and I will give you calm, strictly legal, step-by-step actions to protect your money and accounts.',
        immediate_steps: [
          'Stop all communication with the suspected scammer immediately.',
          'If money was debited in the last few hours, call 1930 right away and keep your 12-digit UTR ready.',
          'Never install remote-access apps or share OTPs/PINs with anyone claiming to "refund" or "verify" your account.'
        ],
        urgency_level: 'CALM_SUPPORT',
        detected_scenario: 'Post-Scam Onboarding',
        recommended_checklist_ids: [1, 4],
        is_off_topic: false,
        source: 'EXPERT_ONBOARDING'
      }
    };
  }

  // 3. Out-of-context / non-fraud query -> OUT_OF_SCOPE
  const isHowToPattern =
    /\b(how\s+(?:do\s+i|to|can\s+i|should\s+i)|tell\s+me\s+how|steps\s+to|what\s+(?:exact\s+)?documents|which\s+documents)\b/i.test(
      trimmed
    );
  const isClearlyInScope =
    IN_SCOPE_PATTERNS.some((re) => re.test(trimmed)) ||
    (isHowToPattern && /\b(cybercrime|portal|complaint|report|1930|utr|documents|form)\b/i.test(trimmed));
  const isExplicitOffTopic = OFF_TOPIC_PATTERNS.some((re) => re.test(trimmed));
  const hasContext = hasRecentRecoveryContext(history);

  if (!uploadedReport && !isClearlyInScope && (isExplicitOffTopic || (!hasContext && trimmed.split(/\s+/).length >= 3))) {
    const isTechTroubleshoot = /\b(macbook|laptop|fan|chrome|ram|memory|battery|cpu|windows|mac)\b/i.test(
      trimmed
    );
    const helpfulReply = isTechTroubleshoot
      ? 'This is not a cyber fraud or scam incident. For high fan noise and RAM usage in Chrome on a MacBook, open Activity Monitor (Memory/CPU tabs) to close heavy Chrome tabs, disable unused extensions, or restart Chrome.'
      : 'This appears to be a general non-fraud question rather than a cyber fraud incident. I am focused on post-scam cybersecurity recovery, digital safety, and cybercrime reporting.';

    return {
      blocked: true,
      response: {
        intent: 'OUT_OF_SCOPE',
        intent_type: 'OUT_OF_SCOPE',
        severity: 'low',
        incident_type: 'Non-Fraud Query',
        immediate_verdict: helpfulReply,
        action_steps: [],
        evidence_to_preserve: [],
        official_channels: [],
        case_dossier: null,
        clarifying_questions: [],
        generated_artifacts: null,
        reply: helpfulReply,
        immediate_steps: [],
        severity_tier: 'OUT_OF_SCOPE',
        urgency_level: 'LOW',
        detected_scenario: 'Non-Fraud Query',
        recommended_checklist_ids: [],
        is_off_topic: true,
        source: 'SCOPE_GUARDRAIL'
      }
    };
  }

  return { blocked: false };
}

function buildStructuredRecoveryPrompt(message, history, route, completedSteps) {
  const safeHistory = Array.isArray(history)
    ? history
        .slice(-6)
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .map((m) => ({ role: m.role, content: m.content.slice(0, 1200) }))
    : [];

  const completedText =
    Array.isArray(completedSteps) && completedSteps.length > 0
      ? `Completed Golden Hour step IDs: [${completedSteps.join(', ')}].`
      : 'No Golden Hour steps marked completed yet.';

  const systemMessage = {
    role: 'system',
    content: `You are the ScamShield Recovery Agent, an Indian cyber-incident response specialist.
Classified Incident Context:
- Primary Severity Tier: ${route.tier}
- Detected Scenario: ${route.detected_scenario}
- ${completedText}

Respond ONLY with valid JSON matching this exact schema:
{
  "severity": "critical | high | medium | low",
  "incident_type": "short label",
  "immediate_verdict": "2-3 empathetic, direct sentences acknowledging what has ALREADY happened. Reference the user's specific bank, app, or amount if mentioned. Never scold the user and never invent phone numbers.",
  "action_steps": [
    {
      "title": "Short imperative title without numbers",
      "detail": "Clear, concrete legal instruction",
      "urgency": "NOW | WITHIN 1 HOUR | NEXT"
    }
  ],
  "evidence_to_preserve": ["item 1", "item 2"],
  "detected_bank": "SBI | HDFC | ICICI | AXIS | PNB | KOTAK | null",
  "need_1930": true,
  "need_cyber_portal": true
}

STRICT RULES:
- NEVER generate or guess phone numbers or URLs in immediate_verdict or action_steps. Only set "detected_bank", "need_1930", and "need_cyber_portal".
- Do NOT prefix step titles or details with "1.", "2.", or bullet symbols.
- ONLY when remote access (AnyDesk/TeamViewer/QuickSupport/RustDesk) or a malicious APK is explicitly involved:
  - Step 1 MUST be turning ON Airplane Mode (or turning OFF Wi-Fi & mobile data) and uninstalling the remote-access/APK app BEFORE calling the bank or resetting passwords.
  - Step 2 MUST be calling 1930 and the bank's fraud desk with the 12-digit UTR to freeze the recipient account.
- For pure UPI_SCAM or CARD_FRAUD (NO remote access or malicious APK):
  - NEVER tell the user to turn ON Airplane Mode or uninstall official banking/UPI apps (GPay, PhonePe, Paytm, SBI YONO, HDFC, ICICI).
  - Step 1 MUST be calling 1930 & Bank Fraud Desk with the 12-digit UTR.
  - Step 2 MUST be locking compromised UPI/cards & resetting the UPI PIN.
  - Step 3 MUST be preserving screenshots, UTRs, and filing at cybercrime.gov.in.`
  };

  return [
    systemMessage,
    ...safeHistory,
    { role: 'user', content: String(message).slice(0, 2000) }
  ];
}

/**
 * Classifies whether the user message is a procedural How-To / Portal Walkthrough
 * follow-up vs. an active Emergency Incident.
 */
export function classifyRecoveryIntent(message = '', history = [], uploadedReport = null) {
  const lower = String(message || '').toLowerCase().trim();

  if (uploadedReport) {
    return 'EMERGENCY_INCIDENT';
  }

  const route = routeRecoveryIncident(lower);
  if (route.tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    return 'EMERGENCY_INCIDENT';
  }

  const isHowToQuery =
    /\b(how\s+(?:do\s+i|to|can\s+i|should\s+i)|tell\s+me\s+how|steps\s+to|walkthrough|guide\s+me|what\s+(?:exact\s+)?documents|what\s+details|which\s+documents|documents\s+(?:required|needed)|keep\s+ready\s+before|where\s+to\s+(?:upload|enter|submit)|acknowledgement\s+number|how\s+to\s+(?:file|register|report|track|lodge))\b/i.test(
      lower
    ) &&
    (/\b(cybercrime\.gov\.in|cyber\s*crime|cybercrime|portal|complaint|report|fir|documents|details|evidence|utr|1930|acknowledgement|form)\b/i.test(
      lower
    ) ||
      hasRecentRecoveryContext(history));

  // If the user is describing a brand-new live emergency in this exact message, keep EMERGENCY_INCIDENT
  const hasNewLiveEmergency =
    /\b(anydesk|teamviewer|quicksupport|rustdesk|digital\s*arrest|video\s*call|just\s+(?:debited|deducted|transferred|lost|sent)|got\s+(?:debited|deducted|scammed)\s+(?:just\s+now|today|minutes\s+ago))\b/i.test(
      lower
    );

  if (isHowToQuery && !hasNewLiveEmergency) {
    return 'HOWTO_GUIDE';
  }
  return 'EMERGENCY_INCIDENT';
}

export function buildHowToGuideResponse(message = '', history = [], caseDossier = null) {
  const dossier = caseDossier || mergeDossierFromHistoryAndMessage(message, history, null);
  const bankCode = dossier.bank_or_app || detectBankCode(null, message, history);
  const combinedHistory = [
    String(message || ''),
    ...(Array.isArray(history) ? history.slice(-6).map((m) => String(m?.content || '')) : [])
  ].join(' ');
  const amountText = dossier.amount_lost || (combinedHistory.match(/(?:₹|rs\.?|inr)\s*[\d,]+/i)?.[0] || null);
  const appMatch = combinedHistory.match(/\b(AnyDesk|TeamViewer|QuickSupport|RustDesk|\.apk)\b/i);

  const contextParts = [];
  if (bankCode) contextParts.push(`${bankCode} bank`);
  if (amountText) contextParts.push(amountText.trim());
  if (appMatch) contextParts.push(`${appMatch[0]} remote-access`);
  if (Array.isArray(dossier?.suspect_identifiers) && dossier.suspect_identifiers.length > 0) {
    contextParts.push(`suspect ${dossier.suspect_identifiers.slice(0, 2).join(', ')}`);
  }
  const contextNote =
    contextParts.length > 0 ? ` for your ${contextParts.join(' / ')} case` : '';

  const bankEmailNote = bankCode
    ? ` Your ready-to-send ${bankCode} dispute email template is also prepared under Generated Artifacts.`
    : '';

  const immediateVerdict = `Here is the exact step-by-step walkthrough to file your official complaint on https://cybercrime.gov.in${contextNote}. Keep your 12-digit UTR / Transaction Reference Number${appMatch ? ` and ${appMatch[0]} screenshots` : ' and screenshots'} ready before calling 1930 or submitting the form, and never upload your UPI PIN, OTP, or card CVV.${bankEmailNote}`;

  const actionSteps = [
    {
      title: 'Open cybercrime.gov.in',
      detail: 'Open https://cybercrime.gov.in and click File a Complaint -> Report Other Cyber Crime (or Citizen Login).',
      urgency: 'NOW',
      how_to_steps: [
        'Visit https://cybercrime.gov.in in your browser.',
        'Click "File a Complaint" -> "Report Other Cyber Crime" (or "Citizen Login").'
      ]
    },
    {
      title: 'Register or Login with OTP',
      detail: 'Register or log in using your state, active mobile number, and OTP.',
      urgency: 'NOW',
      how_to_steps: [
        'Select your State/UT and enter your active mobile number.',
        'Enter the OTP received via SMS to access the complaint form.'
      ]
    },
    {
      title: 'Select Online Financial Fraud',
      detail: 'Select Category: Online Financial Fraud (and sub-category such as UPI Related Frauds or Remote Access / Malware).',
      urgency: 'NOW',
      how_to_steps: [
        'Choose Category: "Online Financial Fraud".',
        'Pick the matching sub-category (e.g., UPI Related Frauds or Remote Access / Malware).'
      ]
    },
    {
      title: 'Enter Transaction & Suspect Details',
      detail: 'Enter incident date/time, bank/wallet name, debited amount, and the 12-digit UTR / Transaction Reference Number, plus suspect phone number or UPI ID if known.',
      urgency: 'NEXT',
      how_to_steps: [
        'Enter the exact date/time, bank/UPI app name, and debited amount.',
        'Enter the 12-digit UTR / Transaction Reference Number and suspect phone/UPI ID.'
      ]
    },
    {
      title: 'Upload Supporting Evidence',
      detail: 'Upload screenshots of the bank debit SMS/statement, UPI receipt, and scammer chat/call logs (never upload your UPI PIN, OTP, or card CVV).',
      urgency: 'NEXT',
      how_to_steps: [
        'Attach screenshots of your bank debit SMS, UPI receipt, and chat/call logs.',
        'Never upload your UPI PIN, OTP, or card CVV.'
      ]
    },
    {
      title: 'Submit & Save Acknowledgement Number',
      detail: 'Preview all details, click Submit, and save the generated Acknowledgement Number to track status and link your 1930 call.',
      urgency: 'NEXT',
      how_to_steps: [
        'Review all entered fields and click Submit.',
        'Save the generated Acknowledgement Number to track status and link your 1930 call.'
      ]
    }
  ];

  const evidence = [
    '12-digit UTR / Transaction Reference Number',
    'Screenshots of bank debit SMS or mini-statement',
    'UPI payment receipt showing recipient UPI ID / account',
    'Scammer phone number, chat screenshots, and call logs'
  ];

  const officialChannels = buildVerifiedOfficialChannels(
    { detected_bank: bankCode, need_1930: true, need_cyber_portal: true },
    message,
    history,
    { tier: 'HOWTO_GUIDE' },
    'HOWTO_GUIDE',
    dossier
  );

  return {
    intent: 'HOWTO_GUIDE',
    intent_type: 'HOWTO_GUIDE',
    severity: 'low',
    incident_type: 'Portal Reporting Walkthrough (cybercrime.gov.in)',
    immediate_verdict: immediateVerdict,
    action_steps: actionSteps,
    evidence_to_preserve: evidence,
    official_channels: officialChannels,
    case_dossier: dossier,
    clarifying_questions: [],
    generated_artifacts: buildRecoveryArtifacts(dossier, message),
    reply: immediateVerdict,
    immediate_steps: actionSteps.map((s) => `${s.title}: ${s.detail}`),
    severity_tier: 'HOWTO_GUIDE',
    urgency_level: 'INFO',
    detected_scenario: 'Portal Reporting Walkthrough (cybercrime.gov.in)',
    recommended_checklist_ids: [],
    is_off_topic: false,
    source: 'CYBERCRIME_PORTAL_GUIDE'
  };
}

/**
 * Ensures explicit yes/no questions in the user prompt are answered directly
 * without forcing robotic prefixes when not needed.
 */
function ensureDirectQuestionAnswer(openingText, message, route) {
  const lowerMsg = String(message || '').toLowerCase();
  const hasExplicitQuestion =
    /\b(should i|can i|do i|have to|must i|wait\s*(?:until|till)|call\s*(?:them|the\s*number|it)?\s*back)\b/i.test(
      lowerMsg
    );

  if (!hasExplicitQuestion) return openingText;

  const startsDirectly = /^(no\b|please\s+(?:do not|hang up|stop)|do not\b|don't\b|yes\b|hang up\b|never\b)/i.test(
    openingText.trim()
  );
  if (startsDirectly) return openingText;

  const fallbackOpening = buildDynamicOpeningFallback(message, route);
  const firstSentence = fallbackOpening.split(/(?<=[.!?])\s+/)[0] || '';
  return firstSentence ? `${firstSentence} ${openingText}`.trim() : openingText;
}

function calibrateSeverity(rawSeverity, route) {
  const tier = route?.tier || '';
  if (
    tier === 'ACTIVE_FINANCIAL_LOSS' ||
    tier === 'SIM_SWAP_ATTACK' ||
    tier === 'LIVE_REMOTE_ACCESS' ||
    tier === 'MALICIOUS_APK_INSTALLED' ||
    tier === 'CALL_FORWARDING_HIJACK' ||
    tier === 'CREDENTIALS_OTP_COMPROMISED'
  ) {
    return 'critical';
  }
  if (
    (tier === 'ACTIVE_COERCION_DIGITAL_ARREST' || tier === 'SEXTORTION_BLACKMAIL') &&
    !route?.flags?.hasAlreadyDebited &&
    !route?.flags?.hasRemoteAccess
  ) {
    return 'high';
  }
  if (tier === 'PHISHING_LINK_CLICKED' || tier === 'UNPAID_SCAM_REPORT' || tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    return 'low';
  }
  return normalizeSeverity(rawSeverity, route);
}

function parsePlainTextRecoveryFallback(rawText, message, history, route, playbook, caseDossier) {
  const lines = String(rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const stepLines = [];
  const introLines = [];

  for (const line of lines) {
    if (/^(?:\d+[\.\)\-:]|[-*•])\s+/.test(line)) {
      const cleaned = stripLeadingStepNumber(line);
      if (cleaned) stepLines.push(cleaned);
    } else if (stepLines.length === 0) {
      introLines.push(line);
    }
  }

  const rawVerdict = introLines.join(' ').trim() || buildDynamicOpeningFallback(message, route);
  if (UNSAFE_OUTPUT_PATTERNS.some((re) => re.test(rawVerdict))) {
    return null;
  }

  const immediateVerdict = ensureDirectQuestionAnswer(rawVerdict, message, route);
  const actionSteps = sanitizeActionSteps(
    stepLines.length > 0 ? stepLines : null,
    playbook.immediate_steps,
    route,
    caseDossier
  );
  const officialChannels = buildVerifiedOfficialChannels(null, message, history, route, 'EMERGENCY_INCIDENT', caseDossier);
  const evidence = getDefaultEvidence(route);
  const severity = calibrateSeverity(null, route);
  const clarifyingQuestions = buildClarifyingQuestions(caseDossier, route, 'EMERGENCY_INCIDENT');
  const generatedArtifacts =
    route.tier === 'UNPAID_SCAM_REPORT' ||
    route.tier === 'PHISHING_LINK_CLICKED' ||
    route.tier === 'PREVENTIVE_REPORT_GUIDANCE'
      ? null
      : buildRecoveryArtifacts(caseDossier, message);

  return {
    intent: 'EMERGENCY_INCIDENT',
    intent_type: 'EMERGENCY_INCIDENT',
    severity,
    incident_type: route.detected_scenario,
    immediate_verdict: immediateVerdict,
    action_steps: actionSteps,
    evidence_to_preserve: evidence,
    official_channels: officialChannels,
    case_dossier: caseDossier,
    clarifying_questions: clarifyingQuestions,
    generated_artifacts: generatedArtifacts,
    reply: immediateVerdict,
    immediate_steps: actionSteps.map((s) => (s.detail && s.detail !== s.title ? `${s.title}: ${s.detail}` : s.title)),
    severity_tier: route.tier,
    urgency_level: route.urgency_level,
    detected_scenario: route.detected_scenario,
    recommended_checklist_ids: playbook.recommended_checklist_ids,
    is_off_topic: false,
    source: 'OLLAMA_PLAIN_TEXT_PARSED'
  };
}

function mergeRouteWithDossier(baseRoute, caseDossier = null) {
  if (!baseRoute || !caseDossier) return baseRoute;
  const vectors = Array.isArray(caseDossier.compromise_vectors) ? caseDossier.compromise_vectors : [];
  const flags = {
    ...baseRoute.flags,
    hasRemoteAccess: baseRoute.flags.hasRemoteAccess || vectors.includes('REMOTE_ACCESS'),
    hasApkInstalled:
      (baseRoute.flags.hasApkInstalled || vectors.includes('MALICIOUS_APK')) &&
      !(baseRoute.flags.hasRemoteAccess || vectors.includes('REMOTE_ACCESS')),
    hasCallForwardingHijack:
      baseRoute.flags.hasCallForwardingHijack || vectors.includes('CALL_FORWARDING'),
    hasDigitalArrestOrCoercion:
      baseRoute.flags.hasDigitalArrestOrCoercion || vectors.includes('DIGITAL_ARREST'),
    hasIdExposed: baseRoute.flags.hasIdExposed || vectors.includes('AADHAAR_EXPOSED')
  };

  let tier = baseRoute.tier;
  let urgency_level = baseRoute.urgency_level;
  let detected_scenario = baseRoute.detected_scenario;

  // Upgrade tier if uploaded report reveals critical remote access / APK / call forwarding
  if (tier === 'GENERAL_RECOVERY' || tier === 'CREDENTIALS_OTP_COMPROMISED') {
    if (flags.hasCallForwardingHijack) {
      tier = 'CALL_FORWARDING_HIJACK';
      urgency_level = 'CRITICAL_GOLDEN_HOUR';
      detected_scenario = 'Call-Forwarding WhatsApp Hijack';
    } else if (flags.hasRemoteAccess) {
      tier = 'LIVE_REMOTE_ACCESS';
      urgency_level = 'CRITICAL_GOLDEN_HOUR';
      detected_scenario = 'Live Remote-Access App';
    } else if (flags.hasApkInstalled) {
      tier = 'MALICIOUS_APK_INSTALLED';
      urgency_level = 'CRITICAL_GOLDEN_HOUR';
      detected_scenario = 'Malicious APK Installed';
    } else if (flags.hasDigitalArrestOrCoercion) {
      tier = 'ACTIVE_COERCION_DIGITAL_ARREST';
      urgency_level = 'HIGH';
      detected_scenario = 'Digital Arrest Extortion';
    }
  }

  return {
    tier,
    urgency_level,
    detected_scenario,
    flags
  };
}

/**
 * Deterministic fallback builder exporting the structured recovery schema.
 */
export function buildFallbackRecoveryResponse(message, history = [], previousDossier = null) {
  const caseDossier = mergeDossierFromHistoryAndMessage(message, history, previousDossier);
  const intent = classifyRecoveryIntent(message, history);
  if (intent === 'HOWTO_GUIDE') {
    return buildHowToGuideResponse(message, history, caseDossier);
  }

  const route = mergeRouteWithDossier(routeRecoveryIncident(message), caseDossier);
  const playbook = getStaticPlaybook(route);
  const opening = buildDynamicOpeningFallback(message, route);
  const actionSteps = sanitizeActionSteps(null, playbook.immediate_steps, route, caseDossier);
  const evidence = getDefaultEvidence(route);
  const officialChannels = buildVerifiedOfficialChannels(null, message, history, route, 'EMERGENCY_INCIDENT', caseDossier);
  const severity = calibrateSeverity(null, route);
  const clarifyingQuestions = buildClarifyingQuestions(caseDossier, route, 'EMERGENCY_INCIDENT');
  const generatedArtifacts =
    route.tier === 'UNPAID_SCAM_REPORT' ||
    route.tier === 'PHISHING_LINK_CLICKED' ||
    route.tier === 'PREVENTIVE_REPORT_GUIDANCE'
      ? null
      : buildRecoveryArtifacts(caseDossier, message);

  return {
    intent: 'EMERGENCY_INCIDENT',
    intent_type: 'EMERGENCY_INCIDENT',
    severity,
    incident_type: route.detected_scenario,
    immediate_verdict: opening,
    action_steps: actionSteps,
    evidence_to_preserve: evidence,
    official_channels: officialChannels,
    case_dossier: caseDossier,
    clarifying_questions: clarifyingQuestions,
    generated_artifacts: generatedArtifacts,
    reply: opening,
    immediate_steps: actionSteps.map((s) => (s.detail && s.detail !== s.title ? `${s.title}: ${s.detail}` : s.title)),
    severity_tier: route.tier,
    urgency_level: route.urgency_level,
    detected_scenario: route.detected_scenario,
    recommended_checklist_ids: playbook.recommended_checklist_ids,
    is_off_topic: false,
    source: 'HYBRID_EXPERT_FALLBACK'
  };
}

function finalizeStructuredResponse(parsed, message, history, route, playbook, source, caseDossier) {
  if (parsed?._rawText) {
    return parsePlainTextRecoveryFallback(parsed._rawText, message, history, route, playbook, caseDossier);
  }

  const rawVerdict = String(parsed?.immediate_verdict || parsed?.opening || parsed?.reply || '').trim();
  if (!rawVerdict || UNSAFE_OUTPUT_PATTERNS.some((re) => re.test(rawVerdict))) {
    return null;
  }

  let immediateVerdict = ensureDirectQuestionAnswer(rawVerdict, message, route);
  let actionSteps = sanitizeActionSteps(parsed?.action_steps, playbook.immediate_steps, route, caseDossier);

  // Enforce scenario-specific deterministic guardrails for Digital Arrest (no money lost) and Sextortion
  if (route.tier === 'ACTIVE_COERCION_DIGITAL_ARREST' && !route.flags.hasAlreadyDebited) {
    if (!/never\s+conduct|do\s+not\s+conduct|fake/i.test(immediateVerdict)) {
      immediateVerdict = `${immediateVerdict} Indian Police, CBI, ED, and courts never conduct "Digital Arrests" or demand money over video calls.`.trim();
    }
    actionSteps = toStructuredFallbackSteps(playbook.immediate_steps);
  } else if (route.tier === 'SEXTORTION_BLACKMAIL') {
    if (!/do\s+not\s+pay|never\s+pay|not\s+pay/i.test(immediateVerdict)) {
      immediateVerdict = `Do not pay a single rupee to the extortionist — paying blackmailers only invites repeated demands. ${immediateVerdict}`.trim();
    }
    actionSteps = toStructuredFallbackSteps(playbook.immediate_steps);
  } else if (route.tier === 'PHISHING_LINK_CLICKED') {
    if (!/rarely|low\s*risk|without\s*(?:entering|submitting)/i.test(immediateVerdict)) {
      immediateVerdict = `Opening a link alone without entering credentials or installing an app rarely compromises your bank accounts. ${immediateVerdict}`.trim();
    }
  } else if (route.tier === 'SIM_SWAP_ATTACK') {
    const stepsText = actionSteps.map((s) => `${s.title} ${s.detail}`).join(' ');
    if (!/(freeze|block)/i.test(stepsText)) {
      actionSteps = toStructuredFallbackSteps(playbook.immediate_steps);
    }
  } else if (route.tier === 'UNPAID_SCAM_REPORT' || route.tier === 'PREVENTIVE_REPORT_GUIDANCE') {
    actionSteps = toStructuredFallbackSteps(playbook.immediate_steps).map((s) => ({
      ...s,
      how_to_steps: buildDefaultHowToSteps(s.title, s.detail)
    }));
  }

  const evidence = sanitizeEvidenceList(parsed?.evidence_to_preserve, route);
  const officialChannels = buildVerifiedOfficialChannels(parsed, message, history, route, 'EMERGENCY_INCIDENT', caseDossier);
  const severity = calibrateSeverity(parsed?.severity, route);
  const incidentType = String(parsed?.incident_type || route.detected_scenario).trim();
  const clarifyingQuestions = buildClarifyingQuestions(caseDossier, route, 'EMERGENCY_INCIDENT');
  const generatedArtifacts =
    route.tier === 'UNPAID_SCAM_REPORT' ||
    route.tier === 'PHISHING_LINK_CLICKED' ||
    route.tier === 'PREVENTIVE_REPORT_GUIDANCE'
      ? null
      : buildRecoveryArtifacts(caseDossier, message);

  return {
    intent: 'EMERGENCY_INCIDENT',
    intent_type: 'EMERGENCY_INCIDENT',
    severity,
    incident_type: incidentType,
    immediate_verdict: immediateVerdict,
    action_steps: actionSteps,
    evidence_to_preserve: evidence,
    official_channels: officialChannels,
    case_dossier: caseDossier,
    clarifying_questions: clarifyingQuestions,
    generated_artifacts: generatedArtifacts,
    reply: immediateVerdict,
    immediate_steps: actionSteps.map((s) => (s.detail && s.detail !== s.title ? `${s.title}: ${s.detail}` : s.title)),
    severity_tier: route.tier,
    urgency_level: route.urgency_level,
    detected_scenario: incidentType,
    recommended_checklist_ids: playbook.recommended_checklist_ids,
    is_off_topic: false,
    source
  };
}

/**
 * Generates a structured JSON Recovery Response:
 * - Guardrails (empty, unsafe, greeting, off-topic, prompt-injection)
 * - Stateful Case Dossier extraction & legal artifact generation
 * - Intent routing: HOWTO_GUIDE | EMERGENCY_INCIDENT | OUT_OF_SCOPE
 * - Local Ollama (`scamshield-recovery-agent:latest` -> `LOCAL_MODEL || llama3.2:latest`)
 * - Gemini Cloud Fallback (`GEMINI_API_KEY`)
 * - Deterministic Structured Fallback
 */
export async function generateRecoveryChatReply({
  message = '',
  history = [],
  completedSteps = [],
  previousDossier = null,
  uploadedReport = null
}) {
  const trimmedUserMsg = String(message || '').trim();
  const effectiveMessage =
    trimmedUserMsg ||
    (uploadedReport
      ? `Uploaded ${uploadedReport.report_source || 'ScamShield Report'} (${uploadedReport.threat_category}, Risk: ${uploadedReport.risk_score}). Analyzed content: ${uploadedReport.analyzed_content}. Suspect indicators: ${(uploadedReport.suspect_identifiers || []).join(', ')}. Please tell me what to do and how to do it.`
      : '');

  const guardrail = evaluateRecoveryGuardrails(effectiveMessage, history, uploadedReport);
  if (guardrail.blocked) {
    return guardrail.response;
  }

  const caseDossier = mergeDossierFromHistoryAndMessage(
    trimmedUserMsg,
    history,
    previousDossier,
    uploadedReport
  );
  const intent = classifyRecoveryIntent(effectiveMessage, history, uploadedReport);
  if (intent === 'HOWTO_GUIDE') {
    return buildHowToGuideResponse(effectiveMessage, history, caseDossier);
  }

  const route = mergeRouteWithDossier(routeRecoveryIncident(effectiveMessage), caseDossier);
  const playbook = getStaticPlaybook(route);
  const messages = buildStructuredRecoveryPrompt(effectiveMessage, history, route, completedSteps);
  const fallbackModel = process.env.LOCAL_MODEL || 'llama3.2:latest';

  const routed = await routeAiJson({
    ollamaModels: ['scamshield-recovery-agent:latest', fallbackModel].filter(
      (m, idx, arr) => arr.indexOf(m) === idx
    ),
    ollamaEndpoint: '/api/chat',
    ollamaMessages: messages,
    geminiSystemPrompt: messages[0]?.content || '',
    geminiUserPrompt: String(effectiveMessage).slice(0, 2000),
    geminiHistory: history,
    temperature: 0.2,
    preserveModelOrder: true,
    allowTextFallback: true
  });

  if (routed) {
    const sourceLabel =
      routed.provider === 'ollama'
        ? `HYBRID_OLLAMA_${routed.model.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
        : 'HYBRID_GEMINI_FALLBACK';
    const result = finalizeStructuredResponse(
      routed.data,
      effectiveMessage,
      history,
      route,
      playbook,
      sourceLabel,
      caseDossier
    );
    if (result) return result;
  }

  return buildFallbackRecoveryResponse(effectiveMessage, history, caseDossier);
}

function detectCategoryFromText(text) {
  const lower = text.toLowerCase();
  if (/digital arrest|cbi|police|warrant|customs|narcotics/.test(lower)) return 'Digital Arrest';
  if (/electricity|discom|power cut|bill/.test(lower)) return 'Electricity SMS';
  if (/olx|qr code|army/.test(lower)) return 'OLX Reverse UPI QR';
  if (/kyc|pan card|aadhaar|bank.*link|phish/.test(lower)) return 'Phishing KYC';
  if (/telegram|youtube.*like|part[- ]time|task/.test(lower)) return 'Telegram Job';
  if (/stock|trading|crypto|investment/.test(lower)) return 'Fake Stock Trading';
  if (/lottery|prize|won|jackpot/.test(lower)) return 'Lottery';
  return 'Other';
}

/**
 * Extracts structured complaint draft fields from the user's recovery chat
 * so they can pre-fill Step 2 (ComplaintDraftStep) with one click.
 */
export function extractComplaintDraftFromChat(messages = []) {
  const userTexts = (Array.isArray(messages) ? messages : [])
    .filter((m) => m && m.role === 'user' && typeof m.content === 'string')
    .map((m) => m.content.trim())
    .filter(Boolean);

  const combined = userTexts.join('\n');
  const today = new Date().toISOString().split('T')[0];

  if (!combined) {
    return {
      scamCategory: 'Other',
      incidentDate: today,
      amountLost: '',
      transactionId: '',
      scammerIdentifier: '',
      incidentDescription: ''
    };
  }

  const amountMatch =
    combined.match(/(?:₹|rs\.?|inr)\s*([\d,]{2,12})/i) ||
    combined.match(/([\d,]{3,12})\s*(?:rupees|rs|inr)\b/i);
  const amountLost = amountMatch ? amountMatch[1].replace(/,/g, '') : '';

  const utrMatch =
    combined.match(/(?:utr|txn|ref(?:erence)?|transaction\s*(?:id|no|number)?)[\s:#-]*([a-zA-Z0-9]{6,30})/i) ||
    combined.match(/\b(\d{12})\b/);
  const transactionId = utrMatch ? utrMatch[1] : '';

  const upiOrEmailMatch = combined.match(/([a-zA-Z0-9.\-_]{2,64}@[a-zA-Z0-9.\-]{2,64})/);
  const phoneMatch = combined.match(/((?:\+91[\s-]?)?[6-9]\d{9})\b/);
  const scammerParts = [];
  if (upiOrEmailMatch) scammerParts.push(upiOrEmailMatch[1]);
  if (phoneMatch) scammerParts.push(phoneMatch[1]);
  const scammerIdentifier = scammerParts.join(' / ');

  const detectedCategory = detectCategoryFromText(combined);
  const scamCategory = VALID_SCAM_CATEGORIES.includes(detectedCategory) ? detectedCategory : 'Other';

  const incidentDescription =
    userTexts.join(' ').slice(0, 1200) ||
    'Cyber fraud incident reported via ScamShield AI Recovery Expert.';

  return {
    scamCategory,
    incidentDate: today,
    amountLost,
    transactionId,
    scammerIdentifier,
    incidentDescription
  };
}
