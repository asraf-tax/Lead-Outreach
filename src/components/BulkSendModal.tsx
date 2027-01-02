import React, { useState, useMemo, useRef, useEffect } from "react";
import { Lead, LeadStatus, OutreachActivity, SenderProfile, Template } from "../types";
import { hasLeadEmail } from "../utils/leadIntel";
import { buildUniqueShortEmail, isCpaOrTaxFirm } from "../utils/outreachChannels";
import { formatSubjectAndBody, isLikelyCorruptedEmail, stripAiDashesAndTone } from "../utils/deliverability";
import {
  X,
  Send,
  Loader2,
  Check,
  AlertCircle,
  Pause,
  Play,
  Square,
  RefreshCw,
  Eye,
  Sparkles,
  Search,
} from "lucide-react";

type BulkItemStatus = "pending" | "sending" | "sent" | "failed" | "skipped";

interface PreparedEmail {
  subject: string;
  body: string;
  isAi: boolean;
}

interface BulkSendModalProps {
  open: boolean;
  onClose: () => void;
  leads: Lead[];
  senderProfile: SenderProfile;
  selectedTemplate: Template;
  hasGmailAccess: boolean;
  gmailSenderEmail?: string | null;
  onConnectGmail?: (hintEmail?: string) => Promise<string | null>;
  onSendEmailViaGmail: (params: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }) => Promise<{ id: string; threadId?: string }>;
  onSaveActivity: (activity: Omit<OutreachActivity, "updatedAt">) => Promise<void>;
  onUpdateLeadStatus: (id: string, status: LeadStatus) => void;
  onNotify?: (msg: string, durationMs?: number) => void;
}

const VALID_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_BATCH = 25;

export default function BulkSendModal({
  open,
  onClose,
  leads,
  senderProfile,
  selectedTemplate,
  hasGmailAccess,
  gmailSenderEmail = null,
  onConnectGmail,
  onSendEmailViaGmail,
  onSaveActivity,
  onUpdateLeadStatus,
  onNotify,
}: BulkSendModalProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [industryFilter, setIndustryFilter] = useState("All");
  const [locationFilter, setLocationFilter] = useState("All");
  const [unsentOnly, setUnsentOnly] = useState(true);
  const [pitchStyle, setPitchStyle] = useState<"diagnostic" | "proof_led" | "ultra_short">("diagnostic");
  const [sequenceStep, setSequenceStep] = useState<"day1" | "day3" | "day7" | "day14">("day1");
  const [delaySeconds, setDelaySeconds] = useState<5 | 10 | 15 | 20>(10);
  const [variantNonce, setVariantNonce] = useState(1);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, PreparedEmail>>({});
  const [previewLeadId, setPreviewLeadId] = useState<string | null>(null);
  const [rewritingId, setRewritingId] = useState<string | null>(null);

  const [statuses, setStatuses] = useState<Record<string, BulkItemStatus>>({});
  const [errorsById, setErrorsById] = useState<Record<string, string>>({});
  const [isSending, setIsSending] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [countdownSec, setCountdownSec] = useState<number | null>(null);
  const [summaryBanner, setSummaryBanner] = useState<string | null>(null);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const stopRef = useRef(false);
  const pauseRef = useRef(false);

  const emailValidLeads = useMemo(
    () =>
      leads.filter((l) => {
        const em = String(l.email || "").trim();
        return (
          hasLeadEmail(l) &&
          VALID_EMAIL_RE.test(em) &&
          !isLikelyCorruptedEmail(em, { website: l.website, companyName: l.companyName })
        );
      }),
    [leads]
  );

  const industryOptions = useMemo(() => {
    const counts = new Map<string, number>();
    emailValidLeads.forEach((l) => {
      if (unsentOnly && l.status !== LeadStatus.DRAFT) return;
      const spec = (l.specialty || "Other").trim();
      counts.set(spec, (counts.get(spec) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [emailValidLeads, unsentOnly]);

  const locationOptions = useMemo(() => {
    const counts = new Map<string, number>();
    emailValidLeads.forEach((l) => {
      if (unsentOnly && l.status !== LeadStatus.DRAFT) return;
      if (industryFilter !== "All" && (l.specialty || "Other").trim() !== industryFilter) return;
      const loc = [l.city, l.state].filter(Boolean).join(", ").trim();
      if (loc) counts.set(loc, (counts.get(loc) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [emailValidLeads, unsentOnly, industryFilter]);

  const eligibleLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return emailValidLeads.filter((l) => {
      if (unsentOnly && l.status !== LeadStatus.DRAFT) return false;
      if (industryFilter !== "All" && (l.specialty || "Other").trim() !== industryFilter) return false;
      const loc = [l.city, l.state].filter(Boolean).join(", ").trim();
      if (locationFilter !== "All" && loc !== locationFilter) return false;
      if (q) {
        const hay = `${l.companyName} ${l.ownerName || ""} ${l.email} ${l.city} ${l.state} ${l.specialty}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [emailValidLeads, unsentOnly, industryFilter, locationFilter, searchQuery]);

  const buildDraftForLead = (lead: Lead, index: number, nonce: number): PreparedEmail => {
    const unique = buildUniqueShortEmail(lead, senderProfile, {
      step: sequenceStep,
      style: pitchStyle,
      variationSeed: `bulk_${nonce}_${index}_${lead.id}`,
    });
    return {
      subject: stripAiDashesAndTone(unique.subject),
      body: stripAiDashesAndTone(unique.body),
      isAi: false,
    };
  };

  // Initialize selection and fresh unique emails when modal opens
  useEffect(() => {
    if (!open) return;
    stopRef.current = false;
    pauseRef.current = false;
    setIsSending(false);
    setIsPaused(false);
    setCountdownSec(null);
    setGlobalError(null);
    setSummaryBanner(null);
    setStatuses({});
    setErrorsById({});

    const validPool = leads.filter(
      (l) => hasLeadEmail(l) && VALID_EMAIL_RE.test(String(l.email || "").trim())
    );
    const unsentPool = validPool.filter((l) => l.status === LeadStatus.DRAFT);
    const initialPool = (unsentPool.length > 0 ? unsentPool : validPool).slice(0, 15);
    setIndustryFilter("All");
    setLocationFilter("All");
    setSearchQuery("");
    setUnsentOnly(unsentPool.length > 0);
    setSelectedIds(initialPool.map((l) => l.id));

    const initialDrafts: Record<string, PreparedEmail> = {};
    validPool.forEach((lead, idx) => {
      initialDrafts[lead.id] = buildDraftForLead(lead, idx, variantNonce);
    });
    setDrafts(initialDrafts);
    setPreviewLeadId(initialPool[0]?.id || validPool[0]?.id || null);
  }, [open]);

  // Rebuild non-AI drafts when user changes style/step/nonce
  const regenerateAllDrafts = (nextNonce = variantNonce + 1, nextStyle = pitchStyle, nextStep = sequenceStep) => {
    setVariantNonce(nextNonce);
    const validPool = leads.filter(
      (l) => hasLeadEmail(l) && VALID_EMAIL_RE.test(String(l.email || "").trim())
    );
    setDrafts((prev) => {
      const next: Record<string, PreparedEmail> = { ...prev };
      validPool.forEach((lead, idx) => {
        const unique = buildUniqueShortEmail(lead, senderProfile, {
          step: nextStep,
          style: nextStyle,
          variationSeed: `bulk_${nextNonce}_${idx}_${lead.id}`,
        });
        next[lead.id] = {
          subject: stripAiDashesAndTone(unique.subject),
          body: stripAiDashesAndTone(unique.body),
          isAi: false,
        };
      });
      return next;
    });
  };

  const toggleLead = (id: string) => {
    if (isSending) return;
    setSelectedIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= MAX_BATCH) {
        setGlobalError(`For Gmail safety, select up to ${MAX_BATCH} contacts per batch.`);
        return prev;
      }
      setGlobalError(null);
      return [...prev, id];
    });
  };

  const selectTopN = (count: number) => {
    if (isSending) return;
    const capped = Math.min(count, MAX_BATCH);
    const nextIds = eligibleLeads.slice(0, capped).map((l) => l.id);
    setSelectedIds(nextIds);
    setGlobalError(null);
    if (nextIds.length > 0 && !nextIds.includes(previewLeadId || "")) {
      setPreviewLeadId(nextIds[0]);
    }
  };

  const handleRewriteSingleWithAi = async (lead: Lead) => {
    setRewritingId(lead.id);
    setGlobalError(null);
    try {
      const res = await fetch("/api/outreach/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead,
          template: selectedTemplate,
          senderProfile,
          variationSeed: `bulk_ai_${Date.now()}_${lead.id}`,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Could not rewrite email.");
      const raw = String(data.emailDraft || "");
      const lines = raw.split("\n");
      let nextSub = drafts[lead.id]?.subject || `Quick question for ${lead.companyName}`;
      let nextBody = raw;
      if (lines[0]?.toLowerCase().startsWith("subject:")) {
        nextSub = lines[0].slice(8).trim();
        nextBody = lines.slice(1).join("\n").trim();
      }
      setDrafts((prev) => ({
        ...prev,
        [lead.id]: {
          subject: stripAiDashesAndTone(nextSub),
          body: stripAiDashesAndTone(nextBody),
          isAi: !data.isDemoMode,
        },
      }));
    } catch (err: unknown) {
      setGlobalError(err instanceof Error ? err.message : "Could not rewrite with AI.");
    } finally {
      setRewritingId(null);
    }
  };

  const waitWithPause = async (seconds: number) => {
    for (let s = seconds; s > 0; s -= 1) {
      if (stopRef.current) return;
      setCountdownSec(s);
      let elapsed = 0;
      while (elapsed < 1000) {
        if (stopRef.current) return;
        if (!pauseRef.current) {
          await new Promise((r) => setTimeout(r, 200));
          elapsed += 200;
        } else {
          await new Promise((r) => setTimeout(r, 200));
        }
      }
    }
    setCountdownSec(null);
  };

  const handleStartBulkSend = async () => {
    const queueLeads = selectedIds
      .map((id) => leads.find((l) => l.id === id))
      .filter((l): l is Lead => Boolean(l && hasLeadEmail(l) && VALID_EMAIL_RE.test(String(l.email || "").trim())));

    if (queueLeads.length === 0) {
      setGlobalError("Please select at least 1 lead with a valid email.");
      return;
    }

    setGlobalError(null);
    setSummaryBanner(null);

    if (!hasGmailAccess && onConnectGmail) {
      const token = await onConnectGmail();
      if (!token) {
        setGlobalError("Please connect Gmail sending permission first.");
        return;
      }
    }

    stopRef.current = false;
    pauseRef.current = false;
    setIsSending(true);
    setIsPaused(false);

    const initialMap: Record<string, BulkItemStatus> = {};
    queueLeads.forEach((l) => {
      initialMap[l.id] = statuses[l.id] === "sent" ? "sent" : "pending";
    });
    setStatuses((prev) => ({ ...prev, ...initialMap }));

    let sentCount = 0;
    let failCount = 0;

    for (let i = 0; i < queueLeads.length; i += 1) {
      if (stopRef.current) break;

      while (pauseRef.current && !stopRef.current) {
        await new Promise((r) => setTimeout(r, 250));
      }
      if (stopRef.current) break;

      const lead = queueLeads[i];
      if (statuses[lead.id] === "sent") continue;

      const emailObj = drafts[lead.id] || buildDraftForLead(lead, i, variantNonce);
      const cleanSub = stripAiDashesAndTone(emailObj.subject).trim();
      const cleanBody = stripAiDashesAndTone(emailObj.body).trim();
      const toEmail = String(lead.email || "").trim();
      const emailErr = isLikelyCorruptedEmail(toEmail, {
        website: lead.website,
        companyName: lead.companyName,
      });
      if (emailErr) {
        failCount += 1;
        setStatuses((prev) => ({ ...prev, [lead.id]: "failed" }));
        setErrorsById((prev) => ({ ...prev, [lead.id]: emailErr }));
        continue;
      }

      setPreviewLeadId(lead.id);
      setStatuses((prev) => ({ ...prev, [lead.id]: "sending" }));

      try {
        await onSendEmailViaGmail({
          to: toEmail,
          subject: cleanSub,
          body: cleanBody,
          replyTo: senderProfile.senderEmail || undefined,
        });

        await onSaveActivity({
          id: `draft_${lead.id}`,
          leadId: lead.id,
          companyName: lead.companyName,
          templateId: selectedTemplate?.id || "bulk_unique_email",
          emailDraft: formatSubjectAndBody(cleanSub, cleanBody),
          linkedinDraft: "",
        });

        if (lead.status === LeadStatus.DRAFT) {
          onUpdateLeadStatus(lead.id, LeadStatus.SENT);
        }

        setStatuses((prev) => ({ ...prev, [lead.id]: "sent" }));
        sentCount += 1;
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err || "Send failed");
        failCount += 1;
        setStatuses((prev) => ({ ...prev, [lead.id]: "failed" }));
        setErrorsById((prev) => ({ ...prev, [lead.id]: msg }));
        if (msg === "GMAIL_AUTH_REQUIRED") {
          setGlobalError("Gmail permission expired. Reconnect Gmail and resume.");
          break;
        }
      }

      const hasMore = i < queueLeads.length - 1;
      if (hasMore && !stopRef.current) {
        await waitWithPause(delaySeconds);
      }
    }

    setCountdownSec(null);
    setIsSending(false);
    setIsPaused(false);
    const doneMsg = stopRef.current
      ? `Stopped. ${sentCount} sent, ${failCount} failed.`
      : `Batch complete. ${sentCount} unique email${sentCount === 1 ? "" : "s"} sent${failCount ? `, ${failCount} failed` : ""}.`;
    setSummaryBanner(doneMsg);
    onNotify?.(doneMsg, 5000);
  };

  const sentInSelection = selectedIds.filter((id) => statuses[id] === "sent").length;
  const failedInSelection = selectedIds.filter((id) => statuses[id] === "failed").length;
  const previewLead = leads.find((l) => l.id === previewLeadId) || null;
  const previewDraft = previewLead ? drafts[previewLead.id] : null;
  const progressPct =
    selectedIds.length > 0
      ? Math.round(((sentInSelection + failedInSelection) / selectedIds.length) * 100)
      : 0;

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/55 flex items-center justify-center p-2 sm:p-4"
      onClick={() => !isSending && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label="Bulk Send Unique Emails"
    >
      <div
        className="bg-white border border-slate-200 rounded-xl w-full max-w-5xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 flex items-start justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-sm sm:text-base font-bold text-slate-900 flex items-center gap-2">
              <Send className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>Bulk Send Unique Emails (1-Click, Safe Delay)</span>
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Filter by industry &amp; location, then pick 10-20 leads. CPA/Tax firms get client-file support pitches; other businesses get EA-backed bookkeeping, payroll &amp; tax prep pitches.
            </p>
          </div>
          <button
            type="button"
            disabled={isSending}
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 disabled:opacity-40 p-1 cursor-pointer"
            aria-label="Close bulk send modal"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Settings Toolbar */}
        <div className="px-4 sm:px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              disabled={isSending}
              onClick={() => selectTopN(10)}
              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
            >
              Pick 10
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => selectTopN(15)}
              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
            >
              Pick 15
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => selectTopN(20)}
              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:border-indigo-300 text-slate-700 font-semibold cursor-pointer disabled:opacity-50"
            >
              Pick 20
            </button>
            <button
              type="button"
              disabled={isSending}
              onClick={() => setSelectedIds([])}
              className="px-2 py-1 rounded-md text-slate-500 hover:text-rose-700 font-medium cursor-pointer disabled:opacity-50"
            >
              Clear
            </button>
            <label className="inline-flex items-center gap-1.5 ml-1 text-slate-700 font-medium cursor-pointer select-none">
              <input
                type="checkbox"
                disabled={isSending}
                checked={unsentOnly}
                onChange={(e) => setUnsentOnly(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              Unsent only
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              disabled={isSending}
              value={sequenceStep}
              onChange={(e) => {
                const next = e.target.value as "day1" | "day3" | "day7" | "day14";
                setSequenceStep(next);
                regenerateAllDrafts(variantNonce + 1, pitchStyle, next);
              }}
              className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs font-medium text-slate-700"
              aria-label="Sequence step"
            >
              <option value="day1">Day 1 Intro</option>
              <option value="day3">Day 3 Follow-Up</option>
              <option value="day7">Day 7 Value Bump</option>
              <option value="day14">Day 14 Closing</option>
            </select>
            <select
              disabled={isSending}
              value={pitchStyle}
              onChange={(e) => {
                const next = e.target.value as "diagnostic" | "proof_led" | "ultra_short";
                setPitchStyle(next);
                regenerateAllDrafts(variantNonce + 1, next, sequenceStep);
              }}
              className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs font-medium text-slate-700"
              aria-label="Pitch style"
            >
              <option value="diagnostic">Balanced</option>
              <option value="proof_led">Proof-Led</option>
              <option value="ultra_short">Ultra-Short</option>
            </select>
            <select
              disabled={isSending}
              value={delaySeconds}
              onChange={(e) => setDelaySeconds(Number(e.target.value) as 5 | 10 | 15 | 20)}
              className="bg-white border border-slate-200 rounded-md px-2 py-1 text-xs font-semibold text-indigo-700"
              title="Safe gap between each sent email"
              aria-label="Safe send delay"
            >
              <option value={5}>5s gap</option>
              <option value={10}>10s gap (Safe)</option>
              <option value={15}>15s gap (Safer)</option>
              <option value={20}>20s gap (Slow)</option>
            </select>
            <button
              type="button"
              disabled={isSending}
              onClick={() => regenerateAllDrafts()}
              className="px-2.5 py-1 rounded-md bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className="w-3 h-3" />
              Shuffle Variants
            </button>
          </div>
        </div>

        {/* Progress / Notice */}
        {(isSending || summaryBanner || globalError) && (
          <div className="px-4 sm:px-5 py-2 border-b border-slate-200 space-y-1.5 shrink-0">
            {globalError && (
              <div className="flex items-center gap-2 text-xs text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                <span>{globalError}</span>
              </div>
            )}
            {summaryBanner && (
              <div className="flex items-center gap-2 text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-1.5 font-medium">
                <Check className="w-3.5 h-3.5 shrink-0 text-emerald-600" />
                <span>{summaryBanner}</span>
              </div>
            )}
            {isSending && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold text-indigo-900 tabular-nums">
                  <span>
                    {isPaused
                      ? "Paused"
                      : countdownSec !== null
                        ? `Waiting ${countdownSec}s before next unique email...`
                        : "Sending unique emails via Gmail..."}
                  </span>
                  <span>
                    {sentInSelection} / {selectedIds.length} sent
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        )}

        {/* Body: Split List + Preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
          {/* Left: Selectable Contacts */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-col min-h-[200px] max-h-[38vh] lg:max-h-none overflow-hidden">
            <div className="p-2.5 border-b border-slate-100 space-y-2">
              <div className="grid grid-cols-2 gap-1.5">
                <select
                  disabled={isSending}
                  value={industryFilter}
                  onChange={(e) => {
                    setIndustryFilter(e.target.value);
                    setLocationFilter("All");
                  }}
                  className="bg-slate-50 border border-slate-200 rounded-md py-1 px-2 text-[11px] font-medium text-slate-700 truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-label="Filter by industry"
                >
                  <option value="All">All Industries</option>
                  {industryOptions.map(([ind, count]) => (
                    <option key={ind} value={ind}>
                      {ind} ({count})
                    </option>
                  ))}
                </select>
                <select
                  disabled={isSending}
                  value={locationFilter}
                  onChange={(e) => setLocationFilter(e.target.value)}
                  className="bg-slate-50 border border-slate-200 rounded-md py-1 px-2 text-[11px] font-medium text-slate-700 truncate focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  aria-label="Filter by location"
                >
                  <option value="All">All Locations</option>
                  {locationOptions.map(([loc, count]) => (
                    <option key={loc} value={loc}>
                      {loc} ({count})
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={`Search ${eligibleLeads.length} filtered leads...`}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
              {eligibleLeads.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500">
                  No eligible leads with valid email addresses match this filter.
                </div>
              ) : (
                eligibleLeads.map((lead) => {
                  const checked = selectedIds.includes(lead.id);
                  const st = statuses[lead.id];
                  const isPreview = previewLeadId === lead.id;
                  return (
                    <div
                      key={lead.id}
                      className={`px-3 py-2 flex items-center gap-2.5 text-xs transition ${
                        isPreview ? "bg-indigo-50/70" : "hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={isSending}
                        onChange={() => toggleLead(lead.id)}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 shrink-0 cursor-pointer"
                        aria-label={`Select ${lead.companyName}`}
                      />
                      <button
                        type="button"
                        onClick={() => setPreviewLeadId(lead.id)}
                        className="flex-1 min-w-0 text-left cursor-pointer"
                      >
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="font-semibold text-slate-900 truncate">
                            {lead.companyName}
                          </p>
                          <span
                            className={`text-[9px] font-bold px-1.5 py-0.5 rounded shrink-0 border ${
                              isCpaOrTaxFirm(lead)
                                ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                                : "bg-slate-100 text-slate-600 border-slate-200"
                            }`}
                          >
                            {isCpaOrTaxFirm(lead) ? "CPA" : "Biz"}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 truncate">
                          {lead.email}
                        </p>
                        <p className="text-[10px] text-slate-400 truncate">
                          {lead.specialty}{lead.city ? ` · ${lead.city}, ${lead.state}` : ""}
                        </p>
                        {errorsById[lead.id] && (
                          <p className="text-[10px] text-rose-600 truncate mt-0.5">
                            {errorsById[lead.id]}
                          </p>
                        )}
                      </button>
                      <div className="shrink-0 flex items-center gap-1">
                        {st === "sending" && <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />}
                        {st === "sent" && (
                          <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            Sent
                          </span>
                        )}
                        {st === "failed" && (
                          <span className="text-[10px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded">
                            Failed
                          </span>
                        )}
                        <button
                          type="button"
                          onClick={() => setPreviewLeadId(lead.id)}
                          className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                          title="Preview unique email"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Right: Live Unique Email Preview & Editor */}
          <div className="lg:col-span-7 flex flex-col overflow-y-auto p-4 space-y-3 bg-white">
            {previewLead && previewDraft ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <p className="text-xs font-bold text-slate-900 truncate">
                        Preview: {previewLead.companyName}
                      </p>
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 border ${
                          isCpaOrTaxFirm(previewLead)
                            ? "bg-indigo-50 text-indigo-700 border-indigo-200"
                            : "bg-emerald-50 text-emerald-700 border-emerald-200"
                        }`}
                      >
                        {isCpaOrTaxFirm(previewLead) ? "CPA Client Support" : "Direct Business Pitch"}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate">
                      To: {previewLead.email}
                      {previewLead.city ? ` · ${previewLead.city}, ${previewLead.state}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={isSending || rewritingId === previewLead.id}
                    onClick={() => void handleRewriteSingleWithAi(previewLead)}
                    className="px-2.5 py-1 rounded-md bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-700 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    {rewritingId === previewLead.id ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Sparkles className="w-3 h-3" />
                    )}
                    {rewritingId === previewLead.id ? "Rewriting..." : "AI Rewrite This"}
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-slate-600 block">
                    Unique Subject
                  </label>
                  <input
                    type="text"
                    disabled={isSending}
                    value={previewDraft.subject}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [previewLead.id]: { ...previewDraft, subject: e.target.value },
                      }))
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs sm:text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1 flex-1 flex flex-col">
                  <label className="text-[11px] font-semibold text-slate-600 block">
                    Unique Email Body
                  </label>
                  <textarea
                    rows={10}
                    disabled={isSending}
                    value={previewDraft.body}
                    onChange={(e) =>
                      setDrafts((prev) => ({
                        ...prev,
                        [previewLead.id]: { ...previewDraft, body: e.target.value },
                      }))
                    }
                    className="w-full flex-1 bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs sm:text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                  />
                </div>
              </>
            ) : (
              <div className="flex-1 flex items-center justify-center text-xs text-slate-400 p-8 text-center">
                Click any contact on the left to preview or edit their unique email.
              </div>
            )}
          </div>
        </div>

        {/* Footer Actions */}
        <div className="px-4 sm:px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <p className="text-xs font-medium text-slate-600 tabular-nums flex flex-wrap items-center gap-x-2 gap-y-1">
            <span>
              <strong className="text-slate-900">{selectedIds.length}</strong> selected ·{" "}
              <span>{delaySeconds}s safe gap</span>
            </span>
            {!hasGmailAccess ? (
              <span className="text-amber-700">· Gmail will ask to connect</span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-emerald-800">
                · From: <strong>{gmailSenderEmail || "Connected Gmail"}</strong>
                {onConnectGmail && !isSending && (
                  <button
                    type="button"
                    onClick={() => void onConnectGmail()}
                    className="text-indigo-700 hover:underline font-semibold cursor-pointer"
                  >
                    Switch
                  </button>
                )}
              </span>
            )}
          </p>

          <div className="flex items-center gap-2">
            {isSending ? (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const next = !pauseRef.current;
                    pauseRef.current = next;
                    setIsPaused(next);
                  }}
                  className="px-3 py-2 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {isPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  {isPaused ? "Resume" : "Pause"}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    stopRef.current = true;
                  }}
                  className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Square className="w-3 h-3 fill-current" />
                  Stop
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="button"
                  disabled={selectedIds.length === 0}
                  onClick={() => void handleStartBulkSend()}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Unique Emails ({selectedIds.length})
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
