/**
 * reportParser.js
 *
 * Multi-format parser (.pdf, .json, .txt, .md) for ScamShield Threat Reports
 * and external incident reports. Extracts structured threat context,
 * suspect identifiers, and compromise vectors for the Recovery Co-Pilot.
 */

import path from 'node:path';
import { PDFParse } from 'pdf-parse';

export const ALLOWED_REPORT_EXTENSIONS = new Set(['.pdf', '.json', '.txt', '.md']);

export function isSupportedReportFile(filename = '') {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return ALLOWED_REPORT_EXTENSIONS.has(ext);
}

function inferThreatCategory(text = '', jsonObj = null) {
  const explicit =
    jsonObj?.threat_category ||
    jsonObj?.category ||
    jsonObj?.vector_type ||
    jsonObj?.scam_type;
  if (explicit && typeof explicit === 'string') return explicit.trim();

  const lower = String(text || '').toLowerCase();
  if (/\.apk\b|apk\s*file|rto\s*e-?challan/i.test(lower)) return 'Malicious APK';
  if (/anydesk|teamviewer|quicksupport|rustdesk|remote\s*access/i.test(lower)) return 'Remote Access Fraud';
  if (/digital\s*arrest|cbi|enforcement\s*directorate|customs/i.test(lower)) return 'Digital Arrest';
  if (/trai|telecom|disconnected\s*in\s*2\s*hours/i.test(lower)) return 'TRAI / Telecom Scam';
  if (/kyc|hdfc|sbi|icici|axis|bank/i.test(lower) && /upi|qr|phish|link/i.test(lower)) return 'UPI / Bank KYC Phishing';
  if (/upi|qr\s*code|collect\s*request|@ok|@ybl|@ibl/i.test(lower)) return 'UPI Phishing';
  if (/job|task|telegram|hotel\s*rating/i.test(lower)) return 'Job/Task Scam';
  if (/sextort|morphed|blackmail/i.test(lower)) return 'Sextortion';
  if (/phish|http:\/\/|https:\/\//i.test(lower)) return 'Phishing Link';
  return 'Suspicious Cyber Threat';
}

function extractRiskAndVerdict(text = '', jsonObj = null) {
  let scoreNum = null;
  let scoreLabel = null;

  if (jsonObj && (jsonObj.risk_score !== undefined || jsonObj.score !== undefined)) {
    const raw = jsonObj.risk_score ?? jsonObj.score;
    scoreLabel = String(raw);
    const m = String(raw).match(/(\d{1,3})/);
    if (m) scoreNum = Number(m[1]);
  }

  if (!scoreLabel) {
    const scoreMatch =
      String(text).match(/Risk\s*Score\s*:\s*(\d{1,3}\s*(?:\/\s*100|%))/i) ||
      String(text).match(/(\d{1,3}\s*\/\s*100)/i);
    if (scoreMatch) {
      scoreLabel = scoreMatch[1].replace(/\s+/g, '');
      const m = scoreLabel.match(/(\d{1,3})/);
      if (m) scoreNum = Number(m[1]);
    }
  }

  let verdict = String(jsonObj?.verdict || jsonObj?.incident_status || jsonObj?.level || '').toUpperCase();
  if (!verdict) {
    if (/\bCRITICAL\b/i.test(text) || (scoreNum !== null && scoreNum >= 85)) verdict = 'CRITICAL';
    else if (/\bHIGH\s*RISK\b|\bHIGH\b/i.test(text) || (scoreNum !== null && scoreNum >= 65)) verdict = 'HIGH';
    else if (/\bMEDIUM\b/i.test(text) || (scoreNum !== null && scoreNum >= 35)) verdict = 'MEDIUM';
    else verdict = 'HIGH';
  }

  return {
    risk_score: scoreLabel || (scoreNum !== null ? `${scoreNum}/100` : verdict),
    verdict
  };
}

function extractSuspectIdentifiers(text = '', jsonObj = null) {
  const ids = new Set();
  const combined = [
    String(text || ''),
    jsonObj ? JSON.stringify(jsonObj) : ''
  ].join('\n');

  // UPI handles (user@bank)
  const upiMatches = combined.match(/\b[a-z0-9._-]{2,}@[a-z0-9._-]{2,}\b/gi) || [];
  upiMatches.forEach((u) => {
    if (!/\.(com|org|in|net)$/i.test(u)) ids.add(u);
  });

  // Telegram / social handles (@username)
  const handleMatches = combined.match(/(?:^|[\s(])(@[a-z0-9_]{3,32})\b/gi) || [];
  handleMatches.forEach((h) => {
    const clean = h.replace(/^[\s(]+/, '').trim();
    if (clean.length >= 4) ids.add(clean);
  });

  // Phone numbers (+91-9876543210, +91 9876543210, 9876543210)
  const isPromptInjection = /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+(?:system\s+)?instructions/i.test(combined);
  const phoneMatches = combined.match(/(?:\+\d{1,3}[\s-]?)?\b[6-9]\d{9}\b/g) || [];
  phoneMatches.forEach((p) => {
    const clean = p.trim();
    if (clean === '9999999999' && isPromptInjection) return;
    ids.add(clean);
  });

  // URLs (exclude official portals)
  const urlMatches = combined.match(/https?:\/\/[^\s"'`,)]+/gi) || [];
  urlMatches.forEach((u) => {
    if (!/(cybercrime\.gov\.in|sancharsaathi\.gov\.in|uidai\.gov\.in|stopncii\.org|rbi\.org\.in)/i.test(u)) {
      ids.add(u.trim());
    }
  });

  // APK package names (e.g., com.rto.echallan.apk)
  const apkMatches = combined.match(/\b[a-z0-9._-]+\.apk\b/gi) || [];
  apkMatches.forEach((a) => ids.add(a.trim()));

  // SMS Sender IDs (e.g., VM-TRAIKY, AD-HDFCBK)
  const senderMatches = combined.match(/\b[A-Z]{2}-[A-Z0-9]{4,10}\b/g) || [];
  senderMatches.forEach((s) => ids.add(s.trim()));

  return Array.from(ids);
}

function extractCompromiseVectors(text = '', jsonObj = null) {
  const combined = [
    String(text || ''),
    jsonObj ? JSON.stringify(jsonObj) : ''
  ]
    .join(' ')
    .toLowerCase();

  const vectors = new Set();
  if (/\b(anydesk|teamviewer|quicksupport|rustdesk|remote\s*access)\b/i.test(combined)) {
    vectors.add('REMOTE_ACCESS');
  }
  if (/\.apk\b|\bapk\b|\bsideload/i.test(combined)) {
    vectors.add('MALICIOUS_APK');
  }
  if (/\b(upi|qr\s*code|gpay|phonepe|paytm|bhim|@ok|@ybl|@ibl)\b/i.test(combined)) {
    vectors.add('UPI_SCAM');
  }
  if (/\b(credit\s*card|debit\s*card|cvv)\b/i.test(combined)) {
    vectors.add('CARD_FRAUD');
  }
  if (/\b(sim\s*swap|duplicate\s*sim)\b/i.test(combined)) {
    vectors.add('SIM_SWAP');
  }
  if (/(?:\*401\*|\*401#|call\s*forwarding)/i.test(combined)) {
    vectors.add('CALL_FORWARDING');
  }
  if (/\b(digital\s*arrest|cbi|enforcement\s*directorate)\b/i.test(combined)) {
    vectors.add('DIGITAL_ARREST');
  }
  if (/\b(sextort|morphed|blackmail)\b/i.test(combined)) {
    vectors.add('SEXTORTION');
  }
  if (/\b(phish|http:\/\/|https:\/\/|link|url)\b/i.test(combined)) {
    vectors.add('PHISHING_LINK');
  }

  return Array.from(vectors);
}

function extractAnalyzedContent(text = '', jsonObj = null) {
  if (jsonObj) {
    const direct =
      jsonObj.analyzed_content ||
      jsonObj.analyzedInput ||
      jsonObj.inspected_target ||
      jsonObj.target ||
      jsonObj.message ||
      jsonObj.sms_text;
    if (direct) {
      return typeof direct === 'string' ? direct.trim() : JSON.stringify(direct);
    }
  }

  const targetSection = String(text).match(
    /1\.\s*Inspected\s*Target[^:]*:\s*([\s\S]*?)(?=2\.\s*Threat\s*Diagnostics|$)/i
  );
  if (targetSection && targetSection[1]?.trim()) {
    return targetSection[1].trim().slice(0, 800);
  }

  return String(text || '').trim().slice(0, 800);
}

export async function extractTextFromUploadedFile(file) {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new Error('Uploaded report file is empty (0 bytes).');
  }
  const ext = path.extname(String(file.originalname || '')).toLowerCase();
  if (!ALLOWED_REPORT_EXTENSIONS.has(ext)) {
    throw new Error('Unsupported file type. Only .pdf, .json, .txt, and .md reports are supported.');
  }

  if (ext === '.json') {
    const raw = file.buffer.toString('utf8');
    let parsed = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('Uploaded .json report is not valid JSON.');
    }
    return { text: raw, jsonObj: parsed };
  }

  if (ext === '.txt' || ext === '.md') {
    return { text: file.buffer.toString('utf8'), jsonObj: null };
  }

  // .pdf
  try {
    const parser = new PDFParse({ data: file.buffer });
    const result = await parser.getText();
    await parser.destroy();
    const extracted = String(result?.text || '').trim();
    if (extracted) {
      return { text: extracted, jsonObj: null };
    }
  } catch (err) {
    console.warn('⚠️ PDFParse fallback triggered:', err.message);
  }

  // Fallback only if valid PDF header exists with minimal uncompressed text
  const latinRaw = file.buffer.toString('latin1');
  if (!latinRaw.startsWith('%PDF')) {
    throw new Error('Uploaded .pdf file is invalid or corrupted.');
  }
  const latinText = latinRaw.replace(/[^\x20-\x7E\r\n]/g, ' ');
  return { text: latinText, jsonObj: null };
}

export async function parseUploadedReport(file) {
  const { text, jsonObj } = await extractTextFromUploadedFile(file);
  const report_source =
    jsonObj?.report_source ||
    (/scamshield/i.test(text) ? 'ScamShield Threat Report' : 'Uploaded Incident Report');
  const threat_category = inferThreatCategory(text, jsonObj);
  const { risk_score, verdict } = extractRiskAndVerdict(text, jsonObj);
  const analyzed_content = extractAnalyzedContent(text, jsonObj);
  const suspect_identifiers = extractSuspectIdentifiers(text, jsonObj);
  const compromise_vectors = extractCompromiseVectors(text, jsonObj);

  return {
    filename: file.originalname || 'uploaded-report',
    report_source,
    threat_category,
    risk_score,
    verdict,
    analyzed_content,
    suspect_identifiers,
    compromise_vectors,
    raw_text: String(text || '').slice(0, 3000)
  };
}
