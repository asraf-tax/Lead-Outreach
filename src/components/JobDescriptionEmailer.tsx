import React, { useState, useEffect, useMemo } from "react";
import { SenderProfile } from "../types";
import { ASRAF_DEFAULT_LINKS } from "../utils/outreachChannels";
import {
  formatSubjectAndBody,
  optimizeDraftForInbox,
  stripAiDashesAndTone,
} from "../utils/deliverability";
import {
  FileText,
  Sparkles,
  Loader2,
  Copy,
  Check,
  Mail,
  Send,
  Trash2,
  ClipboardPaste,
  History,
  Wand2,
  AlertCircle,
  Settings,
  X,
} from "lucide-react";

type JobPitchTone = "short" | "balanced" | "proposal";

interface JobPitchHistoryItem {
  id: string;
  createdAt: number;
  roleOrNeed: string;
  companyName: string;
  recipientEmail: string;
  matchedSkills: string[];
  subject: string;
  body: string;
  jobSnippet: string;
}

interface JobDescriptionEmailerProps {
  senderProfile: SenderProfile;
  onOpenSenderSettings: () => void;
  hasGmailAccess?: boolean;
  gmailSenderEmail?: string | null;
  onConnectGmail?: (hintEmail?: string) => Promise<string | null>;
  onDisconnectGmailSender?: () => Promise<void>;
  onSendEmailViaGmail?: (params: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }) => Promise<{ id: string; threadId?: string }>;
}

const HISTORY_STORAGE_KEY = "constructlead_job_mail_history_v1";

function loadHistory(): JobPitchHistoryItem[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.slice(0, 10) : [];
  } catch {
    return [];
  }
}

export default function JobDescriptionEmailer({
  senderProfile,
  onOpenSenderSettings,
  hasGmailAccess = false,
  gmailSenderEmail = null,
  onConnectGmail,
  onDisconnectGmailSender,
  onSendEmailViaGmail,
}: JobDescriptionEmailerProps) {
  const [jobDescription, setJobDescription] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [tone, setTone] = useState<JobPitchTone>("short");
  const [includeTaxMention, setIncludeTaxMention] = useState(true);
  const [includePortfolio, setIncludePortfolio] = useState(true);
  const [includeConsentQuestion, setIncludeConsentQuestion] = useState(false);

  const [generating, setGenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotaBanner, setQuotaBanner] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [roleOrNeed, setRoleOrNeed] = useState("");
  const [matchedSkills, setMatchedSkills] = useState<string[]>([]);
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [history, setHistory] = useState<JobPitchHistoryItem[]>(() => loadHistory());

  // Built-in Gmail send confirmation modal
  const [showSendModal, setShowSendModal] = useState(false);
  const [sendTo, setSendTo] = useState("");
  const [sendSubject, setSendSubject] = useState("");
  const [sendBody, setSendBody] = useState("");
  const [sendingGmail, setSendingGmail] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);

  const showNotice = (msg: string, durationMs = 2800) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((curr) => (curr === msg ? null : curr));
    }, durationMs);
  };

  useEffect(() => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(history.slice(0, 10)));
    } catch {
      // Ignore storage quota errors
    }
  }, [history]);

  const autoDetectEmailFromJd = (text: string) => {
    const match = text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    if (match && !recipientEmail.trim()) {
      setRecipientEmail(match[0]);
    }
  };

  const wordCount = useMemo(
    () => body.trim().split(/\s+/).filter(Boolean).length,
    [body]
  );

  const hasLongDash = useMemo(
    () => /[\u2014\u2013]/.test(`${subject} ${body}`),
    [subject, body]
  );

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (!text.trim()) {
        showNotice("Clipboard is empty.");
        return;
      }
      setJobDescription(text);
      autoDetectEmailFromJd(text);
      setErrorMsg(null);
      showNotice("Job description pasted.");
    } catch {
      showNotice("Could not read clipboard. Paste manually into the box.");
    }
  };

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleanJd = jobDescription.trim();
    if (cleanJd.length < 20) {
      setErrorMsg("Please paste a full job description (at least 20 characters).");
      return;
    }

    setGenerating(true);
    setErrorMsg(null);
    setQuotaBanner(null);

    try {
      const res = await fetch("/api/outreach/from-job", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobDescription: cleanJd,
          companyName: companyName.trim(),
          recipientName: recipientName.trim(),
          recipientEmail: recipientEmail.trim(),
          tone,
          includeTaxMention,
          includePortfolio,
          includeConsentQuestion,
          senderProfile,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || "Failed to generate email.");
      }

      const nextSubject = stripAiDashesAndTone(String(data.subject || ""));
      const nextBody = stripAiDashesAndTone(String(data.body || ""));
      const nextRole = String(data.roleOrNeed || "Bookkeeping & Tax Support");
      const nextCompany = String(data.companyName || companyName || "").trim();
      const nextEmail = String(data.detectedEmail || recipientEmail || "").trim();
      const nextSkills = Array.isArray(data.matchedSkills)
        ? data.matchedSkills.map((s: unknown) => String(s)).slice(0, 6)
        : [];

      setRoleOrNeed(nextRole);
      setMatchedSkills(nextSkills);
      setSubject(nextSubject);
      setBody(nextBody);
      if (nextCompany && !companyName.trim()) setCompanyName(nextCompany);
      if (nextEmail && !recipientEmail.trim()) setRecipientEmail(nextEmail);
      if (data.quotaMessage) setQuotaBanner(String(data.quotaMessage));

      const entry: JobPitchHistoryItem = {
        id: `jd_${Date.now()}`,
        createdAt: Date.now(),
        roleOrNeed: nextRole,
        companyName: nextCompany,
        recipientEmail: nextEmail,
        matchedSkills: nextSkills,
        subject: nextSubject,
        body: nextBody,
        jobSnippet: cleanJd.slice(0, 120),
      };
      setHistory((prev) => [entry, ...prev.filter((item) => item.subject !== nextSubject)].slice(0, 10));
      showNotice("Tailored email ready to review & send.");
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : "Could not generate email right now.");
    } finally {
      setGenerating(false);
    }
  };

  const handleCleanHumanCopy = () => {
    const cleaned = optimizeDraftForInbox(formatSubjectAndBody(subject, body));
    const lines = cleaned.split("\n");
    if (lines[0]?.toLowerCase().startsWith("subject:")) {
      setSubject(stripAiDashesAndTone(lines[0].slice(8)));
      setBody(stripAiDashesAndTone(lines.slice(1).join("\n").trim()));
    } else {
      setSubject(stripAiDashesAndTone(subject));
      setBody(stripAiDashesAndTone(cleaned));
    }
    showNotice("Cleaned punctuation & spam triggers.");
  };

  const copyText = async (text: string, key: string, label: string) => {
    if (!text.trim()) return;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
    showNotice(label);
  };

  const openSendModal = () => {
    setSendTo(recipientEmail.trim());
    setSendSubject(subject.trim() || `Re: ${roleOrNeed || "Bookkeeping & Tax Support"}`);
    setSendBody(body.trim());
    setSendError(null);
    setShowSendModal(true);
  };

  const handleConfirmSendGmail = async (e: React.FormEvent) => {
    e.preventDefault();
    const toClean = sendTo.trim();
    if (!toClean || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(toClean)) {
      setSendError("Please enter a valid recipient email address.");
      return;
    }
    if (!sendSubject.trim() || !sendBody.trim()) {
      setSendError("Subject and email body cannot be empty.");
      return;
    }
    if (!onSendEmailViaGmail) {
      setSendError("Gmail sending is not available right now. Use Copy or Mail App instead.");
      return;
    }

    setSendingGmail(true);
    setSendError(null);
    try {
      if (!hasGmailAccess && onConnectGmail) {
        const token = await onConnectGmail();
        if (!token) {
          setSendError("Please connect Gmail permission to send directly.");
          setSendingGmail(false);
          return;
        }
      }
      await onSendEmailViaGmail({
        to: toClean,
        subject: stripAiDashesAndTone(sendSubject),
        body: stripAiDashesAndTone(sendBody),
        replyTo: senderProfile.senderEmail || undefined,
      });
      setRecipientEmail(toClean);
      setShowSendModal(false);
      showNotice(`Email sent to ${toClean} via Gmail.`);
    } catch (err: unknown) {
      setSendError(err instanceof Error ? err.message : "Could not send email via Gmail.");
    } finally {
      setSendingGmail(false);
    }
  };

  const mailtoHref = useMemo(() => {
    if (!body.trim()) return "#";
    const to = encodeURIComponent(recipientEmail.trim());
    const s = encodeURIComponent(subject.trim());
    const b = encodeURIComponent(body.trim());
    return `mailto:${to}?subject=${s}&body=${b}`;
  }, [recipientEmail, subject, body]);

  const portfolioPreview = senderProfile.portfolioUrl || ASRAF_DEFAULT_LINKS.portfolioUrl;

  return (
    <div className="space-y-4">
      {/* Top Section Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 flex items-center gap-2">
            <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
            <span>Job Mail Generator</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
            Paste any job description from Upwork, LinkedIn, Indeed, Facebook, or email. Reads the key needs and writes a short, human email ready to send.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handlePasteFromClipboard}
            className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 font-semibold py-2 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ClipboardPaste className="w-3.5 h-3.5" />
            Paste
          </button>
          {jobDescription && (
            <button
              type="button"
              onClick={() => {
                setJobDescription("");
                setErrorMsg(null);
              }}
              className="bg-white hover:bg-rose-50 border border-slate-200 hover:border-rose-200 text-slate-600 hover:text-rose-700 font-semibold py-2 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear
            </button>
          )}
          <button
            type="button"
            onClick={onOpenSenderSettings}
            className="bg-white border border-slate-200 hover:border-indigo-300 hover:text-indigo-700 text-slate-700 font-semibold py-2 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Settings className="w-3.5 h-3.5" />
            Sender
          </button>
        </div>
      </div>

      {notice && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3.5 py-2 text-xs font-medium text-emerald-900 flex items-center gap-2">
          <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-start">
        {/* LEFT: Job Description Input */}
        <form
          onSubmit={handleGenerate}
          className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4"
        >
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="job-desc-input"
                className="text-xs font-semibold text-slate-800"
              >
                Job Description / Client Post *
              </label>
              <span className="text-[11px] text-slate-400 tabular-nums">
                {jobDescription.length} chars
              </span>
            </div>
            <textarea
              id="job-desc-input"
              rows={9}
              value={jobDescription}
              onChange={(e) => {
                setJobDescription(e.target.value);
                if (e.target.value.length > jobDescription.length + 10) {
                  autoDetectEmailFromJd(e.target.value);
                }
              }}
              placeholder="Paste the full job description here (tools required, duties, deadline, email to apply, etc.)..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 block">
                To Email (Optional)
              </label>
              <input
                type="email"
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="hiring@company.com"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 block">
                Hiring Name (Optional)
              </label>
              <input
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="e.g. Sarah"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-600 block">
                Company (Optional)
              </label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                placeholder="e.g. Apex Dental"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-[11px] font-semibold text-slate-600 block">Email Style</span>
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: "short", label: "Short Email", sub: "60-90 words" },
                  { id: "balanced", label: "Detailed", sub: "With bullets" },
                  { id: "proposal", label: "Proposal", sub: "Upwork / Gig" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTone(opt.id)}
                  className={`py-2 px-2 rounded-lg border text-center transition cursor-pointer ${
                    tone === opt.id
                      ? "bg-indigo-50 border-indigo-500 text-indigo-900"
                      : "bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100"
                  }`}
                >
                  <span className="text-xs font-semibold block leading-tight">{opt.label}</span>
                  <span className="text-[10px] text-slate-500 block mt-0.5">{opt.sub}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeTaxMention}
                onChange={(e) => setIncludeTaxMention(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Mention Tax Prep (under EA), Payroll &amp; Payroll Tax</span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includePortfolio}
                onChange={(e) => setIncludePortfolio(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span className="truncate">
                Include Portfolio Link ({portfolioPreview.replace(/^https?:\/\//i, "")})
              </span>
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeConsentQuestion}
                onChange={(e) => setIncludeConsentQuestion(e.target.checked)}
                className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
              <span>Mention consent &amp; data security (for US CPA / Tax firms)</span>
            </label>
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 bg-rose-50 border border-rose-200 rounded-lg p-3 text-xs text-rose-800">
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={generating || jobDescription.trim().length < 20}
            className="w-full bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2.5 px-4 rounded-lg text-sm flex items-center justify-center gap-2 transition cursor-pointer"
          >
            {generating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Reading job description &amp; writing mail...
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                Read &amp; Generate Ready Email
              </>
            )}
          </button>
        </form>

        {/* RIGHT: Generated Email Output */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
          {!body && !generating ? (
            <div className="py-12 px-4 text-center space-y-2 border border-dashed border-slate-200 rounded-xl bg-slate-50/70">
              <Mail className="w-8 h-8 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-700">
                Your tailored email will appear here
              </p>
              <p className="text-xs text-slate-500 max-w-sm mx-auto leading-relaxed">
                It reads the job post, matches your QuickBooks, Xero, cleanup, or tax strengths, and outputs a clean human email with no long dashes or AI filler.
              </p>
            </div>
          ) : (
            <>
              {quotaBanner && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 text-xs text-amber-900">
                  {quotaBanner}
                </div>
              )}

              {(roleOrNeed || matchedSkills.length > 0) && (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                  {roleOrNeed && (
                    <p className="text-xs font-semibold text-slate-800">
                      Detected Focus: <span className="text-indigo-700">{roleOrNeed}</span>
                    </p>
                  )}
                  {matchedSkills.length > 0 && (
                    <p className="text-[11px] text-slate-600">
                      Matched from post: {matchedSkills.join(" · ")}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Subject Line</label>
                  <button
                    type="button"
                    onClick={() => copyText(subject, "subj", "Subject copied.")}
                    className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 inline-flex items-center gap-1 cursor-pointer"
                  >
                    {copiedKey === "subj" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedKey === "subj" ? "Copied" : "Copy"}
                  </button>
                </div>
                <input
                  type="text"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-semibold text-slate-700">Email Body</label>
                  <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums">
                    <span>{wordCount} words</span>
                    {hasLongDash ? (
                      <span className="text-amber-700 font-semibold">Long dash found</span>
                    ) : (
                      <span className="text-emerald-700 font-semibold">Clean human copy</span>
                    )}
                    <button
                      type="button"
                      onClick={handleCleanHumanCopy}
                      className="text-indigo-600 hover:text-indigo-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" />
                      Clean
                    </button>
                  </div>
                </div>
                <textarea
                  rows={10}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500 resize-y"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() =>
                    copyText(formatSubjectAndBody(subject, body), "full", "Full email copied.")
                  }
                  className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2.5 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === "full" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === "full" ? "Copied Full Email" : "Copy Full Email"}
                </button>
                <button
                  type="button"
                  onClick={() => copyText(body, "body", "Email body copied.")}
                  className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold py-2.5 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {copiedKey === "body" ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedKey === "body" ? "Copied Body" : "Copy Body Only"}
                </button>
                <button
                  type="button"
                  onClick={openSendModal}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send via Gmail
                </button>
                <a
                  href={mailtoHref}
                  className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold py-2.5 px-3 rounded-lg text-xs inline-flex items-center justify-center gap-1.5"
                >
                  <Mail className="w-3.5 h-3.5" />
                  Open in Mail App
                </a>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Recent Drafts History */}
      {history.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
              <History className="w-3.5 h-3.5 text-slate-500" />
              Recent Job Mails ({history.length})
            </h3>
            <button
              type="button"
              onClick={() => setHistory([])}
              className="text-[11px] font-medium text-slate-500 hover:text-rose-600 cursor-pointer"
            >
              Clear history
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {history.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setRoleOrNeed(item.roleOrNeed);
                  setCompanyName(item.companyName);
                  setRecipientEmail(item.recipientEmail);
                  setMatchedSkills(item.matchedSkills);
                  setSubject(item.subject);
                  setBody(item.body);
                  showNotice("Loaded saved job mail draft.");
                }}
                className="text-left p-3 rounded-lg border border-slate-200 bg-slate-50/70 hover:bg-indigo-50/50 hover:border-indigo-200 transition cursor-pointer space-y-1"
              >
                <p className="text-xs font-semibold text-slate-900 truncate">{item.subject}</p>
                <p className="text-[11px] text-slate-500 truncate">
                  {item.companyName || item.roleOrNeed}
                </p>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Gmail Send Confirmation Modal */}
      {showSendModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => !sendingGmail && setShowSendModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Send Job Mail via Gmail"
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Confirm &amp; Send via Gmail</h3>
              <button
                type="button"
                onClick={() => setShowSendModal(false)}
                disabled={sendingGmail}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleConfirmSendGmail} className="p-5 space-y-3 overflow-y-auto">
              <div className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-700 truncate">
                  {hasGmailAccess ? (
                    <>
                      Sending from: <strong className="text-slate-900">{gmailSenderEmail || "Connected Gmail"}</strong>
                    </>
                  ) : (
                    "Pick any Gmail account to send from. Your saved workspace login stays unchanged."
                  )}
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  {onConnectGmail && (
                    <button
                      type="button"
                      onClick={() => void onConnectGmail()}
                      className="text-indigo-700 hover:underline font-semibold cursor-pointer"
                    >
                      {hasGmailAccess ? "Switch Gmail" : "Connect Gmail"}
                    </button>
                  )}
                  {hasGmailAccess && onDisconnectGmailSender && (
                    <button
                      type="button"
                      onClick={() => void onDisconnectGmailSender()}
                      className="text-slate-600 hover:text-rose-700 font-medium cursor-pointer"
                    >
                      Disconnect
                    </button>
                  )}
                </div>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">To *</label>
                <input
                  type="email"
                  required
                  value={sendTo}
                  onChange={(e) => setSendTo(e.target.value)}
                  placeholder="hiring@company.com"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">Subject *</label>
                <input
                  type="text"
                  required
                  value={sendSubject}
                  onChange={(e) => setSendSubject(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-slate-700 block">Message *</label>
                <textarea
                  rows={8}
                  required
                  value={sendBody}
                  onChange={(e) => setSendBody(e.target.value)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
              {sendError && (
                <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">
                  {sendError}
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSendModal(false)}
                  disabled={sendingGmail}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={sendingGmail}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {sendingGmail ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Sending...
                    </>
                  ) : (
                    <>
                      <Send className="w-3.5 h-3.5" />
                      {hasGmailAccess ? "Send Email Now" : "Connect Gmail & Send"}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
