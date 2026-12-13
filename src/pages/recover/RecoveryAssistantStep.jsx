import React, { useState, useRef, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bot,
  Send,
  Sparkles,
  ShieldCheck,
  HeartHandshake,
  PhoneCall,
  CheckSquare,
  FileText,
  RotateCcw,
  AlertTriangle,
  Loader2,
  Lock,
  ArrowRight,
  Wind,
  Copy,
  Check,
  Download,
  Mic,
  MicOff,
  Volume2,
  Square,
  Building2,
  Wand2,
  X
} from 'lucide-react';
import { API_BASE_URL } from '../../config';
import { useRecoveryStore } from '../../store/useRecoveryStore';

const STARTER_PROMPTS = [
  'I just lost money via UPI / Bank transfer',
  'I installed AnyDesk or TeamViewer for a caller',
  "Someone is threatening me with 'Digital Arrest'",
  'I shared my OTP or clicked a suspicious link',
  "I'm panicking and feel overwhelmed right now"
];

const CHECKLIST_LABELS = {
  1: 'Call 1930 Helpline',
  2: 'Notify Bank with UTR',
  3: 'Lock Cards & UPI',
  4: 'Save Screenshots & UTR',
  5: 'Report on cybercrime.gov.in',
  6: 'Change Passwords & 2FA'
};

function stripLeadingStepNumber(text) {
  return String(text || '')
    .trim()
    .replace(/^(?:step\s*)?\d+[\.\)\-:]\s*/i, '')
    .trim();
}

const BANK_HELPLINES = [
  { name: 'National Cyber Crime', number: '1930', note: '24x7 Golden Hour Lien' },
  { name: 'SBI Fraud / Card Block', number: '1800 11 2211', note: 'Official Toll-Free' },
  { name: 'HDFC Fraud Desk', number: '1800 1600', note: 'Official Toll-Free' },
  { name: 'ICICI Bank Care', number: '1800 1080', note: 'Official Toll-Free' },
  { name: 'Axis Bank Fraud', number: '1800 419 5959', note: 'Official Toll-Free' }
];

const INITIAL_ASSISTANT_MESSAGE = {
  id: 'welcome-msg',
  role: 'assistant',
  content:
    'Take a slow, steady breath — you are safe right here, and you do not have to handle this alone. Scammers rely on fear, urgency, and confusion that can catch anyone off guard.\n\nTell me briefly what happened (or pick a quick option below), and I will guide you step by step with strictly legal, safe cybersecurity actions.',
  immediate_steps: [
    'Stop replying to, calling, or paying the suspected scammer immediately.',
    'If money left your account recently, call 1930 right away while we secure your accounts.'
  ],
  suggested_followups: STARTER_PROMPTS.slice(0, 3),
  urgency_level: 'CALM_SUPPORT',
  detected_scenario: 'Post-Scam Onboarding',
  recommended_checklist_ids: [1, 4],
  is_off_topic: false,
  source: 'EXPERT_ONBOARDING'
};

function getSourceLabel(source = '') {
  if (source.includes('OLLAMA_')) return 'Local AI Recovery Expert';
  if (source.includes('GEMINI_')) return 'Gemini Cloud Recovery Expert';
  if (source.includes('GUARDRAIL')) return 'Safety & Scope Guardrail';
  return 'Cybersecurity Recovery Expert';
}

function getUrgencyBadge(level) {
  if (level === 'CRITICAL_GOLDEN_HOUR') {
    return {
      label: 'Golden Hour Priority',
      cls: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
    };
  }
  if (level === 'HIGH') {
    return {
      label: 'High Urgency',
      cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30'
    };
  }
  return null;
}

const BREATH_PHASES = [
  { label: 'Breathe In Slowly', seconds: 4, ring: 'scale-110 border-[#00e5ff] bg-[#00e5ff]/15' },
  { label: 'Hold Gently', seconds: 4, ring: 'scale-105 border-indigo-400 bg-indigo-500/15' },
  { label: 'Breathe Out Slowly', seconds: 4, ring: 'scale-95 border-emerald-400 bg-emerald-500/15' }
];

export const RecoveryAssistantStep = () => {
  const navigate = useNavigate();
  const completedSteps = useRecoveryStore((s) => s.completedSteps);
  const toggleStep = useRecoveryStore((s) => s.toggleStep);
  const draft = useRecoveryStore((s) => s.draft);
  const saveDraft = useRecoveryStore((s) => s.saveDraft);
  const chatMessages = useRecoveryStore((s) => s.chatMessages);
  const setChatMessages = useRecoveryStore((s) => s.setChatMessages);
  const clearChatMessages = useRecoveryStore((s) => s.clearChatMessages);

  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isExtractingDraft, setIsExtractingDraft] = useState(false);
  const [error, setError] = useState(null);
  const [copiedId, setCopiedId] = useState(null);

  // Calming breathing widget state
  const [showBreathing, setShowBreathing] = useState(false);
  const [breathActive, setBreathActive] = useState(true);
  const [breathPhaseIdx, setBreathPhaseIdx] = useState(0);
  const [breathTick, setBreathTick] = useState(4);

  // Verified helplines & UTR quick guide drawer
  const [showToolkit, setShowToolkit] = useState(false);

  // Voice input & TTS readout
  const [isListening, setIsListening] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState(null);

  const endOfChatRef = useRef(null);
  const inputRef = useRef(null);
  const recognitionRef = useRef(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);
  const ttsSupported =
    typeof window !== 'undefined' && 'speechSynthesis' in window;

  const displayMessages =
    chatMessages && chatMessages.length > 0
      ? chatMessages
      : [INITIAL_ASSISTANT_MESSAGE];

  useEffect(() => {
    endOfChatRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [displayMessages.length, isSending]);

  // Guided 4-4-4 breathing timer
  useEffect(() => {
    if (!showBreathing || !breathActive) return;
    const timer = setInterval(() => {
      setBreathTick((prev) => {
        if (prev > 1) return prev - 1;
        setBreathPhaseIdx((idx) => (idx + 1) % BREATH_PHASES.length);
        return 4;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [showBreathing, breathActive]);

  // Cleanup speech synthesis & voice recognition on unmount
  useEffect(() => {
    return () => {
      if (ttsSupported) window.speechSynthesis.cancel();
      if (recognitionRef.current) recognitionRef.current.stop();
    };
  }, [ttsSupported]);

  const sendMessage = async (rawText) => {
    const text = (rawText !== undefined ? rawText : input).trim();
    if (!text || isSending) return;

    setError(null);
    if (rawText === undefined) {
      setInput('');
    }

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      content: text
    };

    const baseMessages =
      chatMessages && chatMessages.length > 0 ? chatMessages : [];
    const nextMessages = [...baseMessages, userMsg];
    setChatMessages(nextMessages);
    setIsSending(true);

    try {
      const historyPayload = nextMessages.slice(-6).map((m) => ({
        role: m.role,
        content: m.content
      }));

      const res = await fetch(`${API_BASE_URL}/api/recovery-chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: historyPayload.slice(0, -1),
          completedSteps
        })
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || `Server returned ${res.status}`);
      }

      const data = await res.json();
      const assistantMsg = {
        id: `assistant-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        immediate_steps: Array.isArray(data.immediate_steps) ? data.immediate_steps : [],
        suggested_followups: Array.isArray(data.suggested_followups) ? data.suggested_followups : [],
        urgency_level: data.urgency_level || 'MODERATE',
        detected_scenario: data.detected_scenario || '',
        recommended_checklist_ids: Array.isArray(data.recommended_checklist_ids)
          ? data.recommended_checklist_ids
          : [],
        is_off_topic: Boolean(data.is_off_topic),
        source: data.source || 'EXPERT_FALLBACK'
      };

      setChatMessages((prev) => [...prev, assistantMsg]);
    } catch (err) {
      console.error('Recovery assistant error:', err);
      setError(err.message || 'Unable to reach the recovery assistant right now.');
    } finally {
      setIsSending(false);
      inputRef.current?.focus();
    }
  };

  const handleCopyMessage = async (msg) => {
    const stepsText =
      msg.immediate_steps && msg.immediate_steps.length > 0
        ? `\n\nImmediate Safe Next Steps:\n${msg.immediate_steps
            .map((s, i) => `${i + 1}. ${s}`)
            .join('\n')}`
        : '';
    try {
      await navigator.clipboard.writeText(`${msg.content}${stepsText}`);
      setCopiedId(msg.id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // Clipboard blocked
    }
  };

  const handleToggleSpeak = (msg) => {
    if (!ttsSupported) return;
    if (speakingMsgId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingMsgId(null);
      return;
    }

    window.speechSynthesis.cancel();
    const stepsText =
      msg.immediate_steps && msg.immediate_steps.length > 0
        ? ` Immediate safe next steps: ${msg.immediate_steps.join('. ')}`
        : '';
    const utterance = new SpeechSynthesisUtterance(`${msg.content}${stepsText}`);
    utterance.rate = 0.96;
    utterance.onend = () => setSpeakingMsgId(null);
    utterance.onerror = () => setSpeakingMsgId(null);
    setSpeakingMsgId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleToggleVoiceInput = () => {
    if (!speechSupported) return;
    if (isListening && recognitionRef.current) {
      recognitionRef.current.stop();
      setIsListening(false);
      return;
    }

    const SpeechRecognition =
      window.SpeechRecognition || window.webkitSpeechRecognition;
    const recognition = new SpeechRecognition();
    recognition.lang = 'en-IN';
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (event) => {
      const transcript = event.results?.[0]?.[0]?.transcript || '';
      if (transcript) {
        setInput((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    recognition.onerror = () => setIsListening(false);
    recognition.onend = () => setIsListening(false);

    recognitionRef.current = recognition;
    setIsListening(true);
    recognition.start();
  };

  const handleExportSession = () => {
    const lines = [
      'SCAMSHIELD AI — POST-SCAM RECOVERY CONSULTATION SUMMARY',
      `Generated: ${new Date().toLocaleString()}`,
      `Golden Hour Steps Completed: ${completedSteps.length}/6`,
      '------------------------------------------------------------',
      ''
    ];

    displayMessages.forEach((m) => {
      lines.push(m.role === 'user' ? 'YOU:' : 'AI RECOVERY EXPERT:');
      lines.push(m.content);
      if (m.immediate_steps && m.immediate_steps.length > 0) {
        lines.push('Immediate Safe Next Steps:');
        m.immediate_steps.forEach((s, i) => lines.push(`  ${i + 1}. ${s}`));
      }
      lines.push('');
    });

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ScamShield_Recovery_Plan_${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleAutoFillComplaintDraft = async () => {
    if (isExtractingDraft || chatMessages.length === 0) return;
    setIsExtractingDraft(true);
    setError(null);

    try {
      const res = await fetch(`${API_BASE_URL}/api/recovery-chat/extract-draft`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages: chatMessages })
      });
      if (!res.ok) throw new Error('Could not extract details into complaint draft.');
      const data = await res.json();
      if (data?.draft) {
        saveDraft({
          ...(draft || {}),
          ...data.draft,
          scamCategory: data.draft.scamCategory || draft?.scamCategory || 'Other',
          amountLost: data.draft.amountLost || draft?.amountLost || '',
          transactionId: data.draft.transactionId || draft?.transactionId || '',
          scammerIdentifier: data.draft.scammerIdentifier || draft?.scammerIdentifier || '',
          incidentDescription: data.draft.incidentDescription || draft?.incidentDescription || ''
        });
        navigate('/recover/complaint');
      }
    } catch (err) {
      setError(err.message || 'Failed to prepare complaint draft.');
    } finally {
      setIsExtractingDraft(false);
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  };

  const handleResetChat = () => {
    if (ttsSupported) window.speechSynthesis.cancel();
    setSpeakingMsgId(null);
    clearChatMessages();
    setError(null);
    setInput('');
  };

  const currentBreathPhase = BREATH_PHASES[breathPhaseIdx];

  return (
    <div className="space-y-5">
      {/* Main Chat Container */}
      <section
        aria-label="AI Cybersecurity Recovery Assistant"
        className="bg-white dark:bg-[#080d1a]/95 backdrop-blur-xl border border-slate-200/90 dark:border-cyan-500/20 rounded-3xl shadow-xl overflow-hidden flex flex-col"
      >
        {/* Chat Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-[#040711]/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#00e5ff] via-[#818cf8] to-[#a855f7] p-0.5 shadow-md shadow-[#00e5ff]/20 shrink-0">
              <div className="w-full h-full rounded-[14px] bg-white dark:bg-[#080d1a] flex items-center justify-center">
                <Bot className="w-5 h-5 text-cyan-600 dark:text-[#00e5ff]" />
              </div>
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-950 dark:text-white">
                  AI Recovery Expert
                </h2>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black font-mono uppercase bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                  <ShieldCheck className="w-3 h-3" /> Legal & Safe Only
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 font-medium">
                Calm post-scam guidance, Golden Hour triage, and lawful cybersecurity steps
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowToolkit((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                showToolkit
                  ? 'bg-cyan-500/15 text-cyan-800 dark:text-[#00e5ff] border-cyan-500/40'
                  : 'bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" />
              Bank Helplines & UTR
            </button>

            <a
              href="tel:1930"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs font-extrabold transition-colors"
            >
              <PhoneCall className="w-3.5 h-3.5" />
              1930 Helpline
            </a>

            {chatMessages.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleExportSession}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10 text-xs font-bold transition-colors"
                  title="Download recovery plan as .txt"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={handleResetChat}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white dark:bg-white/5 hover:bg-slate-100 dark:hover:bg-white/10 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-white/10 text-xs font-bold transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  New Chat
                </button>
              </>
            )}
          </div>
        </div>

        {/* Calm Reassurance Strip + Guided Breathing Trigger */}
        <div className="px-5 sm:px-6 py-2.5 bg-cyan-500/5 dark:bg-[#00e5ff]/5 border-b border-cyan-500/15 flex flex-wrap items-center justify-between gap-2 text-xs text-cyan-800 dark:text-cyan-200 font-medium">
          <div className="flex items-center gap-2">
            <HeartHandshake className="w-4 h-4 text-cyan-600 dark:text-[#00e5ff] shrink-0" />
            <span>
              Take a breath — focus on one legal step at a time. Never share OTPs, UPI PINs, or passwords in any chat.
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setShowBreathing((v) => !v);
              setBreathActive(true);
              setBreathPhaseIdx(0);
              setBreathTick(4);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/80 dark:bg-[#080d1a] hover:bg-white dark:hover:bg-white/10 border border-cyan-500/30 text-cyan-700 dark:text-[#00e5ff] font-bold text-[11px] transition-colors shrink-0"
          >
            <Wind className="w-3.5 h-3.5" />
            {showBreathing ? 'Hide Breathing Guide' : '60s Calm Breathing'}
          </button>
        </div>

        {/* Guided 4-4-4 Calm Breathing Exercise */}
        {showBreathing && (
          <div className="px-5 sm:px-6 py-4 bg-gradient-to-r from-cyan-500/5 via-indigo-500/5 to-emerald-500/5 border-b border-cyan-500/20 flex flex-col sm:flex-row items-center justify-between gap-4 animate-in fade-in duration-200">
            <div className="flex items-center gap-4">
              <div
                className={`w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center transition-all duration-700 shrink-0 ${currentBreathPhase.ring}`}
              >
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  {breathTick}s
                </span>
              </div>
              <div>
                <p className="text-sm font-black text-slate-900 dark:text-white">
                  {currentBreathPhase.label}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                  Follow this 4-4-4 rhythm for 2–3 cycles to lower stress before calling 1930 or your bank.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setBreathActive((a) => !a)}
                className="px-3 py-1.5 rounded-xl bg-white dark:bg-[#080d1a] border border-slate-200 dark:border-white/10 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                {breathActive ? 'Pause' : 'Resume'}
              </button>
              <button
                type="button"
                onClick={() => setShowBreathing(false)}
                className="p-1.5 rounded-xl text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Close breathing guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Verified Bank Helplines & Find-UTR Quick Reference */}
        {showToolkit && (
          <div className="px-5 sm:px-6 py-4 bg-slate-50 dark:bg-[#040711] border-b border-slate-200/80 dark:border-white/10 space-y-3 animate-in fade-in duration-200">
            <div className="flex items-center justify-between">
              <p className="text-xs font-black uppercase tracking-wider font-mono text-cyan-700 dark:text-[#00e5ff]">
                Verified Official Fraud Helplines & UTR Guide
              </p>
              <button
                type="button"
                onClick={() => setShowToolkit(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
                aria-label="Close toolkit"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2">
              {BANK_HELPLINES.map((item) => (
                <a
                  key={item.name}
                  href={`tel:${item.number.replace(/\s+/g, '')}`}
                  className="p-2.5 rounded-xl bg-white dark:bg-[#080d1a] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 transition-colors"
                >
                  <p className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">
                    {item.name}
                  </p>
                  <p className="text-xs font-black font-mono text-cyan-700 dark:text-[#00e5ff]">
                    {item.number}
                  </p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">{item.note}</p>
                </a>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-900 dark:text-amber-200 font-medium space-y-1">
              <p className="font-bold">
                Where to find your 12-digit UTR / UPI Reference ID (never search Google for customer-care numbers):
              </p>
              <p>
                • <strong>GPay:</strong> Transaction → Tap payment → <em>UPI transaction ID</em> &nbsp;|&nbsp;
                • <strong>PhonePe:</strong> History → Payment → <em>UTR</em> &nbsp;|&nbsp;
                • <strong>Paytm:</strong> Balance & History → Tap order → <em>UPI Ref No.</em>
              </p>
            </div>
          </div>
        )}

        {/* Starter Scenario Pills (shown before user starts chatting) */}
        {chatMessages.length === 0 && (
          <div className="px-5 sm:px-6 pt-4 pb-2 space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-wider font-mono text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-purple-500" />
              Quick Start — Pick what happened to you
            </p>
            <div className="flex flex-wrap gap-2">
              {STARTER_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  disabled={isSending}
                  onClick={() => sendMessage(prompt)}
                  className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-100 hover:bg-cyan-500/10 dark:bg-[#040711] dark:hover:bg-[#00e5ff]/10 text-slate-700 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-[#00e5ff] border border-slate-200 dark:border-white/10 hover:border-cyan-500/40 transition-all text-left disabled:opacity-50"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Messages Area */}
        <div className="p-5 sm:p-6 space-y-5 max-h-[540px] overflow-y-auto">
          {displayMessages.map((msg, idx) => {
            const isUser = msg.role === 'user';
            const isLatestAssistant =
              !isUser && idx === displayMessages.length - 1 && !isSending;
            const urgencyBadge = !isUser ? getUrgencyBadge(msg.urgency_level) : null;

            return (
              <div
                key={msg.id || idx}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'} space-y-2`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[85%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed ${
                    isUser
                      ? 'bg-gradient-to-r from-[#00e5ff] via-[#818cf8] to-[#a855f7] text-black font-semibold rounded-br-sm shadow-md shadow-[#00e5ff]/15'
                      : 'bg-slate-50 dark:bg-[#040711] border border-slate-200/90 dark:border-slate-800 text-slate-800 dark:text-slate-200 rounded-bl-sm space-y-3'
                  }`}
                >
                  {/* Assistant Meta Header */}
                  {!isUser && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-1.5 border-b border-slate-200/70 dark:border-white/10">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold font-mono text-cyan-700 dark:text-[#00e5ff]">
                          <Bot className="w-3.5 h-3.5" />
                          {getSourceLabel(msg.source)}
                        </span>
                        {urgencyBadge && (
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${urgencyBadge.cls}`}>
                            {urgencyBadge.label}
                          </span>
                        )}
                        {msg.detected_scenario && !msg.is_off_topic && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-200/70 dark:bg-white/10 text-slate-700 dark:text-slate-300">
                            {msg.detected_scenario}
                          </span>
                        )}
                        {msg.is_off_topic && (
                          <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                            Scope Guardrail
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        {ttsSupported && (
                          <button
                            type="button"
                            onClick={() => handleToggleSpeak(msg)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-white dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10"
                            title={speakingMsgId === msg.id ? 'Stop reading' : 'Listen calmly'}
                          >
                            {speakingMsgId === msg.id ? (
                              <><Square className="w-2.5 h-2.5 text-rose-500" /> Stop</>
                            ) : (
                              <><Volume2 className="w-3 h-3" /> Listen</>
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-bold bg-white dark:bg-white/5 hover:bg-slate-200/70 dark:hover:bg-white/10 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-white/10"
                          title="Copy advice and steps"
                        >
                          {copiedId === msg.id ? (
                            <><Check className="w-3 h-3 text-emerald-500" /> Copied</>
                          ) : (
                            <><Copy className="w-3 h-3" /> Copy</>
                          )}
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Message Paragraphs */}
                  <div className="space-y-2 whitespace-pre-line font-medium">
                    {msg.content}
                  </div>

                  {/* Immediate Legal Steps Box */}
                  {!isUser && msg.immediate_steps && msg.immediate_steps.length > 0 && (
                    <div className="mt-3 p-3.5 rounded-xl bg-white dark:bg-[#080d1a] border border-cyan-500/25 space-y-2">
                      <div className="text-[11px] font-black uppercase tracking-wider font-mono text-cyan-700 dark:text-[#00e5ff] flex items-center gap-1.5">
                        <CheckSquare className="w-3.5 h-3.5" />
                        Immediate Safe Next Steps
                      </div>
                      <ol className="space-y-2 text-xs sm:text-[13px] text-slate-700 dark:text-slate-300 list-none pl-0">
                        {msg.immediate_steps.map((step, sIdx) => (
                          <li key={sIdx} className="flex items-start gap-2.5">
                            <span className="w-5 h-5 rounded-md bg-cyan-500/15 text-cyan-700 dark:text-[#00e5ff] font-mono font-black text-[11px] flex items-center justify-center shrink-0 mt-0.5">
                              {sIdx + 1}
                            </span>
                            <span className="font-medium leading-snug">
                              {stripLeadingStepNumber(step)}
                            </span>
                          </li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {/* Interactive Golden Hour Checklist Sync (checkboxes without skipped raw IDs) */}
                  {!isUser &&
                    msg.recommended_checklist_ids &&
                    msg.recommended_checklist_ids.length > 0 && (
                      <div className="pt-2 space-y-2 border-t border-slate-200/60 dark:border-white/5">
                        <p className="text-[10px] font-bold uppercase tracking-wider font-mono text-slate-500 dark:text-slate-400">
                          Action Checklist (click to mark completed):
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.recommended_checklist_ids.map((stepId) => {
                            const isDone = completedSteps.includes(stepId);
                            return (
                              <button
                                key={stepId}
                                type="button"
                                role="checkbox"
                                aria-checked={isDone}
                                onClick={() => toggleStep(stepId)}
                                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition-all ${
                                  isDone
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                    : 'bg-white dark:bg-[#080d1a] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-white/10 hover:border-cyan-500/40'
                                }`}
                              >
                                {isDone ? (
                                  <CheckSquare className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                                ) : (
                                  <Square className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                                )}
                                <span>{CHECKLIST_LABELS[stepId] || 'Recovery Step'}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                </div>

                {/* Suggested Follow-up Chips on Latest Assistant Reply */}
                {isLatestAssistant &&
                  msg.suggested_followups &&
                  msg.suggested_followups.length > 0 && (
                    <div className="max-w-[92%] sm:max-w-[85%] pt-1.5 space-y-2">
                      <p className="flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono">
                        <Sparkles className="w-3 h-3 text-purple-500 shrink-0" />
                        <span>Suggested follow-ups:</span>
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {msg.suggested_followups.map((followUp) => (
                          <button
                            key={followUp}
                            type="button"
                            onClick={() => sendMessage(followUp)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white dark:bg-[#040711] hover:bg-cyan-500/10 dark:hover:bg-[#00e5ff]/10 text-slate-700 dark:text-slate-200 hover:text-cyan-700 dark:hover:text-[#00e5ff] border border-slate-200 dark:border-cyan-500/25 transition-all text-left shadow-xs active:scale-95"
                          >
                            <span>{followUp}</span>
                            <ArrowRight className="w-3 h-3 opacity-60 shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
              </div>
            );
          })}

          {isSending && (
            <div className="flex items-start">
              <div className="rounded-2xl rounded-bl-sm px-4 py-3 bg-slate-50 dark:bg-[#040711] border border-slate-200 dark:border-slate-800 text-xs font-semibold text-cyan-700 dark:text-[#00e5ff] flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Preparing calm, safe cybersecurity guidance...</span>
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div ref={endOfChatRef} />
        </div>

        {/* Input Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="p-4 sm:p-5 border-t border-slate-200/80 dark:border-white/10 bg-slate-50/70 dark:bg-[#040711]/90 space-y-2.5"
        >
          <div className="flex items-end gap-2 bg-white dark:bg-[#080d1a] border border-slate-200 dark:border-white/10 focus-within:border-cyan-500 dark:focus-within:border-[#00e5ff]/60 rounded-2xl p-2 shadow-sm transition-colors">
            <textarea
              ref={inputRef}
              rows={2}
              value={input}
              disabled={isSending}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Describe what happened (e.g., 'I sent ₹10,000 on PhonePe 20 mins ago, UTR 432198765412')..."
              aria-label="Message to AI Recovery Expert"
              className="flex-1 resize-none bg-transparent px-2.5 py-1.5 text-sm text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none font-medium"
            />
            {speechSupported && (
              <button
                type="button"
                onClick={handleToggleVoiceInput}
                disabled={isSending}
                title={isListening ? 'Stop voice input' : 'Speak your message'}
                className={`p-2.5 rounded-xl border transition-colors shrink-0 ${
                  isListening
                    ? 'bg-rose-500/15 border-rose-500/40 text-rose-600 dark:text-rose-400 animate-pulse'
                    : 'bg-slate-100 dark:bg-white/5 border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-cyan-600 dark:hover:text-[#00e5ff]'
                }`}
              >
                {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
              </button>
            )}
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-[#00e5ff] via-[#818cf8] to-[#a855f7] text-black font-black text-xs sm:text-sm flex items-center gap-1.5 disabled:opacity-45 active:scale-95 transition-all shrink-0 shadow-md shadow-[#00e5ff]/20"
            >
              {isSending ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <span>Send</span>
                  <Send className="w-3.5 h-3.5" />
                </>
              )}
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <Lock className="w-3 h-3 text-cyan-600 dark:text-[#00e5ff]" />
              Do not enter sensitive OTPs, passwords, or full card PINs.
            </span>
            <div className="flex flex-wrap items-center gap-3">
              {chatMessages.length > 0 && (
                <button
                  type="button"
                  disabled={isExtractingDraft}
                  onClick={handleAutoFillComplaintDraft}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 text-purple-700 dark:text-[#c084fc] border border-purple-500/30 font-extrabold transition-colors disabled:opacity-50"
                >
                  {isExtractingDraft ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <Wand2 className="w-3 h-3" />
                  )}
                  Auto-Fill Step 2 Complaint Draft
                </button>
              )}
              <Link
                to="/recover"
                className="font-bold text-cyan-700 dark:text-[#00e5ff] hover:underline inline-flex items-center gap-1"
              >
                <CheckSquare className="w-3 h-3" /> Step 1 Checklist ({completedSteps.length}/6)
              </Link>
              <Link
                to="/recover/complaint"
                className="font-bold text-purple-700 dark:text-[#c084fc] hover:underline inline-flex items-center gap-1"
              >
                <FileText className="w-3 h-3" /> Step 2 Complaint Draft
              </Link>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
};

export default RecoveryAssistantStep;
