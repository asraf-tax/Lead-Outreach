import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  Lead,
  Template,
  LeadStatus,
  OutreachActivity,
  SenderProfile,
  ServiceOffering,
} from "../types";
import { DEFAULT_TEMPLATES } from "../data/templates";
import {
  analyzeEmailDeliverability,
  formatSubjectAndBody,
  optimizeDraftForInbox,
  isLikelyCorruptedEmail,
  parseSubjectAndBody,
  stripAiDashesAndTone,
} from "../utils/deliverability";
import { hasLeadEmail, isRealOwnerName } from "../utils/leadIntel";
import {
  ASRAF_CERTIFICATIONS,
  ASRAF_DEFAULT_LINKS,
  ASRAF_PROOF_SNIPPETS,
  OutreachChannelId,
  buildFreeChannelMessages,
  buildSmsHref,
  buildUniqueShortEmail,
  getAvailableChannels,
  getBestFreeChannel,
  getContactFormUrl,
  getDirectoryLabel,
  getIndustrySoftwareStack,
  getMatchedProofForSpecialty,
  getOwnerResearchLinks,
  hasFreeOutreachChannel,
  isCpaOrTaxFirm,
  safeHttpUrl,
} from "../utils/outreachChannels";
import { AgentController, PendingEmailSendRequest } from "../utils/agentTypes";
import { GmailDeliveryReport } from "../contexts/FirebaseContext";
import BulkSendModal from "./BulkSendModal";
import {
  Sparkles,
  Loader2,
  Copy,
  Check,
  MessageSquare,
  Mail,
  User,
  Building2,
  MapPin,
  Globe,
  ExternalLink,
  Send,
  Settings,
  ShieldCheck,
  AlertTriangle,
  Wand2,
  ChevronRight,
  ChevronLeft,
  ChevronUp,
  ChevronDown,
  Info,
  X,
  Phone,
  Pencil,
  History,
  Search,
  Smartphone,
  FileText,
  UserSearch,
  Award,
  Briefcase,
  ArrowRight,
  SkipForward,
  Eye,
  Plus,
  StickyNote,
  Target,
  RefreshCw,
  Download,
} from "lucide-react";

interface OutreachCampaignsProps {
  savedLeads: Lead[];
  selectedLeadId: string | null;
  selectionNonce?: number;
  preferredTemplateId?: string | null;
  preferredTemplateNonce?: number;
  queuedLeadIds: string[];
  onClearQueue: () => void;
  onUpdateLeadStatus: (id: string, status: LeadStatus) => void;
  onUpdateLeadNotes?: (id: string, notes: string) => Promise<void>;
  onUpdateLeadDetails?: (lead: Lead) => Promise<void>;
  customTemplates: Template[];
  activities: OutreachActivity[];
  onSaveActivity: (activity: Omit<OutreachActivity, "updatedAt">) => Promise<void>;
  senderProfile: SenderProfile;
  onOpenSenderSettings: () => void;
  hasGmailAccess?: boolean;
  hasGmailReadAccess?: boolean;
  gmailSenderEmail?: string | null;
  onConnectGmail?: (hintEmail?: string) => Promise<string | null>;
  onConnectGmailRead?: (hintEmail?: string) => Promise<string | null>;
  onDisconnectGmailSender?: () => Promise<void>;
  onSendEmailViaGmail?: (params: {
    to: string;
    subject: string;
    body: string;
    replyTo?: string;
  }) => Promise<{ id: string; threadId?: string }>;
  onCheckGmailDeliveryReport?: (targetEmails: string[]) => Promise<GmailDeliveryReport>;
  agentControllerRef?: React.MutableRefObject<AgentController>;
}

type StudioMode = "desk" | "tracker" | "replies" | "proof_kit";
type QueueFilterType = "all" | "unsent" | "has_email" | "free_reach" | "followup";
type SequenceStep = "day1" | "day3" | "day7" | "day14";
type PitchStyle = "diagnostic" | "proof_led" | "ultra_short";

function parsePastedOwnerInput(raw: string): { name: string; parsedTitle?: string } {
  const cleaned = raw.replace(/\s+/g, " ").trim();
  const parenMatch = cleaned.match(/^(.+?)\s*\(([^)]{2,60})\)\s*$/);
  if (parenMatch) {
    return { name: parenMatch[1].trim(), parsedTitle: parenMatch[2].trim() };
  }
  const dashMatch = cleaned.match(/^(.+?)\s+[—–-]\s+([A-Za-z][^—–-]{2,55})$/);
  if (dashMatch && !dashMatch[1].includes(" ")) {
    return { name: cleaned };
  }
  if (dashMatch) {
    return { name: dashMatch[1].trim(), parsedTitle: dashMatch[2].trim() };
  }
  return { name: cleaned };
}

function OutreachCampaigns({
  savedLeads,
  selectedLeadId,
  selectionNonce = 0,
  preferredTemplateId = null,
  preferredTemplateNonce = 0,
  queuedLeadIds,
  onClearQueue,
  onUpdateLeadStatus,
  onUpdateLeadNotes,
  onUpdateLeadDetails,
  customTemplates,
  activities,
  onSaveActivity,
  senderProfile,
  onOpenSenderSettings,
  hasGmailAccess = false,
  hasGmailReadAccess = false,
  gmailSenderEmail = null,
  onConnectGmail,
  onConnectGmailRead,
  onDisconnectGmailSender,
  onSendEmailViaGmail,
  onCheckGmailDeliveryReport,
  agentControllerRef,
}: OutreachCampaignsProps) {
  const allTemplates = useMemo(
    () => [...customTemplates, ...DEFAULT_TEMPLATES],
    [customTemplates]
  );

  const [studioMode, setStudioMode] = useState<StudioMode>("desk");
  const [activeLead, setActiveLead] = useState<Lead | null>(null);
  const [selectedTemplate, setSelectedTemplate] = useState<Template>(allTemplates[0]);
  const [serviceFocus, setServiceFocus] = useState<string>(
    senderProfile.defaultServiceFocus || ServiceOffering.FULL_SUITE
  );
  const [sequenceStep, setSequenceStep] = useState<SequenceStep>("day1");
  const [pitchStyle, setPitchStyle] = useState<PitchStyle>("diagnostic");
  const [emailViewMode, setEmailViewMode] = useState<"edit" | "preview">("edit");

  // Top Prospect Queue Strip Filters & Visibility
  const [showTopQueue, setShowTopQueue] = useState<boolean>(true);
  const [queueSearch, setQueueSearch] = useState<string>("");
  const [queueFilter, setQueueFilter] = useState<QueueFilterType>("all");
  const [queueIndustry, setQueueIndustry] = useState<string>("All");
  const [queueLocation, setQueueLocation] = useState<string>("All");

  // Composer Controls & Enrichment State
  const [loadingAi, setLoadingAi] = useState<boolean>(false);
  const [enrichingActive, setEnrichingActive] = useState<boolean>(false);
  const [batchGenerating, setBatchGenerating] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<string | null>(null);
  const [showBulkSendModal, setShowBulkSendModal] = useState<boolean>(false);

  // Proof Links Toggles (1 high-trust link by default on Day 1 for 100/100 primary inbox score)
  const [includePortfolio, setIncludePortfolio] = useState<boolean>(true);
  const [includeUpwork, setIncludeUpwork] = useState<boolean>(false);
  const [includeCalendly, setIncludeCalendly] = useState<boolean>(false);

  // Multi-Channel Draft Editors
  const [activeChannel, setActiveChannel] = useState<OutreachChannelId>("email");
  const [emailDraft, setEmailDraft] = useState<string>("");
  const [linkedinDraft, setLinkedinDraft] = useState<string>("");
  const [contactFormSubject, setContactFormSubject] = useState<string>("");
  const [contactFormBody, setContactFormBody] = useState<string>("");
  const [facebookDmText, setFacebookDmText] = useState<string>("");
  const [instagramDmText, setInstagramDmText] = useState<string>("");
  const [smsDraftText, setSmsDraftText] = useState<string>("");

  // Inline Contact Editor, Notes & Feedback
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [showDeliverabilityDetails, setShowDeliverabilityDetails] = useState<boolean>(false);
  const [editingContact, setEditingContact] = useState<boolean>(false);
  const [editOwnerName, setEditOwnerName] = useState<string>("");
  const [editOwnerTitle, setEditOwnerTitle] = useState<string>("");
  const [editEmail, setEditEmail] = useState<string>("");
  const [editContactError, setEditContactError] = useState<string | null>(null);
  const [savingContact, setSavingContact] = useState<boolean>(false);
  const [prospectNotes, setProspectNotes] = useState<string>("");
  const [savingNotes, setSavingNotes] = useState<boolean>(false);
  const [pendingSendConfirm, setPendingSendConfirm] = useState<PendingEmailSendRequest | null>(
    null
  );
  const [sendingDirectGmail, setSendingDirectGmail] = useState<boolean>(false);
  const [sendConfirmError, setSendConfirmError] = useState<string | null>(null);

  const initializedLeadIdRef = useRef<string | null>(null);
  const lastExternalSelectionRef = useRef<string>("");
  const lastTemplateHandoffRef = useRef<string>("");
  const pendingFollowUpRef = useRef<{ leadId: string; step: SequenceStep } | null>(null);

  // Follow-Up Tracker Filters, Local Due Queue & Render Window
  const [localFollowupQueueIds, setLocalFollowupQueueIds] = useState<string[]>([]);
  const [trackerSearch, setTrackerSearch] = useState<string>("");
  const [trackerStage, setTrackerStage] = useState<string>("All");
  const [ribbonLimit, setRibbonLimit] = useState<number>(40);
  const [trackerLimit, setTrackerLimit] = useState<number>(40);
  const [previewSentLead, setPreviewSentLead] = useState<Lead | null>(null);
  const [sentModalNote, setSentModalNote] = useState<string>("");
  const [savingSentModalNote, setSavingSentModalNote] = useState<boolean>(false);

  const openSentDetail = (lead: Lead) => {
    setPreviewSentLead(lead);
    setSentModalNote(lead.notes || "");
  };

  const formatSentDateLabel = (iso?: string): string => {
    if (!iso) return "Unknown date";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Unknown date";
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  };

  const formatSentDateTimeLabel = (iso?: string): string => {
    if (!iso) return "Unknown date";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "Unknown date";
    return d.toLocaleString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  };

  // Real Gmail Delivery Report (Sent / Bounced / Replied) - no open-tracking pixels
  const DELIVERY_REPORT_KEY = "constructlead_gmail_delivery_report_v1";
  const [deliveryReport, setDeliveryReport] = useState<GmailDeliveryReport | null>(() => {
    try {
      const raw = localStorage.getItem("constructlead_gmail_delivery_report_v1");
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.sentEmails)) return parsed as GmailDeliveryReport;
    } catch {
      // ignore storage errors
    }
    return null;
  });
  const [checkingDelivery, setCheckingDelivery] = useState<boolean>(false);
  const [deliveryError, setDeliveryError] = useState<string | null>(null);

  const resolvedPortfolioUrl =
    safeHttpUrl(senderProfile.portfolioUrl) || ASRAF_DEFAULT_LINKS.portfolioUrl;
  const resolvedUpworkUrl =
    safeHttpUrl(senderProfile.upworkUrl) || ASRAF_DEFAULT_LINKS.upworkUrl;
  const resolvedCalendlyUrl =
    safeHttpUrl(senderProfile.bookingLink) || ASRAF_DEFAULT_LINKS.calendlyUrl;
  const resolvedLinkedinUrl =
    safeHttpUrl(senderProfile.linkedinProfileUrl) || ASRAF_DEFAULT_LINKS.linkedinUrl;

  const effectiveQueuedIds = localFollowupQueueIds.length > 0 ? localFollowupQueueIds : queuedLeadIds;
  const queuedLeads = useMemo(() => {
    if (!effectiveQueuedIds || effectiveQueuedIds.length === 0) return [];
    const queueSet = new Set(effectiveQueuedIds);
    return savedLeads.filter((l) => queueSet.has(l.id));
  }, [savedLeads, effectiveQueuedIds]);

  const activityByLeadId = useMemo(() => {
    const map = new Map<string, OutreachActivity>();
    activities.forEach((a) => map.set(a.leadId, a));
    return map;
  }, [activities]);

  const sentStatuses = useMemo(
    () =>
      new Set<LeadStatus>([
        LeadStatus.SENT,
        LeadStatus.REPLIED,
        LeadStatus.BOOKED,
        LeadStatus.WON,
      ]),
    []
  );

  const contactedLeads = useMemo(() => {
    return savedLeads
      .filter((l) => sentStatuses.has(l.status))
      .sort((a, b) =>
        (b.updatedAt || b.createdAt || "").localeCompare(a.updatedAt || a.createdAt || "")
      );
  }, [savedLeads, sentStatuses]);

  const todaySentCount = useMemo(() => {
    const now = new Date();
    const todayPrefix = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(
      now.getDate()
    ).padStart(2, "0")}`;
    return savedLeads.filter((l) => {
      if (l.status !== LeadStatus.SENT) return false;
      const rawTs = l.updatedAt || l.createdAt || "";
      const parsed = rawTs ? new Date(rawTs) : null;
      if (!parsed || Number.isNaN(parsed.getTime())) return rawTs.slice(0, 10) === todayPrefix;
      const localDay = `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, "0")}-${String(
        parsed.getDate()
      ).padStart(2, "0")}`;
      return localDay === todayPrefix;
    }).length;
  }, [savedLeads]);

  const getDaysSinceUpdate = (lead: Lead): number => {
    const ts = Date.parse(lead.updatedAt || lead.createdAt || "");
    if (Number.isNaN(ts)) return 0;
    return Math.max(0, Math.floor((Date.now() - ts) / (1000 * 60 * 60 * 24)));
  };

  const getRetainerValue = (lead: Lead) =>
    lead.monthlyRetainerValue ?? (lead.specialty === "General Contractor" ? 1500 : 950);

  const dueFollowupStats = useMemo(() => {
    const due3Leads: Lead[] = [];
    let due7Count = 0;
    let repliedOrBooked = 0;
    for (const l of contactedLeads) {
      if (l.status === LeadStatus.SENT) {
        const d = getDaysSinceUpdate(l);
        if (d >= 3) {
          due3Leads.push(l);
          if (d >= 7) due7Count += 1;
        }
      } else if (
        l.status === LeadStatus.REPLIED ||
        l.status === LeadStatus.BOOKED ||
        l.status === LeadStatus.WON
      ) {
        repliedOrBooked += 1;
      }
    }
    return { due3Leads, due7Count, repliedOrBooked };
  }, [contactedLeads]);

  const deliverySets = useMemo(() => {
    return {
      sent: new Set((deliveryReport?.sentEmails || []).map((e) => e.toLowerCase())),
      bounced: new Set((deliveryReport?.bouncedEmails || []).map((e) => e.toLowerCase())),
      replied: new Set((deliveryReport?.repliedEmails || []).map((e) => e.toLowerCase())),
    };
  }, [deliveryReport]);

  const handleCheckDeliveryReport = async () => {
    if (!onCheckGmailDeliveryReport) return;
    const emails: string[] = Array.from(
      new Set(
        contactedLeads
          .map((l) => String(l.email || "").trim().toLowerCase())
          .filter((e): e is string => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e))
      )
    );
    if (emails.length === 0) {
      setDeliveryError("No contacted leads with email addresses yet.");
      return;
    }

    setCheckingDelivery(true);
    setDeliveryError(null);
    try {
      if (!hasGmailReadAccess && onConnectGmailRead) {
        const token = await onConnectGmailRead();
        if (!token) {
          setDeliveryError("Gmail read permission was not granted.");
          return;
        }
      }
      const report = await onCheckGmailDeliveryReport(emails);
      setDeliveryReport(report);
      try {
        localStorage.setItem(DELIVERY_REPORT_KEY, JSON.stringify(report));
      } catch {
        // ignore quota errors
      }
      showNotice(
        `Delivery checked: ${report.sentEmails.length} confirmed sent, ${report.bouncedEmails.length} bounced, ${report.repliedEmails.length} replied.`
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err || "Delivery check failed.");
      setDeliveryError(
        msg === "GMAIL_READ_AUTH_REQUIRED"
          ? "Please grant Gmail read permission to scan Sent, Bounces, and Replies."
          : msg
      );
    } finally {
      setCheckingDelivery(false);
    }
  };

  const filteredTrackerLeads = useMemo(() => {
    const q = trackerSearch.trim().toLowerCase();
    return contactedLeads.filter((l) => {
      const em = String(l.email || "").trim().toLowerCase();
      if (trackerStage === "bounced") {
        if (!em || !deliverySets.bounced.has(em)) return false;
      } else if (trackerStage === "due_followup") {
        if (l.status !== LeadStatus.SENT) return false;
      } else if (trackerStage === "due_3plus") {
        if (l.status !== LeadStatus.SENT || getDaysSinceUpdate(l) < 3) return false;
      } else if (trackerStage === "due_7plus") {
        if (l.status !== LeadStatus.SENT || getDaysSinceUpdate(l) < 7) return false;
      } else if (trackerStage !== "All" && l.status !== trackerStage) {
        return false;
      }
      if (!q) return true;
      return (
        l.companyName.toLowerCase().includes(q) ||
        l.ownerName.toLowerCase().includes(q) ||
        (l.email || "").toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.state.toLowerCase().includes(q)
      );
    });
  }, [contactedLeads, trackerSearch, trackerStage, deliverySets]);

  const trackerTabCounts = useMemo(() => {
    let sentCount = 0;
    let repliedCount = 0;
    let bookedCount = 0;
    let bouncedCount = 0;
    for (const l of contactedLeads) {
      const em = String(l.email || "").trim().toLowerCase();
      if (l.status === LeadStatus.SENT) sentCount += 1;
      if (l.status === LeadStatus.REPLIED) repliedCount += 1;
      if (l.status === LeadStatus.BOOKED || l.status === LeadStatus.WON) bookedCount += 1;
      if (em && deliverySets.bounced.has(em)) bouncedCount += 1;
    }
    return {
      all: contactedLeads.length,
      sent: sentCount,
      due3: dueFollowupStats.due3Leads.length,
      bounced: bouncedCount,
      replied: repliedCount,
      booked: bookedCount,
    };
  }, [contactedLeads, deliverySets, dueFollowupStats.due3Leads.length]);

  const handleExportTrackerCsv = () => {
    if (filteredTrackerLeads.length === 0) return;
    const esc = (val: string) => `"${String(val || "").replace(/"/g, '""')}"`;
    const headers = ["Company", "City", "State", "Specialty", "Owner", "Email", "Stage", "Delivery", "Days Ago", "Last Subject"];
    const rows = filteredTrackerLeads.map((l) => {
      const em = String(l.email || "").trim().toLowerCase();
      const act = activityByLeadId.get(l.id);
      const subj = act?.emailDraft ? parseSubjectAndBody(act.emailDraft).subject : "";
      const delivery = deliverySets.bounced.has(em)
        ? "Bounced"
        : deliverySets.replied.has(em)
          ? "Replied"
          : deliverySets.sent.has(em)
            ? "Sent (Confirmed)"
            : "";
      return [
        l.companyName,
        l.city,
        l.state,
        l.specialty,
        isRealOwnerName(l.ownerName) ? l.ownerName : "",
        l.email || "",
        l.status,
        delivery,
        String(getDaysSinceUpdate(l)),
        subj,
      ]
        .map(esc)
        .join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sent-outreach-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showNotice(`Exported ${filteredTrackerLeads.length} contacted lead(s) to CSV.`);
  };

  const queueIndustries = useMemo(() => {
    const set = new Set<string>();
    savedLeads.forEach((l) => l.specialty && set.add(l.specialty));
    return Array.from(set).sort();
  }, [savedLeads]);

  const queueLocations = useMemo(() => {
    const counts = new Map<string, number>();
    savedLeads.forEach((l) => {
      const loc = [l.city, l.state].filter(Boolean).join(", ");
      if (loc) counts.set(loc, (counts.get(loc) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([loc]) => loc);
  }, [savedLeads]);

  const filteredQueueLeads = useMemo(() => {
    const base =
      queuedLeads.length > 0 &&
      queueFilter === "all" &&
      !queueSearch &&
      queueIndustry === "All" &&
      queueLocation === "All"
        ? queuedLeads
        : savedLeads;

    const q = queueSearch.trim().toLowerCase();
    return base.filter((l) => {
      if (queueFilter === "unsent" && l.status !== LeadStatus.DRAFT) return false;
      if (queueFilter === "has_email" && !hasLeadEmail(l)) return false;
      if (queueFilter === "free_reach" && (hasLeadEmail(l) || !hasFreeOutreachChannel(l))) {
        return false;
      }
      if (queueFilter === "followup" && !sentStatuses.has(l.status)) return false;
      if (queueIndustry !== "All" && l.specialty !== queueIndustry) return false;
      if (queueLocation !== "All") {
        const loc = [l.city, l.state].filter(Boolean).join(", ");
        if (loc !== queueLocation) return false;
      }
      if (!q) return true;
      return (
        l.companyName.toLowerCase().includes(q) ||
        l.ownerName.toLowerCase().includes(q) ||
        (l.email || "").toLowerCase().includes(q) ||
        l.city.toLowerCase().includes(q) ||
        l.state.toLowerCase().includes(q)
      );
    });
  }, [
    savedLeads,
    queuedLeads,
    queueFilter,
    queueSearch,
    queueIndustry,
    queueLocation,
    sentStatuses,
  ]);

  const queueCounts = useMemo(() => {
    let unsent = 0;
    let hasEmail = 0;
    let freeReach = 0;
    for (let i = 0; i < savedLeads.length; i++) {
      const l = savedLeads[i];
      if (l.status === LeadStatus.DRAFT) unsent += 1;
      if (hasLeadEmail(l)) hasEmail += 1;
      else if (hasFreeOutreachChannel(l)) freeReach += 1;
    }
    return {
      all: savedLeads.length,
      unsent,
      hasEmail,
      freeReach,
      followup: contactedLeads.length,
    };
  }, [savedLeads, contactedLeads.length]);

  useEffect(() => {
    setRibbonLimit(40);
  }, [queueFilter, queueSearch, queueIndustry, queueLocation]);

  useEffect(() => {
    setTrackerLimit(40);
  }, [trackerStage, trackerSearch]);

  const deliverability = useMemo(() => {
    if (!emailDraft.trim()) return null;
    return analyzeEmailDeliverability(emailDraft, activeLead?.email, senderProfile);
  }, [emailDraft, activeLead?.email, senderProfile]);

  const parsedEmail = useMemo(() => parseSubjectAndBody(emailDraft), [emailDraft]);
  const dailySafeTarget = deliverability?.isFreeEmailProvider ? 20 : 35;

  const showNotice = (msg: string, durationMs = 3400) => {
    setStatusNotice(msg);
    setTimeout(() => setStatusNotice(null), durationMs);
  };

  const buildLocalDraft = (
    lead: Lead,
    temp: Template,
    step: SequenceStep = "day1",
    styleOverride: PitchStyle = pitchStyle,
    forceTemplate = false,
    variationSeed = ""
  ): { emailDraft: string; linkedinDraft: string } => {
    const sName = senderProfile.senderName || "Asraf";
    const fName = senderProfile.firmName || "";
    const sTitle =
      senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
    const sEmail = senderProfile.senderEmail || ASRAF_DEFAULT_LINKS.email;
    const sPhone = senderProfile.senderPhone || "";
    const safeFirst = isRealOwnerName(lead.ownerName)
      ? lead.ownerName.trim().split(/\s+/)[0]
      : `${lead.companyName} Team`;

    const freeMsgs = buildFreeChannelMessages(lead, senderProfile, serviceFocus, {
      includePortfolio,
      includeUpwork,
      includeCalendly,
    });

    const linkLines: string[] = [];
    if (includePortfolio && resolvedPortfolioUrl) {
      linkLines.push(`Portfolio & Case Studies: ${resolvedPortfolioUrl}`);
    }
    if (includeUpwork && resolvedUpworkUrl) {
      linkLines.push(`Upwork Profile: ${resolvedUpworkUrl}`);
    }
    if (includeCalendly && resolvedCalendlyUrl) {
      linkLines.push(`30-Min Diagnostic Call: ${resolvedCalendlyUrl}`);
    }
    const signOff = `${sName}\n${sTitle}${sEmail ? `\n${sEmail}` : ""}${
      sPhone ? `\n${sPhone}` : ""
    }${linkLines.length > 0 ? `\n\n${linkLines.join("\n")}` : ""}`;

    if (!forceTemplate) {
      const unique = buildUniqueShortEmail(lead, senderProfile, {
        step,
        style: styleOverride,
        serviceFocus: lead.serviceFocus || serviceFocus,
        signOff,
        variationSeed,
      });
      return {
        emailDraft: optimizeDraftForInbox(formatSubjectAndBody(unique.subject, unique.body)),
        linkedinDraft: freeMsgs.linkedinDraft,
      };
    }

    const replaceVars = (text: string) =>
      text
        .replace(
          /\{\{?(?:ownerFirstName|owner_first_name|first_name|firstName|ownerName|owner_name)\}\}?/gi,
          safeFirst
        )
        .replace(/\{\{?(?:companyName|company_name)\}\}?/gi, lead.companyName)
        .replace(/\{\{?city\}\}?/gi, lead.city)
        .replace(/\{\{?state\}\}?/gi, lead.state)
        .replace(/\{\{?specialty\}\}?/gi, lead.specialty)
        .replace(/\{\{?(?:serviceFocus|service_focus)\}\}?/gi, lead.serviceFocus || serviceFocus)
        .replace(/\{\{?(?:bookkeepingSystem|bookkeeping_system)\}\}?/gi, lead.bookkeepingSystem)
        .replace(
          /\{\{?(?:painPoint|pain_point)\}\}?/gi,
          lead.painPoints?.[0] || "monthly bank reconciliations and clean financials"
        )
        .replace(/\[Your Name\]|\{\{?(?:senderName|sender_name)\}\}?/gi, sName)
        .replace(/\[Your Bookkeeping Business\]|\{\{?(?:firmName|firm_name)\}\}?/gi, fName)
        .replace(/\{\{?(?:senderTitle|sender_title)\}\}?/gi, sTitle)
        .replace(/\{\{?(?:senderEmail|sender_email)\}\}?/gi, sEmail)
        .replace(/\{\{?(?:senderPhone|sender_phone)\}\}?/gi, sPhone)
        .replace(/\{\{?(?:bookingLink|booking_link)\}\}?/gi, resolvedCalendlyUrl)
        .replace(/\{\{?(?:portfolioUrl|portfolio_url)\}\}?/gi, resolvedPortfolioUrl)
        .replace(/\{\{?(?:upworkUrl|upwork_url)\}\}?/gi, resolvedUpworkUrl)
        .replace(/\n{3,}/g, "\n\n")
        .trim();

    let bodyResult = replaceVars(temp.emailBody);
    const missingLinks = linkLines.filter((line) => {
      const urlOnly = line.split(": ").slice(1).join(": ");
      return urlOnly && !bodyResult.includes(urlOnly);
    });
    if (missingLinks.length > 0) {
      bodyResult = `${bodyResult}\n\n${missingLinks.join("\n")}`;
    }

    return {
      emailDraft: optimizeDraftForInbox(`Subject: ${replaceVars(temp.subject)}\n\n${bodyResult}`),
      linkedinDraft: replaceVars(temp.linkedinMessage) || freeMsgs.linkedinDraft,
    };
  };

  // Sync activeLead when an external lead navigation occurs or when savedLeads refreshes the current activeLead
  useEffect(() => {
    const selectionKey = selectedLeadId ? `${selectedLeadId}:${selectionNonce}` : "";
    if (selectedLeadId && selectionKey !== lastExternalSelectionRef.current) {
      const match = savedLeads.find((l) => l.id === selectedLeadId);
      if (match) {
        lastExternalSelectionRef.current = selectionKey;
        setActiveLead(match);
        if (match.serviceFocus) setServiceFocus(match.serviceFocus);
        const tradeTemplate = allTemplates.find((t) => t.specialtyFocus === match.specialty);
        if (tradeTemplate) setSelectedTemplate(tradeTemplate);
        return;
      }
    }

    if (!activeLead && savedLeads.length > 0) {
      const firstPreferred =
        savedLeads.find((l) => l.status === LeadStatus.DRAFT) || savedLeads[0];
      setActiveLead(firstPreferred);
      if (firstPreferred.serviceFocus) setServiceFocus(firstPreferred.serviceFocus);
      const tradeTemplate = allTemplates.find(
        (t) => t.specialtyFocus === firstPreferred.specialty
      );
      if (tradeTemplate) setSelectedTemplate(tradeTemplate);
    } else if (activeLead) {
      const refreshed = savedLeads.find((l) => l.id === activeLead.id);
      if (refreshed && refreshed !== activeLead) {
        setActiveLead(refreshed);
      } else if (!refreshed && savedLeads.length > 0) {
        const nextFirst = savedLeads.find((l) => l.status === LeadStatus.DRAFT) || savedLeads[0];
        setActiveLead(nextFirst);
      } else if (!refreshed) {
        setActiveLead(null);
      }
    }
  }, [selectedLeadId, selectionNonce, savedLeads]);

  // Sync preferredTemplateId when user clicks "Use in Outreach" from Hook Library
  useEffect(() => {
    if (!preferredTemplateId || !preferredTemplateNonce) return;
    const key = `${preferredTemplateId}:${preferredTemplateNonce}`;
    if (key === lastTemplateHandoffRef.current) return;
    lastTemplateHandoffRef.current = key;
    const match = allTemplates.find((t) => t.id === preferredTemplateId);
    if (!match) return;
    setSelectedTemplate(match);
    setStudioMode("desk");
    if (activeLead) {
      const next = buildLocalDraft(activeLead, match, "day1", pitchStyle, true);
      setEmailDraft(next.emailDraft);
      setLinkedinDraft(next.linkedinDraft);
      setSequenceStep("day1");
    }
    showNotice(`Loaded Hook Template: ${match.name}`);
  }, [preferredTemplateId, preferredTemplateNonce, allTemplates]);

  // Initialize active lead state & drafts only when switching leads (never hijack channel or typing on draft auto-save)
  useEffect(() => {
    if (!activeLead) {
      initializedLeadIdRef.current = null;
      return;
    }

    const leadChanged = initializedLeadIdRef.current !== activeLead.id;
    if (leadChanged) {
      initializedLeadIdRef.current = activeLead.id;
      setEditingContact(false);
      setEditContactError(null);
      setEditOwnerName(isRealOwnerName(activeLead.ownerName) ? activeLead.ownerName : "");
      setEditOwnerTitle(
        isRealOwnerName(activeLead.ownerName) && activeLead.ownerTitle ? activeLead.ownerTitle : ""
      );
      setEditEmail(activeLead.email || "");
      setProspectNotes(activeLead.notes || "");
    }

    const freeMsgs = buildFreeChannelMessages(activeLead, senderProfile, serviceFocus, {
      includePortfolio,
      includeUpwork,
      includeCalendly,
    });
    setContactFormSubject(freeMsgs.contactFormSubject);
    setContactFormBody(freeMsgs.contactFormBody);
    setFacebookDmText(freeMsgs.facebookDm);
    setInstagramDmText(freeMsgs.instagramDm);
    setSmsDraftText(freeMsgs.smsText);

    const pendingFollowUp =
      pendingFollowUpRef.current?.leadId === activeLead.id
        ? pendingFollowUpRef.current.step
        : null;

    if (pendingFollowUp) {
      pendingFollowUpRef.current = null;
      setActiveChannel(hasLeadEmail(activeLead) ? "email" : getBestFreeChannel(activeLead));
      const followDraft = buildLocalDraft(activeLead, selectedTemplate, pendingFollowUp, pitchStyle);
      setEmailDraft(followDraft.emailDraft);
      setLinkedinDraft(followDraft.linkedinDraft);
      setSequenceStep(pendingFollowUp);
      return;
    }

    if (!leadChanged) return;

    setActiveChannel(getBestFreeChannel(activeLead));
    const savedAct = activityByLeadId.get(activeLead.id);
    if (savedAct && savedAct.emailDraft?.trim()) {
      setEmailDraft(savedAct.emailDraft);
      setLinkedinDraft(savedAct.linkedinDraft || freeMsgs.linkedinDraft);
      if (savedAct.templateId?.endsWith("_day3")) setSequenceStep("day3");
      else if (savedAct.templateId?.endsWith("_day7")) setSequenceStep("day7");
      else if (savedAct.templateId?.endsWith("_day14")) setSequenceStep("day14");
      else setSequenceStep("day1");
    } else {
      const matchedTpl =
        allTemplates.find((t) => t.specialtyFocus === activeLead.specialty) ||
        selectedTemplate;
      const instant = buildLocalDraft(activeLead, matchedTpl, "day1", pitchStyle);
      setEmailDraft(instant.emailDraft);
      setLinkedinDraft(instant.linkedinDraft);
      setSequenceStep("day1");
    }
  }, [
    activeLead?.id,
    senderProfile,
    serviceFocus,
    includePortfolio,
    includeUpwork,
    includeCalendly,
  ]);

  const handleLeadChange = (leadId: string) => {
    const match = savedLeads.find((l) => l.id === leadId);
    if (match) {
      setActiveLead(match);
      if (match.serviceFocus) setServiceFocus(match.serviceFocus);
      const tradeTemplate = allTemplates.find((t) => t.specialtyFocus === match.specialty);
      if (tradeTemplate) setSelectedTemplate(tradeTemplate);
    }
  };

  const activeQueueIndex = useMemo(() => {
    if (!activeLead) return -1;
    return filteredQueueLeads.findIndex((l) => l.id === activeLead.id);
  }, [filteredQueueLeads, activeLead]);

  useEffect(() => {
    if (activeQueueIndex >= ribbonLimit) {
      setRibbonLimit(Math.ceil((activeQueueIndex + 1) / 40) * 40);
    }
  }, [activeQueueIndex, ribbonLimit]);

  const stepQueueLead = (delta: -1 | 1) => {
    if (filteredQueueLeads.length === 0) return;
    const baseIdx = activeQueueIndex === -1 ? 0 : activeQueueIndex;
    const nextIdx =
      (baseIdx + delta + filteredQueueLeads.length) % filteredQueueLeads.length;
    handleLeadChange(filteredQueueLeads[nextIdx].id);
  };

  const jumpToNextUnsent = () => {
    const pool = filteredQueueLeads.length > 0 ? filteredQueueLeads : savedLeads;
    const startIdx = activeLead ? pool.findIndex((l) => l.id === activeLead.id) : -1;
    const after = pool.slice(startIdx + 1).find((l) => l.status === LeadStatus.DRAFT);
    const wrapped =
      after || pool.find((l) => l.id !== activeLead?.id && l.status === LeadStatus.DRAFT);
    if (wrapped) {
      handleLeadChange(wrapped.id);
    } else {
      showNotice("All prospects in this view have already been contacted.");
    }
  };

  const generateDraftForLead = async (targetLead: Lead, templateOverride?: Template) => {
    const chosenTemplate =
      templateOverride ||
      allTemplates.find((t) => t.specialtyFocus === targetLead.specialty) ||
      selectedTemplate;
    const variationSeed = `${targetLead.id}_${Date.now()}`;

    try {
      const response = await fetch("/api/outreach/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead: targetLead,
          template: chosenTemplate,
          senderProfile,
          serviceFocus: targetLead.serviceFocus || serviceFocus,
          variationSeed,
        }),
      });

      const data = await response.json();
      const fallbackDraft = buildLocalDraft(
        targetLead,
        chosenTemplate,
        "day1",
        pitchStyle,
        false,
        variationSeed
      );
      let nextEmail = optimizeDraftForInbox(data.emailDraft || fallbackDraft.emailDraft);

      const { subject: sSubj, body: sBody } = parseSubjectAndBody(nextEmail);
      const extraLinks: string[] = [];
      if (includePortfolio && resolvedPortfolioUrl && !sBody.includes(resolvedPortfolioUrl)) {
        extraLinks.push(`Portfolio: ${resolvedPortfolioUrl}`);
      }
      if (includeUpwork && resolvedUpworkUrl && !sBody.includes(resolvedUpworkUrl)) {
        extraLinks.push(`Upwork: ${resolvedUpworkUrl}`);
      }
      if (includeCalendly && resolvedCalendlyUrl && !sBody.includes(resolvedCalendlyUrl)) {
        extraLinks.push(`Diagnostic Call: ${resolvedCalendlyUrl}`);
      }
      if (extraLinks.length > 0) {
        nextEmail = formatSubjectAndBody(sSubj, `${sBody}\n\n${extraLinks.join("\n")}`);
      }

      const nextLinkedin = stripAiDashesAndTone(data.linkedinDraft || fallbackDraft.linkedinDraft);

      await onSaveActivity({
        id: `draft_${targetLead.id}`,
        leadId: targetLead.id,
        companyName: targetLead.companyName,
        templateId: chosenTemplate.id,
        emailDraft: nextEmail,
        linkedinDraft: nextLinkedin,
      });

      return { nextEmail, nextLinkedin, quotaMessage: data.quotaMessage as string | undefined };
    } catch {
      const replaced = buildLocalDraft(
        targetLead,
        chosenTemplate,
        "day1",
        pitchStyle,
        false,
        variationSeed
      );
      await onSaveActivity({
        id: `draft_${targetLead.id}`,
        leadId: targetLead.id,
        companyName: targetLead.companyName,
        templateId: chosenTemplate.id,
        emailDraft: replaced.emailDraft,
        linkedinDraft: replaced.linkedinDraft,
      });
      return { nextEmail: replaced.emailDraft, nextLinkedin: replaced.linkedinDraft };
    }
  };

  const handleAiRewrite = async () => {
    if (!activeLead || !selectedTemplate) return;
    setLoadingAi(true);
    setStatusNotice(null);
    try {
      const { nextEmail, nextLinkedin, quotaMessage } = await generateDraftForLead(
        activeLead,
        selectedTemplate
      );
      setEmailDraft(nextEmail);
      setLinkedinDraft(nextLinkedin);
      setSequenceStep("day1");
      showNotice(
        quotaMessage || `AI-tailored pitch generated & synced for ${activeLead.companyName}.`,
        quotaMessage ? 5000 : 3400
      );
    } finally {
      setLoadingAi(false);
    }
  };

  const handleSwitchPitchStyle = (style: PitchStyle) => {
    setPitchStyle(style);
    if (!activeLead) return;
    const next = buildLocalDraft(activeLead, selectedTemplate, sequenceStep, style);
    setEmailDraft(next.emailDraft);
    void handleSaveDraftEdits(next.emailDraft, linkedinDraft);
  };

  const handleEnrichActiveLead = async () => {
    if (!activeLead) return;
    setEnrichingActive(true);
    try {
      const resp = await fetch("/api/leads/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead: activeLead }),
      });
      if (!resp.ok) {
        showNotice("Unable to lookup owner & email right now.");
        return;
      }
      const data = await resp.json();
      const updatedLead: Lead = {
        ...activeLead,
        ownerName: data.ownerName || activeLead.ownerName,
        ownerTitle: data.ownerTitle || activeLead.ownerTitle,
        email: data.email || activeLead.email,
        website: data.website || activeLead.website,
        contactUrl: data.contactUrl || activeLead.contactUrl,
        linkedinUrl: data.linkedinUrl || activeLead.linkedinUrl,
        facebookUrl: data.facebookUrl || activeLead.facebookUrl,
        instagramUrl: data.instagramUrl || activeLead.instagramUrl,
        bookkeepingSystem: data.bookkeepingSystem || activeLead.bookkeepingSystem,
        verifiedSources: data.verifiedSources || activeLead.verifiedSources,
        painPoints: data.painPoints || activeLead.painPoints,
      };
      if (onUpdateLeadDetails) {
        await onUpdateLeadDetails(updatedLead);
      }
      setActiveLead(updatedLead);
      if (hasLeadEmail(updatedLead)) setActiveChannel("email");

      const refreshedDraft = buildLocalDraft(
        updatedLead,
        selectedTemplate,
        sequenceStep,
        pitchStyle
      );
      setEmailDraft(refreshedDraft.emailDraft);
      setLinkedinDraft(refreshedDraft.linkedinDraft);

      const foundParts: string[] = [];
      if (isRealOwnerName(updatedLead.ownerName) && !isRealOwnerName(activeLead.ownerName)) {
        foundParts.push(`Owner: ${updatedLead.ownerName}`);
      }
      if (updatedLead.email && !activeLead.email) {
        foundParts.push(`Email: ${updatedLead.email}`);
      }
      if (updatedLead.website && !activeLead.website) {
        foundParts.push("Website discovered");
      }
      showNotice(
        foundParts.length > 0
          ? `Found & saved: ${foundParts.join(" · ")}.`
          : `Checked website, Sunbiz & directory records for ${activeLead.companyName}.`
      );
    } catch {
      showNotice("Lookup error occurred. Try again shortly.");
    } finally {
      setEnrichingActive(false);
    }
  };

  const handleBatchGenerateQueued = async () => {
    const targets = queuedLeads.length > 0 ? queuedLeads : filteredQueueLeads.slice(0, 12);
    if (targets.length === 0) return;
    setBatchGenerating(true);
    setStatusNotice(null);
    let completed = 0;

    try {
      for (const lead of targets) {
        completed += 1;
        setBatchProgress(
          `Crafting 1-on-1 pitch ${completed} of ${targets.length} (${lead.companyName})...`
        );
        const result = await generateDraftForLead(lead);
        if (activeLead?.id === lead.id) {
          setEmailDraft(result.nextEmail);
          setLinkedinDraft(result.nextLinkedin);
        }
      }
      showNotice(`Saved ${targets.length} personalized pitches to your cloud workspace.`);
    } finally {
      setBatchGenerating(false);
      setBatchProgress(null);
    }
  };

  const handleSaveDraftEdits = async (draftToSave = emailDraft, liToSave = linkedinDraft) => {
    if (!activeLead) return;
    try {
      await onSaveActivity({
        id: `draft_${activeLead.id}`,
        leadId: activeLead.id,
        companyName: activeLead.companyName,
        templateId: `${selectedTemplate?.id || "custom"}_${sequenceStep}`,
        emailDraft: draftToSave,
        linkedinDraft: liToSave,
      });
    } catch {
      showNotice("Could not sync draft edits right now. Check connection.");
    }
  };

  const handleApplySequenceStep = async (step: SequenceStep) => {
    if (!activeLead) return;
    setSequenceStep(step);
    const variant = buildLocalDraft(activeLead, selectedTemplate, step, pitchStyle);
    setEmailDraft(variant.emailDraft);
    await onSaveActivity({
      id: `draft_${activeLead.id}`,
      leadId: activeLead.id,
      companyName: activeLead.companyName,
      templateId: `${selectedTemplate?.id || "custom"}_${step}`,
      emailDraft: variant.emailDraft,
      linkedinDraft,
    });
    showNotice(
      step === "day1"
        ? "Loaded Day 1 Opening Pitch."
        : step === "day3"
          ? "Loaded Day 3 Polite Bump."
          : step === "day7"
            ? "Loaded Day 7 Case-Study Follow-Up."
            : "Loaded Day 14 Closing-Loop Breakup."
    );
  };

  const handleInsertLineIntoPitch = async (lineToAdd: string, label: string) => {
    if (!activeLead) return;
    if (activeChannel === "contact_form") {
      if (!contactFormBody.includes(lineToAdd)) {
        setContactFormBody((prev) => `${prev.trimEnd()}\n\n${lineToAdd}`);
      }
      showNotice(`Added ${label} to Contact Form.`);
      return;
    }
    if (activeChannel === "linkedin") {
      setLinkedinDraft((prev) =>
        prev.includes(lineToAdd) ? prev : `${prev.trimEnd()}\n\n${lineToAdd}`
      );
      showNotice(`Added ${label} to LinkedIn message.`);
      return;
    }

    const baseDraft =
      emailDraft || buildLocalDraft(activeLead, selectedTemplate, sequenceStep, pitchStyle).emailDraft;
    const { subject, body } = parseSubjectAndBody(baseDraft);
    if (body.includes(lineToAdd)) {
      showNotice(`That ${label} is already in your draft.`);
      return;
    }
    const updatedBody = body.replace(
      /\n\s*(Best regards|Warm regards|Best|Warmly|Regards|Sincerely|Thanks),/i,
      `\n${lineToAdd}\n\n$1,`
    );
    const finalBody =
      updatedBody === body ? `${body.trimEnd()}\n\n${lineToAdd}` : updatedBody;
    const nextDraft = formatSubjectAndBody(subject, finalBody);
    setEmailDraft(nextDraft);
    await handleSaveDraftEdits(nextDraft, linkedinDraft);
    showNotice(`Inserted ${label} into email draft.`);
  };

  const handleOptimizeForInbox = async () => {
    if (!emailDraft.trim()) return;
    const cleaned = optimizeDraftForInbox(emailDraft);
    setEmailDraft(cleaned);
    await handleSaveDraftEdits(cleaned, linkedinDraft);
    showNotice("Optimized email copy for Primary Inbox delivery.");
  };

  const copyText = async (text: string, key: string, noticeMsg?: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error("clipboard_unavailable");
      }
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        showNotice("Unable to access clipboard. Please copy manually.", 2800);
        return;
      }
    }
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
    if (noticeMsg) showNotice(noticeMsg, 2200);
  };

  const advanceOrNotify = (completedCompany: string, actionLabel: string, advance: boolean) => {
    if (advance) {
      const pool = queuedLeads.length > 1 ? queuedLeads : filteredQueueLeads;
      const idx = pool.findIndex((l) => l.id === activeLead?.id);
      const nextLead =
        pool.slice(idx + 1).find((l) => l.status === LeadStatus.DRAFT) ||
        pool[idx + 1] ||
        pool.find((l) => l.id !== activeLead?.id && l.status === LeadStatus.DRAFT);
      if (nextLead) {
        handleLeadChange(nextLead.id);
        showNotice(`${completedCompany} ${actionLabel} · Loaded ${nextLead.companyName}.`);
        return;
      }
    }
    showNotice(`${completedCompany} ${actionLabel}.`);
  };

  const handleMarkAsSent = async (advanceToNext = false) => {
    if (!activeLead) return;
    await handleSaveDraftEdits();
    onUpdateLeadStatus(activeLead.id, LeadStatus.SENT);
    advanceOrNotify(activeLead.companyName, "marked Sent", advanceToNext);
  };

  const handleLogEmailLaunch = (channel: string, advanceToNext = false) => {
    if (!activeLead) return;
    void handleSaveDraftEdits();
    if (activeLead.status === LeadStatus.DRAFT) {
      onUpdateLeadStatus(activeLead.id, LeadStatus.SENT);
    }
    if (advanceToNext) {
      advanceOrNotify(activeLead.companyName, `opened in ${channel} & marked Sent`, true);
    } else {
      showNotice(`Opened ${channel} & logged ${activeLead.companyName} in Tracker.`);
    }
  };

  const handleMarkFreeChannelSent = async (
    channelLabel: string,
    savedText: string,
    advanceToNext = false
  ) => {
    if (!activeLead) return;
    await onSaveActivity({
      id: `draft_${activeLead.id}`,
      leadId: activeLead.id,
      companyName: activeLead.companyName,
      templateId: `${selectedTemplate?.id || "free"}_${channelLabel
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")}`,
      emailDraft: emailDraft || `[Sent via ${channelLabel}]\n\n${savedText}`,
      linkedinDraft: linkedinDraft || savedText,
    });
    onUpdateLeadStatus(activeLead.id, LeadStatus.SENT);
    advanceOrNotify(activeLead.companyName, `logged via ${channelLabel}`, advanceToNext);
  };

  const getMailtoHref = () => {
    if (!emailDraft) return "#";
    const { subject, body } = parseSubjectAndBody(emailDraft);
    const toEmail = activeLead?.email || "";
    return `mailto:${encodeURIComponent(toEmail)}?subject=${encodeURIComponent(
      subject || `QuickBooks question for ${activeLead?.companyName || "your business"}`
    )}&body=${encodeURIComponent(body)}`;
  };

  const getGmailComposeHref = () => {
    if (!emailDraft) return "#";
    const { subject, body } = parseSubjectAndBody(emailDraft);
    const toEmail = activeLead?.email || "";
    const authUser = (gmailSenderEmail || senderProfile.senderEmail || "").trim();
    const authParam = authUser ? `&authuser=${encodeURIComponent(authUser)}` : "";
    return `https://mail.google.com/mail/?view=cm&fs=1${authParam}&to=${encodeURIComponent(
      toEmail
    )}&su=${encodeURIComponent(
      subject || `QuickBooks question for ${activeLead?.companyName || "your business"}`
    )}&body=${encodeURIComponent(body)}`;
  };

  const openDirectSendDialog = (override?: PendingEmailSendRequest) => {
    const parsed = parseSubjectAndBody(emailDraft);
    const req: PendingEmailSendRequest = override || {
      leadId: activeLead?.id,
      companyName: activeLead?.companyName || "Prospect",
      ownerName: activeLead?.ownerName,
      toEmail: activeLead?.email || "",
      subject:
        parsed.subject ||
        `QuickBooks question for ${activeLead?.companyName || "your business"}`,
      body: parsed.body || "",
    };
    setSendConfirmError(null);
    setPendingSendConfirm(req);
  };

  const handleConfirmDirectGmailSend = async () => {
    if (!pendingSendConfirm || !onSendEmailViaGmail) return;
    const toClean = pendingSendConfirm.toEmail.trim();
    const emailValidationError = isLikelyCorruptedEmail(toClean, {
      website: activeLead?.website,
      companyName: pendingSendConfirm.companyName || activeLead?.companyName,
    });
    if (emailValidationError) {
      setSendConfirmError(emailValidationError);
      return;
    }
    if (!pendingSendConfirm.subject.trim() || !pendingSendConfirm.body.trim()) {
      setSendConfirmError("Subject and email body cannot be empty.");
      return;
    }
    setSendingDirectGmail(true);
    setSendConfirmError(null);
    try {
      await onSendEmailViaGmail({
        to: toClean,
        subject: pendingSendConfirm.subject.trim(),
        body: pendingSendConfirm.body.trim(),
        replyTo: senderProfile.senderEmail || undefined,
      });

      const targetLeadId = pendingSendConfirm.leadId || activeLead?.id;
      const targetCompany = pendingSendConfirm.companyName || activeLead?.companyName || toClean;
      const formattedSentDraft = formatSubjectAndBody(
        pendingSendConfirm.subject.trim(),
        pendingSendConfirm.body.trim()
      );
      if (targetLeadId) {
        await onSaveActivity({
          id: `draft_${targetLeadId}`,
          leadId: targetLeadId,
          companyName: targetCompany,
          templateId: selectedTemplate?.id || "direct_gmail",
          emailDraft: formattedSentDraft,
          linkedinDraft,
        });
        const matchedLead = savedLeads.find((l) => l.id === targetLeadId);
        if (!matchedLead || matchedLead.status === LeadStatus.DRAFT) {
          onUpdateLeadStatus(targetLeadId, LeadStatus.SENT);
        }
      }
      setPendingSendConfirm(null);
      showNotice(`Email sent via Gmail to ${toClean} & logged as Sent.`, 5000);
    } catch (err: any) {
      const msg = err instanceof Error ? err.message : String(err || "");
      if (msg === "GMAIL_AUTH_REQUIRED") {
        setSendConfirmError(
          "Gmail sending permission is needed first. Click 'Connect Gmail' below or open Gmail Compose."
        );
      } else {
        setSendConfirmError(msg || "Could not send email via Gmail. Please try again.");
      }
    } finally {
      setSendingDirectGmail(false);
    }
  };

  useEffect(() => {
    if (!agentControllerRef) return;
    agentControllerRef.current.openSendEmailConfirm = (req) => {
      setStudioMode("desk");
      setActiveChannel("email");
      openDirectSendDialog(req);
    };
    agentControllerRef.current.getOutreachSnapshot = () => {
      const parsed = parseSubjectAndBody(emailDraft);
      return {
        studioMode,
        activeChannel,
        sequenceStep,
        pitchStyle,
        includePortfolio,
        includeUpwork,
        includeCalendly,
        selectedTemplateId: selectedTemplate?.id,
        selectedTemplateName: selectedTemplate?.name,
        queueCount: effectiveQueuedIds.length,
        activeLead: activeLead
          ? {
              id: activeLead.id,
              companyName: activeLead.companyName,
              ownerName: activeLead.ownerName,
              email: activeLead.email,
              city: activeLead.city,
              state: activeLead.state,
              specialty: activeLead.specialty,
              status: activeLead.status,
              bookkeepingSystem: activeLead.bookkeepingSystem,
              website: activeLead.website,
            }
          : null,
        emailSubject: parsed.subject,
        emailBody: parsed.body,
        linkedinDraft,
        contactFormSubject,
        contactFormBody,
        facebookDmText,
        instagramDmText,
        smsDraftText,
      };
    };
    agentControllerRef.current.runOutreachLeadAction = async (action) => {
      if (action.actionMode === "load_due_followups") {
        if (dueFollowupStats.due3Leads.length === 0) {
          return "No leads currently due for Day 3+ follow-up.";
        }
        const dueIds = dueFollowupStats.due3Leads.map((l) => l.id);
        const firstDue = dueFollowupStats.due3Leads[0];
        setLocalFollowupQueueIds(dueIds);
        setStudioMode("desk");
        setSequenceStep("day3");
        handleLeadChange(firstDue.id);
        return `Loaded ${dueIds.length} due follow-up leads into Outreach queue.`;
      }
      if (!activeLead) {
        return "No active lead is currently open in Outreach.";
      }
      if (action.actionMode === "enrich_active_lead") {
        await handleEnrichActiveLead();
        return `Scanned website & registry intel for ${activeLead.companyName}.`;
      }
      if (action.actionMode === "next_lead") {
        stepQueueLead(1);
        return "Moved to next lead in Outreach queue.";
      }
      if (action.actionMode === "prev_lead") {
        stepQueueLead(-1);
        return "Moved to previous lead in Outreach queue.";
      }
      if (action.actionMode === "mark_sent") {
        await handleMarkAsSent(false);
        return `Marked ${activeLead.companyName} as Sent.`;
      }
      if (action.actionMode === "mark_replied") {
        onUpdateLeadStatus(activeLead.id, LeadStatus.REPLIED);
        showNotice(`${activeLead.companyName} marked Replied.`);
        return `Marked ${activeLead.companyName} as Replied.`;
      }
      if (action.actionMode === "mark_booked") {
        onUpdateLeadStatus(activeLead.id, LeadStatus.BOOKED);
        showNotice(`${activeLead.companyName} marked Booked Call.`);
        return `Marked ${activeLead.companyName} as Booked Call.`;
      }
      if (action.actionMode === "copy_active_channel") {
        const channelTextMap: Record<OutreachChannelId, string> = {
          email: emailDraft,
          linkedin: linkedinDraft,
          contact_form: `Subject: ${contactFormSubject}\n\n${contactFormBody}`,
          facebook_dm: facebookDmText,
          instagram_dm: instagramDmText,
          phone_sms: smsDraftText,
        };
        const textToCopy = channelTextMap[activeChannel] || emailDraft;
        await copyText(textToCopy, `agent_copy_${activeChannel}`, `Copied ${activeChannel} draft.`);
        return `Copied ${activeChannel} message to clipboard.`;
      }
      return "Outreach action completed.";
    };
    agentControllerRef.current.runOutreachConfigureAction = async (action) => {
      if (action.studioMode) setStudioMode(action.studioMode);
      if (action.activeChannel) setActiveChannel(action.activeChannel);
      let nextPortfolio = includePortfolio;
      let nextUpwork = includeUpwork;
      let nextCalendly = includeCalendly;
      if (typeof action.includePortfolio === "boolean") {
        nextPortfolio = action.includePortfolio;
        setIncludePortfolio(action.includePortfolio);
      }
      if (typeof action.includeUpwork === "boolean") {
        nextUpwork = action.includeUpwork;
        setIncludeUpwork(action.includeUpwork);
      }
      if (typeof action.includeCalendly === "boolean") {
        nextCalendly = action.includeCalendly;
        setIncludeCalendly(action.includeCalendly);
      }
      const nextStep = action.sequenceStep || sequenceStep;
      const nextStyle = action.pitchStyle || pitchStyle;
      if (action.sequenceStep) setSequenceStep(action.sequenceStep);
      if (action.pitchStyle) setPitchStyle(action.pitchStyle);

      let chosenTpl = selectedTemplate;
      if (action.templateId) {
        const foundTpl = allTemplates.find(
          (t) =>
            t.id === action.templateId ||
            t.name.toLowerCase().includes(action.templateId!.toLowerCase())
        );
        if (foundTpl) {
          chosenTpl = foundTpl;
          setSelectedTemplate(foundTpl);
        }
      }

      if (
        activeLead &&
        (action.rebuildDraft || action.sequenceStep || action.pitchStyle || action.templateId)
      ) {
        const built = buildLocalDraft(activeLead, chosenTpl, nextStep, nextStyle);
        setEmailDraft(built.emailDraft);
        setLinkedinDraft(built.linkedinDraft);
        await onSaveActivity({
          id: `draft_${activeLead.id}`,
          leadId: activeLead.id,
          companyName: activeLead.companyName,
          templateId: `${chosenTpl.id}_${nextStep}`,
          emailDraft: built.emailDraft,
          linkedinDraft: built.linkedinDraft,
        });
      }
      void nextPortfolio;
      void nextUpwork;
      void nextCalendly;
      return "Updated Outreach configuration.";
    };

    agentControllerRef.current.runOutreachRewriteAction = async (action) => {
      setStudioMode("desk");
      const currentParsed = parseSubjectAndBody(emailDraft);
      let nextEmailDraft = emailDraft;
      let nextLinkedinDraft = linkedinDraft;

      if (action.section === "email_subject") {
        setActiveChannel("email");
        const nextSubj = stripAiDashesAndTone(
          action.updatedSubject || action.updatedText || currentParsed.subject
        );
        nextEmailDraft = formatSubjectAndBody(nextSubj, stripAiDashesAndTone(currentParsed.body));
        setEmailDraft(nextEmailDraft);
      } else if (action.section === "email_body") {
        setActiveChannel("email");
        const nextBody = stripAiDashesAndTone(
          action.updatedBody || action.updatedText || currentParsed.body
        );
        nextEmailDraft = formatSubjectAndBody(stripAiDashesAndTone(currentParsed.subject), nextBody);
        setEmailDraft(nextEmailDraft);
      } else if (action.section === "email_full") {
        setActiveChannel("email");
        const nextSubj = stripAiDashesAndTone(action.updatedSubject || currentParsed.subject);
        const nextBody = stripAiDashesAndTone(
          action.updatedBody || action.updatedText || currentParsed.body
        );
        nextEmailDraft = formatSubjectAndBody(nextSubj, nextBody);
        setEmailDraft(nextEmailDraft);
      } else if (action.section === "linkedin") {
        setActiveChannel("linkedin");
        nextLinkedinDraft = stripAiDashesAndTone(
          action.updatedText || action.updatedBody || linkedinDraft
        );
        setLinkedinDraft(nextLinkedinDraft);
      } else if (action.section === "contact_form") {
        setActiveChannel("contact_form");
        if (action.updatedSubject) {
          setContactFormSubject(stripAiDashesAndTone(action.updatedSubject));
        }
        if (action.updatedBody || action.updatedText) {
          setContactFormBody(stripAiDashesAndTone(action.updatedBody || action.updatedText || ""));
        }
      } else if (action.section === "facebook_dm") {
        setActiveChannel("facebook_dm");
        if (action.updatedText || action.updatedBody) {
          setFacebookDmText(stripAiDashesAndTone(action.updatedText || action.updatedBody || ""));
        }
      } else if (action.section === "instagram_dm") {
        setActiveChannel("instagram_dm");
        if (action.updatedText || action.updatedBody) {
          setInstagramDmText(stripAiDashesAndTone(action.updatedText || action.updatedBody || ""));
        }
      } else if (action.section === "sms") {
        setActiveChannel("phone_sms");
        if (action.updatedText || action.updatedBody) {
          setSmsDraftText(stripAiDashesAndTone(action.updatedText || action.updatedBody || ""));
        }
      }

      if (
        activeLead &&
        (action.section === "email_subject" ||
          action.section === "email_body" ||
          action.section === "email_full" ||
          action.section === "linkedin")
      ) {
        await onSaveActivity({
          id: `draft_${activeLead.id}`,
          leadId: activeLead.id,
          companyName: activeLead.companyName,
          templateId: `${selectedTemplate?.id || "custom"}_${sequenceStep}`,
          emailDraft: nextEmailDraft,
          linkedinDraft: nextLinkedinDraft,
        });
      }
      showNotice(action.summaryNote || `Updated ${action.section.replace("_", " ")} via AI Agent.`);
      return action.summaryNote || `Updated ${action.section}.`;
    };
  }, [
    agentControllerRef,
    studioMode,
    activeChannel,
    sequenceStep,
    pitchStyle,
    includePortfolio,
    includeUpwork,
    includeCalendly,
    selectedTemplate,
    activeLead,
    emailDraft,
    linkedinDraft,
    contactFormSubject,
    contactFormBody,
    facebookDmText,
    instagramDmText,
    smsDraftText,
    allTemplates,
    savedLeads,
    senderProfile.senderEmail,
    onSaveActivity,
    onUpdateLeadStatus,
  ]);

  const handleSaveInlineContact = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeLead || !onUpdateLeadDetails) return;
    setEditContactError(null);

    const parsed = parsePastedOwnerInput(editOwnerName);
    const cleanedOwner = parsed.name;
    const cleanedTitle = editOwnerTitle.trim() || parsed.parsedTitle || activeLead.ownerTitle || "Owner";
    const cleanedEmail = editEmail.trim().toLowerCase();

    if (cleanedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(cleanedEmail)) {
      setEditContactError("Enter a valid email address or leave email blank.");
      return;
    }

    if (!cleanedOwner && !cleanedEmail) {
      setEditContactError("Enter an Owner / Decision Maker name or email to save.");
      return;
    }

    setSavingContact(true);
    try {
      const updatedSources = Array.from(
        new Set([...(activeLead.verifiedSources || []), "Manual Contact Update"])
      ).slice(0, 8);
      const updatedLead: Lead = {
        ...activeLead,
        ownerName: cleanedOwner || activeLead.ownerName,
        ownerTitle: cleanedTitle,
        email: cleanedEmail,
        verifiedSources: updatedSources,
      };
      await onUpdateLeadDetails(updatedLead);
      setActiveLead(updatedLead);
      setEditOwnerName(isRealOwnerName(updatedLead.ownerName) ? updatedLead.ownerName : "");
      setEditOwnerTitle(updatedLead.ownerTitle || "");
      setEditEmail(updatedLead.email || "");
      const refreshedDraft = buildLocalDraft(
        updatedLead,
        selectedTemplate,
        sequenceStep,
        pitchStyle
      );
      setEmailDraft(refreshedDraft.emailDraft);
      setEditingContact(false);
      showNotice("Recipient updated & synced across your devices.");
    } catch {
      setEditContactError("Unable to save recipient right now. Check connection and try again.");
    } finally {
      setSavingContact(false);
    }
  };

  const handleSaveNotes = async () => {
    if (!activeLead || !onUpdateLeadNotes) return;
    if ((activeLead.notes || "") === prospectNotes) return;
    setSavingNotes(true);
    try {
      await onUpdateLeadNotes(activeLead.id, prospectNotes);
      setActiveLead({ ...activeLead, notes: prospectNotes });
      showNotice("Prospect notes saved to cloud.", 1800);
    } catch {
      showNotice("Unable to save notes right now. Check connection and try again.");
    } finally {
      setSavingNotes(false);
    }
  };

  const coldCallScriptText = useMemo(() => {
    if (!activeLead) return "";
    return buildFreeChannelMessages(activeLead, senderProfile, serviceFocus, {
      includePortfolio,
      includeUpwork,
      includeCalendly,
    }).callAndGatekeeperScript;
  }, [activeLead, senderProfile, serviceFocus, includePortfolio, includeUpwork, includeCalendly]);

  const activeAvailableChannels = useMemo(
    () => (activeLead ? getAvailableChannels(activeLead) : []),
    [activeLead]
  );

  const activeResearchLinks = useMemo(
    () => (activeLead ? getOwnerResearchLinks(activeLead) : null),
    [activeLead]
  );

  const matchedSidekickProof = useMemo(
    () => getMatchedProofForSpecialty(activeLead?.specialty),
    [activeLead?.specialty]
  );

  const pacePercent = Math.min(100, Math.round((todaySentCount / dailySafeTarget) * 100));

  const recommendedPlayText = useMemo(() => {
    if (!activeLead) return "";
    if (hasLeadEmail(activeLead)) {
      return isRealOwnerName(activeLead.ownerName)
        ? `Direct email verified for ${activeLead.ownerName}. Send Day 1 Pitch via Gmail, then schedule Day 3 bump.`
        : `Company email found. Send via Gmail asking for the owner/managing partner or use Call Script to verify their first name.`;
    }
    if (getContactFormUrl(activeLead)) {
      return `No direct email published yet. Use Website Contact Form (100% free) to land directly in their manager inbox.`;
    }
    if (safeHttpUrl(activeLead.facebookUrl) || safeHttpUrl(activeLead.instagramUrl)) {
      return `Send the short Portfolio DM via Facebook or Instagram to ask for the owner's email directly.`;
    }
    return `Use the 30-Second Call Script or LinkedIn People Search to grab the owner's email at zero cost.`;
  }, [activeLead]);

  return (
    <div className="space-y-5" id="outreach-campaigns-view">
      {/* Studio Top Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Outreach Pitch Studio
            </h1>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {queueCounts.unsent} to pitch · {contactedLeads.length} contacted · Today{" "}
              <strong
                className={
                  todaySentCount >= dailySafeTarget ? "text-amber-700" : "text-emerald-700"
                }
              >
                {todaySentCount}/{dailySafeTarget}
              </strong>
            </span>
          </div>
          <div className="mt-2 flex items-center gap-3 max-w-md">
            <div className="flex-1 h-1.5 bg-slate-200 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  todaySentCount >= dailySafeTarget ? "bg-amber-600" : "bg-indigo-600"
                }`}
                style={{ width: `${pacePercent}%` }}
              />
            </div>
            <span className="text-[11px] text-slate-500 whitespace-nowrap shrink-0">
              {senderProfile.firmName || "Asraf Bookkeeping"}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0 max-w-full">
          <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setStudioMode("desk")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer whitespace-nowrap ${
                studioMode === "desk"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Pitch Desk
            </button>
            <button
              type="button"
              onClick={() => setStudioMode("tracker")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap tabular-nums ${
                studioMode === "tracker"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <History className="w-3.5 h-3.5" />
              Sent History ({contactedLeads.length})
            </button>
            <button
              type="button"
              onClick={() => setStudioMode("replies")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                studioMode === "replies"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" />
              Reply Scripts
            </button>
            <button
              type="button"
              onClick={() => setStudioMode("proof_kit")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                studioMode === "proof_kit"
                  ? "bg-white text-indigo-700 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Briefcase className="w-3.5 h-3.5" />
              Portfolio &amp; Proof Kit
            </button>
          </div>

          <button
            type="button"
            onClick={onOpenSenderSettings}
            className="bg-white border border-slate-200 hover:border-indigo-300 hover:text-indigo-700 text-slate-700 font-semibold py-2 px-3 rounded-lg transition flex items-center gap-1.5 text-xs cursor-pointer whitespace-nowrap"
          >
            <Settings className="w-3.5 h-3.5" />
            Sender &amp; Links
          </button>
        </div>
      </div>

      {/* ALWAYS-VISIBLE GMAIL SENDING ACCOUNT BAR (ONLY ON PITCH DESK) */}
      {studioMode === "desk" && onConnectGmail && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <Mail className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            {hasGmailAccess ? (
              <span className="text-slate-700">
                Sending from <strong className="text-slate-900">{gmailSenderEmail || "Connected Gmail"}</strong>
              </span>
            ) : (
              <span className="text-slate-700">
                Sending Gmail <strong className="text-amber-800">not connected</strong>
                {senderProfile.senderEmail ? (
                  <span className="text-slate-500"> · Target: {senderProfile.senderEmail}</span>
                ) : null}
              </span>
            )}
            <span className="text-slate-400 hidden sm:inline">·</span>
            <span className="text-slate-500 hidden sm:inline">
              Separate from your saved workspace login
            </span>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                void onConnectGmail(hasGmailAccess ? undefined : senderProfile.senderEmail || undefined)
              }
              className="bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer whitespace-nowrap transition"
            >
              {hasGmailAccess ? "Switch Gmail" : "Connect Gmail"}
            </button>
            {hasGmailAccess && onDisconnectGmailSender && (
              <button
                type="button"
                onClick={() => void onDisconnectGmailSender()}
                className="text-slate-500 hover:text-rose-700 font-medium py-1.5 px-2 text-xs cursor-pointer whitespace-nowrap transition"
              >
                Disconnect
              </button>
            )}
          </div>
        </div>
      )}

      {/* MODE 4: INTERACTIVE REPLY & OBJECTION PLAYBOOK */}
      {studioMode === "replies" && (() => {
        const target = activeLead || contactedLeads[0] || savedLeads[0] || null;
        const firstName = target && isRealOwnerName(target.ownerName)
          ? target.ownerName.trim().split(/\s+/)[0]
          : "there";
        const comp = target?.companyName || "your company";
        const cityName = target?.city || "your area";
        const sysName = target?.bookkeepingSystem || "QuickBooks Online";
        const sName = senderProfile.senderName || "Asraf";
        const sTitle = senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
        const sEmail = senderProfile.senderEmail || ASRAF_DEFAULT_LINKS.email;
        const stack = getIndustrySoftwareStack(target || "");
        const toolTag = stack.industryTools ? ` (${stack.industryTools})` : "";
        const proofLine = getMatchedProofForSpecialty(target?.specialty).line;

        const objectionPlaybook = [
          {
            id: "obj_already_covered",
            label: "Objection: \"We already have a bookkeeper / CPA\"",
            context: "Position yourself as overflow catch-up or year-end reconciliation support without pushing away their CPA.",
            subject: `Re: Bookkeeping backup for ${comp}`,
            body: `Hi ${firstName},\n\nGlad to hear you have support in place at ${comp}.\n\nMost of my clients keep their CPA for annual tax filings. Where I help is handling ${stack.booksLabel} across ${stack.corePlatforms}${toolTag}, catching up any backlog before tax season, and giving their CPA clean month-end P&L packets.\n\nHappy to share my portfolio (${resolvedPortfolioUrl}) so you have experienced backup on standby whenever busy season hits.\n\nBest,\n${sName}\n${sTitle}`,
          },
          {
            id: "obj_pricing",
            label: "Question: \"What are your monthly rates / pricing?\"",
            context: "Anchor transparently around transaction volume & cleanup scope, then invite a 15-min diagnostic look.",
            subject: `Re: Monthly bookkeeping scope for ${comp}`,
            body: `Hi ${firstName},\n\nThanks for asking! Most small ${target?.specialty?.toLowerCase() || "service"} clients I work with in ${cityName} fall between $500-$1,250/month depending on monthly bank/card volume, ${stack.isConstruction ? "general books and job costing scope" : "POS feeds"}, and whether any catch-up cleanup is needed.\n\nTo give you an exact flat monthly quote with zero guesswork, want to grab a quick 15-minute screen-share this week?\n\nDiagnostic calendar: ${resolvedCalendlyUrl}\n\nBest,\n${sName}\n${sTitle}\n${sEmail}`,
          },
          {
            id: "obj_send_info",
            label: "Request: \"Send me some information by email\"",
            context: "Send tight bullet summary + matched case study + software stack + portfolio link.",
            subject: `Portfolio & Case Study for ${comp}`,
            body: target && isCpaOrTaxFirm(target)
              ? `Hi ${firstName},\n\nSure thing. Here is a quick 30-second overview of how I support ${comp}'s client files (not your firm's own books):\n\n- Client bookkeeping & reconciliations across ${stack.corePlatforms}\n- Client payroll & payroll tax support (941, 940, W-2, 1099-NEC)\n- Tax return prep in ${stack.taxSoftware} by filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your firm's review (I do not file returns directly)\n\nI have US tax firm experience and currently work under an Enrolled Agent (EA).\n\nPortfolio: ${resolvedPortfolioUrl}\nOr pick a 15-min window anytime here: ${resolvedCalendlyUrl}\n\nBest,\n${sName}\n${sTitle}`
              : `Hi ${firstName},\n\nSure thing. Here is a quick 30-second overview for ${comp}:\n\n- ${stack.isConstruction ? "Both general bookkeeping and job costing" : "Monthly bank, credit card & POS reconciliations"} across ${stack.corePlatforms}${toolTag}\n- Weekly A/P, A/R aging & vendor bill tracking\n- 2-3 week catch-up cleanups when months fall behind\n- Payroll/payroll tax (941, W-2, 1099-NEC) and US tax return prep in ${stack.taxSoftware} (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S) from your documents (US tax firm experience, currently working under an EA)\n\n${proofLine}\n\nYou can view work samples here: ${resolvedPortfolioUrl}\nOr pick a 15-min window anytime here: ${resolvedCalendlyUrl}\n\nBest,\n${sName}\n${sTitle}`,
          },
          {
            id: "obj_busy_later",
            label: "Timing: \"Too busy right now / reach back next quarter\"",
            context: "Respect their time, keep the door open, and offer a light health-check later.",
            subject: `Re: Following up next quarter for ${comp}`,
            body: `Hi ${firstName},\n\nTotally understand, things move fast at ${comp}.\n\nI'll make a quick note to check back next quarter. In the meantime, if month-end reconciliations start piling up, feel free to bookmark my portfolio (${resolvedPortfolioUrl}) or reply anytime.\n\nWishing you a smooth quarter ahead,\n${sName}\n${sTitle}`,
          },
          {
            id: "obj_book_call",
            label: "Warm Reply: \"Open to a call, send your times\"",
            context: "Confirm agenda + send Calendly + set expectations for the 15-minute diagnostic.",
            subject: `Re: 15-min bookkeeping diagnostic for ${comp}`,
            body: `Hi ${firstName},\n\nSounds great! Looking forward to speaking with you about ${comp}.\n\nHere is my live calendar link so you can grab whichever 15-minute slot works best:\n${resolvedCalendlyUrl}\n\nOn the call we'll walk through how ${sysName}${toolTag} is currently set up, spot any reconciliation bottlenecks, and map out exact next steps.\n\nBest,\n${sName}\n${sTitle}\n${sEmail}`,
          },
        ];

        return (
          <div className="space-y-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Interactive Reply &amp; Objection Playbook
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auto-personalized responses ready to copy or open in Gmail when a prospect replies.
                </p>
              </div>

              {savedLeads.length > 0 && (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={target?.id || ""}
                    onChange={(e) => handleLeadChange(e.target.value)}
                    className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-800 max-w-[240px] cursor-pointer"
                  >
                    {savedLeads.slice(0, 120).map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.companyName} ({l.city})
                      </option>
                    ))}
                  </select>
                  {target && (
                    <button
                      type="button"
                      onClick={() => {
                        onUpdateLeadStatus(target.id, LeadStatus.REPLIED);
                        showNotice(`Marked ${target.companyName} as Replied.`);
                      }}
                      className="bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                    >
                      Mark Replied
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {objectionPlaybook.map((item) => {
                const authUser = (gmailSenderEmail || senderProfile.senderEmail || "").trim();
                const authParam = authUser ? `&authuser=${encodeURIComponent(authUser)}` : "";
                const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1${authParam}&to=${encodeURIComponent(
                  target?.email || ""
                )}&su=${encodeURIComponent(item.subject)}&body=${encodeURIComponent(item.body)}`;
                return (
                  <div
                    key={item.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <h3 className="text-sm font-bold text-slate-900">{item.label}</h3>
                      <p className="text-xs text-slate-500">{item.context}</p>
                      <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3 space-y-1.5 text-xs">
                        <p className="font-semibold text-slate-800">Subject: {item.subject}</p>
                        <pre className="whitespace-pre-wrap font-sans text-slate-700 leading-relaxed">
                          {item.body}
                        </pre>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() =>
                          copyText(`Subject: ${item.subject}\n\n${item.body}`, item.id, "Reply script copied")
                        }
                        className="bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {copiedKey === item.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500" />
                        )}
                        {copiedKey === item.id ? "Copied" : "Copy Script"}
                      </button>

                      <a
                        href={gmailUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Reply via Gmail
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* MODE 3: PORTFOLIO & PROOF KIT */}
      {studioMode === "proof_kit" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  {senderProfile.senderName || "Asraf"}
                </h2>
                <p className="text-xs text-indigo-700 font-semibold mt-0.5">
                  {senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer"}
                </p>
                <p className="text-xs text-slate-500 mt-1 font-mono">
                  {senderProfile.senderEmail || ASRAF_DEFAULT_LINKS.email}
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenSenderSettings}
                className="text-xs font-semibold text-indigo-600 hover:underline cursor-pointer shrink-0"
              >
                Edit Profile
              </button>
            </div>

            <div className="space-y-2.5 text-xs">
              {[
                { label: "Portfolio Website", url: resolvedPortfolioUrl, key: "hub_port" },
                { label: "Upwork Profile", url: resolvedUpworkUrl, key: "hub_upw" },
                { label: "30-Min Calendly", url: resolvedCalendlyUrl, key: "hub_cal" },
                { label: "LinkedIn Profile", url: resolvedLinkedinUrl, key: "hub_li" },
              ].map((linkItem) => (
                <div
                  key={linkItem.key}
                  className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 last:border-b-0"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-800">{linkItem.label}</p>
                    <a
                      href={linkItem.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[11px] text-indigo-700 hover:underline truncate block"
                    >
                      {linkItem.url}
                    </a>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(linkItem.url, linkItem.key, `Copied ${linkItem.label}`)}
                    className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 px-2.5 py-1 rounded-md text-[11px] font-semibold shrink-0 cursor-pointer"
                  >
                    {copiedKey === linkItem.key ? "Copied" : "Copy"}
                  </button>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-slate-100 space-y-2">
              <p className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                <Award className="w-4 h-4 text-indigo-600" />
                Verified Certifications
              </p>
              <ul className="space-y-1.5 text-xs text-slate-700">
                {ASRAF_CERTIFICATIONS.map((cert) => (
                  <li key={cert} className="flex items-center gap-2">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                    <span>{cert}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-1.5 text-xs text-slate-600">
              <p className="font-bold text-slate-900">Service Scope &amp; Deliverability Rules</p>
              <p className="leading-relaxed">
                Pitch{" "}
                <strong>
                  QBO/Xero Bookkeeping, Catch-Up Clean-Up, Payroll &amp; Payroll Tax, and Tax Form Prep under an EA
                </strong>
                . For CPA/tax firms, offer client-file support for their review (never claim direct filing). Keep cold emails under{" "}
                {dailySafeTarget}/day with clean formatting and a polite opt-out line.
              </p>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="border-b border-slate-100 pb-3">
              <h2 className="text-base font-bold text-slate-900">
                Client Proof &amp; Case Study Library
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Verified outcomes from your portfolio. Drop straight into any active prospect&apos;s
                pitch.
              </p>
            </div>

            <div className="divide-y divide-slate-100">
              {ASRAF_PROOF_SNIPPETS.map((snippet) => (
                <div key={snippet.id} className="py-4 first:pt-1 last:pb-1 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-900">{snippet.label}</span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(snippet.line, snippet.id, "Case study copied")}
                        className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-semibold px-2.5 py-1 rounded-md cursor-pointer"
                      >
                        {copiedKey === snippet.id ? "Copied" : "Copy Text"}
                      </button>
                      {activeLead && (
                        <button
                          type="button"
                          onClick={() => {
                            void handleInsertLineIntoPitch(snippet.line, snippet.shortTag);
                            setStudioMode("desk");
                          }}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold px-2.5 py-1 rounded-md cursor-pointer"
                        >
                          Insert for {activeLead.companyName}
                        </button>
                      )}
                    </div>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">{snippet.line}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* MODE 2: READ-ONLY SENT HISTORY / OUTBOX */}
      {studioMode === "tracker" && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Header Row */}
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-bold text-slate-900">
                Sent History
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Record of emails already sent, Gmail delivery &amp; replies (last 60 days, no open-tracking pixels)
                {deliveryReport?.checkedAt && (
                  <>
                    {" · "}Checked {new Date(deliveryReport.checkedAt).toLocaleString()}
                  </>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {filteredTrackerLeads.length > 0 && (
                <button
                  type="button"
                  onClick={handleExportTrackerCsv}
                  className="bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-semibold py-2 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              )}
              {onCheckGmailDeliveryReport && (
                <button
                  type="button"
                  disabled={checkingDelivery}
                  onClick={() => void handleCheckDeliveryReport()}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {checkingDelivery ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  {checkingDelivery ? "Checking Gmail..." : "Check Delivery & Replies"}
                </button>
              )}
            </div>
          </div>

          {deliveryError && (
            <div className="px-5 py-2.5 border-b border-rose-200 bg-rose-50 flex items-center gap-2 text-xs text-rose-800">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
              <span>{deliveryError}</span>
            </div>
          )}

          {/* Flat Hairline-Divided Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 border-b border-slate-200 bg-slate-50/40">
            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">
                {deliveryReport ? "Confirmed sent" : "Total contacted"}
              </p>
              <p className="text-xl font-bold text-slate-900 tabular-nums mt-0.5">
                {deliveryReport ? deliverySets.sent.size : contactedLeads.length}
              </p>
            </div>
            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">Bounced</p>
              <p
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  deliveryReport && deliverySets.bounced.size > 0
                    ? "text-rose-700"
                    : "text-slate-900"
                }`}
              >
                {deliveryReport ? deliverySets.bounced.size : "—"}
              </p>
            </div>
            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">
                {deliveryReport ? "Replied in Gmail" : "Replied / Booked"}
              </p>
              <p
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  (deliveryReport ? deliverySets.replied.size : dueFollowupStats.repliedOrBooked) > 0
                    ? "text-emerald-700"
                    : "text-slate-900"
                }`}
              >
                {deliveryReport ? deliverySets.replied.size : dueFollowupStats.repliedOrBooked}
              </p>
            </div>
            <div className="px-5 py-3.5">
              <p className="text-xs text-slate-500">Due 3+ days</p>
              <p
                className={`text-xl font-bold tabular-nums mt-0.5 ${
                  dueFollowupStats.due3Leads.length > 0 ? "text-amber-700" : "text-slate-900"
                }`}
              >
                {dueFollowupStats.due3Leads.length}
              </p>
            </div>
          </div>

          {/* Segmented Stage Filter Tabs & Search */}
          <div className="px-5 py-3 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg overflow-x-auto max-w-full">
              {[
                { id: "All", label: "All", count: trackerTabCounts.all },
                { id: LeadStatus.SENT, label: "Sent", count: trackerTabCounts.sent },
                { id: "due_3plus", label: "Due 3d+", count: trackerTabCounts.due3 },
                { id: "bounced", label: "Bounced", count: trackerTabCounts.bounced },
                { id: LeadStatus.REPLIED, label: "Replied", count: trackerTabCounts.replied },
                { id: LeadStatus.BOOKED, label: "Booked", count: trackerTabCounts.booked },
              ].map((tab) => {
                const active = trackerStage === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setTrackerStage(tab.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition cursor-pointer whitespace-nowrap tabular-nums ${
                      active
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label} ({tab.count})
                  </button>
                );
              })}
            </div>

            <div className="relative w-full lg:w-64 shrink-0">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={trackerSearch}
                onChange={(e) => setTrackerSearch(e.target.value)}
                placeholder="Search company, owner, email..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 pl-8 pr-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>
          </div>

          {filteredTrackerLeads.length === 0 ? (
            <div className="py-12 px-6 text-center space-y-2.5">
              <Mail className="w-7 h-7 text-slate-300 mx-auto" />
              <p className="text-sm font-semibold text-slate-900">
                {contactedLeads.length === 0
                  ? "No outreach sent yet"
                  : "No contacted businesses match this filter"}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {contactedLeads.length === 0
                  ? "Send via Gmail or mark a contact as sent from Pitch Desk to track replies and follow-ups here."
                  : "Try switching filter tabs or clearing your search box."}
              </p>
              <div className="pt-1">
                {contactedLeads.length === 0 ? (
                  <button
                    type="button"
                    onClick={() => setStudioMode("desk")}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-4 rounded-lg text-xs cursor-pointer"
                  >
                    Go to Pitch Desk
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setTrackerStage("All");
                      setTrackerSearch("");
                    }}
                    className="bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                  >
                    Reset Filters
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500">
                    <th className="py-2.5 px-5">Business</th>
                    <th className="py-2.5 px-3">Recipient</th>
                    <th className="py-2.5 px-3">Message Sent</th>
                    <th className="py-2.5 px-3 text-right">Sent Date</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-5 text-right">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {filteredTrackerLeads.slice(0, trackerLimit).map((sLead) => {
                    const act = activityByLeadId.get(sLead.id);
                    const parsedSubj = act?.emailDraft
                      ? parseSubjectAndBody(act.emailDraft).subject
                      : "";
                    const daysAgo = getDaysSinceUpdate(sLead);
                    const leadEmailLower = String(sLead.email || "").trim().toLowerCase();
                    const isBounced = Boolean(leadEmailLower && deliverySets.bounced.has(leadEmailLower));
                    const isRepliedGmail = Boolean(leadEmailLower && deliverySets.replied.has(leadEmailLower));
                    const isSentGmail = Boolean(leadEmailLower && deliverySets.sent.has(leadEmailLower));
                    const bounceHint = deliveryReport?.bounceDetails?.[leadEmailLower];
                    const replyHint = deliveryReport?.replyDetails?.[leadEmailLower];
                    const sentIso = sLead.updatedAt || sLead.createdAt;
                    return (
                      <tr key={sLead.id} className="hover:bg-slate-50/70 transition">
                        <td className="py-3 px-5">
                          <button
                            type="button"
                            onClick={() => openSentDetail(sLead)}
                            className="font-semibold text-slate-900 hover:text-indigo-700 hover:underline text-left cursor-pointer"
                          >
                            {sLead.companyName}
                          </button>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            {[sLead.city, sLead.state].filter(Boolean).join(", ")}
                            {sLead.specialty ? ` · ${sLead.specialty}` : ""}
                            {isBounced && (
                              <span
                                className="text-rose-700 font-semibold"
                                title={bounceHint || "Delivery failed (bounced)"}
                              >
                                {" · "}Bounced
                              </span>
                            )}
                            {!isBounced && isRepliedGmail && (
                              <span
                                className="text-emerald-700 font-semibold"
                                title={replyHint || "Reply received in Gmail inbox"}
                              >
                                {" · "}Replied in Gmail
                              </span>
                            )}
                            {!isBounced && !isRepliedGmail && isSentGmail && (
                              <span className="text-indigo-700 font-medium">
                                {" · "}Delivered
                              </span>
                            )}
                          </p>
                          {isBounced && bounceHint && (
                            <p
                              className="text-[11px] text-rose-600 truncate max-w-[260px] mt-0.5"
                              title={bounceHint}
                            >
                              {bounceHint}
                            </p>
                          )}
                          {!isBounced && isRepliedGmail && replyHint && (
                            <p
                              className="text-[11px] text-emerald-700 truncate max-w-[260px] mt-0.5"
                              title={replyHint}
                            >
                              {replyHint}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <p className={isRealOwnerName(sLead.ownerName) ? "font-medium text-slate-800" : "text-slate-400"}>
                            {isRealOwnerName(sLead.ownerName) ? sLead.ownerName : "No owner name"}
                          </p>
                          <p className="font-mono text-[11px] text-slate-600">
                            {sLead.email || "Free channel"}
                          </p>
                        </td>
                        <td className="py-3 px-3 max-w-[280px]">
                          <button
                            type="button"
                            onClick={() => openSentDetail(sLead)}
                            className="text-left text-slate-700 hover:text-indigo-700 hover:underline max-w-full cursor-pointer block truncate"
                            title="Click to read full sent email"
                          >
                            {parsedSubj || (act?.emailDraft ? "View sent message" : "Sent via Pitch Desk")}
                          </button>
                          {sLead.notes && (
                            <p className="text-[11px] text-slate-400 truncate mt-0.5">
                              Note: {sLead.notes}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right whitespace-nowrap">
                          <p className="text-xs font-medium text-slate-700 tabular-nums">
                            {formatSentDateLabel(sentIso)}
                          </p>
                          <p
                            className={`text-[11px] tabular-nums ${
                              sLead.status === LeadStatus.SENT && daysAgo >= 3
                                ? "text-amber-700 font-medium"
                                : "text-slate-400"
                            }`}
                          >
                            {daysAgo === 0 ? "Today" : `${daysAgo}d ago`}
                          </p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <select
                              value={sLead.status}
                              onChange={(e) =>
                                onUpdateLeadStatus(sLead.id, e.target.value as LeadStatus)
                              }
                              className="bg-white border border-slate-200 rounded-md py-1 px-2 text-xs font-medium text-slate-800 cursor-pointer"
                            >
                              {Object.values(LeadStatus).map((st) => (
                                <option key={st} value={st}>
                                  {st}
                                </option>
                              ))}
                            </select>
                            {isRepliedGmail && sLead.status === LeadStatus.SENT && (
                              <button
                                type="button"
                                onClick={() => onUpdateLeadStatus(sLead.id, LeadStatus.REPLIED)}
                                className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1 px-2 rounded-md text-[11px] cursor-pointer"
                              >
                                Mark Replied
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => openSentDetail(sLead)}
                            className="bg-white hover:bg-slate-50 border border-slate-200 hover:border-indigo-300 text-slate-700 hover:text-indigo-700 font-semibold py-1.5 px-3 rounded-md text-xs inline-flex items-center gap-1.5 cursor-pointer transition"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            View Sent
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {filteredTrackerLeads.length > trackerLimit && (
                <div className="px-4 py-3 border-t border-slate-100 bg-slate-50/70 flex items-center justify-between text-xs">
                  <span className="text-slate-500 tabular-nums">
                    Showing {trackerLimit} of {filteredTrackerLeads.length} contacted prospects
                  </span>
                  <button
                    type="button"
                    onClick={() => setTrackerLimit((n) => n + 40)}
                    className="bg-white border border-slate-200 hover:border-indigo-300 text-indigo-700 font-semibold px-3 py-1.5 rounded-lg cursor-pointer"
                  >
                    Show +40 More ({filteredTrackerLeads.length - trackerLimit} left)
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODE 1: TOP-QUEUE FULL-WIDTH OUTREACH WORKBENCH */}
      {studioMode === "desk" && (
        <>
          {queuedLeads.length > 0 && (
            <div className="bg-white border border-indigo-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-900">
                  Active Batch Queue · {queuedLeads.length} prospects loaded
                </p>
                <p className="text-[11px] text-slate-500">
                  {batchProgress ||
                    "Every prospect auto-loads a unique 1-on-1 pitch, or batch-rewrite all with AI."}
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onSendEmailViaGmail && (
                  <button
                    type="button"
                    onClick={() => setShowBulkSendModal(true)}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Bulk Send Unique
                  </button>
                )}
                <button
                  type="button"
                  disabled={batchGenerating}
                  onClick={handleBatchGenerateQueued}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {batchGenerating ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="w-3.5 h-3.5" />
                  )}
                  {batchGenerating ? "Rewriting..." : `AI Rewrite All (${queuedLeads.length})`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setLocalFollowupQueueIds([]);
                    onClearQueue();
                  }}
                  className="bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-600 font-medium py-1.5 px-3 rounded-lg text-xs cursor-pointer whitespace-nowrap"
                >
                  Clear Batch
                </button>
              </div>
            </div>
          )}

          {savedLeads.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-md mx-auto space-y-3">
              <User className="w-8 h-8 text-slate-400 mx-auto" />
              <h3 className="text-base font-bold text-slate-900">No prospects saved yet</h3>
              <p className="text-xs text-slate-500">
                Find and save businesses in Lead Scout first, then come here to pitch them in
                seconds.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* TOP SECTION: FULL-WIDTH COLLAPSIBLE PROSPECT QUEUE STRIP */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-2">
                      <h2 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                        Prospect Queue
                      </h2>
                      <span className="text-xs font-mono text-slate-500 tabular-nums">
                        {activeQueueIndex >= 0 ? `#${activeQueueIndex + 1} of ` : ""}
                        {filteredQueueLeads.length}
                      </span>
                    </div>
                    {onSendEmailViaGmail && (
                      <button
                        type="button"
                        onClick={() => setShowBulkSendModal(true)}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1 px-2.5 rounded-md text-[11px] inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <Send className="w-3 h-3" />
                        Bulk Send Unique
                      </button>
                    )}

                    {/* Segmented Filter */}
                    <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-100 rounded-lg text-[11px]">
                      {(
                        [
                          { id: "all", label: `All (${queueCounts.all})` },
                          { id: "unsent", label: `To Pitch (${queueCounts.unsent})` },
                          { id: "has_email", label: `Email (${queueCounts.hasEmail})` },
                          { id: "free_reach", label: `Free Reach (${queueCounts.freeReach})` },
                          { id: "followup", label: `Sent+ (${queueCounts.followup})` },
                        ] as const
                      ).map((qf) => (
                        <button
                          key={qf.id}
                          type="button"
                          onClick={() => setQueueFilter(qf.id)}
                          className={`py-1 px-2.5 rounded-md font-semibold transition cursor-pointer whitespace-nowrap tabular-nums ${
                            queueFilter === qf.id
                              ? "bg-white text-slate-900 shadow-xs"
                              : "text-slate-600 hover:text-slate-900"
                          }`}
                        >
                          {qf.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Queue Search + Industry/Location + Stepper + Collapse */}
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="relative w-48 sm:w-56">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={queueSearch}
                        onChange={(e) => setQueueSearch(e.target.value)}
                        placeholder="Search business, owner..."
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 pl-8 pr-2.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <select
                      value={queueIndustry}
                      onChange={(e) => setQueueIndustry(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-700 cursor-pointer max-w-[160px] truncate"
                    >
                      <option value="All">All Industries</option>
                      {queueIndustries.map((ind) => (
                        <option key={ind} value={ind}>
                          {ind}
                        </option>
                      ))}
                    </select>

                    <select
                      value={queueLocation}
                      onChange={(e) => setQueueLocation(e.target.value)}
                      className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-700 cursor-pointer max-w-[150px] truncate"
                    >
                      <option value="All">All Locations</option>
                      {queueLocations.map((loc) => (
                        <option key={loc} value={loc}>
                          {loc}
                        </option>
                      ))}
                    </select>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => stepQueueLead(-1)}
                        disabled={filteredQueueLeads.length <= 1}
                        title="Previous prospect"
                        className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => stepQueueLead(1)}
                        disabled={filteredQueueLeads.length <= 1}
                        title="Next prospect"
                        className="p-1.5 border border-slate-200 rounded-md text-slate-600 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={jumpToNextUnsent}
                        title="Jump to next uncontacted prospect"
                        className="px-2.5 py-1.5 border border-slate-200 rounded-md text-xs font-semibold text-indigo-700 hover:bg-indigo-50 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        <SkipForward className="w-3 h-3" />
                        Next Unsent
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowTopQueue((v) => !v)}
                        className="px-2 py-1.5 border border-slate-200 rounded-md text-xs font-medium text-slate-600 hover:bg-slate-50 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                      >
                        {showTopQueue ? (
                          <>
                            <ChevronUp className="w-3.5 h-3.5" />
                            Hide
                          </>
                        ) : (
                          <>
                            <ChevronDown className="w-3.5 h-3.5" />
                            Show Queue
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                </div>

                {/* Horizontal Prospect Ribbon Cards */}
                {showTopQueue && (
                  <div className="p-3 bg-slate-50/50">
                    {filteredQueueLeads.length === 0 ? (
                      <div className="py-4 text-center text-xs text-slate-500">
                        No prospects match your current queue filters.
                      </div>
                    ) : (
                      <div className="flex items-stretch gap-2.5 overflow-x-auto pb-1">
                        {filteredQueueLeads.slice(0, ribbonLimit).map((qLead) => {
                          const isCurrent = activeLead?.id === qLead.id;
                          const bestCh = getBestFreeChannel(qLead);
                          const hasOwner = isRealOwnerName(qLead.ownerName);
                          const channelTag =
                            bestCh === "email"
                              ? "Email Ready"
                              : bestCh === "contact_form"
                                ? "Form Ready"
                                : bestCh === "facebook_dm"
                                  ? "FB DM"
                                  : bestCh === "instagram_dm"
                                    ? "IG DM"
                                    : bestCh === "phone_sms"
                                      ? "SMS / Call"
                                      : "LinkedIn";

                          return (
                            <button
                              key={qLead.id}
                              type="button"
                              onClick={() => handleLeadChange(qLead.id)}
                              className={`shrink-0 w-[235px] text-left rounded-lg p-3 border transition cursor-pointer flex flex-col justify-between gap-1.5 ${
                                isCurrent
                                  ? "bg-indigo-50/90 border-indigo-500 ring-1 ring-indigo-500/20"
                                  : "bg-white border-slate-200 hover:border-slate-300"
                              }`}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <span
                                  className={`text-xs font-bold leading-snug line-clamp-1 ${
                                    isCurrent ? "text-indigo-950" : "text-slate-900"
                                  }`}
                                >
                                  {qLead.companyName}
                                </span>
                                <span
                                  className={`text-[10px] font-semibold shrink-0 tabular-nums ${
                                    qLead.status !== LeadStatus.DRAFT
                                      ? "text-emerald-700"
                                      : hasLeadEmail(qLead)
                                        ? "text-indigo-700"
                                        : "text-slate-500"
                                  }`}
                                >
                                  {qLead.status !== LeadStatus.DRAFT ? qLead.status : channelTag}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
                                <span className="truncate">
                                  {hasOwner ? qLead.ownerName : "Owner unverified"} · {qLead.city},{" "}
                                  {qLead.state}
                                </span>
                                <span className="font-mono tabular-nums font-medium text-slate-700 shrink-0">
                                  ${getRetainerValue(qLead).toLocaleString()}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                        {filteredQueueLeads.length > ribbonLimit && (
                          <button
                            type="button"
                            onClick={() => setRibbonLimit((n) => n + 40)}
                            className="shrink-0 w-[165px] rounded-lg p-3 border border-dashed border-slate-300 bg-white hover:border-indigo-400 hover:text-indigo-700 text-slate-600 text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer"
                          >
                            <span>Load +40 More</span>
                            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                              {filteredQueueLeads.length - ribbonLimit} remaining
                            </span>
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {statusNotice && (
                <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-xl px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <Check className="w-4 h-4 text-emerald-600 shrink-0" />
                    <span>{statusNotice}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setStatusNotice(null)}
                    className="text-emerald-700 hover:text-emerald-950 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              {/* FULL-WIDTH WORKSPACE BELOW QUEUE: 8-COL COMPOSER + 4-COL SMART SIDEKICK */}
              {activeLead && (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                  {/* LEFT 8 COLS: COMPOSER WORKSTATION */}
                  <div className="lg:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
                    {/* Prospect Header Bar */}
                    <div className="p-4 sm:p-5 border-b border-slate-200 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                              {activeLead.companyName}
                            </h2>
                            <span className="text-slate-300">·</span>
                            <span className="font-medium text-slate-600">
                              {activeLead.specialty}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="text-slate-500 inline-flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {activeLead.city}, {activeLead.state}
                            </span>
                            <span className="text-slate-300">·</span>
                            <span className="font-mono tabular-nums font-semibold text-slate-800">
                              ${getRetainerValue(activeLead).toLocaleString()}/mo
                            </span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                            <span>
                              To:{" "}
                              <strong
                                className={
                                  isRealOwnerName(activeLead.ownerName)
                                    ? "text-slate-900"
                                    : "text-amber-700"
                                }
                              >
                                {isRealOwnerName(activeLead.ownerName)
                                  ? `${activeLead.ownerName}${
                                      activeLead.ownerTitle ? ` (${activeLead.ownerTitle})` : ""
                                    }`
                                  : "Owner unverified"}
                              </strong>
                            </span>
                            <span className="text-slate-300">·</span>
                            {activeLead.email ? (
                              <span className="font-mono font-semibold text-indigo-700">
                                {activeLead.email}
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium">
                                No email saved (free channels ready below)
                              </span>
                            )}
                            {activeLead.phone && (
                              <>
                                <span className="text-slate-300">·</span>
                                <a
                                  href={`tel:${activeLead.phone}`}
                                  className="font-mono text-slate-700 hover:text-indigo-700 inline-flex items-center gap-1"
                                >
                                  <Phone className="w-3 h-3" />
                                  {activeLead.phone}
                                </a>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <select
                            aria-label="Update prospect pipeline status"
                            value={activeLead.status}
                            onChange={(e) =>
                              onUpdateLeadStatus(activeLead.id, e.target.value as LeadStatus)
                            }
                            className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-semibold text-slate-800 cursor-pointer"
                          >
                            {Object.values(LeadStatus).map((st) => (
                              <option key={st} value={st}>
                                {st}
                              </option>
                            ))}
                          </select>

                          <button
                            type="button"
                            onClick={handleEnrichActiveLead}
                            disabled={enrichingActive}
                            className="bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 text-indigo-800 font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 transition cursor-pointer disabled:opacity-60 whitespace-nowrap"
                          >
                            {enrichingActive ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <UserSearch className="w-3.5 h-3.5" />
                            )}
                            {enrichingActive ? "Finding..." : "Find Person & Email"}
                          </button>

                          {onUpdateLeadDetails && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingContact((v) => {
                                  const opening = !v;
                                  if (opening && activeLead) {
                                    setEditOwnerName(
                                      isRealOwnerName(activeLead.ownerName) ? activeLead.ownerName : ""
                                    );
                                    setEditOwnerTitle(
                                      isRealOwnerName(activeLead.ownerName) && activeLead.ownerTitle
                                        ? activeLead.ownerTitle
                                        : ""
                                    );
                                    setEditEmail(activeLead.email || "");
                                    setEditContactError(null);
                                  }
                                  return opening;
                                });
                              }}
                              className="bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-semibold py-1.5 px-2.5 rounded-lg text-xs inline-flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                            >
                              <Pencil className="w-3 h-3" />
                              Edit
                            </button>
                          )}
                        </div>
                      </div>

                      {editingContact && onUpdateLeadDetails && (
                        <form
                          noValidate
                          onSubmit={handleSaveInlineContact}
                          className="pt-3 border-t border-slate-100 space-y-2"
                        >
                          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                            <input
                              type="text"
                              value={editOwnerName}
                              onChange={(e) => {
                                setEditOwnerName(e.target.value);
                                setEditContactError(null);
                              }}
                              placeholder="Owner / Name (or Name - Title)"
                              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <input
                              type="text"
                              value={editOwnerTitle}
                              onChange={(e) => setEditOwnerTitle(e.target.value)}
                              placeholder="Title (e.g. Owner, Partner)"
                              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <input
                              type="text"
                              inputMode="email"
                              value={editEmail}
                              onChange={(e) => {
                                setEditEmail(e.target.value);
                                setEditContactError(null);
                              }}
                              placeholder="owner@company.com"
                              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                            <div className="flex items-center gap-2">
                              <button
                                type="submit"
                                disabled={savingContact}
                                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3 py-1.5 rounded-lg text-xs cursor-pointer disabled:opacity-60"
                              >
                                {savingContact ? "Saving..." : "Save"}
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingContact(false);
                                  setEditContactError(null);
                                }}
                                className="text-xs text-slate-500 hover:text-slate-800 px-2 py-1.5 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                          {editContactError && (
                            <p className="text-[11px] font-medium text-rose-700">{editContactError}</p>
                          )}
                        </form>
                      )}

                      {/* Research Links Row */}
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 pt-1">
                        {safeHttpUrl(activeLead.website) && (
                          <a
                            href={safeHttpUrl(activeLead.website)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-indigo-700 inline-flex items-center gap-1 font-medium text-slate-700"
                          >
                            <Globe className="w-3 h-3" /> Website
                          </a>
                        )}
                        {getContactFormUrl(activeLead) && (
                          <a
                            href={getContactFormUrl(activeLead)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:text-emerald-800 inline-flex items-center gap-1 font-semibold text-emerald-700"
                          >
                            <FileText className="w-3 h-3" /> Contact Form
                          </a>
                        )}
                        {safeHttpUrl(activeLead.facebookUrl) && (
                          <a
                            href={safeHttpUrl(activeLead.facebookUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline font-medium text-blue-700"
                          >
                            Facebook
                          </a>
                        )}
                        {safeHttpUrl(activeLead.instagramUrl) && (
                          <a
                            href={safeHttpUrl(activeLead.instagramUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline font-medium text-pink-700"
                          >
                            Instagram
                          </a>
                        )}
                        {safeHttpUrl(activeLead.linkedinUrl) && (
                          <a
                            href={safeHttpUrl(activeLead.linkedinUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="hover:underline font-medium text-indigo-700"
                          >
                            LinkedIn
                          </a>
                        )}
                        {activeResearchLinks && (
                          <>
                            <a
                              href={activeResearchLinks.stateRegistry}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-slate-900 inline-flex items-center gap-1"
                            >
                              <Building2 className="w-3 h-3" />
                              {activeLead.directoryUrl
                                ? getDirectoryLabel(activeLead.directoryUrl, activeLead.state)
                                : activeLead.state === "FL"
                                  ? "Sunbiz"
                                  : "State Registry"}
                            </a>
                            <a
                              href={activeResearchLinks.googleOwnerSearch}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="hover:text-slate-900 inline-flex items-center gap-1"
                            >
                              <Search className="w-3 h-3" /> Google Owner
                            </a>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Channel Switcher Bar */}
                    <div className="px-4 sm:px-5 py-2.5 bg-slate-50/70 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1">
                        {activeAvailableChannels.map((ch) => {
                          const isSelected = activeChannel === ch.id;
                          return (
                            <button
                              key={ch.id}
                              type="button"
                              onClick={() => setActiveChannel(ch.id)}
                              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5 ${
                                isSelected
                                  ? "bg-slate-900 text-white"
                                  : ch.ready
                                    ? "bg-white border border-slate-200 text-slate-800 hover:border-indigo-300"
                                    : "text-slate-500 hover:text-slate-800"
                              }`}
                            >
                              <span>{ch.shortLabel}</span>
                              {ch.ready && (
                                <span
                                  className={`text-[10px] font-bold ${
                                    isSelected ? "text-emerald-300" : "text-emerald-600"
                                  }`}
                                >
                                  Ready
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>

                      {activeChannel === "email" && (
                        <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 rounded-lg text-[11px]">
                          <button
                            type="button"
                            onClick={() => setEmailViewMode("edit")}
                            className={`px-2.5 py-1 rounded-md font-semibold cursor-pointer ${
                              emailViewMode === "edit"
                                ? "bg-white text-slate-900 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            Edit Draft
                          </button>
                          <button
                            type="button"
                            onClick={() => setEmailViewMode("preview")}
                            className={`px-2.5 py-1 rounded-md font-semibold inline-flex items-center gap-1 cursor-pointer ${
                              emailViewMode === "preview"
                                ? "bg-white text-indigo-700 shadow-xs"
                                : "text-slate-600 hover:text-slate-900"
                            }`}
                          >
                            <Eye className="w-3 h-3" />
                            Inbox Preview
                          </button>
                        </div>
                      )}
                    </div>

                    {/* CHANNEL 1: EMAIL COMPOSER */}
                    {activeChannel === "email" && (
                      <div className="p-4 sm:p-5 space-y-4">
                        {sentStatuses.has(activeLead.status) && (
                          <div className="bg-slate-50 border border-slate-300 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-800">
                            <span>
                              Already contacted (<strong>{activeLead.status}</strong> ·{" "}
                              {formatSentDateLabel(activeLead.updatedAt || activeLead.createdAt)}). Avoid re-sending the same intro email.
                            </span>
                            <button
                              type="button"
                              onClick={() => openSentDetail(activeLead)}
                              className="bg-white border border-slate-300 hover:border-indigo-300 text-indigo-700 font-semibold py-1 px-2.5 rounded-md text-xs shrink-0 cursor-pointer"
                            >
                              View Sent Record
                            </button>
                          </div>
                        )}
                        {!hasLeadEmail(activeLead) && (
                          <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-950">
                            <span>
                              No email saved for <strong>{activeLead.companyName}</strong> yet. Run{" "}
                              <strong>Find Person &amp; Email</strong> above or switch to a 100%
                              free channel.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const fb = getBestFreeChannel({ ...activeLead, email: "" });
                                setActiveChannel(fb === "email" ? "contact_form" : fb);
                              }}
                              className="bg-amber-800 hover:bg-amber-900 text-white font-semibold py-1 px-2.5 rounded-md text-xs shrink-0 cursor-pointer"
                            >
                              Switch to Best Free Channel
                            </button>
                          </div>
                        )}

                        {/* Cadence, Style & Deliverability Toolbar */}
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {(
                              [
                                { id: "day1", label: "Day 1 Intro" },
                                { id: "day3", label: "Day 3 Bump" },
                                { id: "day7", label: "Day 7 Case Study" },
                                { id: "day14", label: "Day 14 Breakup" },
                              ] as const
                            ).map((seq) => (
                              <button
                                key={seq.id}
                                type="button"
                                onClick={() => handleApplySequenceStep(seq.id)}
                                className={`py-1 px-2.5 rounded-md text-xs font-semibold transition cursor-pointer ${
                                  sequenceStep === seq.id
                                    ? "bg-indigo-600 text-white"
                                    : "bg-slate-100 hover:bg-slate-200 text-slate-700"
                                }`}
                              >
                                {seq.label}
                              </button>
                            ))}

                            <span className="text-slate-300 mx-0.5">|</span>

                            {(
                              [
                                { id: "diagnostic", label: "Diagnostic" },
                                { id: "proof_led", label: "Proof-Led" },
                                { id: "ultra_short", label: "3-Line Short" },
                              ] as const
                            ).map((st) => (
                              <button
                                key={st.id}
                                type="button"
                                onClick={() => handleSwitchPitchStyle(st.id)}
                                className={`py-1 px-2 rounded-md text-[11px] font-semibold border transition cursor-pointer ${
                                  pitchStyle === st.id
                                    ? "bg-slate-900 text-white border-slate-900"
                                    : "bg-white text-slate-600 border-slate-200 hover:border-slate-300"
                                }`}
                              >
                                {st.label}
                              </button>
                            ))}

                            <button
                              type="button"
                              onClick={handleAiRewrite}
                              disabled={loadingAi}
                              className="py-1 px-2.5 rounded-md text-xs font-semibold border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-800 inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              {loadingAi ? (
                                <Loader2 className="w-3 h-3 animate-spin" />
                              ) : (
                                <Sparkles className="w-3 h-3" />
                              )}
                              {loadingAi ? "Rewriting..." : "AI Rewrite"}
                            </button>
                          </div>

                          {deliverability && (
                            <div className="flex items-center gap-2 text-xs tabular-nums">
                              <button
                                type="button"
                                onClick={() => setShowDeliverabilityDetails((v) => !v)}
                                className={`font-semibold inline-flex items-center gap-1 cursor-pointer ${
                                  deliverability.score >= 85
                                    ? "text-emerald-700"
                                    : deliverability.score >= 65
                                      ? "text-amber-700"
                                      : "text-rose-700"
                                }`}
                              >
                                {deliverability.score >= 85 ? (
                                  <ShieldCheck className="w-3.5 h-3.5" />
                                ) : (
                                  <AlertTriangle className="w-3.5 h-3.5" />
                                )}
                                Inbox {deliverability.score}/100 · {deliverability.wordCount}w
                              </button>
                              {deliverability.score < 95 && (
                                <button
                                  type="button"
                                  onClick={handleOptimizeForInbox}
                                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1 px-2 rounded text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Wand2 className="w-3 h-3" />
                                  Fix
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        {showDeliverabilityDetails &&
                          deliverability &&
                          deliverability.issues.length > 0 && (
                            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5">
                              {deliverability.issues.map((issue, idx) => (
                                <div key={idx} className="flex items-start gap-2 text-xs text-slate-600">
                                  <Info className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                                  <span>
                                    <strong className="text-slate-800">{issue.message}</strong>:{" "}
                                    {issue.fixHint}
                                  </span>
                                </div>
                              ))}
                            </div>
                          )}

                        {/* Unreplaced Placeholder Pre-Send Guard */}
                        {/\{[a-zA-Z0-9_]+\}|\[Your [^\]]+\]/.test(emailDraft) && (
                          <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-900">
                            <span className="inline-flex items-center gap-1.5 font-medium">
                              <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                              Placeholder token detected in draft. Replace before sending.
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                const cleaned = buildLocalDraft(activeLead, selectedTemplate, sequenceStep, pitchStyle);
                                setEmailDraft(cleaned.emailDraft);
                                void handleSaveDraftEdits(cleaned.emailDraft, linkedinDraft);
                                showNotice("Replaced all template placeholders cleanly.");
                              }}
                              className="bg-rose-700 hover:bg-rose-800 text-white font-semibold py-1 px-2.5 rounded text-[11px] cursor-pointer"
                            >
                              Auto-Fill Placeholders
                            </button>
                          </div>
                        )}

                        {/* 1-Click Subject Line Variants */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="font-semibold text-slate-500 mr-0.5">Subject angle:</span>
                          {[
                            {
                              id: "direct",
                              label: "Direct Question",
                              subj: `QuickBooks question for ${activeLead.companyName}`,
                            },
                            {
                              id: "local",
                              label: "Local Focus",
                              subj: `${activeLead.specialty} bookkeeping for ${activeLead.companyName} (${activeLead.city})`,
                            },
                            {
                              id: "proof",
                              label: "Case Study",
                              subj: `${matchedSidekickProof.shortTag} cleanup note for ${activeLead.companyName}`,
                            },
                          ].map((v) => {
                            const isActiveSubj = parsedEmail.subject.trim() === v.subj.trim();
                            return (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  const nextDraft = formatSubjectAndBody(v.subj, parsedEmail.body);
                                  setEmailDraft(nextDraft);
                                  void handleSaveDraftEdits(nextDraft, linkedinDraft);
                                }}
                                className={`px-2 py-0.5 rounded border font-medium transition cursor-pointer ${
                                  isActiveSubj
                                    ? "bg-indigo-50 border-indigo-300 text-indigo-800 font-semibold"
                                    : "bg-slate-50 border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                                }`}
                              >
                                {v.label}
                              </button>
                            );
                          })}
                        </div>

                        {/* Subject + Body Editor OR Rendered Inbox Preview */}
                        {emailViewMode === "preview" ? (
                          <div className="border border-slate-200 rounded-xl bg-slate-50/40 p-5 space-y-4">
                            <div className="border-b border-slate-200 pb-3 space-y-1.5">
                              <p className="text-base font-bold text-slate-900">
                                {parsedEmail.subject || "(No subject)"}
                              </p>
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                                <span>
                                  From:{" "}
                                  <strong className="text-slate-800">
                                    {senderProfile.senderName || "Asraf"}
                                  </strong>{" "}
                                  &lt;{gmailSenderEmail || senderProfile.senderEmail || ASRAF_DEFAULT_LINKS.email}&gt;
                                </span>
                                <span className="font-mono">
                                  To: {activeLead.email || "(Verify email or send via free channel)"}
                                </span>
                              </div>
                            </div>
                            <div className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
                              {parsedEmail.body}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="flex items-center gap-3 border-b border-slate-200 pb-2">
                              <span className="text-xs font-semibold text-slate-500 w-14 shrink-0">
                                Subject
                              </span>
                              <input
                                type="text"
                                value={parsedEmail.subject}
                                onChange={(e) =>
                                  setEmailDraft(
                                    formatSubjectAndBody(e.target.value, parsedEmail.body)
                                  )
                                }
                                onBlur={() => handleSaveDraftEdits()}
                                className="w-full text-sm font-semibold text-slate-900 bg-transparent focus:outline-none"
                                placeholder="Subject line..."
                              />
                            </div>

                            <textarea
                              rows={12}
                              value={parsedEmail.body}
                              onChange={(e) =>
                                setEmailDraft(
                                  formatSubjectAndBody(parsedEmail.subject, e.target.value)
                                )
                              }
                              onBlur={() => handleSaveDraftEdits()}
                              className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                            />
                          </div>
                        )}

                        {/* Bottom Send Bar */}
                        <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-2">
                            {onSendEmailViaGmail && (
                              <button
                                type="button"
                                onClick={() => openDirectSendDialog()}
                                className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-4 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Send via Gmail
                              </button>
                            )}
                            <a
                              href={getGmailComposeHref()}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => handleLogEmailLaunch("Gmail", false)}
                              className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold py-2 px-3 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                              Open Gmail Tab
                            </a>
                            {filteredQueueLeads.length > 1 && (
                              <a
                                href={getGmailComposeHref()}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => handleLogEmailLaunch("Gmail", true)}
                                className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-800 font-semibold py-2 px-3 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                Gmail &amp; Next
                                <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
                              </a>
                            )}
                            <a
                              href={getMailtoHref()}
                              onClick={() => handleLogEmailLaunch("Mail App", false)}
                              className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold py-2 px-3 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <Mail className="w-3.5 h-3.5 text-slate-500" />
                              Mail App
                            </a>
                            <button
                              onClick={() =>
                                copyText(emailDraft, "email", "Email copied to clipboard")
                              }
                              type="button"
                              className="text-xs bg-white hover:bg-slate-50 border border-slate-200 text-slate-700 font-semibold py-2 px-3 rounded-lg inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                            >
                              {copiedKey === "email" ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-slate-500" />
                              )}
                              {copiedKey === "email" ? "Copied" : "Copy"}
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              onClick={() => handleMarkAsSent(false)}
                              type="button"
                              className="bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-semibold py-2 px-3 rounded-lg transition text-xs cursor-pointer whitespace-nowrap"
                            >
                              Mark Sent
                            </button>
                            {filteredQueueLeads.length > 1 && (
                              <button
                                onClick={() => handleMarkAsSent(true)}
                                type="button"
                                className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 px-3.5 rounded-lg transition text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                              >
                                Mark Sent &amp; Next
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* CHANNEL 2: WEBSITE CONTACT FORM */}
                    {activeChannel === "contact_form" && (
                      <div className="p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900">
                              Website Contact Form Pitch (100% Free)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Submits directly to the business inbox even when their direct email
                              isn&apos;t published.
                            </p>
                          </div>
                          {getContactFormUrl(activeLead) ? (
                            <a
                              href={getContactFormUrl(activeLead)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() =>
                                copyText(
                                  contactFormBody,
                                  "form_open",
                                  "Message copied. Paste into their contact page"
                                )
                              }
                              className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-2 px-3.5 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              {copiedKey === "form_open"
                                ? "Copied! Opening..."
                                : "Copy & Open Contact Page"}
                            </a>
                          ) : (
                            <span className="text-xs text-slate-400">No website URL saved</span>
                          )}
                        </div>

                        <div className="space-y-3">
                          <div className="flex items-center gap-3 border-b border-slate-200 pb-2">
                            <span className="text-xs font-semibold text-slate-500 w-14 shrink-0">
                              Subject
                            </span>
                            <input
                              type="text"
                              value={contactFormSubject}
                              onChange={(e) => setContactFormSubject(e.target.value)}
                              className="w-full text-sm font-semibold text-slate-900 bg-transparent focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => copyText(contactFormSubject, "form_subj")}
                              className="text-xs font-semibold text-indigo-600 hover:underline shrink-0 cursor-pointer"
                            >
                              {copiedKey === "form_subj" ? "Copied" : "Copy"}
                            </button>
                          </div>

                          <textarea
                            rows={11}
                            value={contactFormBody}
                            onChange={(e) => setContactFormBody(e.target.value)}
                            className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div className="pt-3 border-t border-slate-200 flex flex-wrap justify-between items-center gap-2">
                          <button
                            type="button"
                            onClick={() => copyText(contactFormBody, "form_body", "Copied form note")}
                            className="text-xs bg-white hover:bg-slate-50 border border-slate-200 font-semibold py-2 px-3 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                            {copiedKey === "form_body" ? "Copied" : "Copy Message"}
                          </button>

                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkFreeChannelSent(
                                  "Website Contact Form",
                                  `Subject: ${contactFormSubject}\n\n${contactFormBody}`,
                                  false
                                )
                              }
                              className="bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold py-2 px-3 rounded-lg text-xs cursor-pointer"
                            >
                              Mark Sent
                            </button>
                            {filteredQueueLeads.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleMarkFreeChannelSent(
                                    "Website Contact Form",
                                    `Subject: ${contactFormSubject}\n\n${contactFormBody}`,
                                    true
                                  )
                                }
                                className="bg-slate-900 hover:bg-emerald-700 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
                              >
                                Mark Sent &amp; Next
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* CHANNEL 3 & 4: FACEBOOK & INSTAGRAM DM */}
                    {(activeChannel === "facebook_dm" || activeChannel === "instagram_dm") && (
                      <div className="p-4 sm:p-5 space-y-5">
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">
                                Facebook Page Messenger DM (100% Free)
                              </h3>
                              <p className="text-xs text-slate-500">
                                Includes your QBO ProAdvisor intro &amp; portfolio URL to request
                                the owner&apos;s email.
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => copyText(facebookDmText, "fb_dm")}
                                className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                              >
                                {copiedKey === "fb_dm" ? "Copied" : "Copy DM"}
                              </button>
                              <a
                                href={
                                  safeHttpUrl(activeLead.facebookUrl) ||
                                  activeResearchLinks?.facebookSearch ||
                                  "https://www.facebook.com"
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => copyText(facebookDmText, "fb_open")}
                                className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                {safeHttpUrl(activeLead.facebookUrl)
                                  ? "Copy & Open Facebook"
                                  : "Search Facebook"}
                              </a>
                            </div>
                          </div>
                          <textarea
                            rows={4}
                            value={facebookDmText}
                            onChange={(e) => setFacebookDmText(e.target.value)}
                            className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-blue-500"
                          />
                        </div>

                        <div className="pt-4 border-t border-slate-200 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">
                                Instagram DM (100% Free)
                              </h3>
                              <p className="text-xs text-slate-500">
                                Casual 2-sentence DM linking your portfolio to bypass gatekeepers.
                              </p>
                            </div>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => copyText(instagramDmText, "ig_dm")}
                                className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                              >
                                {copiedKey === "ig_dm" ? "Copied" : "Copy DM"}
                              </button>
                              <a
                                href={
                                  safeHttpUrl(activeLead.instagramUrl) ||
                                  activeResearchLinks?.instagramSearch ||
                                  "https://www.instagram.com"
                                }
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => copyText(instagramDmText, "ig_open")}
                                className="bg-pink-600 hover:bg-pink-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                {safeHttpUrl(activeLead.instagramUrl)
                                  ? "Copy & Open Instagram"
                                  : "Search Instagram"}
                              </a>
                            </div>
                          </div>
                          <textarea
                            rows={4}
                            value={instagramDmText}
                            onChange={(e) => setInstagramDmText(e.target.value)}
                            className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-pink-500"
                          />
                        </div>

                        <div className="pt-3 border-t border-slate-200 flex flex-wrap justify-between items-center gap-3">
                          <span className="text-xs text-slate-500">
                            Once they reply with owner email, click <strong>Edit</strong> at top to
                            save it.
                          </span>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkFreeChannelSent(
                                  activeChannel === "instagram_dm"
                                    ? "Instagram DM"
                                    : "Facebook DM",
                                  activeChannel === "instagram_dm"
                                    ? instagramDmText
                                    : facebookDmText,
                                  false
                                )
                              }
                              className="bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold py-2 px-3 rounded-lg text-xs cursor-pointer"
                            >
                              Mark Sent
                            </button>
                            {filteredQueueLeads.length > 1 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleMarkFreeChannelSent(
                                    activeChannel === "instagram_dm"
                                      ? "Instagram DM"
                                      : "Facebook DM",
                                    activeChannel === "instagram_dm"
                                      ? instagramDmText
                                      : facebookDmText,
                                    true
                                  )
                                }
                                className="bg-slate-900 hover:bg-emerald-700 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
                              >
                                Mark Sent &amp; Next
                                <ChevronRight className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* CHANNEL 5: PHONE / SMS / COLD CALL */}
                    {activeChannel === "phone_sms" && (
                      <div className="p-4 sm:p-5 space-y-4">
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                                <Smartphone className="w-4 h-4 text-indigo-600" />
                                1-Tap Free SMS &amp; Call Script
                              </h3>
                              <p className="text-xs text-slate-500">
                                Sends from your phone/Mac Messages app at zero cost with{" "}
                                {senderProfile.firmName ? `${senderProfile.firmName}'s` : "your"}{" "}
                                portfolio URL.
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {activeLead.phone && (
                                <>
                                  <a
                                    href={buildSmsHref(activeLead.phone, smsDraftText)}
                                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Smartphone className="w-3.5 h-3.5" />
                                    Send SMS ({activeLead.phone})
                                  </a>
                                  <a
                                    href={`tel:${activeLead.phone}`}
                                    className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 whitespace-nowrap"
                                  >
                                    <Phone className="w-3.5 h-3.5" />
                                    Call Now
                                  </a>
                                </>
                              )}
                              <button
                                type="button"
                                onClick={() => copyText(smsDraftText, "sms_copy")}
                                className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                              >
                                {copiedKey === "sms_copy" ? "Copied" : "Copy SMS"}
                              </button>
                            </div>
                          </div>
                          <textarea
                            rows={3}
                            value={smsDraftText}
                            onChange={(e) => setSmsDraftText(e.target.value)}
                            className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>

                        <div className="bg-slate-900 text-slate-100 rounded-xl p-4 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-xs font-bold text-white flex items-center gap-2">
                              <Phone className="w-3.5 h-3.5 text-emerald-400" />
                              30-Second Call &amp; Gatekeeper Script
                            </span>
                            <button
                              type="button"
                              onClick={() => copyText(coldCallScriptText, "call_script")}
                              className="text-xs bg-slate-800 hover:bg-slate-700 text-slate-200 px-2.5 py-1 rounded cursor-pointer"
                            >
                              {copiedKey === "call_script" ? "Copied" : "Copy Script"}
                            </button>
                          </div>
                          <pre className="whitespace-pre-wrap font-sans text-xs text-slate-200 leading-relaxed">
                            {coldCallScriptText}
                          </pre>
                        </div>

                        <div className="pt-2 border-t border-slate-200 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkFreeChannelSent("Phone / SMS", smsDraftText, false)
                            }
                            className="bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold py-2 px-3 rounded-lg text-xs cursor-pointer"
                          >
                            Mark Contacted
                          </button>
                          {filteredQueueLeads.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkFreeChannelSent("Phone / SMS", smsDraftText, true)
                              }
                              className="bg-slate-900 hover:bg-emerald-700 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
                            >
                              Mark Sent &amp; Next
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}

                    {/* CHANNEL 6: LINKEDIN */}
                    {activeChannel === "linkedin" && (
                      <div className="p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap justify-between items-center gap-2">
                          <div>
                            <h3 className="text-sm font-bold text-slate-900 flex items-center gap-1.5">
                              <MessageSquare className="w-4 h-4 text-indigo-600" />
                              LinkedIn Connection &amp; DM Note (100% Free)
                            </h3>
                            <p className="text-xs text-slate-500">
                              Short note featuring your QBO ProAdvisor credentials, portfolio &amp;
                              Upwork link.
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            {activeResearchLinks && (
                              <a
                                href={activeResearchLinks.linkedinPeopleSearch}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3 rounded-lg inline-flex items-center gap-1.5"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                                Open LinkedIn
                              </a>
                            )}
                            <button
                              onClick={() => copyText(linkedinDraft, "li_copy")}
                              type="button"
                              className="text-xs bg-white hover:bg-slate-50 border border-slate-200 font-semibold py-1.5 px-3 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              {copiedKey === "li_copy" ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5 text-slate-500" />
                              )}
                              {copiedKey === "li_copy" ? "Copied" : "Copy Note"}
                            </button>
                          </div>
                        </div>

                        <textarea
                          rows={7}
                          value={linkedinDraft}
                          onChange={(e) => setLinkedinDraft(e.target.value)}
                          onBlur={() => handleSaveDraftEdits(emailDraft, linkedinDraft)}
                          className="w-full bg-slate-50/70 border border-slate-200 rounded-lg p-3.5 text-sm text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />

                        <div className="pt-2 border-t border-slate-200 flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              handleMarkFreeChannelSent("LinkedIn DM", linkedinDraft, false)
                            }
                            className="bg-white border border-slate-200 hover:border-slate-300 text-slate-800 font-semibold py-2 px-3 rounded-lg text-xs cursor-pointer"
                          >
                            Mark Sent
                          </button>
                          {filteredQueueLeads.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                handleMarkFreeChannelSent("LinkedIn DM", linkedinDraft, true)
                              }
                              className="bg-slate-900 hover:bg-emerald-700 text-white font-semibold py-2 px-4 rounded-lg text-xs inline-flex items-center gap-1 cursor-pointer"
                            >
                              Mark Sent &amp; Next
                              <ChevronRight className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* RIGHT 4 COLS: SMART OUTREACH SIDEKICK */}
                  <div className="lg:col-span-4 space-y-4">
                    {/* Sidekick 1: Next Best Strategy + Pitch Settings */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
                      <div className="flex items-center gap-2 border-b border-slate-100 pb-2.5">
                        <Target className="w-4 h-4 text-indigo-600 shrink-0" />
                        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
                          Smart Play &amp; Hook Controls
                        </h3>
                      </div>

                      <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 border border-slate-200/70 rounded-lg p-3">
                        {recommendedPlayText}
                      </p>

                      <div className="space-y-2.5">
                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700 block">
                            Service Pitch Focus
                          </label>
                          <select
                            value={serviceFocus}
                            onChange={(e) => setServiceFocus(e.target.value)}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs text-slate-900 cursor-pointer"
                          >
                            {Object.values(ServiceOffering).map((srv) => (
                              <option key={srv} value={srv}>
                                {srv}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="space-y-1">
                          <label className="text-[11px] font-semibold text-slate-700 block">
                            Hook Template
                          </label>
                          <select
                            value={selectedTemplate.id}
                            onChange={(e) => {
                              const match = allTemplates.find((t) => t.id === e.target.value);
                              if (match) {
                                setSelectedTemplate(match);
                                const next = buildLocalDraft(
                                  activeLead,
                                  match,
                                  "day1",
                                  pitchStyle
                                );
                                setEmailDraft(next.emailDraft);
                                setLinkedinDraft(next.linkedinDraft);
                                setSequenceStep("day1");
                              }
                            }}
                            className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs text-slate-900 cursor-pointer"
                          >
                            {allTemplates.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="pt-1 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
                          <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includePortfolio}
                              onChange={(e) => setIncludePortfolio(e.target.checked)}
                              className="accent-indigo-600 cursor-pointer"
                            />
                            Portfolio URL
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includeUpwork}
                              onChange={(e) => setIncludeUpwork(e.target.checked)}
                              className="accent-indigo-600 cursor-pointer"
                            />
                            Upwork Profile
                          </label>
                          <label className="inline-flex items-center gap-1.5 text-slate-700 font-medium cursor-pointer">
                            <input
                              type="checkbox"
                              checked={includeCalendly}
                              onChange={(e) => setIncludeCalendly(e.target.checked)}
                              className="accent-indigo-600 cursor-pointer"
                            />
                            30-Min Calendly
                          </label>
                        </div>
                      </div>
                    </div>

                    {/* Sidekick 2: Detected Business Pain Points (1-click Insert) */}
                    {activeLead.painPoints && activeLead.painPoints.length > 0 && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider border-b border-slate-100 pb-2">
                          Detected Pain Points ({activeLead.bookkeepingSystem || "QBO"})
                        </h3>
                        <div className="divide-y divide-slate-100">
                          {activeLead.painPoints.map((pp, idx) => (
                            <div
                              key={idx}
                              className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-2 text-xs"
                            >
                              <span className="text-slate-600 leading-relaxed">{pp}</span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleInsertLineIntoPitch(
                                    `One common bottleneck I solve for ${activeLead.specialty.toLowerCase()} owners is ${pp.toLowerCase()}.`,
                                    "pain point"
                                  )
                                }
                                className="shrink-0 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 border border-indigo-200 px-2 py-0.5 rounded inline-flex items-center gap-0.5 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                Insert
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Sidekick 3: Matched Portfolio Proof + All Proof Snippets */}
                    <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                        <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                          <Award className="w-3.5 h-3.5 text-indigo-600" />
                          Matched Case Study Proof
                        </h3>
                        <span className="text-[11px] font-semibold text-indigo-700">
                          {matchedSidekickProof.shortTag}
                        </span>
                      </div>

                      <div className="bg-indigo-50/60 border border-indigo-200/80 rounded-lg p-3 space-y-2">
                        <p className="text-xs font-bold text-indigo-950">
                          {matchedSidekickProof.label}
                        </p>
                        <p className="text-xs text-slate-700 leading-relaxed">
                          {matchedSidekickProof.line}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            handleInsertLineIntoPitch(
                              matchedSidekickProof.line,
                              matchedSidekickProof.shortTag
                            )
                          }
                          className="w-full bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-1.5 px-3 rounded-md inline-flex items-center justify-center gap-1.5 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Insert Matched Proof into Pitch
                        </button>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {ASRAF_PROOF_SNIPPETS.filter((s) => s.id !== matchedSidekickProof.id).map(
                          (sn) => (
                            <button
                              key={sn.id}
                              type="button"
                              onClick={() => handleInsertLineIntoPitch(sn.line, sn.shortTag)}
                              className="bg-slate-50 hover:bg-indigo-50 border border-slate-200 text-slate-700 hover:text-indigo-800 text-[11px] font-semibold px-2 py-1 rounded-md cursor-pointer"
                            >
                              + {sn.shortTag}
                            </button>
                          )
                        )}
                      </div>
                    </div>

                    {/* Sidekick 4: Call & Reply Notes (Synced to Pipeline) */}
                    {onUpdateLeadNotes && (
                      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                            <StickyNote className="w-3.5 h-3.5 text-slate-500" />
                            Call &amp; Reply Notes
                          </h3>
                          <button
                            type="button"
                            disabled={savingNotes || (activeLead.notes || "") === prospectNotes}
                            onClick={handleSaveNotes}
                            className="text-[11px] font-semibold text-indigo-700 hover:underline disabled:text-slate-400 disabled:no-underline cursor-pointer"
                          >
                            {savingNotes ? "Saving..." : "Save Note"}
                          </button>
                        </div>
                        <textarea
                          rows={3}
                          value={prospectNotes}
                          onChange={(e) => setProspectNotes(e.target.value)}
                          onBlur={handleSaveNotes}
                          placeholder="Log receptionist answer, QBO pain points, or follow-up reminder..."
                          className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* EXPLICIT USER CONFIRMATION DIALOG FOR DIRECT GMAIL SENDING */}
      {pendingSendConfirm && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => !sendingDirectGmail && setPendingSendConfirm(null)}
          role="dialog"
          aria-modal="true"
          aria-label="Confirm sending email via Gmail"
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirm Send Email via Gmail?
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Review recipient, subject, and message before sending from your Gmail account.
                </p>
              </div>
              <button
                type="button"
                disabled={sendingDirectGmail}
                onClick={() => setPendingSendConfirm(null)}
                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Cancel email send"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3 overflow-y-auto text-xs">
              {hasGmailAccess ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <p className="text-emerald-950 font-medium truncate">
                    Sending from: <strong>{gmailSenderEmail || "Connected Gmail"}</strong>
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    {onConnectGmail && (
                      <button
                        type="button"
                        onClick={async () => {
                          const tok = await onConnectGmail();
                          if (tok) setSendConfirmError(null);
                        }}
                        className="text-indigo-700 hover:underline font-semibold cursor-pointer"
                      >
                        Switch Gmail
                      </button>
                    )}
                    {onDisconnectGmailSender && (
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
              ) : onConnectGmail ? (
                <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                  <p className="text-indigo-950 leading-relaxed">
                    Connect any Gmail account for sending only. Your saved leads and workspace login stay untouched.
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      const tok = await onConnectGmail();
                      if (tok) {
                        setSendConfirmError(null);
                      }
                    }}
                    className="shrink-0 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold px-3 py-1.5 rounded-lg inline-flex items-center gap-2 cursor-pointer"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                    </svg>
                    Connect Gmail
                  </button>
                </div>
              ) : null}

              {sendConfirmError && (
                <div className="bg-rose-50 border border-rose-200 rounded-lg px-3 py-2 text-rose-800 font-medium">
                  {sendConfirmError}
                </div>
              )}

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">
                  To ({pendingSendConfirm.companyName}
                  {pendingSendConfirm.ownerName ? ` · ${pendingSendConfirm.ownerName}` : ""})
                </label>
                <input
                  type="email"
                  value={pendingSendConfirm.toEmail}
                  onChange={(e) =>
                    setPendingSendConfirm((prev) =>
                      prev ? { ...prev, toEmail: e.target.value } : prev
                    )
                  }
                  placeholder="recipient@company.com"
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">Subject</label>
                <input
                  type="text"
                  value={pendingSendConfirm.subject}
                  onChange={(e) =>
                    setPendingSendConfirm((prev) =>
                      prev ? { ...prev, subject: e.target.value } : prev
                    )
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="space-y-1">
                <label className="font-semibold text-slate-700 block">Email Message</label>
                <textarea
                  rows={8}
                  value={pendingSendConfirm.body}
                  onChange={(e) =>
                    setPendingSendConfirm((prev) =>
                      prev ? { ...prev, body: e.target.value } : prev
                    )
                  }
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-slate-800 leading-relaxed focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
              <a
                href={`https://mail.google.com/mail/?view=cm&fs=1${
                  (gmailSenderEmail || senderProfile.senderEmail || "").trim()
                    ? `&authuser=${encodeURIComponent(
                        (gmailSenderEmail || senderProfile.senderEmail || "").trim()
                      )}`
                    : ""
                }&to=${encodeURIComponent(
                  pendingSendConfirm.toEmail
                )}&su=${encodeURIComponent(pendingSendConfirm.subject)}&body=${encodeURIComponent(
                  pendingSendConfirm.body
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setPendingSendConfirm(null)}
                className="text-xs font-semibold text-indigo-700 hover:underline inline-flex items-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open in Gmail Tab Instead
              </a>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={sendingDirectGmail}
                  onClick={() => setPendingSendConfirm(null)}
                  className="px-3.5 py-2 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={sendingDirectGmail || !onSendEmailViaGmail}
                  onClick={handleConfirmDirectGmailSend}
                  className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {sendingDirectGmail ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Send className="w-3.5 h-3.5" />
                  )}
                  {sendingDirectGmail ? "Sending..." : "Confirm & Send Email"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {onSendEmailViaGmail && (
        <BulkSendModal
          open={showBulkSendModal}
          onClose={() => setShowBulkSendModal(false)}
          leads={queuedLeads.length > 0 ? queuedLeads : savedLeads}
          senderProfile={senderProfile}
          selectedTemplate={selectedTemplate}
          hasGmailAccess={hasGmailAccess}
          gmailSenderEmail={gmailSenderEmail}
          onConnectGmail={onConnectGmail}
          onSendEmailViaGmail={onSendEmailViaGmail}
          onSaveActivity={onSaveActivity}
          onUpdateLeadStatus={onUpdateLeadStatus}
          onNotify={showNotice}
        />
      )}
      {/* READ-ONLY SENT EMAIL DETAIL MODAL */}
      {previewSentLead && (() => {
        const liveLead = savedLeads.find((l) => l.id === previewSentLead.id) || previewSentLead;
        const act = activityByLeadId.get(liveLead.id);
        const parsed = act?.emailDraft ? parseSubjectAndBody(act.emailDraft) : { subject: "", body: "" };
        const leadEmailLower = String(liveLead.email || "").trim().toLowerCase();
        const isBounced = Boolean(leadEmailLower && deliverySets.bounced.has(leadEmailLower));
        const isRepliedGmail = Boolean(leadEmailLower && deliverySets.replied.has(leadEmailLower));
        const isSentGmail = Boolean(leadEmailLower && deliverySets.sent.has(leadEmailLower));
        const bounceHint = deliveryReport?.bounceDetails?.[leadEmailLower];
        const replyHint = deliveryReport?.replyDetails?.[leadEmailLower];
        const daysAgo = getDaysSinceUpdate(liveLead);
        const showFollowUpOption = liveLead.status === LeadStatus.SENT && daysAgo >= 3;
        const recommendedStep: SequenceStep = daysAgo >= 14 ? "day14" : daysAgo >= 7 ? "day7" : "day3";
        const sentWhen = formatSentDateTimeLabel(liveLead.updatedAt || liveLead.createdAt);

        const handleSaveSentNote = async () => {
          if (!onUpdateLeadNotes) return;
          setSavingSentModalNote(true);
          try {
            await onUpdateLeadNotes(liveLead.id, sentModalNote);
            showNotice("Note saved.");
          } finally {
            setSavingSentModalNote(false);
          }
        };

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
            onClick={() => setPreviewSentLead(null)}
            role="dialog"
            aria-modal="true"
            aria-label="Sent email details"
          >
            <div
              className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-medium text-slate-500">
                    Sent record · {sentWhen} ({daysAgo === 0 ? "Today" : `${daysAgo}d ago`})
                  </p>
                  <h3 className="text-base font-bold text-slate-900 truncate mt-0.5">
                    {liveLead.companyName}
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {[liveLead.city, liveLead.state].filter(Boolean).join(", ")}
                    {liveLead.specialty ? ` · ${liveLead.specialty}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewSentLead(null)}
                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                  aria-label="Close sent details"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 overflow-y-auto text-xs">
                {/* Delivery & Metadata Summary */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pb-3 border-b border-slate-100">
                  <div>
                    <p className="text-slate-500">To</p>
                    <p className="font-mono text-slate-900 mt-0.5 break-all">
                      {liveLead.email || "Free channel outreach"}
                    </p>
                    {isRealOwnerName(liveLead.ownerName) && (
                      <p className="text-slate-500 mt-0.5">{liveLead.ownerName}</p>
                    )}
                  </div>
                  <div>
                    <p className="text-slate-500">From</p>
                    <p className="font-mono text-slate-900 mt-0.5 break-all">
                      {gmailSenderEmail || senderProfile.senderEmail || ASRAF_DEFAULT_LINKS.email}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Gmail delivery</p>
                    <p
                      className={`font-semibold mt-0.5 ${
                        isBounced
                          ? "text-rose-700"
                          : isRepliedGmail
                            ? "text-emerald-700"
                            : isSentGmail
                              ? "text-indigo-700"
                              : "text-slate-600"
                      }`}
                    >
                      {isBounced
                        ? "Bounced"
                        : isRepliedGmail
                          ? "Replied in Gmail"
                          : isSentGmail
                            ? "Confirmed delivered to Sent"
                            : deliveryReport
                              ? "Not found in Gmail Sent (60d)"
                              : "Not checked yet"}
                    </p>
                    {isBounced && bounceHint && (
                      <p className="text-[11px] text-rose-600 mt-0.5">{bounceHint}</p>
                    )}
                    {!isBounced && isRepliedGmail && replyHint && (
                      <p className="text-[11px] text-emerald-700 mt-0.5">{replyHint}</p>
                    )}
                  </div>
                  <div>
                    <label className="text-slate-500 block">Status</label>
                    <div className="flex items-center gap-2 mt-0.5">
                      <select
                        value={liveLead.status}
                        onChange={(e) =>
                          onUpdateLeadStatus(liveLead.id, e.target.value as LeadStatus)
                        }
                        className="bg-white border border-slate-200 rounded-md py-1 px-2 text-xs font-medium text-slate-800 cursor-pointer"
                      >
                        {Object.values(LeadStatus).map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                      {isRepliedGmail && liveLead.status === LeadStatus.SENT && (
                        <button
                          type="button"
                          onClick={() => onUpdateLeadStatus(liveLead.id, LeadStatus.REPLIED)}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white font-semibold py-1 px-2 rounded-md text-[11px] cursor-pointer"
                        >
                          Mark Replied
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Read-Only Message Content */}
                <div className="space-y-2">
                  <div>
                    <p className="text-slate-500">Subject</p>
                    <p className="text-sm font-semibold text-slate-900 mt-0.5">
                      {parsed.subject || "(No subject saved)"}
                    </p>
                  </div>
                  <div className="bg-slate-50 border border-slate-200/80 rounded-lg p-3.5">
                    <pre className="whitespace-pre-wrap font-sans text-slate-800 leading-relaxed text-[13px]">
                      {parsed.body || act?.emailDraft || "This contact was marked as sent, with no saved email body."}
                    </pre>
                  </div>
                </div>

                {/* Inline Notes */}
                {onUpdateLeadNotes && (
                  <div className="space-y-1.5 pt-1">
                    <div className="flex items-center justify-between">
                      <label className="text-slate-600 font-semibold">Notes / Call Log</label>
                      <button
                        type="button"
                        disabled={savingSentModalNote}
                        onClick={() => void handleSaveSentNote()}
                        className="text-indigo-700 hover:underline font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingSentModalNote ? "Saving..." : "Save Note"}
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={sentModalNote}
                      onChange={(e) => setSentModalNote(e.target.value)}
                      placeholder="Add reply summary, call result, or follow-up reminder..."
                      className="w-full bg-white border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}
              </div>

              <div className="px-5 py-3 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      copyText(act?.emailDraft || "", "sent_preview", "Message copied")
                    }
                    className="bg-white border border-slate-200 hover:border-slate-300 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copiedKey === "sent_preview" ? "Copied" : "Copy Message"}
                  </button>
                  {showFollowUpOption && (
                    <button
                      type="button"
                      onClick={() => {
                        setPreviewSentLead(null);
                        pendingFollowUpRef.current = { leadId: liveLead.id, step: recommendedStep };
                        handleLeadChange(liveLead.id);
                        const d = buildLocalDraft(
                          liveLead,
                          selectedTemplate,
                          recommendedStep,
                          pitchStyle
                        );
                        setEmailDraft(d.emailDraft);
                        setSequenceStep(recommendedStep);
                        setStudioMode("desk");
                      }}
                      className="text-xs font-semibold text-indigo-700 hover:underline cursor-pointer"
                    >
                      Prepare {recommendedStep === "day14" ? "Day 14" : recommendedStep === "day7" ? "Day 7" : "Day 3"} Follow-Up
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewSentLead(null)}
                  className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-1.5 px-4 rounded-lg text-xs cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

export default React.memo(OutreachCampaigns);
