import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  AgentAction,
  AgentController,
  AgentTab,
  AgentVoiceName,
} from "../utils/agentTypes";
import { Lead, LeadStatus, SenderProfile, Template } from "../types";
import { hasLeadEmail, hasLeadSocial, isRealOwnerName } from "../utils/leadIntel";
import { safeHttpUrl } from "../utils/outreachChannels";
import { normalizeVoiceTranscript } from "../utils/voiceNormalize";
import {
  Mic,
  Square,
  Send,
  X,
  Loader2,
  Volume2,
  VolumeX,
  Check,
  AlertCircle,
  Radio,
  Sparkles,
  Play,
  AudioLines,
  Pause,
  Clock,
  ExternalLink,
} from "lucide-react";

interface VoiceAgentDrawerProps {
  open: boolean;
  onClose: () => void;
  currentTab: AgentTab;
  leads: Lead[];
  pendingNewEmailsCount: number;
  allTemplates: Template[];
  senderProfile: SenderProfile;
  agentControllerRef: React.MutableRefObject<AgentController>;
  onExecuteActions: (actions: AgentAction[]) => Promise<string[]>;
}

interface MatchedLeadPreview {
  id: string;
  companyName: string;
  ownerName: string;
  email: string;
  linkedinUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  website?: string;
  city: string;
  state: string;
  specialty: string;
}

interface AgentMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  executedSteps?: string[];
  matchedLeadsPreview?: {
    totalCount: number;
    label: string;
    items: MatchedLeadPreview[];
  };
  isError?: boolean;
  timestamp: string;
}

const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

const VOICE_OPTIONS: Array<{ id: AgentVoiceName; label: string }> = [
  { id: "Kore", label: "Kore (Warm)" },
  { id: "Zephyr", label: "Zephyr (Bright)" },
  { id: "Puck", label: "Puck (Friendly)" },
  { id: "Charon", label: "Charon (Calm)" },
  { id: "Fenrir", label: "Fenrir (Deep)" },
];

function joinSpeechParts(base: string, addition: string): string {
  const left = base.trim();
  const right = addition.trim();
  if (!left) return right;
  if (!right) return left;
  return `${left} ${right}`;
}

function VoiceAgentDrawer({
  open,
  onClose,
  currentTab,
  leads,
  pendingNewEmailsCount,
  allTemplates,
  senderProfile,
  agentControllerRef,
  onExecuteActions,
}: VoiceAgentDrawerProps) {
  const [inputText, setInputText] = useState("");
  const [messages, setMessages] = useState<AgentMessage[]>([
    {
      id: "agent_welcome",
      role: "assistant",
      text: "হ্যালো! আমি আপনার ভয়েস এবং AI অ্যাসিস্ট্যান্ট। বাংলা, বাংলিশ বা ইংরেজিতে বলুন বা লিখুন, আমি লিখেও দেব, মুখে বলেও শোনাব, আর লিড সার্চ, স্ক্যান, আউটরিচ এডিট ও Gmail পাঠানোসহ সব কাজ করে দেব।",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [processing, setProcessing] = useState(false);
  const [recordingGeminiVoice, setRecordingGeminiVoice] = useState(false);
  const [transcribingAudio, setTranscribingAudio] = useState(false);
  const [liveDictating, setLiveDictating] = useState(false);
  const [dictationLang, setDictationLang] = useState<"bn-BD" | "en-US">("bn-BD");
  const [livePauseWaitSec, setLivePauseWaitSec] = useState<1.5 | 2 | 2.5 | 3 | 5 | 0>(0);
  const [liveCountdownSec, setLiveCountdownSec] = useState<number | null>(null);
  const [liveTimerPaused, setLiveTimerPaused] = useState(false);
  const [liveHasSpeech, setLiveHasSpeech] = useState(false);
  const [autoSendVoice, setAutoSendVoice] = useState(false);
  const [pendingVoiceReview, setPendingVoiceReview] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [voiceEngine, setVoiceEngine] = useState<"instant" | "gemini">("gemini");
  const [voiceName, setVoiceName] = useState<AgentVoiceName>("Kore");
  const [autoHandsFree, setAutoHandsFree] = useState(false);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [synthesizingVoice, setSynthesizingVoice] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const speechRecRef = useRef<any>(null);
  const recordTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);
  const audioUnlockedRef = useRef(false);
  const lastTurnWasVoiceRef = useRef(false);
  const voiceSourceRef = useRef<"gemini" | "live">("gemini");
  const speakAbortRef = useRef<AbortController | null>(null);

  // Continuous Live Mic accumulation + fast 2s silence grace refs
  const liveActiveRef = useRef(false);
  const liveFinalBufferRef = useRef("");
  const liveInterimBufferRef = useRef("");
  const liveLastSpeechAtRef = useRef(0);
  const livePauseWaitMsRef = useRef(2000);
  const liveTimerPausedRef = useRef(false);
  const liveSilenceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const liveRestartTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dictationLangRef = useRef<"bn-BD" | "en-US">("bn-BD");
  const autoSendVoiceRef = useRef(false);

  livePauseWaitMsRef.current = livePauseWaitSec * 1000;
  liveTimerPausedRef.current = liveTimerPaused;
  dictationLangRef.current = dictationLang;
  autoSendVoiceRef.current = autoSendVoice;

  const supportsBrowserSpeech = useMemo(() => {
    if (typeof window === "undefined") return false;
    return Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
  }, []);

  useEffect(() => {
    if (open) {
      chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open]);

  const stopSpeaking = () => {
    try {
      speakAbortRef.current?.abort();
    } catch {
      // ignore
    }
    speakAbortRef.current = null;
    if (audioPlayerRef.current) {
      try {
        audioPlayerRef.current.pause();
        audioPlayerRef.current.currentTime = 0;
      } catch {
        // ignore
      }
    }
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    setIsSpeaking(false);
    setSynthesizingVoice(false);
  };

  useEffect(() => {
    return () => {
      stopSpeaking();
      liveActiveRef.current = false;
      if (recordTimerRef.current) clearInterval(recordTimerRef.current);
      if (liveSilenceTimerRef.current) clearInterval(liveSilenceTimerRef.current);
      if (liveRestartTimeoutRef.current) clearTimeout(liveRestartTimeoutRef.current);
      try {
        mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      } catch {
        // ignore
      }
      try {
        speechRecRef.current?.abort?.();
        speechRecRef.current?.stop?.();
      } catch {
        // ignore
      }
    };
  }, []);

  const unlockBrowserAudio = () => {
    if (typeof window === "undefined") return;
    if (!audioPlayerRef.current) {
      audioPlayerRef.current = new Audio();
    }
    if (!audioUnlockedRef.current) {
      try {
        audioPlayerRef.current.src = SILENT_WAV_DATA_URI;
        const p = audioPlayerRef.current.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            audioUnlockedRef.current = true;
          }).catch(() => {
            // ignore unlock rejection
          });
        }
      } catch {
        // ignore
      }
    }
  };

  const speakWithBrowserFallback = (text: string, onDone?: () => void): boolean => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      setIsSpeaking(false);
      onDone?.();
      return false;
    }
    try {
      window.speechSynthesis.cancel();
      const cleanForSpeech = text
        .replace(/https?:\/\/\S+/gi, "লিংক")
        .replace(/[*_`#>-]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 600);
      if (!cleanForSpeech) {
        setIsSpeaking(false);
        onDone?.();
        return false;
      }

      const utter = new SpeechSynthesisUtterance(cleanForSpeech);
      const hasBanglaChars = /[\u0980-\u09FF]/.test(cleanForSpeech);
      const targetLang = hasBanglaChars ? "bn-BD" : "en-US";
      utter.lang = targetLang;
      utter.rate = 1.05;

      const availableVoices = window.speechSynthesis.getVoices?.() || [];
      if (availableVoices.length > 0) {
        const matchedVoice = hasBanglaChars
          ? availableVoices.find((v) => /bn[-_]bd/i.test(v.lang)) ||
            availableVoices.find((v) => /^bn/i.test(v.lang))
          : availableVoices.find((v) => /en[-_]us/i.test(v.lang) && /natural|google|samantha|aria/i.test(v.name)) ||
            availableVoices.find((v) => /^en/i.test(v.lang));
        if (matchedVoice) {
          utter.voice = matchedVoice;
        }
      }

      utter.onstart = () => setIsSpeaking(true);
      utter.onend = () => {
        setIsSpeaking(false);
        onDone?.();
      };
      utter.onerror = () => {
        setIsSpeaking(false);
        onDone?.();
      };
      setIsSpeaking(true);
      window.speechSynthesis.speak(utter);
      return true;
    } catch {
      setIsSpeaking(false);
      onDone?.();
      return false;
    }
  };

  const speakReplyWithGemini = async (
    text: string,
    options: { force?: boolean; allowHandsFreeFollowup?: boolean; forceGeminiTts?: boolean } = {}
  ) => {
    if (!options.force && !speakReplies) return;
    const cleanText = text.trim();
    if (!cleanText) return;

    stopSpeaking();

    const triggerFollowupIfNeeded = () => {
      if (
        options.allowHandsFreeFollowup &&
        autoHandsFree &&
        lastTurnWasVoiceRef.current &&
        open &&
        !recordingGeminiVoice &&
        !liveDictating
      ) {
        setTimeout(() => {
          if (voiceSourceRef.current === "live" && supportsBrowserSpeech) {
            startBrowserDictation();
          } else {
            void startGeminiVoiceRecording();
          }
        }, 220);
      }
    };

    // Instant Voice (< 50ms) by default unless user explicitly selects HD Gemini voice
    if (!options.forceGeminiTts && voiceEngine === "instant") {
      const started = speakWithBrowserFallback(cleanText, triggerFollowupIfNeeded);
      if (started) return;
    }

    setSynthesizingVoice(true);

    const controller = new AbortController();
    speakAbortRef.current = controller;

    try {
      const resp = await fetch("/api/agent/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text: cleanText,
          voiceName,
        }),
      });
      if (!resp.ok) {
        throw new Error(`TTS failed (${resp.status})`);
      }
      const data = await resp.json();
      if (!data?.audioBase64 || controller.signal.aborted) {
        throw new Error("Empty audio");
      }

      if (!audioPlayerRef.current) {
        audioPlayerRef.current = new Audio();
      }
      const player = audioPlayerRef.current;
      player.src = `data:${data.mimeType || "audio/wav"};base64,${data.audioBase64}`;
      player.onended = () => {
        setIsSpeaking(false);
        triggerFollowupIfNeeded();
      };
      player.onerror = () => {
        setIsSpeaking(false);
        speakWithBrowserFallback(cleanText, triggerFollowupIfNeeded);
      };

      setSynthesizingVoice(false);
      setIsSpeaking(true);
      await player.play();
    } catch (err: any) {
      setSynthesizingVoice(false);
      if (err?.name === "AbortError") {
        setIsSpeaking(false);
        return;
      }
      speakWithBrowserFallback(cleanText, triggerFollowupIfNeeded);
    }
  };

  const evaluateLiveLeadQuery = (commandStr: string) => {
    const q = commandStr.toLowerCase();
    const searchState = agentControllerRef.current.getSearchSnapshot?.() || {};
    const pipelineSnap = agentControllerRef.current.getPipelineSnapshot?.() || {};
    const outreachState = agentControllerRef.current.getOutreachSnapshot?.() || null;

    let emailFoundCount = 0;
    let withLinkedinCount = 0;
    let withFacebookCount = 0;
    let withInstagramCount = 0;
    let withAnySocialCount = 0;
    let withOwnerCount = 0;
    let withWebsiteCount = 0;
    let withContactFormCount = 0;
    let withPhoneCount = 0;
    let wonMonthlyValue = 0;
    let dueFollowupsCount = 0;
    const nowMs = Date.now();

    const statusCounts: Record<string, number> = {
      Draft: 0,
      Sent: 0,
      Replied: 0,
      "Booked Call": 0,
      "Closed Won": 0,
      "Not Interested": 0,
    };

    const specialtyStatsMap = new Map<
      string,
      {
        specialty: string;
        total: number;
        withEmail: number;
        withLinkedin: number;
        withFacebook: number;
        withInstagram: number;
        withOwner: number;
        withWebsite: number;
      }
    >();

    const cityStatsMap = new Map<
      string,
      { city: string; total: number; withEmail: number; withLinkedin: number }
    >();

    for (const l of leads) {
      const hasEm = hasLeadEmail(l);
      const hasLi = Boolean(safeHttpUrl(l.linkedinUrl));
      const hasFb = Boolean(safeHttpUrl(l.facebookUrl));
      const hasIg = Boolean(safeHttpUrl(l.instagramUrl));
      const hasSoc = hasLeadSocial(l);
      const hasOwn = isRealOwnerName(l.ownerName);
      const hasWeb = Boolean(safeHttpUrl(l.website));
      const hasForm = Boolean(safeHttpUrl(l.contactUrl) || hasWeb);
      const hasPh = Boolean((l.phone || "").trim());

      if (hasEm) emailFoundCount += 1;
      if (hasLi) withLinkedinCount += 1;
      if (hasFb) withFacebookCount += 1;
      if (hasIg) withInstagramCount += 1;
      if (hasSoc) withAnySocialCount += 1;
      if (hasOwn) withOwnerCount += 1;
      if (hasWeb) withWebsiteCount += 1;
      if (hasForm) withContactFormCount += 1;
      if (hasPh) withPhoneCount += 1;

      statusCounts[l.status] = (statusCounts[l.status] || 0) + 1;
      if (l.status === LeadStatus.WON) {
        wonMonthlyValue +=
          l.monthlyRetainerValue ?? (l.specialty === "General Contractor" ? 1500 : 950);
      }
      if (l.status === LeadStatus.SENT) {
        const ts = Date.parse(l.updatedAt || l.createdAt || "");
        if (!Number.isNaN(ts) && nowMs - ts >= 3 * 24 * 60 * 60 * 1000) {
          dueFollowupsCount += 1;
        }
      }

      const specKey = l.specialty || "Other";
      const specRow = specialtyStatsMap.get(specKey) || {
        specialty: specKey,
        total: 0,
        withEmail: 0,
        withLinkedin: 0,
        withFacebook: 0,
        withInstagram: 0,
        withOwner: 0,
        withWebsite: 0,
      };
      specRow.total += 1;
      if (hasEm) specRow.withEmail += 1;
      if (hasLi) specRow.withLinkedin += 1;
      if (hasFb) specRow.withFacebook += 1;
      if (hasIg) specRow.withInstagram += 1;
      if (hasOwn) specRow.withOwner += 1;
      if (hasWeb) specRow.withWebsite += 1;
      specialtyStatsMap.set(specKey, specRow);

      const cityKey = (l.city || "").trim();
      if (cityKey) {
        const cRow = cityStatsMap.get(cityKey) || {
          city: cityKey,
          total: 0,
          withEmail: 0,
          withLinkedin: 0,
        };
        cRow.total += 1;
        if (hasEm) cRow.withEmail += 1;
        if (hasLi) cRow.withLinkedin += 1;
        cityStatsMap.set(cityKey, cRow);
      }
    }

    const noEmailCount = leads.length - emailFoundCount;
    const bySpecialty = Array.from(specialtyStatsMap.values()).sort((a, b) => b.total - a.total);
    const topCities = Array.from(cityStatsMap.values())
      .sort((a, b) => b.total - a.total)
      .slice(0, 15);

    // Bilingual Bangla / Banglish / English query detector
    const wantLinkedin = /(linkedin|linkdin|linkin|লিংকডইন|লিঙ্কডইন|লিংকিন)/i.test(q);
    const wantFacebook = /(facebook|\bfb\b|ফেসবুক)/i.test(q);
    const wantInstagram = /(instagram|insta|\big\b|ইনস্টাগ্রাম|ইন্সটা)/i.test(q);
    const wantAnySocial = /(social\s*(media|profile|link)?|সোশ্যাল)/i.test(q);
    const wantNoEmail =
      /(no\s*email|without\s*email|missing\s*email|email\s*(nei|nai)|ইমেইল\s*(নেই|নাই|ছাড়া))/i.test(q);
    const wantHasEmail =
      !wantNoEmail &&
      /(with\s*email|has\s*email|email\s*(ache|found|pawa)|ইমেইল\s*(আছে|পাওয়া))/i.test(q);
    const wantHasOwner = /(owner|decision\s*maker|মালিক|ওনার)/i.test(q);
    const wantWebsite = /(website|ওয়েবসাইট|সাইট)/i.test(q);
    const wantContactForm = /(contact\s*form|কন্টাক্ট\s*ফর্ম)/i.test(q);

    const industryRules: Array<{
      rx: RegExp;
      match: (spec: string) => boolean;
      label: string;
      filterSpecialty: string;
    }> = [
      {
        rx: /(restaurant|restaurants|resturant|cafe|cafes|food|bakery|রেস্টুরেন্ট|রেস্তোরাঁ|ক্যাফে)/i,
        match: (s) => /restaurant|cafe|catering|bakery/i.test(s),
        label: "Restaurants & Cafes",
        filterSpecialty: "Restaurants & Cafes",
      },
      {
        rx: /(roof|roofing|রুফিং)/i,
        match: (s) => /roofing/i.test(s),
        label: "Roofing",
        filterSpecialty: "Roofing",
      },
      {
        rx: /(plumb|plumbing|প্লাম্বিং)/i,
        match: (s) => /plumbing/i.test(s),
        label: "Plumbing",
        filterSpecialty: "Plumbing",
      },
      {
        rx: /(hvac|\bac\b|heating|cooling|এসি)/i,
        match: (s) => /hvac/i.test(s),
        label: "HVAC",
        filterSpecialty: "HVAC",
      },
      {
        rx: /(electric|electrical|ইলেকট্রিক)/i,
        match: (s) => /electrical/i.test(s),
        label: "Electrical",
        filterSpecialty: "Electrical",
      },
      {
        rx: /(general\s*contractor|construction|contractor|remodel|কনস্ট্রাকশন|কন্ট্রাক্টর)/i,
        match: (s) => /general contractor|renovation|remodeling/i.test(s),
        label: "General Contractor / Remodeling",
        filterSpecialty: "General Contractor",
      },
      {
        rx: /(landscap|lawn|হার্ডস্কেপ|লন)/i,
        match: (s) => /landscaping|lawn/i.test(s),
        label: "Landscaping & Lawn",
        filterSpecialty: "Landscaping & Hardscaping",
      },
      {
        rx: /(paint|painting|পেইন্ট)/i,
        match: (s) => /painting/i.test(s),
        label: "Painting",
        filterSpecialty: "Painting",
      },
      {
        rx: /(clean|janitorial|ক্লিনিং)/i,
        match: (s) => /cleaning|janitorial/i.test(s),
        label: "Cleaning & Janitorial",
        filterSpecialty: "Cleaning & Janitorial",
      },
      {
        rx: /(medical|dental|clinic|ডেন্টাল|ক্লিনিক|মেডিকেল)/i,
        match: (s) => /medical|dental/i.test(s),
        label: "Medical & Dental Clinics",
        filterSpecialty: "Medical & Dental Clinics",
      },
      {
        rx: /(auto\s*repair|mechanic|car\s*repair|অটো)/i,
        match: (s) => /auto repair/i.test(s),
        label: "Auto Repair & Detailing",
        filterSpecialty: "Auto Repair & Detailing",
      },
      {
        rx: /(real\s*estate|property|রিয়েল\s*এস্টেট)/i,
        match: (s) => /real estate|property/i.test(s),
        label: "Real Estate & Property Mgmt",
        filterSpecialty: "Real Estate & Property Mgmt",
      },
      {
        rx: /(law\s*firm|attorney|lawyer|আইনজীবী|ল\s*ফার্ম)/i,
        match: (s) => /law firm|attorney/i.test(s),
        label: "Law Firms & Attorneys",
        filterSpecialty: "Law Firms & Attorneys",
      },
      {
        rx: /(cpa|accounting\s*firm|tax\s*preparer|tax\s*firm|bookkeeping\s*firm|সি\s*পি\s*এ|অ্যাকাউন্টিং|একাউন্টিং|ট্যাক্স\s*ফার্ম)/i,
        match: (s) => /cpa|accounting|tax/i.test(s),
        label: "CPA, Tax & Accounting Firms",
        filterSpecialty: "CPA, Tax & Accounting Firms",
      },
      {
        rx: /(salon|spa|wellness|সেলুন|স্পা)/i,
        match: (s) => /salon|spa/i.test(s),
        label: "Salon, Spa & Wellness",
        filterSpecialty: "Salon, Spa & Wellness",
      },
    ];
    const matchedIndustry = industryRules.find((r) => r.rx.test(q)) || null;

    // Detect city in command (English or common Bangla spelling)
    const banglaCityAliases: Array<[RegExp, string, string]> = [
      [/অরল্যান্ডো|orlando/i, "orlando", "Orlando"],
      [/মায়ামি|miami/i, "miami", "Miami"],
      [/ট্যাম্পা|tampa/i, "tampa", "Tampa"],
      [/জ্যাকসনভিল|jacksonville/i, "jacksonville", "Jacksonville"],
      [/কিসিমি|kissimmee/i, "kissimmee", "Kissimmee"],
      [/স্যানফোর্ড|sanford/i, "sanford", "Sanford"],
      [/অ্যালটামন্টে|altamonte/i, "altamonte", "Altamonte Springs"],
      [/উইন্টার\s*পার্ক|winter\s*park/i, "winter park", "Winter Park"],
    ];
    let matchedCityNeedle = "";
    let matchedCityLabel = "";
    for (const [rx, needle, label] of banglaCityAliases) {
      if (rx.test(q)) {
        matchedCityNeedle = needle;
        matchedCityLabel = label;
        break;
      }
    }
    if (!matchedCityNeedle) {
      for (const cRow of cityStatsMap.values()) {
        if (cRow.city.length >= 4 && q.includes(cRow.city.toLowerCase())) {
          matchedCityNeedle = cRow.city.toLowerCase();
          matchedCityLabel = cRow.city;
          break;
        }
      }
    }

    const criteriaLabels: string[] = [];
    if (matchedIndustry) criteriaLabels.push(matchedIndustry.label);
    if (matchedCityLabel) criteriaLabels.push(`City: ${matchedCityLabel}`);
    if (wantLinkedin) criteriaLabels.push("Has LinkedIn");
    if (wantFacebook) criteriaLabels.push("Has Facebook");
    if (wantInstagram) criteriaLabels.push("Has Instagram");
    if (wantAnySocial && !wantLinkedin && !wantFacebook && !wantInstagram) {
      criteriaLabels.push("Has Social");
    }
    if (wantHasEmail) criteriaLabels.push("Has Email");
    if (wantNoEmail) criteriaLabels.push("No Email");
    if (wantHasOwner) criteriaLabels.push("Owner Known");
    if (wantWebsite) criteriaLabels.push("Has Website");
    if (wantContactForm) criteriaLabels.push("Has Contact Form");

    const hasExplicitCriteria = criteriaLabels.length > 0;
    const matchedLeads = hasExplicitCriteria
      ? leads.filter((l) => {
          if (matchedIndustry && !matchedIndustry.match(l.specialty || "")) return false;
          if (matchedCityNeedle && !(l.city || "").toLowerCase().includes(matchedCityNeedle)) {
            return false;
          }
          if (wantLinkedin && !safeHttpUrl(l.linkedinUrl)) return false;
          if (wantFacebook && !safeHttpUrl(l.facebookUrl)) return false;
          if (wantInstagram && !safeHttpUrl(l.instagramUrl)) return false;
          if (wantAnySocial && !wantLinkedin && !wantFacebook && !wantInstagram && !hasLeadSocial(l)) {
            return false;
          }
          if (wantHasEmail && !hasLeadEmail(l)) return false;
          if (wantNoEmail && hasLeadEmail(l)) return false;
          if (wantHasOwner && !isRealOwnerName(l.ownerName)) return false;
          if (wantWebsite && !safeHttpUrl(l.website)) return false;
          if (wantContactForm && !safeHttpUrl(l.contactUrl) && !safeHttpUrl(l.website)) {
            return false;
          }
          return true;
        })
      : [];

    const toPreviewObj = (l: Lead) => ({
      id: l.id,
      companyName: l.companyName,
      ownerName: l.ownerName,
      email: l.email,
      linkedinUrl: l.linkedinUrl || "",
      facebookUrl: l.facebookUrl || "",
      instagramUrl: l.instagramUrl || "",
      website: l.website || "",
      phone: l.phone || "",
      city: l.city,
      state: l.state,
      specialty: l.specialty,
      status: l.status,
    });

    const tokens = q
      .replace(/[^a-z0-9@.\s\u0980-\u09FF]/gi, " ")
      .split(/\s+/)
      .filter((t) => t.length >= 2);

    const scoredPool = matchedLeads.length > 0 ? matchedLeads : leads;
    const scoredLeads = scoredPool
      .map((l) => {
        const hay = `${l.companyName} ${l.ownerName} ${l.email} ${l.city} ${l.specialty} ${l.linkedinUrl || ""} ${l.facebookUrl || ""}`.toLowerCase();
        let score = 0;
        if (outreachState?.activeLead?.id === l.id) score += 20;
        for (const tok of tokens) {
          if (hay.includes(tok)) score += 5;
        }
        if (hasLeadEmail(l)) score += 2;
        if (safeHttpUrl(l.linkedinUrl)) score += 2;
        return { lead: l, score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6)
      .map(({ lead: l }) => toPreviewObj(l));

    const sampleMatches = hasExplicitCriteria ? matchedLeads.slice(0, 6).map(toPreviewObj) : [];

    const isLeadCountOrListQuery =
      hasExplicitCriteria &&
      /(কয়টা|কয়টা|কয়জন|কয়জন|কতগুলো|কত|আছে|তালিকা|লিস্ট|দেখাও|দাও|বের|দিবে|list|how many|count|which|show|find.*saved)/i.test(
        q
      );

    const needsOutreachContext =
      currentTab === "outreach" ||
      /(outreach|email\s*body|subject|draft|rewrite|ছোট\s*কর|বড়\s*কর|লিংক|gmail|মেইল\s*পাঠা|সেন্ড|dm|sms|follow.?up|ফলো.?আপ|template|টেমপ্লেট)/i.test(
        q
      );

    const compactOutreachContext = needsOutreachContext
      ? outreachState
      : outreachState?.activeLead
        ? { activeLeadCompany: outreachState.activeLead.companyName }
        : null;

    const contextPayload = {
      currentTab,
      searchState,
      pipelineState: {
        totalLeads: leads.length,
        emailFoundCount,
        noEmailCount,
        pendingNewEmailsCount,
        ...pipelineSnap,
      },
      overallChannels: {
        totalLeads: leads.length,
        withEmail: emailFoundCount,
        noEmail: noEmailCount,
        withOwner: withOwnerCount,
        withLinkedin: withLinkedinCount,
        withFacebook: withFacebookCount,
        withInstagram: withInstagramCount,
        withAnySocial: withAnySocialCount,
        withWebsite: withWebsiteCount,
        withContactForm: withContactFormCount,
        withPhone: withPhoneCount,
      },
      bySpecialty: bySpecialty.slice(0, 12),
      topCities: topCities.slice(0, 8),
      liveQueryReport: {
        hasExplicitCriteria,
        appliedCriteria: criteriaLabels,
        exactMatchedCount: matchedLeads.length,
        ofWhichWithEmail: matchedLeads.filter(hasLeadEmail).length,
        ofWhichWithOwner: matchedLeads.filter((l) => isRealOwnerName(l.ownerName)).length,
        ofWhichWithLinkedin: matchedLeads.filter((l) => Boolean(safeHttpUrl(l.linkedinUrl))).length,
        sampleMatches,
      },
      analyticsState: {
        totalLeads: leads.length,
        emailFoundCount,
        statusCounts,
        wonMonthlyValue,
        dueFollowupsCount,
      },
      outreachState: compactOutreachContext,
      matchingLeads: scoredLeads,
      templatesSummary: allTemplates.slice(0, 12).map((t) => ({
        id: t.id,
        name: t.name,
        specialtyFocus: t.specialtyFocus,
      })),
      senderProfile: {
        senderName: senderProfile.senderName,
        firmName: senderProfile.firmName,
        senderTitle: senderProfile.senderTitle,
        senderEmail: senderProfile.senderEmail,
        senderPhone: senderProfile.senderPhone,
        portfolioUrl: senderProfile.portfolioUrl,
        bookingLink: senderProfile.bookingLink,
      },
    };

    const matchedPreview =
      isLeadCountOrListQuery && matchedLeads.length > 0
        ? {
            totalCount: matchedLeads.length,
            label: criteriaLabels.join(" · "),
            items: sampleMatches.slice(0, 8),
          }
        : undefined;

    const tryHandleCommandLocally = (): {
      assistantReply: string;
      actions: AgentAction[];
      matchedPreviewOverride?: AgentMessage["matchedLeadsPreview"];
    } | null => {
      const isBanglaOrBanglish =
        /[\u0980-\u09FF]/.test(commandStr) ||
        /\b(koro|kor|dao|de|dekhau|dekhao|jao|ase|ache|koita|koyta|koijon|koyjon|koto|kotogulo|thamao|shuru|porer|ager|ajker|ami|amr|amar|tumi|tmi|bolo|shonao|kotha|sekhane|emn)\b/i.test(
          q
        );

      // Generative / Maps-search / email-send / rewriting / complex multi-clause commands always go to Gemini
      const isComplexOrGenerative =
        /(লিখো|লেখো|এডিট|বানাও|তৈরি|ছোট\s*কর|বড়\s*কর|চেঞ্জ|পরিবর্তন|পাঠাও|মেইল\s*কর|সেন্ড\s*কর|সার্চ\s*কর|খুঁজো|বের\s*কর|স্ক্যান\s*করে\s*বের|কেন|কিভাবে|কীভাবে|ব্যাখ্যা|পার্থক্য|তুলনা|বিস্তারিত|কিন্তু|rewrite|draft|compose|shorter|longer|custom|send\s*(gmail|email)|prepare\s*email|google\s*maps|find\s*(new\s*)?leads|search\s*leads|template|টেমপ্লেট|sender\s*profile|\bwhy\b|\bhow\b|\bexplain\b)/i.test(
          q
        ) &&
        !/(লিডগুলোর\s*স্ক্যান\s*শুরু|স্ক্যান\s*থামাও|update\s*email\s*found|সিঙ্ক\s*করো)/i.test(q);

      if (isComplexOrGenerative) return null;

      // 1. Pipeline scan / sync / export controls (< 20ms)
      if (/(স্ক্যান\s*থামাও|stop\s*scan|pause\s*scan)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? "ব্যাকগ্রাউন্ড ইমেইল স্ক্যান থামিয়ে দেওয়া হয়েছে।"
            : "Stopped the background email scan.",
          actions: [{ type: "pipeline_scan", mode: "stop_scan" }],
        };
      }
      if (/(no\s*email\s*(yet)?.*স্ক্যান|স্ক্যান\s*শুরু|start\s*(auto\s*)?scan)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? `No Email Yet সেকশনের (${noEmailCount.toLocaleString()}টি) লিডগুলোতে অটো ইমেইল স্ক্যান শুরু করা হয়েছে।`
            : `Started auto email scan on ${noEmailCount.toLocaleString()} leads in No Email Yet.`,
          actions: [
            { type: "navigate_tab", tab: "pipeline" },
            { type: "pipeline_scan", mode: "start_auto_scan" },
          ],
        };
      }
      if (/(update\s*email\s*found|সিঙ্ক\s*করো.*email|sync\s*email\s*found)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? "নতুন পাওয়া ইমেইলগুলো Pipeline ও Cloud-এ সিঙ্ক করা হচ্ছে।"
            : "Syncing newly discovered emails into your Saved Pipeline.",
          actions: [{ type: "pipeline_scan", mode: "update_email_found" }],
        };
      }
      if (/(export\s*csv|csv\s*(এক্সপোর্ট|ডাউনলোড|করে\s*দাও)|সব\s*লিড.*csv)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? `${leads.length.toLocaleString()}টি লিডের CSV ফাইল ডাউনলোড করা হয়েছে।`
            : `Exported ${leads.length.toLocaleString()} saved leads to CSV.`,
          actions: [{ type: "pipeline_bulk", bulkMode: "export_csv" }],
        };
      }
      if (/(cloud\s*sync|sync\s*(to\s*)?cloud|ক্লাউডে\s*পুশ|পুশ\s*কর)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? "লোকাল লিড ও ইমেইলগুলো Cloud DB-তে পুশ করা হচ্ছে।"
            : "Triggering manual Cloud sync now.",
          actions: [{ type: "pipeline_bulk", bulkMode: "sync_cloud" }],
        };
      }

      // 2. Fast Outreach controls (< 20ms)
      if (/(পরের\s*লিড|next\s*lead)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish ? "পরের লিডে নিয়ে যাচ্ছি।" : "Moving to the next lead in Outreach.",
          actions: [{ type: "outreach_lead_action", actionMode: "next_lead" }],
        };
      }
      if (/(আগের\s*লিড|prev(ious)?\s*lead)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish ? "আগের লিডে ফিরে যাচ্ছি।" : "Moving to the previous lead in Outreach.",
          actions: [{ type: "outreach_lead_action", actionMode: "prev_lead" }],
        };
      }
      if (/(বকেয়া\s*ফলো|ফলো.?আপ.*লোড|due\s*follow)/i.test(q)) {
        return {
          assistantReply: isBanglaOrBanglish
            ? `${dueFollowupsCount}টি বকেয়া ফলো-আপ লিড Outreach কিউতে লোড করা হচ্ছে।`
            : `Loading ${dueFollowupsCount} due follow-up lead(s) into Outreach.`,
          actions: [{ type: "outreach_lead_action", actionMode: "load_due_followups" }],
        };
      }

      // 3. Daily Summary / Pipeline Report (< 20ms)
      if (/(আজকের\s*রিপোর্ট|রিপোর্ট\s*(পড়ে|দেখাও|বলো)|summary|daily\s*report|analytics\s*দেখাও)/i.test(q)) {
        const wantAnalyticsTab = /analytics/i.test(q);
        const reply = isBanglaOrBanglish
          ? `আপনার Pipeline-এ মোট ${leads.length.toLocaleString()}টি লিড আছে। এর মধ্যে ${emailFoundCount.toLocaleString()}টিতে ইমেইল, ${withOwnerCount.toLocaleString()}টিতে মালিকের নাম এবং ${withLinkedinCount.toLocaleString()}টিতে LinkedIn পাওয়া গেছে। Sent ${statusCounts.Sent}, Replied ${statusCounts.Replied}, Booked Call ${statusCounts["Booked Call"]}, এবং Closed Won ${statusCounts["Closed Won"]}টি (মাসিক $${wonMonthlyValue.toLocaleString()})।`
          : `You have ${leads.length.toLocaleString()} saved leads: ${emailFoundCount.toLocaleString()} with email, ${withOwnerCount.toLocaleString()} with owner, and ${withLinkedinCount.toLocaleString()} with LinkedIn. Sent: ${statusCounts.Sent}, Replied: ${statusCounts.Replied}, Booked: ${statusCounts["Booked Call"]}, Closed Won: ${statusCounts["Closed Won"]} ($${wonMonthlyValue.toLocaleString()}/mo).`;
        return {
          assistantReply: reply,
          actions: wantAnalyticsTab ? [{ type: "navigate_tab", tab: "analytics" }] : [{ type: "answer_only" }],
        };
      }

      // 4. Live Saved Pipeline Queries with explicit criteria (e.g. "LinkedIn আছে এমন রেস্টুরেন্ট কয়জন আছে")
      if (
        hasExplicitCriteria &&
        /(কয়টা|কয়টা|কয়জন|কয়জন|কতগুলো|কত|আছে|তালিকা|লিস্ট|দেখাও|দাও|খোলো|ফিল্টার|how many|count|list|show|open|filter|which|give)/i.test(
          q
        )
      ) {
        const wantShowInPipeline = /(দেখাও|দাও|লিস্ট|তালিকা|খোলো|ফিল্টার|show|open|filter|list|give)/i.test(q);
        const matchCount = matchedLeads.length;
        const withEmCnt = matchedLeads.filter(hasLeadEmail).length;
        const sampleNames = matchedLeads
          .slice(0, 3)
          .map((l) => l.companyName)
          .join(", ");

        const intelFilterValue = wantLinkedin
          ? "has_linkedin"
          : wantFacebook
            ? "has_facebook"
            : wantInstagram
              ? "has_instagram"
              : wantAnySocial
                ? "has_social"
                : wantHasOwner
                  ? "has_owner"
                  : wantWebsite
                    ? "has_website"
                    : wantContactForm
                      ? "has_contact_form"
                      : wantHasEmail
                        ? "has_email"
                        : wantNoEmail
                          ? "missing_email"
                          : "all";

        const emailSectionValue =
          wantHasEmail && !wantLinkedin && !wantFacebook && !wantInstagram
            ? "email_found"
            : wantNoEmail && !wantLinkedin && !wantFacebook && !wantInstagram
              ? "no_email"
              : "all";

        const criteriaDesc = criteriaLabels.join(" + ");
        let reply = "";
        if (matchCount === 0) {
          reply = isBanglaOrBanglish
            ? `আপনার ${leads.length.toLocaleString()}টি সেভ করা লিডের মধ্যে "${criteriaDesc}" শর্তে কোনো লিড পাওয়া যায়নি।`
            : `Out of ${leads.length.toLocaleString()} saved leads, 0 match "${criteriaDesc}".`;
        } else {
          reply = isBanglaOrBanglish
            ? `আপনার সেভ করা লিডের মধ্যে "${criteriaDesc}" শর্তে মোট ${matchCount.toLocaleString()}টি লিড আছে (এর মধ্যে ${withEmCnt.toLocaleString()}টিতে ইমেইল রয়েছে)। যেমন: ${sampleNames}।`
            : `Found ${matchCount.toLocaleString()} saved leads matching "${criteriaDesc}" (${withEmCnt.toLocaleString()} with email), including ${sampleNames}.`;
          if (wantShowInPipeline) {
            reply += isBanglaOrBanglish
              ? " Pipeline-এ ফিল্টার করে দেখিয়ে দিয়েছি।"
              : " Filtered and opened in Saved Pipeline.";
          }
        }

        const actions: AgentAction[] = wantShowInPipeline
          ? [
              { type: "navigate_tab", tab: "pipeline" },
              {
                type: "pipeline_filter",
                emailSection: emailSectionValue,
                filterSpecialty: matchedIndustry ? matchedIndustry.filterSpecialty : "All",
                filterCity: matchedCityLabel || "All",
                intelFilter: intelFilterValue,
              },
            ]
          : [{ type: "answer_only" }];

        return {
          assistantReply: reply,
          actions,
          matchedPreviewOverride:
            matchCount > 0
              ? {
                  totalCount: matchCount,
                  label: criteriaLabels.join(" · "),
                  items: matchedLeads.slice(0, 8).map(toPreviewObj),
                }
              : undefined,
        };
      }

      // 5. Overall Saved Pipeline totals without industry filter (e.g. "মোট কয়টা লিড আছে?")
      if (
        !hasExplicitCriteria &&
        /(মোট\s*কয়টা|কয়টা\s*লিড|কতগুলো\s*লিড|how\s*many\s*leads|total\s*leads)/i.test(q)
      ) {
        return {
          assistantReply: isBanglaOrBanglish
            ? `আপনার Pipeline-এ মোট ${leads.length.toLocaleString()}টি সেভ করা লিড আছে: ${emailFoundCount.toLocaleString()}টিতে ইমেইল, ${noEmailCount.toLocaleString()}টিতে ইমেইল বাকি, এবং ${withLinkedinCount.toLocaleString()}টিতে LinkedIn আছে।`
            : `You have ${leads.length.toLocaleString()} total saved leads: ${emailFoundCount.toLocaleString()} with email, ${noEmailCount.toLocaleString()} without email, and ${withLinkedinCount.toLocaleString()} with LinkedIn.`,
          actions: [{ type: "answer_only" }],
        };
      }

      // 6. Pure Navigation commands (< 20ms)
      if (
        commandStr.length <= 45 &&
        /(যাও|নিয়ে\s*চলো|চলো|দেখাও|খোলো|go\s*to|open|switch\s*to)/i.test(q)
      ) {
        let targetTab: AgentTab | null = null;
        if (/(job\s*mail|জব\s*মেইল|জব\s*ডেসক্রিপশন)/i.test(q)) targetTab = "job_mail";
        else if (/(outreach|আউটরিচ|ইমেইল\s*সেকশন)/i.test(q)) targetTab = "outreach";
        else if (/(pipeline|পাইপলাইন|saved\s*lead)/i.test(q)) targetTab = "pipeline";
        else if (/(lead\s*scout|search|সার্চ\s*ট্যাব)/i.test(q)) targetTab = "search";
        else if (/(template|hook|টেমপ্লেট|হুক)/i.test(q)) targetTab = "templates";
        else if (/(analytics|অ্যানালিটিক্স|রিপোর্ট\s*ট্যাব)/i.test(q)) targetTab = "analytics";

        if (targetTab) {
          return {
            assistantReply: isBanglaOrBanglish
              ? `${targetTab} সেকশনে নিয়ে এসেছি।`
              : `Switched to ${targetTab}.`,
            actions: [{ type: "navigate_tab", tab: targetTab }],
          };
        }
      }

      return null;
    };

    return {
      contextPayload,
      matchedPreview,
      tryHandleCommandLocally,
    };
  };

  const runCommand = async (rawCommand: string, fromVoice = false) => {
    const cleanCmd = normalizeVoiceTranscript(rawCommand);
    if (!cleanCmd || processing) return;

    setPendingVoiceReview(false);
    lastTurnWasVoiceRef.current = fromVoice;
    unlockBrowserAudio();
    stopSpeaking();
    setVoiceError(null);

    const userMsg: AgentMessage = {
      id: `u_${Date.now()}`,
      role: "user",
      text: cleanCmd,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    const recentHistory = messages.slice(-6).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setProcessing(true);

    try {
      const { contextPayload, matchedPreview, tryHandleCommandLocally } =
        evaluateLiveLeadQuery(cleanCmd);

      const localHandled = tryHandleCommandLocally();
      if (localHandled) {
        const executedSteps = await onExecuteActions(localHandled.actions);
        const assistantMsg: AgentMessage = {
          id: `a_${Date.now()}`,
          role: "assistant",
          text: localHandled.assistantReply,
          executedSteps: executedSteps.length > 0 ? executedSteps : undefined,
          matchedLeadsPreview: localHandled.matchedPreviewOverride ?? matchedPreview,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [...prev, assistantMsg]);
        void speakReplyWithGemini(localHandled.assistantReply, {
          allowHandsFreeFollowup: fromVoice,
        });
        return;
      }

      const resp = await fetch("/api/agent/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command: cleanCmd,
          history: recentHistory,
          context: contextPayload,
        }),
      });

      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        throw new Error(data?.error || `Agent request failed (${resp.status})`);
      }

      const actions: AgentAction[] = Array.isArray(data.actions) ? data.actions : [];
      const executedSteps = await onExecuteActions(actions);
      const replyText = String(data.assistantReply || "হয়ে গেছে!");

      const assistantMsg: AgentMessage = {
        id: `a_${Date.now()}`,
        role: "assistant",
        text: replyText,
        executedSteps: executedSteps.length > 0 ? executedSteps : undefined,
        matchedLeadsPreview: matchedPreview,
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };

      setMessages((prev) => [...prev, assistantMsg]);
      void speakReplyWithGemini(replyText, {
        allowHandsFreeFollowup: fromVoice,
      });
    } catch (err: any) {
      const errText = err instanceof Error ? err.message : "Could not run command right now.";
      setMessages((prev) => [
        ...prev,
        {
          id: `err_${Date.now()}`,
          role: "assistant",
          text: errText,
          isError: true,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        },
      ]);
      void speakReplyWithGemini(errText);
    } finally {
      setProcessing(false);
    }
  };

  const startGeminiVoiceRecording = async () => {
    voiceSourceRef.current = "gemini";
    setVoiceError(null);
    unlockBrowserAudio();
    stopSpeaking();
    if (liveDictating) {
      cancelLiveDictation(true);
    }
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setVoiceError("Microphone recording is not supported in this browser.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      audioChunksRef.current = [];

      const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const supportedType = preferredTypes.find(
        (t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)
      );
      const recorder = supportedType
        ? new MediaRecorder(stream, { mimeType: supportedType })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        if (recordTimerRef.current) {
          clearInterval(recordTimerRef.current);
          recordTimerRef.current = null;
        }
        setRecordSeconds(0);
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;

        const blob = new Blob(audioChunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        audioChunksRef.current = [];
        if (blob.size < 400) {
          setVoiceError("Recording was too short. Hold and speak your command clearly.");
          return;
        }

        setTranscribingAudio(true);
        try {
          const base64Audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("Audio read failed"));
            reader.readAsDataURL(blob);
          });

          const res = await fetch("/api/agent/transcribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              audioBase64: base64Audio,
              mimeType: blob.type || "audio/webm",
            }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok || !data.transcript) {
            throw new Error(data?.error || "Could not transcribe voice command.");
          }
          const cleanedTranscript = normalizeVoiceTranscript(String(data.transcript));
          if (!cleanedTranscript) {
            throw new Error("Could not detect clear speech in the recording.");
          }
          if (autoSendVoiceRef.current || autoHandsFree) {
            await runCommand(cleanedTranscript, true);
          } else {
            lastTurnWasVoiceRef.current = true;
            setInputText(cleanedTranscript);
            setPendingVoiceReview(true);
            setTimeout(() => inputRef.current?.focus(), 60);
          }
        } catch (err: any) {
          setVoiceError(
            err instanceof Error ? err.message : "Could not transcribe voice recording."
          );
        } finally {
          setTranscribingAudio(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingGeminiVoice(true);
      setRecordSeconds(0);
      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setVoiceError(
        "Microphone permission blocked or unavailable. Please allow microphone access and try again."
      );
    }
  };

  const stopGeminiVoiceRecording = () => {
    setRecordingGeminiVoice(false);
    try {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
    } catch {
      // ignore
    }
  };

  const clearLiveTimersAndRec = () => {
    liveActiveRef.current = false;
    if (liveSilenceTimerRef.current) {
      clearInterval(liveSilenceTimerRef.current);
      liveSilenceTimerRef.current = null;
    }
    if (liveRestartTimeoutRef.current) {
      clearTimeout(liveRestartTimeoutRef.current);
      liveRestartTimeoutRef.current = null;
    }
    const activeRec = speechRecRef.current;
    speechRecRef.current = null;
    if (activeRec) {
      activeRec.onresult = null;
      activeRec.onerror = null;
      activeRec.onend = null;
      try {
        activeRec.stop();
      } catch {
        // ignore
      }
    }
    setLiveDictating(false);
    setLiveCountdownSec(null);
    setLiveTimerPaused(false);
  };

  const finishLiveDictationAndSend = (forceSend = false) => {
    const rawTranscript = joinSpeechParts(
      liveFinalBufferRef.current,
      liveInterimBufferRef.current
    );
    const finalTranscript = normalizeVoiceTranscript(rawTranscript);
    clearLiveTimersAndRec();
    liveFinalBufferRef.current = "";
    liveInterimBufferRef.current = "";
    setLiveHasSpeech(false);
    if (finalTranscript) {
      if (forceSend || autoSendVoiceRef.current || autoHandsFree) {
        void runCommand(finalTranscript, true);
      } else {
        lastTurnWasVoiceRef.current = true;
        setInputText(finalTranscript);
        setPendingVoiceReview(true);
        setTimeout(() => inputRef.current?.focus(), 60);
      }
    }
  };

  const cancelLiveDictation = (keepText = false) => {
    const currentText = joinSpeechParts(
      liveFinalBufferRef.current,
      liveInterimBufferRef.current
    );
    clearLiveTimersAndRec();
    liveInterimBufferRef.current = "";
    if (!keepText) {
      liveFinalBufferRef.current = "";
      setInputText("");
      setLiveHasSpeech(false);
    } else {
      liveFinalBufferRef.current = currentText;
      setInputText(currentText);
    }
  };

  const spawnRecognitionInstance = () => {
    if (!liveActiveRef.current) return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    try {
      const rec = new SpeechRec();
      rec.lang = dictationLangRef.current;
      rec.interimResults = true;
      rec.continuous = true;
      rec.maxAlternatives = 1;
      let lastFinalizedIndex = -1;

      rec.onresult = (event: any) => {
        if (!liveActiveRef.current) return;
        let finalChunk = "";
        let interimChunk = "";
        const startIdx = typeof event.resultIndex === "number" ? event.resultIndex : 0;

        for (let i = startIdx; i < event.results.length; i += 1) {
          const piece = String(event.results[i]?.[0]?.transcript || "");
          if (event.results[i]?.isFinal) {
            if (i > lastFinalizedIndex) {
              finalChunk = joinSpeechParts(finalChunk, piece);
              lastFinalizedIndex = i;
            }
          } else {
            interimChunk = joinSpeechParts(interimChunk, piece);
          }
        }

        if (finalChunk) {
          liveFinalBufferRef.current = normalizeVoiceTranscript(
            joinSpeechParts(liveFinalBufferRef.current, finalChunk)
          );
        }
        liveInterimBufferRef.current = interimChunk;

        const combined = normalizeVoiceTranscript(
          joinSpeechParts(liveFinalBufferRef.current, liveInterimBufferRef.current)
        );
        setInputText(combined);

        if (combined.trim()) {
          liveLastSpeechAtRef.current = Date.now();
          setLiveHasSpeech(true);
          setLiveCountdownSec(null);
        }
      };

      rec.onerror = (ev: any) => {
        const errCode = ev?.error;
        if (errCode === "not-allowed" || errCode === "service-not-allowed") {
          clearLiveTimersAndRec();
          setVoiceError("Microphone access denied. Please allow mic permission.");
          return;
        }
        // For "no-speech" or transient "network"/"aborted", let onend cleanly restart if still within 10s grace window
      };

      rec.onend = () => {
        // Commit any lingering interim text before restarting so nothing spoken before pause is lost
        if (liveInterimBufferRef.current.trim()) {
          liveFinalBufferRef.current = normalizeVoiceTranscript(
            joinSpeechParts(liveFinalBufferRef.current, liveInterimBufferRef.current)
          );
          liveInterimBufferRef.current = "";
          setInputText(liveFinalBufferRef.current);
        }

        if (liveActiveRef.current) {
          if (liveRestartTimeoutRef.current) clearTimeout(liveRestartTimeoutRef.current);
          liveRestartTimeoutRef.current = setTimeout(() => {
            if (liveActiveRef.current) {
              spawnRecognitionInstance();
            }
          }, 120);
        }
      };

      speechRecRef.current = rec;
      rec.start();
    } catch {
      clearLiveTimersAndRec();
      setVoiceError("Could not start live dictation.");
    }
  };

  const startBrowserDictation = () => {
    voiceSourceRef.current = "live";
    setVoiceError(null);
    unlockBrowserAudio();
    stopSpeaking();
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) return;

    // Preserve any existing text typed in the box so Live Mic appends onto it
    const existingSeed = inputText.trim();
    liveFinalBufferRef.current = existingSeed;
    liveInterimBufferRef.current = "";
    liveLastSpeechAtRef.current = existingSeed ? Date.now() : 0;
    liveActiveRef.current = true;

    setLiveHasSpeech(Boolean(existingSeed));
    setLiveTimerPaused(false);
    setLiveCountdownSec(null);
    setLiveDictating(true);

    if (liveSilenceTimerRef.current) clearInterval(liveSilenceTimerRef.current);
    liveSilenceTimerRef.current = setInterval(() => {
      if (!liveActiveRef.current) return;
      if (liveTimerPausedRef.current || livePauseWaitMsRef.current === 0) {
        setLiveCountdownSec(null);
        return;
      }
      const combined = joinSpeechParts(
        liveFinalBufferRef.current,
        liveInterimBufferRef.current
      );
      if (!combined || !liveLastSpeechAtRef.current) {
        setLiveCountdownSec(null);
        return;
      }
      const elapsed = Date.now() - liveLastSpeechAtRef.current;
      const totalWait = livePauseWaitMsRef.current;
      if (elapsed >= totalWait) {
        finishLiveDictationAndSend();
        return;
      }
      // Show countdown smoothly once user pauses for >= 450ms
      if (elapsed >= 450) {
        const secsLeft = Math.max(1, Math.ceil((totalWait - elapsed) / 1000));
        setLiveCountdownSec(secsLeft);
      } else {
        setLiveCountdownSec(null);
      }
    }, 150);

    spawnRecognitionInstance();
  };

  const extendLiveGraceSeconds = (extraSeconds = 3) => {
    const nextAnchor = Math.min(
      Date.now(),
      (liveLastSpeechAtRef.current || Date.now()) + extraSeconds * 1000
    );
    liveLastSpeechAtRef.current = nextAnchor;
    const remainingMs = livePauseWaitMsRef.current - (Date.now() - nextAnchor);
    if (remainingMs >= livePauseWaitMsRef.current - 700) {
      setLiveCountdownSec(null);
    } else {
      setLiveCountdownSec(Math.max(1, Math.ceil(remainingMs / 1000)));
    }
  };

  const handleDictationLangChange = (nextLang: "bn-BD" | "en-US") => {
    setDictationLang(nextLang);
    dictationLangRef.current = nextLang;
    if (liveActiveRef.current && speechRecRef.current) {
      try {
        speechRecRef.current.stop();
      } catch {
        // onend restarts cleanly with the new language while keeping buffered words
      }
    }
  };

  const contextQuickPrompts = useMemo(() => {
    if (currentTab === "outreach") {
      return [
        "ইমেইল বডিটা আরও ছোট করে দাও, কোনো লিংক দিও না",
        "এই কোম্পানির ইমেইল ও মালিকের নাম স্ক্যান করে বের করো",
        "এই লিডকে Gmail-এ মেইল পাঠাও",
        "বকেয়া ফলো-আপ লিডগুলো কিউতে লোড করো",
        "পরের লিডে যাও",
      ];
    }
    if (currentTab === "pipeline") {
      return [
        "No Email Yet লিডগুলোর স্ক্যান শুরু করো",
        "Email Found Only সেকশন দেখাও",
        "Update Email Found সিঙ্ক করো",
        "সব লিড CSV এক্সপোর্ট করো",
        "আজকের রিপোর্ট পড়ে শোনাও",
      ];
    }
    if (currentTab === "templates") {
      return [
        "রেস্টুরেন্টের জন্য একটি ছোট ৩ লাইনের হুক টেমপ্লেট বানাও",
        "Outreach সেকশনে যাও",
      ];
    }
    return [
      "Orlando-তে ছোট রেস্টুরেন্ট লিড সার্চ করো",
      "সার্চের সব রেজাল্ট Pipeline-এ সেভ করো",
      "আজকের কাজের রিপোর্ট পড়ে শোনাও",
      "Outreach-এ নিয়ে চলো",
    ];
  }, [currentTab]);

  if (!open) return null;

  return (
    <div
      className="fixed bottom-16 lg:bottom-5 right-3 sm:right-5 z-50 w-[calc(100vw-1.5rem)] sm:w-[445px] max-h-[84vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
      role="dialog"
      aria-label="Voice & AI Command Agent"
    >
      {/* Top Header */}
      <div className="px-4 py-3 bg-slate-900 text-white flex items-center justify-between gap-2 shrink-0">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-indigo-400 shrink-0" />
            <h2 className="text-sm font-bold tracking-tight truncate">
              AI Voice &amp; Command Agent
            </h2>
          </div>
          <p className="text-[11px] text-slate-400 truncate mt-0.5">
            লিখে ও মুখে কথা বলবে · Voice {speakReplies ? "ON" : "Muted"} · {currentTab}
          </p>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              const next = !speakReplies;
              setSpeakReplies(next);
              if (!next) stopSpeaking();
            }}
            title={speakReplies ? "Mute voice replies" : "Turn voice replies ON"}
            className={`px-2 py-1 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1 transition cursor-pointer ${
              speakReplies
                ? "bg-indigo-600 text-white"
                : "text-slate-400 hover:text-white bg-slate-800"
            }`}
          >
            {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{speakReplies ? "Voice ON" : "Muted"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              stopSpeaking();
              onClose();
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            aria-label="Close AI Agent"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Voice Settings & Live Speaking Bar */}
      <div className="px-3.5 py-2 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-[11px] shrink-0">
        <div className="flex items-center gap-1.5">
          <select
            value={voiceEngine}
            onChange={(e) => setVoiceEngine(e.target.value as "instant" | "gemini")}
            aria-label="Voice speed mode"
            title="Instant Voice speaks immediately (<50ms); HD Gemini synthesizes neural studio voice"
            className="bg-white border border-slate-200 rounded-md px-1.5 py-0.5 text-[11px] font-semibold text-indigo-700"
          >
            <option value="instant">⚡ Instant Voice</option>
            <option value="gemini">✨ HD Gemini</option>
          </select>
          {voiceEngine === "gemini" && (
            <select
              id="agent-voice-select"
              value={voiceName}
              onChange={(e) => setVoiceName(e.target.value as AgentVoiceName)}
              className="bg-white border border-slate-200 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-800"
            >
              {VOICE_OPTIONS.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {supportsBrowserSpeech && (
            <div className="flex items-center gap-1">
              <Clock className="w-3 h-3 text-slate-500" />
              <select
                value={livePauseWaitSec}
                onChange={(e) => setLivePauseWaitSec(Number(e.target.value) as 1.5 | 2 | 2.5 | 3 | 5 | 0)}
                title="Live Mic pause wait time before auto-sending"
                aria-label="Live Mic pause wait time"
                className="bg-white border border-slate-200 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-slate-800"
              >
                <option value={1.5}>Wait 1.5s</option>
                <option value={2}>Wait 2s</option>
                <option value={2.5}>Wait 2.5s</option>
                <option value={3}>Wait 3s</option>
                <option value={5}>Wait 5s</option>
                <option value={0}>Manual Send</option>
              </select>
            </div>
          )}

          <label
            className="inline-flex items-center gap-1 text-slate-700 font-medium cursor-pointer select-none"
            title="OFF thakle voice theke lekha box-e asbe, check kore Run chapben"
          >
            <input
              type="checkbox"
              checked={autoSendVoice}
              onChange={(e) => setAutoSendVoice(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Auto-Send</span>
          </label>

          <label className="inline-flex items-center gap-1 text-slate-700 font-medium cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoHandsFree}
              onChange={(e) => setAutoHandsFree(e.target.checked)}
              className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
            />
            <span>Auto-Talk</span>
          </label>
        </div>
      </div>

      {(isSpeaking || synthesizingVoice) && (
        <div className="px-3.5 py-2 bg-indigo-50 border-b border-indigo-200 flex items-center justify-between gap-2 text-xs text-indigo-900 shrink-0">
          <div className="flex items-center gap-2 font-medium">
            <AudioLines className="w-4 h-4 text-indigo-600 animate-pulse shrink-0" />
            <span>
              {synthesizingVoice ? "Preparing natural voice..." : "Agent is speaking aloud..."}
            </span>
          </div>
          <button
            type="button"
            onClick={stopSpeaking}
            className="px-2.5 py-0.5 rounded-md bg-white border border-indigo-200 hover:bg-rose-50 hover:text-rose-700 text-[11px] font-semibold cursor-pointer"
          >
            Stop Voice
          </button>
        </div>
      )}

      {/* Conversation History */}
      <div className="flex-1 overflow-y-auto p-3.5 space-y-3 bg-slate-50/70 min-h-[210px]">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex flex-col ${
              msg.role === "user" ? "items-end" : "items-start"
            }`}
          >
            <div
              className={`max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed ${
                msg.role === "user"
                  ? "bg-indigo-600 text-white"
                  : msg.isError
                    ? "bg-rose-50 border border-rose-200 text-rose-800"
                    : "bg-white border border-slate-200 text-slate-800"
              }`}
            >
              <p className="whitespace-pre-wrap">{msg.text}</p>
              {msg.matchedLeadsPreview && msg.matchedLeadsPreview.items.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-100 space-y-1.5">
                  <p className="text-[10px] font-bold uppercase tracking-wide text-indigo-700">
                    Matched ({msg.matchedLeadsPreview.totalCount}): {msg.matchedLeadsPreview.label}
                  </p>
                  <div className="space-y-1 max-h-40 overflow-y-auto pr-1">
                    {msg.matchedLeadsPreview.items.map((item) => (
                      <div
                        key={item.id}
                        className="bg-slate-50 border border-slate-200/80 rounded-lg px-2 py-1.5 text-[11px] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{item.companyName}</p>
                          <p className="text-[10px] text-slate-500 truncate">
                            {item.city}, {item.state}
                            {item.email ? ` · ${item.email}` : ""}
                          </p>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          {item.linkedinUrl && safeHttpUrl(item.linkedinUrl) && (
                            <a
                              href={safeHttpUrl(item.linkedinUrl)!}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-1.5 py-0.5 rounded bg-sky-50 border border-sky-200 text-sky-700 hover:bg-sky-100 text-[10px] font-semibold inline-flex items-center gap-0.5"
                            >
                              <span>LinkedIn</span>
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {msg.executedSteps && msg.executedSteps.length > 0 && (
                <div className="mt-2 pt-2 border-t border-slate-100 space-y-1">
                  {msg.executedSteps.map((step, idx) => (
                    <div
                      key={idx}
                      className="flex items-start gap-1.5 text-[11px] font-medium text-emerald-700"
                    >
                      <Check className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>{step}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 mt-1 px-1">
              <span className="text-[10px] text-slate-400 tabular-nums">
                {msg.role === "user" ? "You" : "Agent"} · {msg.timestamp}
              </span>
              {msg.role === "assistant" && !msg.isError && (
                <button
                  type="button"
                  onClick={() => {
                    unlockBrowserAudio();
                    void speakReplyWithGemini(msg.text, { force: true });
                  }}
                  title="Listen aloud"
                  className="text-[10px] font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Play className="w-2.5 h-2.5 fill-current" />
                  <span>Listen</span>
                </button>
              )}
            </div>
          </div>
        ))}

        {(processing || transcribingAudio) && (
          <div className="flex items-center gap-2 text-xs text-slate-600 bg-white border border-slate-200 rounded-xl px-3.5 py-2.5 w-fit">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
            <span>
              {transcribingAudio ? "আপনার কথা শুনছি..." : "কাজ করা হচ্ছে..."}
            </span>
          </div>
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Contextual Prompt Shortcuts */}
      <div className="px-3 py-2 border-t border-slate-100 bg-white flex gap-1.5 overflow-x-auto shrink-0">
        {contextQuickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={processing || transcribingAudio}
            onClick={() => void runCommand(prompt, false)}
            className="shrink-0 px-2.5 py-1 rounded-md border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:border-indigo-200 hover:text-indigo-700 text-[11px] font-medium text-slate-700 transition cursor-pointer whitespace-nowrap"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Voice Controls & Input Composer */}
      <div className="p-3 border-t border-slate-200 bg-white space-y-2.5 shrink-0">
        {voiceError && (
          <div className="bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5 text-[11px] text-rose-800 flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{voiceError}</span>
            </span>
            <button
              type="button"
              onClick={() => setVoiceError(null)}
              className="text-rose-600 hover:text-rose-900 cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}

        {pendingVoiceReview && !liveDictating && inputText.trim() && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-2.5 py-1.5 text-[11px] text-emerald-900 flex items-center justify-between gap-2">
            <span className="truncate font-medium">
              শুনেছি: ঠিক থাকলে <strong>Run</strong> চাপুন, বা দরকার হলে এডিট করুন।
            </span>
            <button
              type="button"
              onClick={() => {
                setInputText("");
                setPendingVoiceReview(false);
              }}
              className="text-emerald-700 hover:text-rose-700 font-semibold shrink-0 cursor-pointer"
            >
              Clear
            </button>
          </div>
        )}

        {liveDictating && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="flex items-center gap-1.5 font-semibold text-indigo-950 min-w-0">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse shrink-0" />
                <span className="truncate">
                  {liveTimerPaused
                    ? "Timer Hold করা আছে, কথা চালিয়ে যান"
                    : livePauseWaitSec === 0
                      ? "শুনছি, কথা শেষে Send Now চাপুন"
                      : !liveHasSpeech
                        ? `Live Mic চালু, কথা শুরু করুন (${livePauseWaitSec}s বিরতি সাপোর্ট)`
                        : liveCountdownSec !== null
                          ? `বিরতি: ${liveCountdownSec}s পর অটো-সেন্ড (আরও বললে যোগ হবে)`
                          : `শুনছি, থামলে ${livePauseWaitSec}s অপেক্ষা করবে`}
                </span>
              </div>
              <button
                type="button"
                onClick={() => cancelLiveDictation(true)}
                className="text-slate-500 hover:text-rose-700 p-0.5 cursor-pointer shrink-0"
                title="Stop Live Mic and keep text"
                aria-label="Stop Live Mic"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            {liveHasSpeech && livePauseWaitSec > 0 && !liveTimerPaused && liveCountdownSec !== null && (
              <div className="w-full h-1.5 bg-indigo-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-200"
                  style={{
                    width: `${Math.min(100, Math.max(0, (liveCountdownSec / livePauseWaitSec) * 100))}%`,
                  }}
                />
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5">
                {livePauseWaitSec > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => extendLiveGraceSeconds(3)}
                      className="px-2 py-1 rounded bg-white border border-indigo-200 hover:bg-indigo-100 text-[11px] font-semibold text-indigo-800 cursor-pointer"
                    >
                      +3s সময় নিন
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveTimerPaused((p) => {
                          const next = !p;
                          if (!next) liveLastSpeechAtRef.current = Date.now();
                          return next;
                        });
                      }}
                      className={`px-2 py-1 rounded border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer ${
                        liveTimerPaused
                          ? "bg-amber-100 border-amber-300 text-amber-900"
                          : "bg-white border-indigo-200 text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      <Pause className="w-3 h-3" />
                      {liveTimerPaused ? "Resume Timer" : "Hold Timer"}
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => cancelLiveDictation(false)}
                  className="px-2 py-1 rounded bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 text-[11px] font-semibold text-slate-600 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={!joinSpeechParts(liveFinalBufferRef.current, liveInterimBufferRef.current).trim()}
                  onClick={() => finishLiveDictationAndSend(true)}
                  className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Send className="w-3 h-3" />
                  Send Now
                </button>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {!recordingGeminiVoice ? (
              <button
                type="button"
                disabled={processing || transcribingAudio}
                onClick={startGeminiVoiceRecording}
                className="px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-indigo-600 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                title="Record voice in Bangla, Banglish, or English"
              >
                <Mic className="w-3.5 h-3.5 text-indigo-300" />
                কথা বলুন (Voice)
              </button>
            ) : (
              <button
                type="button"
                onClick={stopGeminiVoiceRecording}
                className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap tabular-nums"
              >
                <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                <Square className="w-3 h-3 fill-current" />
                Stop &amp; Send ({String(Math.floor(recordSeconds / 60)).padStart(2, "0")}:
                {String(recordSeconds % 60).padStart(2, "0")})
              </button>
            )}

            {supportsBrowserSpeech && (
              <button
                type="button"
                disabled={processing || transcribingAudio || recordingGeminiVoice}
                onClick={() => (liveDictating ? finishLiveDictationAndSend() : startBrowserDictation())}
                className={`px-2.5 py-1.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                  liveDictating
                    ? "bg-indigo-600 border-indigo-600 text-white"
                    : "bg-white border-slate-200 text-slate-700 hover:bg-slate-50"
                }`}
                title={`Live Mic with ${livePauseWaitSec || "manual"}s pause wait & continuous phrase append`}
              >
                <Radio className="w-3.5 h-3.5" />
                {liveDictating
                  ? liveCountdownSec !== null
                    ? `Send (${liveCountdownSec}s)`
                    : "Stop Mic"
                  : "Live Mic"}
              </button>
            )}
          </div>

          {supportsBrowserSpeech && (
            <select
              value={dictationLang}
              onChange={(e) => handleDictationLangChange(e.target.value as "bn-BD" | "en-US")}
              className="bg-slate-50 border border-slate-200 rounded-md px-2 py-1 text-[11px] font-medium text-slate-700"
              aria-label="Live dictation language"
            >
              <option value="bn-BD">বাংলা</option>
              <option value="en-US">English</option>
            </select>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (liveDictating) {
              finishLiveDictationAndSend(true);
            } else {
              void runCommand(inputText, false);
            }
          }}
          className="flex items-end gap-2"
        >
          <textarea
            ref={inputRef}
            rows={2}
            value={inputText}
            onChange={(e) => {
              setInputText(e.target.value);
              if (pendingVoiceReview && !e.target.value.trim()) {
                setPendingVoiceReview(false);
              }
              if (liveDictating) {
                liveFinalBufferRef.current = e.target.value;
                liveInterimBufferRef.current = "";
                liveLastSpeechAtRef.current = Date.now();
                setLiveHasSpeech(Boolean(e.target.value.trim()));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                if (liveDictating) {
                  finishLiveDictationAndSend(true);
                } else {
                  void runCommand(inputText, false);
                }
              }
            }}
            placeholder="কথা বলুন বা লিখুন (যেমন: এই ইমেইলটা ছোট করো, সেভ করো, বা মেইল পাঠাও)..."
            className="flex-1 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-none"
          />
          <button
            type="submit"
            disabled={!inputText.trim() || processing || transcribingAudio}
            className="h-[52px] px-3.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition cursor-pointer shrink-0"
            aria-label="Run AI Command"
          >
            <Send className="w-3.5 h-3.5" />
            Run
          </button>
        </form>
      </div>
    </div>
  );
}

export default React.memo(VoiceAgentDrawer);
