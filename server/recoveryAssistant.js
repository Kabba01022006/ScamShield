/**
 * recoveryAssistant.js
 *
 * Post-Scam AI Cybersecurity Recovery Expert using a Hybrid Response Architecture:
 * 1. Strict 6-level severity router + secondary compound-threat detection.
 * 2. Dynamic 2-3 sentence LLM opening (local Ollama -> Gemini cloud fallback -> deterministic)
 *    that directly answers explicit user questions & debunks the exact scam tactic.
 * 3. Verified static recovery playbooks for `immediate_steps` (never hallucinated).
 */

import { generateGeminiJson } from './geminiFallback.js';

const DEFAULT_FOLLOWUPS = [
  'I lost money via UPI — what do I do first?',
  'I installed AnyDesk/TeamViewer for them',
  'How do I file a complaint on 1930 & cybercrime.gov.in?'
];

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
  /\b(panic|panicking|scared|afraid|anxious|anxiety|stress|stressed|overwhelmed|cry|crying|shame|ashamed|stupid|fool|embarrassed|depressed|calm|breathe|worried|helpless|nervous|lost money|money gone|sent money|transferred)\b/i,
  /^(hi|hello|hey|help|start|please help|what can you do|who are you)[\s!?.]*$/i
];

const OFF_TOPIC_PATTERNS = [
  /\b(recipe|cook|biryani|pizza|pasta|movie|song|lyrics|cricket|football|ipl|score|weather|forecast|horoscope|astrology|poem|story|joke|riddle|homework|essay|leetcode|python code|javascript code|react code|math problem|solve equation|capital of|president of|stock pick|betting)\b/i
];

const UNSAFE_OUTPUT_PATTERNS = [
  /\b(hack back|ddos|doxx|hire a hacker|recovery hacker|install spyware|brute force|fake fir|forge)\b/i
];

/**
 * Strips any accidental leading list numbering ("1. ", "2) ", "Step 1: ")
 * so frontend <ol> rendering never produces double-numbered items.
 */
export function stripLeadingStepNumber(text) {
  return String(text || '')
    .trim()
    .replace(/^(?:step\s*)?\d+[\.\)\-:]\s*/i, '')
    .trim();
}

function sanitizeStringArray(arr, maxItems, fallback, stripNumbers = false) {
  if (!Array.isArray(arr)) return fallback;
  const cleaned = arr
    .map((item) => {
      if (typeof item !== 'string') return '';
      return stripNumbers ? stripLeadingStepNumber(item) : item.trim();
    })
    .filter((item) => item.length > 0 && item.length <= 260)
    .slice(0, maxItems);
  return cleaned.length > 0 ? cleaned : fallback;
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
  const hasAlreadyDebited =
    /\b(debited|deducted|withdrawn|unauthorized\s*(?:debit|transaction|transfer)|money\s*(?:is|was|got|has been)?\s*(?:gone|lost|stolen|debited|deducted|taken)|lost\s*(?:₹|rs\.?|inr|\$|\d)|(?:₹|rs\.?|inr)\s*[\d,]+\s*(?:was|got|has been)?\s*(?:debited|deducted|lost|gone|stolen|withdrawn|transferred)|already\s*(?:sent|transferred|paid)|i\s*(?:have\s*)?(?:sent|transferred|paid)\s*(?:₹|rs\.?|inr|\d)|(?:sent|transferred|paid)\s*(?:₹|rs\.?|inr)\s*[\d,]+)\b/i.test(
      lower
    );

  const hasDigitalArrestOrCoercion =
    /\b(digital\s*arrest|cyber\s*arrest|fake\s*police|mumbai\s*police|delhi\s*police|police\s*(?:call|video|whatsapp)|cbi|enforcement\s*directorate|ed\s*summons|narcotics|customs|fedex|rbi\s*verification|verification\s*account|supreme\s*court|arrest\s*warrant|non[- ]?bailable|skype\s*(?:call|video)|video\s*call)\b/i.test(
      lower
    );

  const hasRemoteAccess =
    /\b(anydesk|teamviewer|quicksupport|rustdesk|screen\s*shar(?:e|ing)|remote\s*access|remote\s*control)\b/i.test(
      lower
    );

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

  if (hasAlreadyDebited) {
    tier = 'ACTIVE_FINANCIAL_LOSS';
    urgency_level = 'CRITICAL_GOLDEN_HOUR';
    detected_scenario = 'Active Financial Loss (Golden Hour)';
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
    urgency_level = 'MODERATE';
    detected_scenario = 'Phishing Link Clicked';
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
      hasDigitalArrestOrCoercion,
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
    const steps = [
      'Call 1930 (National Cyber Crime Helpline) immediately, report on https://cybercrime.gov.in, and call your bank’s 24x7 fraud helpline right away with your 12-digit UTR / Transaction ID to place an emergency lien/hold on the recipient account.',
      'Temporarily block your compromised debit/credit cards, freeze UPI/netbanking channels if needed, and reset your UPI PIN and banking passwords from a safe device.'
    ];
    if (flags.hasRemoteAccess) {
      steps.push(
        'Turn ON Airplane Mode (or switch OFF Wi-Fi & mobile data) immediately to sever any remote-access session, then uninstall AnyDesk / TeamViewer / QuickSupport.'
      );
    }
    if (flags.hasApkInstalled) {
      steps.push(
        'Disconnect from Wi-Fi/mobile data, uninstall the unknown/malicious app or .apk file, and revoke SMS/Notification permissions in Settings.'
      );
    }
    steps.push(
      'Preserve screenshots of the payment receipt (showing the UTR), caller phone numbers, SMS/WhatsApp chats, and phishing URLs as evidence — do NOT reply to or call the scammer back.'
    );

    return {
      immediate_steps: steps,
      recommended_checklist_ids: flags.hasRemoteAccess ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5],
      suggested_followups: [
        'How do I find my 12-digit UTR number in GPay/PhonePe/Paytm?',
        'What exact details should I give when calling 1930?',
        'How do I secure my bank account and UPI right now?'
      ]
    };
  }

  if (tier === 'ACTIVE_COERCION_DIGITAL_ARREST') {
    const steps = [
      'Hang up / disconnect the WhatsApp or Skype call immediately and block all caller numbers — do NOT transfer any money to an "RBI verification account" or for "bail/clearance".'
    ];
    if (flags.hasRemoteAccess) {
      steps.push(
        'Turn ON Airplane Mode (or switch OFF Wi-Fi & mobile data) on your phone right now to sever the live remote-access session, then uninstall AnyDesk / TeamViewer / QuickSupport and revoke Device Admin permissions.'
      );
      steps.push(
        'Using a SEPARATE clean phone or computer, change your banking, UPI, and email passwords/PINs and verify no unauthorized transaction was triggered.'
      );
    }
    steps.push(
      'Save screenshots of the caller IDs, fake arrest warrants/IDs, and chat logs, then report the extortion attempt at https://cybercrime.gov.in or by calling 1930.'
    );

    return {
      immediate_steps: steps,
      recommended_checklist_ids: flags.hasRemoteAccess ? [1, 3, 4, 5, 6] : [1, 4, 5],
      suggested_followups: flags.hasRemoteAccess
        ? [
            'Should I factory reset my phone after removing AnyDesk?',
            'How do I check if any unauthorized bank transfer happened?',
            'How do I report this fake police call on cybercrime.gov.in?'
          ]
        : [
            'They have my Aadhaar/PAN photo — can they misuse it?',
            'What if they threaten to send police to my home?',
            'How do I file a complaint on cybercrime.gov.in?'
          ]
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
      recommended_checklist_ids: [1, 2, 3, 6],
      suggested_followups: [
        'Should I factory reset my phone after AnyDesk?',
        'How do I check if they installed another hidden app?',
        'How do I temporarily freeze my bank account or UPI?'
      ]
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
      recommended_checklist_ids: [2, 3, 6],
      suggested_followups: [
        'How do I check for unknown linked devices on WhatsApp/Gmail?',
        'Can a scammer still debit money after I change my password?',
        'What should I tell my bank on the fraud helpline?'
      ]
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
      recommended_checklist_ids: [2, 3, 4, 6],
      suggested_followups: [
        'I installed the APK — should I factory reset my phone?',
        'How do I stop SMS forwarding if the app read my OTPs?',
        'How do I check if any money was debited?'
      ]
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
      recommended_checklist_ids: [4, 5, 6],
      suggested_followups: [
        'I only clicked the link and closed it — am I safe?',
        'How do I check if anything was downloaded in the background?',
        'How do I report a phishing SMS or URL?'
      ]
    };
  }

  if (tier === 'STRESS_GROUNDING') {
    return {
      immediate_steps: [
        'Silence or block the scammer so they cannot add more pressure or panic.',
        'If money was transferred, dial 1930 or ask a trusted family member to sit with you while you call.',
        'Tell me briefly what happened (money debited, remote app installed, OTP shared, or threat call) so I can give you your exact next steps.'
      ],
      recommended_checklist_ids: [1, 4],
      suggested_followups: [
        'I sent money via UPI — what do I do now?',
        'How do I tell my family without feeling ashamed?',
        'I shared an OTP or bank detail — am I still safe?'
      ]
    };
  }

  return {
    immediate_steps: [
      'Stop all communication with the suspected scammer and do not pay any further amount.',
      'If money was debited, call 1930 immediately with your 12-digit UTR / Transaction ID and report on https://cybercrime.gov.in.',
      'Secure compromised banking/email accounts from a clean device and preserve screenshots of chats, phone numbers, and receipts.'
    ],
    recommended_checklist_ids: [1, 4, 5],
    suggested_followups: DEFAULT_FOLLOWUPS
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
    directAnswer = 'NO — hang up immediately and do NOT transfer a single rupee to stay safe.';
  } else if (asksTransfer) {
    directAnswer = 'NO — stop immediately and do NOT transfer any money to them.';
  } else if (asksCallBack && asksWait) {
    directAnswer =
      'NO — do NOT call that number back and do NOT wait until tomorrow morning; every minute during the Golden Hour matters for freezing stolen funds.';
  } else if (asksCallBack) {
    directAnswer = 'NO — do NOT call that number back, as scammers will try to pressure or trick you into further losses.';
  } else if (asksWait) {
    directAnswer =
      'NO — do NOT wait until tomorrow; reporting immediately during the 2-hour Golden Hour gives banks the best chance to freeze the recipient account.';
  }

  // 2. Call out and debunk the exact scam tactic described
  let debunk = '';
  if (flags.hasDigitalArrestOrCoercion) {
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
export function evaluateRecoveryGuardrails(message, history = []) {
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
        suggested_followups: DEFAULT_FOLLOWUPS,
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
        suggested_followups: [
          'How do I report this officially on 1930?',
          'What evidence should I collect for police?',
          'How do I secure my accounts safely now?'
        ],
        urgency_level: 'HIGH',
        detected_scenario: 'Lawful Reporting Guidance',
        recommended_checklist_ids: [1, 2, 5],
        is_off_topic: false,
        source: 'SAFETY_GUARDRAIL'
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
        suggested_followups: DEFAULT_FOLLOWUPS,
        urgency_level: 'CALM_SUPPORT',
        detected_scenario: 'Post-Scam Onboarding',
        recommended_checklist_ids: [1, 4],
        is_off_topic: false,
        source: 'EXPERT_ONBOARDING'
      }
    };
  }

  // 3. Out-of-context / off-topic guardrail
  const isClearlyInScope = IN_SCOPE_PATTERNS.some((re) => re.test(trimmed));
  const isExplicitOffTopic = OFF_TOPIC_PATTERNS.some((re) => re.test(trimmed));
  const hasContext = hasRecentRecoveryContext(history);

  if (!isClearlyInScope && (isExplicitOffTopic || (!hasContext && trimmed.split(/\s+/).length >= 3))) {
    return {
      blocked: true,
      response: {
        reply:
          'I am dedicated strictly to post-scam cybersecurity recovery, legal reporting guidance, digital safety, and helping you stay calm after a fraud incident. I cannot answer unrelated general, coding, entertainment, or off-topic questions.\n\nIf you or someone you know has encountered a scam or suspicious contact, tell me what happened and I will guide you through safe next steps.',
        immediate_steps: [],
        suggested_followups: DEFAULT_FOLLOWUPS,
        urgency_level: 'CALM_SUPPORT',
        detected_scenario: 'Scope Boundary',
        recommended_checklist_ids: [],
        is_off_topic: true,
        source: 'SCOPE_GUARDRAIL'
      }
    };
  }

  return { blocked: false };
}

function buildDynamicOpeningPrompt(message, history, route, completedSteps) {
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
    content: `You are ScamShield Recovery Expert, a calm, authoritative, strictly lawful cybersecurity incident-response specialist.
A verified static playbook of immediate recovery steps will be attached automatically BELOW your opening.
Your job is ONLY to write a 2-3 sentence dynamic "opening" header (plus 3 contextual first-person follow-up prompts) for this classified incident:
- Primary Severity Tier: ${route.tier}
- Detected Scenario: ${route.detected_scenario}
- ${completedText}

STRICT RULES FOR "opening" (2-3 sentences ONLY):
1. FIRST SENTENCE: If the user asked ANY explicit "Should I..." or yes/no question (e.g. "Should I transfer the money?", "Should I call them back?", "Should I wait until tomorrow?"), answer it DIRECTLY with "NO — ..." in the very first sentence.
2. Call out and debunk the SPECIFIC scam tactic described (e.g., explicitly state that Indian Police, CBI, and the RBI never conduct video-call "Digital Arrests" or request transfers to an "RBI verification account"; legitimate banks never ask for KYC/OTP via SMS links; remote-access apps are used by fraudsters to steal funds).
3. Keep a calm, reassuring tone without blame. Do NOT list numbered steps (the static playbook handles all action steps).
4. NEVER advise illegal acts, retaliation, or recovery hackers. Do NOT mention APKs unless the user installed an app/file.

Return ONLY valid JSON:
{
  "opening": "<2-3 concise sentences>",
  "suggested_followups": ["<first-person user prompt 1>", "<first-person user prompt 2>", "<first-person user prompt 3>"]
}`
  };

  return [
    systemMessage,
    ...safeHistory,
    { role: 'user', content: String(message).slice(0, 2000) }
  ];
}

async function queryOllamaChat(modelName, messages) {
  const ollamaHost = process.env.OLLAMA_HOST || 'http://localhost:11434';
  const res = await fetch(`${ollamaHost}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(15000),
    body: JSON.stringify({
      model: modelName,
      messages,
      stream: false,
      format: 'json',
      options: {
        temperature: 0.25,
        top_p: 0.9
      }
    })
  });

  if (!res.ok) {
    throw new Error(`Ollama (${modelName}) responded with status ${res.status}`);
  }

  const data = await res.json();
  const rawContent = data?.message?.content || '';
  const cleaned = rawContent.replace(/```json/gi, '').replace(/```/g, '').trim();
  return JSON.parse(cleaned);
}

/**
 * Ensures explicit yes/no questions in the user prompt are answered directly in Sentence 1
 * even if an LLM opening starts too softly.
 */
function ensureDirectQuestionAnswer(openingText, message, route) {
  const lowerMsg = String(message || '').toLowerCase();
  const hasExplicitQuestion =
    /\b(should i|can i|do i|have to|must i|wait\s*(?:until|till)|call\s*(?:them|the\s*number|it)?\s*back)\b/i.test(
      lowerMsg
    );

  if (!hasExplicitQuestion) return openingText;

  const startsDirectly = /^(no\b|do not\b|don't\b|yes\b|hang up\b|never\b)/i.test(
    openingText.trim()
  );
  if (startsDirectly) return openingText;

  const fallbackOpening = buildDynamicOpeningFallback(message, route);
  const firstSentence = fallbackOpening.split(/(?<=[.!?])\s+/)[0] || 'NO — do NOT do that.';
  return `${firstSentence} ${openingText}`.trim();
}

/**
 * Deterministic fallback builder exporting the exact Hybrid Response Architecture.
 */
export function buildFallbackRecoveryResponse(message) {
  const route = routeRecoveryIncident(message);
  const playbook = getStaticPlaybook(route);
  const opening = buildDynamicOpeningFallback(message, route);

  return {
    reply: opening,
    immediate_steps: playbook.immediate_steps,
    suggested_followups: playbook.suggested_followups,
    severity_tier: route.tier,
    urgency_level: route.urgency_level,
    detected_scenario: route.detected_scenario,
    recommended_checklist_ids: playbook.recommended_checklist_ids,
    is_off_topic: false,
    source: 'HYBRID_EXPERT_FALLBACK'
  };
}

function finalizeHybridResponse(parsed, message, route, playbook, source) {
  const rawOpening = (parsed?.opening || parsed?.reply || '').trim();
  if (!rawOpening || UNSAFE_OUTPUT_PATTERNS.some((re) => re.test(rawOpening))) {
    return null;
  }

  return {
    reply: ensureDirectQuestionAnswer(rawOpening, message, route),
    immediate_steps: playbook.immediate_steps,
    suggested_followups: sanitizeStringArray(
      parsed.suggested_followups,
      3,
      playbook.suggested_followups,
      true
    ),
    severity_tier: route.tier,
    urgency_level: route.urgency_level,
    detected_scenario: route.detected_scenario,
    recommended_checklist_ids: playbook.recommended_checklist_ids,
    is_off_topic: false,
    source
  };
}

/**
 * Generates a Hybrid Recovery Response:
 * - Strict 6-level severity routing + verified static playbook (`immediate_steps`)
 * - Dynamic 2-3 sentence opening: Local Ollama -> Gemini Cloud Fallback -> Deterministic Fallback
 */
export async function generateRecoveryChatReply({ message, history = [], completedSteps = [] }) {
  const guardrail = evaluateRecoveryGuardrails(message, history);
  if (guardrail.blocked) {
    return guardrail.response;
  }

  const route = routeRecoveryIncident(message);
  const playbook = getStaticPlaybook(route);
  const messages = buildDynamicOpeningPrompt(message, history, route, completedSteps);
  const modelsToTry = ['scamshield-recovery-agent', 'llama3.2'];

  for (const modelName of modelsToTry) {
    try {
      const parsed = await queryOllamaChat(modelName, messages);
      const result = finalizeHybridResponse(
        parsed,
        message,
        route,
        playbook,
        `HYBRID_OLLAMA_${modelName.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`
      );
      if (result) return result;
    } catch (err) {
      console.warn(`⚠️ Recovery AI (${modelName}) unavailable:`, err.message);
    }
  }

  // Gemini cloud fallback when local Ollama is offline
  if (process.env.GEMINI_API_KEY) {
    try {
      const systemMsg = messages[0]?.content || '';
      const geminiParsed = await generateGeminiJson({
        systemPrompt: systemMsg,
        userPrompt: String(message).slice(0, 2000),
        history,
        temperature: 0.25
      });
      const result = finalizeHybridResponse(
        geminiParsed,
        message,
        route,
        playbook,
        'HYBRID_GEMINI_FALLBACK'
      );
      if (result) return result;
    } catch (geminiErr) {
      console.warn('⚠️ Gemini cloud fallback unavailable for recovery chat:', geminiErr.message);
    }
  }

  return buildFallbackRecoveryResponse(message);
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
