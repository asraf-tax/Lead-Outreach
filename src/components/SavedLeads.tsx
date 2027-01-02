import React, { useState, useRef } from "react";
import {
  Lead,
  ConstructionSpecialty,
  ServiceOffering,
  INDUSTRY_GROUPS,
  LeadStatus,
} from "../types";
import { US_STATES, getStateLocation, generateVerificationLinks } from "../data/usLocations";
import { getNewBusinessRating } from "../utils/leadRanking";
import {
  isRealOwnerName,
  hasLeadEmail,
  hasLeadSocial,
  isLeadMissingAnyIntel,
  isLeadCompleteIntel,
} from "../utils/leadIntel";
import {
  getContactFormUrl,
  getDirectoryLabel,
  getOwnerResearchLinks,
  hasFreeOutreachChannel,
  safeHttpUrl,
} from "../utils/outreachChannels";
import { isLikelyCorruptedEmail } from "../utils/deliverability";
import { AgentController } from "../utils/agentTypes";
import {
  SyncStatus,
  SyncProgress,
  SyncDiagnostics,
  BatchUpdateResult,
  SyncEmailsResult,
  persistDiscoveredEmailLeads,
} from "../contexts/FirebaseContext";
import {
  Trash2,
  MessageSquare,
  Phone,
  Mail,
  Building2,
  User,
  Plus,
  FileSpreadsheet,
  MapPin,
  Globe,
  ExternalLink,
  Download,
  Upload,
  Search,
  Star,
  UserSearch,
  Loader2,
  Cloud,
  CloudOff,
  RefreshCw,
  LogIn,
  Sparkles,
  Pencil,
  Copy,
  Check,
  X,
  AlertTriangle,
  ShieldCheck,
} from "lucide-react";

const SHORT_DATE_FMT = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

function formatShortDateSafe(iso?: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  return SHORT_DATE_FMT.format(ms);
}

const EMAILED_STATUSES = new Set<LeadStatus>([
  LeadStatus.SENT,
  LeadStatus.REPLIED,
  LeadStatus.BOOKED,
  LeadStatus.WON,
]);

const BOOKED_WON_STATUSES = new Set<LeadStatus>([
  LeadStatus.BOOKED,
  LeadStatus.WON,
]);

interface SavedLeadsProps {
  savedLeads: Lead[];
  userEmail?: string | null;
  syncStatus?: SyncStatus;
  syncProgress?: SyncProgress | null;
  syncDiagnostics?: SyncDiagnostics;
  pendingNewEmailsCount?: number;
  onSyncDiscoveredEmails?: (extraCandidates?: Lead[]) => Promise<SyncEmailsResult>;
  onSignInWithGoogle?: () => Promise<void>;
  onSyncNow?: () => Promise<SyncDiagnostics>;
  onCancelSync?: () => void;
  onImportLeadsBackup?: (leads: Lead[]) => Promise<number>;
  onRemoveLead: (id: string) => void;
  onBulkRemoveLeads: (ids: string[]) => Promise<void>;
  onUpdateLeadNotes: (id: string, notes: string) => void;
  onUpdateLeadStatus: (id: string, status: LeadStatus) => void;
  onBulkUpdateLeadStatus: (ids: string[], status: LeadStatus) => Promise<void>;
  onUpdateLeadRetainer: (id: string, retainer: number) => void;
  onUpdateLeadDetails?: (lead: Lead) => Promise<void>;
  onBatchUpdateLeadDetails?: (leads: Lead[]) => Promise<BatchUpdateResult>;
  onStartCampaign: (lead: Lead) => void;
  onStartBulkCampaign: (leads: Lead[]) => void;
  onAddManualLead: (lead: Lead) => void;
  agentControllerRef?: React.MutableRefObject<AgentController>;
}

function SavedLeads({
  savedLeads,
  userEmail,
  syncStatus = "local-only",
  syncProgress,
  syncDiagnostics,
  pendingNewEmailsCount = 0,
  onSyncDiscoveredEmails,
  onSignInWithGoogle,
  onSyncNow,
  onCancelSync,
  onImportLeadsBackup,
  onRemoveLead,
  onBulkRemoveLeads,
  onUpdateLeadNotes,
  onUpdateLeadStatus,
  onBulkUpdateLeadStatus,
  onUpdateLeadRetainer,
  onUpdateLeadDetails,
  onBatchUpdateLeadDetails,
  onStartCampaign,
  onStartBulkCampaign,
  onAddManualLead,
  agentControllerRef,
}: SavedLeadsProps) {
  const [filterSpecialty, setFilterSpecialty] = useState<string>("All");
  const [filterState, setFilterState] = useState<string>("All");
  const [filterCity, setFilterCity] = useState<string>("All");
  const [filterStatus, setFilterStatus] = useState<string>("All");
  const [smartView, setSmartView] = useState<
    "all" | "ready_email" | "free_channels" | "needs_intel" | "sent_replied" | "booked_won"
  >("all");
  const [emailSection, setEmailSection] = useState<"all" | "email_found" | "no_email">("all");
  const [intelFilter, setIntelFilter] = useState<
    | "all"
    | "has_email"
    | "has_linkedin"
    | "has_facebook"
    | "has_instagram"
    | "has_social"
    | "has_owner"
    | "reachable_free"
    | "has_contact_form"
    | "has_website"
    | "missing_any"
    | "missing_email"
    | "missing_owner"
    | "missing_social"
    | "missing_website"
    | "complete"
  >("all");
  const [sortBy, setSortBy] = useState<
    "newest_first" | "top_rated" | "most_reviewed" | "recently_saved" | "highest_retainer"
  >("newest_first");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(30);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState<boolean>(false);
  const [bulkBusy, setBulkBusy] = useState<boolean>(false);
  const [batchEnriching, setBatchEnriching] = useState<boolean>(false);
  const [checkingBadEmails, setCheckingBadEmails] = useState<boolean>(false);
  const [badEmailResults, setBadEmailResults] = useState<
    Array<{ id: string; companyName: string; email: string; reason: string }>
  >([]);
  const [badEmailScanSummary, setBadEmailScanSummary] = useState<string | null>(null);
  const [autoScanRunning, setAutoScanRunning] = useState<boolean>(false);
  const [autoScanProgress, setAutoScanProgress] = useState<{
    done: number;
    total: number;
    newEmails: number;
    newOwners: number;
    newWebsites: number;
  } | null>(null);
  const [processedEnrichIds, setProcessedEnrichIds] = useState<Set<string>>(new Set());
  const [lastBatchReport, setLastBatchReport] = useState<{
    batchSize: number;
    emailsFound: number;
    newEmailsFound: number;
    ownersFound: number;
    socialsFound: number;
    remainingInQueue: number;
    aiQuotaLimited: boolean;
  } | null>(null);
  const [providerStatus, setProviderStatus] = useState<{
    rocketreach: boolean;
    apollo: boolean;
    gemini: boolean;
  } | null>(null);
  const [syncingNow, setSyncingNow] = useState<boolean>(false);
  const [updatingEmailFound, setUpdatingEmailFound] = useState<boolean>(false);
  const [stoppingScan, setStoppingScan] = useState<boolean>(false);
  const [lastSessionFoundEmails, setLastSessionFoundEmails] = useState<number>(0);
  const [pipelineNotice, setPipelineNotice] = useState<{
    text: string;
    tone: "success" | "info" | "warning" | "error";
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelAutoEnrichRef = useRef<boolean>(false);
  const sessionDiscoveredEmailsRef = useRef<Map<string, Lead>>(new Map());
  const [enrichingIds, setEnrichingIds] = useState<Record<string, boolean>>({});
  const [findingOwnerIds, setFindingOwnerIds] = useState<Record<string, boolean>>({});
  const [editingLeadId, setEditingLeadId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedFieldId, setCopiedFieldId] = useState<string | null>(null);
  const [quickEditOwner, setQuickEditOwner] = useState<string>("");
  const [quickEditTitle, setQuickEditTitle] = useState<string>("");
  const [quickEditEmail, setQuickEditEmail] = useState<string>("");
  const [quickEditError, setQuickEditError] = useState<string | null>(null);
  const [savingQuickEdit, setSavingQuickEdit] = useState<boolean>(false);

  const showNotice = React.useCallback(
    (
      text: string,
      tone: "success" | "info" | "warning" | "error" = "success",
      durationMs = 5500
    ) => {
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
        noticeTimerRef.current = null;
      }
      setPipelineNotice({ text, tone });
      if (durationMs > 0) {
        noticeTimerRef.current = setTimeout(() => {
          setPipelineNotice(null);
          noticeTimerRef.current = null;
        }, durationMs);
      }
    },
    []
  );

  const clearNotice = React.useCallback(() => {
    if (noticeTimerRef.current) {
      clearTimeout(noticeTimerRef.current);
      noticeTimerRef.current = null;
    }
    setPipelineNotice(null);
  }, []);

  React.useEffect(() => {
    fetch("/api/enrichment-providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setProviderStatus(d))
      .catch(() => {});

    return () => {
      cancelAutoEnrichRef.current = true;
      if (noticeTimerRef.current) {
        clearTimeout(noticeTimerRef.current);
      }
    };
  }, []);

  // Prune stale IDs from selection when leads are deleted or updated
  React.useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const existing = new Set(savedLeads.map((l) => l.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (existing.has(id)) next.add(id);
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [savedLeads]);

  const handleCopyContact = async (value: string, fieldKey: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        throw new Error("clipboard_unavailable");
      }
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = value;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        showNotice("Could not access clipboard. Please copy manually.", "warning", 3500);
        return;
      }
    }
    setCopiedFieldId(fieldKey);
    setTimeout(() => {
      setCopiedFieldId((prev) => (prev === fieldKey ? null : prev));
    }, 1800);
  };

  // Manual lead form
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [manualCompanyName, setManualCompanyName] = useState("");
  const [manualOwnerName, setManualOwnerName] = useState("");
  const [manualEmail, setManualEmail] = useState("");
  const [manualPhone, setManualPhone] = useState("");
  const [manualWebsite, setManualWebsite] = useState("");
  const [manualCity, setManualCity] = useState("");
  const [manualState, setManualState] = useState("FL");
  const [manualSpecialty, setManualSpecialty] = useState<ConstructionSpecialty>(
    ConstructionSpecialty.RESTAURANTS
  );
  const [manualServiceFocus, setManualServiceFocus] = useState<string>(
    ServiceOffering.FULL_SUITE
  );
  const [manualSystem, setManualSystem] = useState("QuickBooks Online");
  const [manualRevenue, setManualRevenue] = useState("$750k - $1.5M");
  const [manualSize, setManualSize] = useState<number>(8);
  const [manualRetainer, setManualRetainer] = useState<number>(1200);

  const emailedStatuses = EMAILED_STATUSES;
  const bookedWonStatuses = BOOKED_WON_STATUSES;

  // Single-pass aggregation over savedLeads instead of 18+ separate scans
  const {
    missingOwnerOrEmailLeads,
    missingEmailLeads,
    availableStates,
    smartCounts,
    intelCounts,
    pipelineKpis,
  } = React.useMemo(() => {
    const missingList: Lead[] = [];
    const noEmailList: Lead[] = [];
    const stateCounts = new Map<string, number>();

    let readyEmail = 0;
    let freeChannels = 0;
    let sentReplied = 0;
    let bookedWon = 0;
    let totalMonthlyValue = 0;
    let activeMonthlyValue = 0;

    let hasEmailCnt = 0;
    let hasLinkedinCnt = 0;
    let hasFacebookCnt = 0;
    let hasInstagramCnt = 0;
    let hasSocialCnt = 0;
    let hasContactFormCnt = 0;
    let hasWebsiteCnt = 0;
    let missingAnyCnt = 0;
    let missingEmailCnt = 0;
    let missingOwnerCnt = 0;
    let missingSocialCnt = 0;
    let missingWebsiteCnt = 0;
    let completeCnt = 0;
    let ownersFoundCnt = 0;

    for (let i = 0; i < savedLeads.length; i++) {
      const l = savedLeads[i];
      const st = (l.state || "").trim().toUpperCase();
      if (st) stateCounts.set(st, (stateCounts.get(st) || 0) + 1);

      const retVal =
        l.monthlyRetainerValue ??
        (l.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950);
      if (l.status !== LeadStatus.LOST) {
        totalMonthlyValue += retVal;
      }

      const hasEmail = hasLeadEmail(l);
      const hasOwner = isRealOwnerName(l.ownerName);
      const hasLinkedin = Boolean(safeHttpUrl(l.linkedinUrl));
      const hasFacebook = Boolean(safeHttpUrl(l.facebookUrl));
      const hasInstagram = Boolean(safeHttpUrl(l.instagramUrl));
      const hasSocial = hasLeadSocial(l);
      const hasWebsite = Boolean(safeHttpUrl(l.website));
      const hasForm = Boolean(safeHttpUrl(l.contactUrl) || hasWebsite);
      const hasFreeReach = !hasEmail && hasFreeOutreachChannel(l);

      if (!hasEmail || !hasOwner) {
        missingList.push(l);
      }
      if (hasEmail) {
        hasEmailCnt += 1;
        if (l.status === LeadStatus.DRAFT) readyEmail += 1;
      } else {
        missingEmailCnt += 1;
        noEmailList.push(l);
        if (hasFreeReach) freeChannels += 1;
      }

      if (hasLinkedin) hasLinkedinCnt += 1;
      if (hasFacebook) hasFacebookCnt += 1;
      if (hasInstagram) hasInstagramCnt += 1;
      if (hasSocial) hasSocialCnt += 1;
      else missingSocialCnt += 1;
      if (hasOwner) ownersFoundCnt += 1;
      else missingOwnerCnt += 1;
      if (hasWebsite) hasWebsiteCnt += 1;
      else missingWebsiteCnt += 1;
      if (hasForm) hasContactFormCnt += 1;
      if (!hasEmail || !hasOwner || !hasSocial) missingAnyCnt += 1;
      if (hasEmail && hasOwner) completeCnt += 1;

      if (l.status === LeadStatus.SENT || l.status === LeadStatus.REPLIED) {
        sentReplied += 1;
      } else if (BOOKED_WON_STATUSES.has(l.status)) {
        bookedWon += 1;
        activeMonthlyValue += retVal;
      }
    }

    return {
      missingOwnerOrEmailLeads: missingList,
      missingEmailLeads: noEmailList,
      availableStates: Array.from(stateCounts.entries()).sort((a, b) => b[1] - a[1]),
      smartCounts: {
        all: savedLeads.length,
        readyEmail,
        freeChannels,
        needsIntel: missingList.length,
        sentReplied,
        bookedWon,
      },
      intelCounts: {
        hasEmail: hasEmailCnt,
        hasLinkedin: hasLinkedinCnt,
        hasFacebook: hasFacebookCnt,
        hasInstagram: hasInstagramCnt,
        hasSocial: hasSocialCnt,
        hasOwner: ownersFoundCnt,
        reachableFree: freeChannels,
        hasContactForm: hasContactFormCnt,
        hasWebsite: hasWebsiteCnt,
        missingAny: missingAnyCnt,
        missingEmail: missingEmailCnt,
        missingOwner: missingOwnerCnt,
        missingSocial: missingSocialCnt,
        missingWebsite: missingWebsiteCnt,
        complete: completeCnt,
      },
      pipelineKpis: {
        totalMonthlyValue,
        activeMonthlyValue,
        ownersFoundCnt,
        activeOutreachCnt: sentReplied + bookedWon,
      },
    };
  }, [savedLeads]);

  const availableCities = React.useMemo(() => {
    const counts = new Map<string, number>();
    savedLeads.forEach((l) => {
      if (filterState !== "All" && (l.state || "").trim().toUpperCase() !== filterState) return;
      const c = (l.city || "").trim();
      if (c) counts.set(c, (counts.get(c) || 0) + 1);
    });
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [savedLeads, filterState]);

  const activeFilterCount =
    (filterSpecialty !== "All" ? 1 : 0) +
    (filterState !== "All" ? 1 : 0) +
    (filterCity !== "All" ? 1 : 0) +
    (filterStatus !== "All" ? 1 : 0) +
    (smartView !== "all" ? 1 : 0) +
    (emailSection !== "all" ? 1 : 0) +
    (intelFilter !== "all" ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const resetAllFilters = () => {
    setFilterSpecialty("All");
    setFilterState("All");
    setFilterCity("All");
    setFilterStatus("All");
    setSmartView("all");
    setEmailSection("all");
    setIntelFilter("all");
    setSearchQuery("");
    setCurrentPage(1);
  };

  const deferredSearchQuery = React.useDeferredValue(searchQuery);

  React.useEffect(() => {
    setCurrentPage(1);
    setConfirmDeleteId(null);
  }, [filterSpecialty, filterState, filterCity, filterStatus, smartView, emailSection, intelFilter, deferredSearchQuery, sortBy, pageSize]);

  const filteredLeads = React.useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    const cityLower = filterCity.toLowerCase();

    const matched = savedLeads.filter((lead) => {
      if (emailSection === "email_found" && !hasLeadEmail(lead)) return false;
      if (emailSection === "no_email" && hasLeadEmail(lead)) return false;
      if (filterSpecialty !== "All" && lead.specialty !== filterSpecialty) return false;
      if (filterState !== "All" && (lead.state || "").trim().toUpperCase() !== filterState) {
        return false;
      }
      if (filterCity !== "All" && (lead.city || "").trim().toLowerCase() !== cityLower) {
        return false;
      }
      if (filterStatus !== "All" && lead.status !== filterStatus) return false;

      if (smartView !== "all") {
        if (smartView === "ready_email" && !(hasLeadEmail(lead) && lead.status === LeadStatus.DRAFT)) {
          return false;
        }
        if (smartView === "free_channels" && (hasLeadEmail(lead) || !hasFreeOutreachChannel(lead))) {
          return false;
        }
        if (smartView === "needs_intel" && hasLeadEmail(lead) && isRealOwnerName(lead.ownerName)) {
          return false;
        }
        if (
          smartView === "sent_replied" &&
          lead.status !== LeadStatus.SENT &&
          lead.status !== LeadStatus.REPLIED
        ) {
          return false;
        }
        if (smartView === "booked_won" && !BOOKED_WON_STATUSES.has(lead.status)) return false;
      }

      if (intelFilter !== "all") {
        if (intelFilter === "has_email" && !hasLeadEmail(lead)) return false;
        if (intelFilter === "has_linkedin" && !safeHttpUrl(lead.linkedinUrl)) return false;
        if (intelFilter === "has_facebook" && !safeHttpUrl(lead.facebookUrl)) return false;
        if (intelFilter === "has_instagram" && !safeHttpUrl(lead.instagramUrl)) return false;
        if (intelFilter === "has_social" && !hasLeadSocial(lead)) return false;
        if (intelFilter === "has_owner" && !isRealOwnerName(lead.ownerName)) return false;
        if (intelFilter === "reachable_free" && (hasLeadEmail(lead) || !hasFreeOutreachChannel(lead))) {
          return false;
        }
        if (intelFilter === "has_contact_form" && !getContactFormUrl(lead)) return false;
        if (intelFilter === "has_website" && !safeHttpUrl(lead.website)) return false;
        if (intelFilter === "missing_any" && !isLeadMissingAnyIntel(lead)) return false;
        if (intelFilter === "missing_email" && hasLeadEmail(lead)) return false;
        if (intelFilter === "missing_owner" && isRealOwnerName(lead.ownerName)) return false;
        if (intelFilter === "missing_social" && hasLeadSocial(lead)) return false;
        if (intelFilter === "missing_website" && safeHttpUrl(lead.website)) return false;
        if (intelFilter === "complete" && !isLeadCompleteIntel(lead)) return false;
      }

      if (!q) return true;
      return (
        lead.companyName.toLowerCase().includes(q) ||
        lead.ownerName.toLowerCase().includes(q) ||
        lead.city.toLowerCase().includes(q) ||
        lead.state.toLowerCase().includes(q) ||
        lead.specialty.toLowerCase().includes(q) ||
        (lead.email || "").toLowerCase().includes(q) ||
        (lead.phone || "").toLowerCase().includes(q) ||
        (lead.notes || "").toLowerCase().includes(q)
      );
    });

    if (sortBy === "highest_retainer") {
      return matched.sort((a, b) => {
        const aRet =
          a.monthlyRetainerValue ??
          (a.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950);
        const bRet =
          b.monthlyRetainerValue ??
          (b.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950);
        return bRet - aRet;
      });
    }
    if (sortBy === "recently_saved") {
      return matched.sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    }
    if (sortBy === "most_reviewed") {
      return matched.sort((a, b) => {
        const rDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0);
        if (rDiff !== 0) return rDiff;
        return (b.rating ?? 0) - (a.rating ?? 0);
      });
    }
    if (sortBy === "top_rated") {
      return matched.sort((a, b) => {
        const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
        if (ratingDiff !== 0) return ratingDiff;
        return (a.userRatingCount ?? 0) - (b.userRatingCount ?? 0);
      });
    }

    // Precompute score once per lead instead of O(N log N) log10 evaluations
    const scoreMap = new Map<string, number>();
    for (let i = 0; i < matched.length; i++) {
      const l = matched[i];
      scoreMap.set(l.id, getNewBusinessRating(l.userRatingCount, l.rating).rawScore);
    }
    return matched.sort((a, b) => (scoreMap.get(b.id) || 0) - (scoreMap.get(a.id) || 0));
  }, [
    savedLeads,
    emailSection,
    filterSpecialty,
    filterState,
    filterCity,
    filterStatus,
    smartView,
    intelFilter,
    deferredSearchQuery,
    sortBy,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredLeads.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const pageStartIdx = (safePage - 1) * pageSize;
  const paginatedLeads = React.useMemo(
    () => filteredLeads.slice(pageStartIdx, pageStartIdx + pageSize),
    [filteredLeads, pageStartIdx, pageSize]
  );

  const goToPage = (nextPage: number, scrollToListTop = false) => {
    const clamped = Math.max(1, Math.min(totalPages, nextPage));
    setCurrentPage(clamped);
    setConfirmDeleteId(null);
    if (scrollToListTop) {
      requestAnimationFrame(() => {
        listTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    }
  };

  const parsePastedOwnerInput = (
    raw: string
  ): { ownerName: string; ownerTitle?: string } => {
    const cleaned = raw
      .replace(/\s*\|\s*LinkedIn.*$/i, "")
      .replace(/\s*,\s*(?:Esq\.?|CPA|MBA|MD|DDS|DMD|JD|PhD)\b/gi, "")
      .trim();
    if (!cleaned) return { ownerName: "" };

    // Handle "Name (Title)"
    const parenMatch = cleaned.match(
      /^([\p{L}'’-]+(?:\s+[\p{L}]\.?)?(?:\s+[\p{L}'’-]+){1,3})\s*\(([^)]{2,45})\)/u
    );
    if (parenMatch && parenMatch[1]) {
      return {
        ownerName: parenMatch[1].trim(),
        ownerTitle: parenMatch[2].trim(),
      };
    }

    // Handle "Name - Owner - Company" or "Name, Founder & CEO"
    const roleMatch = cleaned.match(
      /^([\p{L}][\p{L}'’-]+(?:\s+[\p{L}]\.?)?(?:\s+[\p{L}][\p{L}'’-]+){1,3})\s*(?:[-–—,|:]\s*|\s+is\s+(?:the|our)\s+)([A-Za-z &/.-]{2,50})/u
    );
    if (roleMatch && roleMatch[1]) {
      const candidateTitle = roleMatch[2].split(/[-–—|@]/)[0].trim();
      return {
        ownerName: roleMatch[1].trim(),
        ownerTitle: candidateTitle && candidateTitle.length >= 2 ? candidateTitle : undefined,
      };
    }

    // Handle "Owner: Name"
    const prefixMatch = cleaned.match(
      /^(?:Owner|Founder|Co-Founder|CEO|President|Managing Partner|Partner|General Manager|Manager|Chef|Attorney)\s*[:\-–—]\s*([\p{L}][\p{L}'’-]+(?:\s+[\p{L}'’-]+){1,3})/iu
    );
    if (prefixMatch && prefixMatch[1]) {
      return { ownerName: prefixMatch[1].trim() };
    }

    return { ownerName: cleaned };
  };

  const handleFindOwnerFree = async (lead: Lead) => {
    setFindingOwnerIds((prev) => ({ ...prev, [lead.id]: true }));
    clearNotice();
    try {
      const resp = await fetch("/api/leads/find-owner", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead }),
      });

      if (!resp.ok) {
        throw new Error("Owner lookup request failed");
      }

      const data = await resp.json();
      const foundRealOwner = isRealOwnerName(data.ownerName);
      const nextOwnerName = foundRealOwner ? String(data.ownerName).trim() : lead.ownerName;
      const nextOwnerTitle =
        foundRealOwner && data.ownerTitle ? String(data.ownerTitle).trim() : lead.ownerTitle;
      const nextEmail = data.email || lead.email || "";
      const nextPhone = data.phone || lead.phone || "";
      const nextWebsite = data.website || lead.website || "";
      const nextDirectoryUrl = data.directoryUrl || lead.directoryUrl || "";

      const hasAnyNewIntel =
        (foundRealOwner && nextOwnerName !== lead.ownerName) ||
        Boolean(data.email && data.email !== lead.email) ||
        Boolean(data.phone && data.phone !== lead.phone) ||
        Boolean(data.website && data.website !== lead.website) ||
        Boolean(data.directoryUrl && data.directoryUrl !== lead.directoryUrl) ||
        Boolean(data.contactUrl && data.contactUrl !== lead.contactUrl) ||
        Boolean(data.linkedinUrl && data.linkedinUrl !== lead.linkedinUrl) ||
        Boolean(data.facebookUrl && data.facebookUrl !== lead.facebookUrl) ||
        Boolean(data.instagramUrl && data.instagramUrl !== lead.instagramUrl);

      if (hasAnyNewIntel && onUpdateLeadDetails) {
        const updatedLead: Lead = {
          ...lead,
          ownerName: nextOwnerName,
          ownerTitle: nextOwnerTitle,
          email: nextEmail,
          phone: nextPhone,
          website: nextWebsite,
          directoryUrl: nextDirectoryUrl || undefined,
          contactUrl: data.contactUrl || lead.contactUrl,
          linkedinUrl: data.linkedinUrl || lead.linkedinUrl,
          facebookUrl: data.facebookUrl || lead.facebookUrl,
          instagramUrl: data.instagramUrl || lead.instagramUrl,
          bookkeepingSystem: data.bookkeepingSystem || lead.bookkeepingSystem,
          verifiedSources: data.verifiedSources || lead.verifiedSources,
          painPoints: data.painPoints || lead.painPoints,
        };
        if (hasLeadEmail(updatedLead)) {
          sessionDiscoveredEmailsRef.current.set(updatedLead.id, updatedLead);
          persistDiscoveredEmailLeads([updatedLead]);
          setLastSessionFoundEmails(sessionDiscoveredEmailsRef.current.size);
        }
        await onUpdateLeadDetails(updatedLead);
      }

      setProcessedEnrichIds((prev) => {
        const next = new Set(prev);
        next.add(lead.id);
        return next;
      });

      if (foundRealOwner) {
        showNotice(
          `Owner Found & Saved for ${lead.companyName}: ${nextOwnerName}${
            nextOwnerTitle ? ` (${nextOwnerTitle})` : ""
          }${nextEmail ? ` · ${nextEmail}` : ""}`,
          "success",
          6500
        );
      } else {
        setEditingLeadId(lead.id);
        setQuickEditOwner("");
        setQuickEditTitle("");
        setQuickEditEmail(nextEmail);
        setQuickEditError(null);
        showNotice(
          data.aiQuotaLimited
            ? `No public owner name listed on ${lead.companyName}'s website (free AI Google search is temporarily busy). Click "Search Google" inside the card or paste the owner name to save.`
            : `No public owner name was auto-indexed for ${lead.companyName}${
                data.email ? ` (saved email: ${data.email})` : ""
              }. Use "Search Google" inside the card & paste the name to save instantly.`,
          "warning",
          8000
        );
      }
    } catch {
      showNotice("Unable to run free owner lookup right now. Please try again.", "error", 4500);
    } finally {
      setFindingOwnerIds((prev) => ({ ...prev, [lead.id]: false }));
    }
  };

  const handleEnrichSavedLead = async (lead: Lead) => {
    setEnrichingIds((prev) => ({ ...prev, [lead.id]: true }));
    try {
      const resp = await fetch("/api/leads/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead }),
      });
      if (!resp.ok) {
        throw new Error("Enrichment failed");
      }
      const data = await resp.json();
      const updatedLead: Lead = {
        ...lead,
        ownerName: data.ownerName || lead.ownerName,
        ownerTitle: data.ownerTitle || lead.ownerTitle,
        email: data.email || lead.email,
        phone: data.phone || lead.phone,
        website: data.website || lead.website,
        directoryUrl: data.directoryUrl || lead.directoryUrl,
        contactUrl: data.contactUrl || lead.contactUrl,
        linkedinUrl: data.linkedinUrl || lead.linkedinUrl,
        facebookUrl: data.facebookUrl || lead.facebookUrl,
        instagramUrl: data.instagramUrl || lead.instagramUrl,
        bookkeepingSystem: data.bookkeepingSystem || lead.bookkeepingSystem,
        verifiedSources: data.verifiedSources || lead.verifiedSources,
        painPoints: data.painPoints || lead.painPoints,
      };
      if (hasLeadEmail(updatedLead)) {
        sessionDiscoveredEmailsRef.current.set(updatedLead.id, updatedLead);
        persistDiscoveredEmailLeads([updatedLead]);
        setLastSessionFoundEmails(sessionDiscoveredEmailsRef.current.size);
      }
      if (onUpdateLeadDetails) {
        await onUpdateLeadDetails(updatedLead);
      }
      setProcessedEnrichIds((prev) => {
        const next = new Set(prev);
        next.add(lead.id);
        return next;
      });
      const hadEmailBefore = hasLeadEmail(lead);
      const hasEmailAfter = hasLeadEmail(updatedLead);
      if (data.aiQuotaLimited && !hasEmailAfter) {
        showNotice(
          "Direct website & social extraction completed. Gemini AI web-search quota is currently full — website, free search, and B2B checks still ran.",
          "warning",
          6000
        );
      } else if (!hadEmailBefore && hasEmailAfter) {
        showNotice(
          `Email found (${updatedLead.email}) for ${lead.companyName} — moved to "Email Found Only".`,
          "success",
          5000
        );
      } else if (updatedLead.email || isRealOwnerName(updatedLead.ownerName)) {
        showNotice(`Updated contact intel for ${lead.companyName}.`, "success", 4000);
      } else {
        showNotice(`Scan finished for ${lead.companyName} — no new public contact found.`, "info", 4000);
      }
    } catch {
      showNotice("Unable to enrich contact right now. Please try again.", "error", 4500);
    } finally {
      setEnrichingIds((prev) => ({ ...prev, [lead.id]: false }));
    }
  };

  const handleAddManualLead = (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualCompanyName.trim() || !manualOwnerName.trim()) return;

    const stObj = getStateLocation(manualState);
    const targetCity = manualCity || stObj.cities[0] || "Orlando";
    const vLinks = generateVerificationLinks(manualCompanyName, targetCity, manualState);
    const cleanSite = safeHttpUrl(manualWebsite);

    const newLead: Lead = {
      id: `manual_${Date.now()}`,
      companyName: manualCompanyName.trim(),
      ownerName: manualOwnerName.trim(),
      ownerTitle: "Owner",
      email: manualEmail.trim(),
      phone: manualPhone.trim(),
      website: cleanSite,
      address: `${targetCity}, ${manualState}`,
      googleMapsUrl: vLinks.googleMaps,
      directoryUrl: manualState === "FL" ? stObj.registryUrl : vLinks.yelp,
      isVerified: true,
      verifiedSources: ["Manual Entry"],
      city: targetCity,
      state: manualState || "FL",
      specialty: manualSpecialty,
      serviceFocus: manualServiceFocus,
      employeeCount: manualSize,
      estimatedRevenue: manualRevenue,
      bookkeepingSystem: manualSystem,
      monthlyRetainerValue: Math.max(0, Math.round(manualRetainer || 0)),
      painPoints: [
        "Monthly QuickBooks Online bank & credit card reconciliations",
        "Clean monthly P&L, balance sheet, and A/P–A/R tracking",
      ],
      saved: true,
      status: LeadStatus.DRAFT,
      createdAt: new Date().toISOString(),
    };

    onAddManualLead(newLead);
    showNotice(`Added ${newLead.companyName} (${newLead.ownerName}) to your Pipeline.`, "success", 4500);
    setShowAddForm(false);
    setManualCompanyName("");
    setManualOwnerName("");
    setManualEmail("");
    setManualPhone("");
    setManualWebsite("");
    setManualCity("");
    setManualRetainer(1200);
  };

  const toggleSelectLead = (id: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allFilteredSelected =
    filteredLeads.length > 0 && filteredLeads.every((l) => selectedIds.has(l.id));

  const toggleSelectAllFiltered = () => {
    setConfirmBulkDelete(false);
    if (allFilteredSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(filteredLeads.map((l) => l.id)));
    }
  };

  const selectCurrentPage = () => {
    setConfirmBulkDelete(false);
    setSelectedIds(new Set(paginatedLeads.map((l) => l.id)));
  };

  const selectedLeadObjects = filteredLeads.filter((l) => selectedIds.has(l.id));
  const pendingSelectedEnrich = selectedLeadObjects.filter((l) => !processedEnrichIds.has(l.id));
  const nextBatchTargets = (
    pendingSelectedEnrich.length > 0 ? pendingSelectedEnrich : selectedLeadObjects
  ).slice(0, 10);

  const selectMissingInView = () => {
    setConfirmBulkDelete(false);
    const ids = filteredLeads
      .filter((l) => !hasLeadEmail(l) || !isRealOwnerName(l.ownerName))
      .map((l) => l.id);
    setSelectedIds(new Set(ids));
  };

  const handleBulkStatusChange = async (newStatus: LeadStatus) => {
    const ids = selectedLeadObjects.map((l) => l.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkUpdateLeadStatus(ids, newStatus);
      showNotice(`Moved ${ids.length} lead(s) to stage "${newStatus}".`, "success", 4000);
    } catch {
      showNotice("Failed to update stages for selected leads. Please try again.", "error", 4500);
    } finally {
      setBulkBusy(false);
    }
  };

  const handleBulkDeleteConfirmed = async () => {
    const ids = selectedLeadObjects.map((l) => l.id);
    if (ids.length === 0) return;
    setBulkBusy(true);
    try {
      await onBulkRemoveLeads(ids);
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      showNotice(`Removed ${ids.length} lead(s) from your pipeline.`, "info", 4000);
    } catch {
      showNotice("Failed to remove selected leads. Please try again.", "error", 4500);
    } finally {
      setBulkBusy(false);
    }
  };

  const requestStopScan = React.useCallback(() => {
    cancelAutoEnrichRef.current = true;
    setStoppingScan(true);
    showNotice(
      "Stopping scan cleanly after the active batch — all emails found so far are being saved to Email Found Only...",
      "info",
      0
    );
  }, [showNotice]);

  const handleBulkEnrichSelected = async (autoScanAll = false, customTargets?: Lead[]) => {
    const basePool = customTargets && customTargets.length > 0 ? customTargets : selectedLeadObjects;
    if (basePool.length === 0 || (!onUpdateLeadDetails && !onBatchUpdateLeadDetails)) return;
    cancelAutoEnrichRef.current = false;
    setStoppingScan(false);
    if (autoScanAll) setAutoScanRunning(true);
    setBatchEnriching(true);
    clearNotice();

    const poolPending = basePool.filter((l) => !processedEnrichIds.has(l.id));
    let workingQueue =
      poolPending.length > 0 ? [...poolPending] : [...basePool];

    if (poolPending.length === 0) {
      setProcessedEnrichIds((prev) => {
        const next = new Set(prev);
        basePool.forEach((l) => next.delete(l.id));
        return next;
      });
    }

    const totalToScan = workingQueue.length;
    let cumulativeDone = 0;
    let cumulativeNewEmails = 0;
    let cumulativeNewOwners = 0;
    let cumulativeNewWebsites = 0;
    let cumulativeCloudFailed = 0;
    let lastCloudError: string | null = null;

    if (autoScanAll) {
      setAutoScanProgress({
        done: 0,
        total: totalToScan,
        newEmails: 0,
        newOwners: 0,
        newWebsites: 0,
      });
    }

    try {
      let batchIndex = 0;
      while (workingQueue.length > 0) {
        if (cancelAutoEnrichRef.current) break;
        const targets = workingQueue.slice(0, 10);
        const remainingBefore = workingQueue.length;
        batchIndex += 1;

        targets.forEach((l) => setEnrichingIds((prev) => ({ ...prev, [l.id]: true })));
        if (autoScanAll) {
          showNotice(
            `Auto-Scan Batch ${batchIndex}: Deep-scanning websites, Google News, NPI Registry & Google Search Grounding for ${targets.length} saved leads (${remainingBefore} remaining)...`,
            "info",
            0
          );
        }

        try {
          const resp = await fetch("/api/leads/enrich-batch", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ leads: targets, mode: "deep" }),
          });

          if (!resp.ok) {
            throw new Error(`Batch API failed (${resp.status})`);
          }

          const data = await resp.json();
          const resultMap = new Map<string, any>();
          (data.results || []).forEach((r: any) => {
            if (r?.id) resultMap.set(String(r.id), r);
          });

          const mergedLeads: Array<{ orig: Lead; updated: Lead; hasChanges: boolean }> = targets.map((lead) => {
            const patch = resultMap.get(lead.id);
            if (!patch) {
              return { orig: lead, updated: lead, hasChanges: false };
            }

            const patchEmail = typeof patch.email === "string" ? patch.email.trim() : "";
            const nextEmail = patchEmail || (lead.email || "").trim();
            const patchOwner = typeof patch.ownerName === "string" && isRealOwnerName(patch.ownerName)
              ? patch.ownerName.trim()
              : "";
            const nextOwner = patchOwner || lead.ownerName;
            const nextOwnerTitle = patchOwner && typeof patch.ownerTitle === "string" && patch.ownerTitle.trim()
              ? patch.ownerTitle.trim()
              : lead.ownerTitle;
            const nextPhone = (typeof patch.phone === "string" ? patch.phone.trim() : "") || lead.phone || "";
            const nextWebsite = (typeof patch.website === "string" ? patch.website.trim() : "") || lead.website || "";
            const nextDirectoryUrl = (typeof patch.directoryUrl === "string" ? patch.directoryUrl.trim() : "") || lead.directoryUrl || "";
            const nextContactUrl = (typeof patch.contactUrl === "string" ? patch.contactUrl.trim() : "") || lead.contactUrl || "";
            const nextLinkedin = (typeof patch.linkedinUrl === "string" ? patch.linkedinUrl.trim() : "") || lead.linkedinUrl || "";
            const nextFacebook = (typeof patch.facebookUrl === "string" ? patch.facebookUrl.trim() : "") || lead.facebookUrl || "";
            const nextInstagram = (typeof patch.instagramUrl === "string" ? patch.instagramUrl.trim() : "") || lead.instagramUrl || "";
            const nextSystem = (typeof patch.bookkeepingSystem === "string" ? patch.bookkeepingSystem.trim() : "") || lead.bookkeepingSystem;
            const nextSources = Array.isArray(patch.verifiedSources) && patch.verifiedSources.length > 0
              ? Array.from(new Set([...(lead.verifiedSources || []), ...patch.verifiedSources])).slice(0, 8)
              : lead.verifiedSources;
            const nextPainPoints = Array.isArray(patch.painPoints) && patch.painPoints.length > 0
              ? patch.painPoints
              : lead.painPoints;

            const updated: Lead = {
              ...lead,
              ownerName: nextOwner,
              ownerTitle: nextOwnerTitle,
              email: nextEmail,
              phone: nextPhone,
              website: nextWebsite,
              directoryUrl: nextDirectoryUrl || undefined,
              contactUrl: nextContactUrl || undefined,
              linkedinUrl: nextLinkedin || undefined,
              facebookUrl: nextFacebook || undefined,
              instagramUrl: nextInstagram || undefined,
              bookkeepingSystem: nextSystem,
              verifiedSources: nextSources,
              painPoints: nextPainPoints,
            };

            const hasChanges =
              updated.email !== (lead.email || "").trim() ||
              updated.ownerName !== lead.ownerName ||
              updated.phone !== (lead.phone || "") ||
              updated.website !== (lead.website || "") ||
              (updated.directoryUrl || "") !== (lead.directoryUrl || "") ||
              (updated.contactUrl || "") !== (lead.contactUrl || "") ||
              (updated.linkedinUrl || "") !== (lead.linkedinUrl || "") ||
              (updated.facebookUrl || "") !== (lead.facebookUrl || "") ||
              (updated.instagramUrl || "") !== (lead.instagramUrl || "") ||
              (updated.verifiedSources?.length || 0) !== (lead.verifiedSources?.length || 0);

            return { orig: lead, updated, hasChanges };
          });

          const leadsToPersist = mergedLeads.filter((m) => m.hasChanges).map((m) => m.updated);
          const newlyDiscoveredEmailLeads = mergedLeads
            .filter((m) => hasLeadEmail(m.updated) && !(m.orig.email || "").trim())
            .map((m) => m.updated);

          if (newlyDiscoveredEmailLeads.length > 0) {
            newlyDiscoveredEmailLeads.forEach((l) => {
              sessionDiscoveredEmailsRef.current.set(l.id, l);
            });
            persistDiscoveredEmailLeads(newlyDiscoveredEmailLeads);
            setLastSessionFoundEmails(sessionDiscoveredEmailsRef.current.size);
          }

          const persistedIdSet = new Set<string>(
            mergedLeads.filter((m) => !m.hasChanges).map((m) => m.orig.id)
          );
          const failedIdSet = new Set<string>();

          if (leadsToPersist.length > 0) {
            if (onBatchUpdateLeadDetails) {
              const saveRes = await onBatchUpdateLeadDetails(leadsToPersist);
              saveRes.savedIds.forEach((id) => persistedIdSet.add(id));
              saveRes.failedIds.forEach((id) => failedIdSet.add(id));
              if (saveRes.lastError) lastCloudError = saveRes.lastError;
            } else if (onUpdateLeadDetails) {
              for (const updatedLead of leadsToPersist) {
                try {
                  await onUpdateLeadDetails(updatedLead);
                  persistedIdSet.add(updatedLead.id);
                } catch (saveErr: unknown) {
                  failedIdSet.add(updatedLead.id);
                  if (!lastCloudError) {
                    lastCloudError = saveErr instanceof Error ? saveErr.message : String(saveErr);
                  }
                  console.warn("Skipped cloud update for lead:", updatedLead.id, saveErr);
                }
              }
            }
          }

          cumulativeCloudFailed += failedIdSet.size;

          let emailsFound = 0;
          let newEmailsFound = 0;
          let ownersFound = 0;
          let newOwnersFound = 0;
          let newWebsitesFound = 0;
          let socialsFound = 0;

          for (const { orig, updated } of mergedLeads) {
            if (updated.email) {
              emailsFound += 1;
              if (!(orig.email || "").trim()) newEmailsFound += 1;
            }
            if (isRealOwnerName(updated.ownerName)) {
              ownersFound += 1;
              if (!isRealOwnerName(orig.ownerName)) newOwnersFound += 1;
            }
            if (updated.website && !orig.website) {
              newWebsitesFound += 1;
            }
            if (updated.linkedinUrl || updated.facebookUrl || updated.instagramUrl) {
              socialsFound += 1;
            }
          }

          cumulativeDone += targets.length;
          cumulativeNewEmails += newEmailsFound;
          cumulativeNewOwners += newOwnersFound;
          cumulativeNewWebsites += newWebsitesFound;

          if (autoScanAll) {
            setAutoScanProgress({
              done: cumulativeDone,
              total: totalToScan,
              newEmails: cumulativeNewEmails,
              newOwners: cumulativeNewOwners,
              newWebsites: cumulativeNewWebsites,
            });
          }

          setProcessedEnrichIds((prev) => {
            const next = new Set(prev);
            targets.forEach((l) => {
              if (!failedIdSet.has(l.id)) next.add(l.id);
            });
            return next;
          });

          workingQueue = workingQueue.slice(targets.length);

          setLastBatchReport({
            batchSize: targets.length,
            emailsFound,
            newEmailsFound,
            ownersFound,
            socialsFound,
            remainingInQueue: workingQueue.length,
            aiQuotaLimited: Boolean(data.aiQuotaLimited),
          });

          const hasCloudIssue = cumulativeCloudFailed > 0;
          const stoppedAfterBatch = cancelAutoEnrichRef.current;
          showNotice(
            stoppedAfterBatch
              ? `Scan stopped at ${cumulativeDone}/${totalToScan} · +${cumulativeNewEmails} new email(s) saved & added to Email Found Only.`
              : autoScanAll
                ? hasCloudIssue
                  ? `Scanned ${cumulativeDone}/${totalToScan} saved leads · +${cumulativeNewEmails} New Emails saved locally (${cumulativeCloudFailed} failed Cloud sync${lastCloudError ? `: ${lastCloudError.slice(0, 80)}` : ""} — click Update Email Found to sync).`
                  : `Scanned ${cumulativeDone}/${totalToScan} saved leads · +${cumulativeNewEmails} New Emails, +${cumulativeNewOwners} Owners, +${cumulativeNewWebsites} Websites saved & moved to Email Found Only.`
                : hasCloudIssue
                  ? `Batch scanned ${targets.length}: +${newEmailsFound} new email(s) saved locally, ${failedIdSet.size} pending Cloud sync.`
                  : `Batch scanned ${targets.length}: ${emailsFound}/${targets.length} emails (${newEmailsFound} new), ${ownersFound}/${targets.length} owners, ${socialsFound}/${targets.length} socials${
                      workingQueue.length > 0 ? ` · ${workingQueue.length} remaining for next click` : ""
                    }.`,
            hasCloudIssue ? "warning" : "success",
            autoScanAll && !hasCloudIssue && !stoppedAfterBatch ? 0 : 7500
          );
        } finally {
          targets.forEach((l) => setEnrichingIds((prev) => ({ ...prev, [l.id]: false })));
        }

        if (!autoScanAll || cancelAutoEnrichRef.current) break;
      }
    } catch {
      showNotice("Batch enrichment encountered a connection error. Emails already scanned remain saved — click Update Email Found to verify.", "error", 6500);
    } finally {
      cancelAutoEnrichRef.current = false;
      setStoppingScan(false);
      setBatchEnriching(false);
      setAutoScanRunning(false);
      setAutoScanProgress(null);
    }
  };

  const handleExportCsv = (onlySelected = false) => {
    const sourceList = onlySelected && selectedLeadObjects.length > 0 ? selectedLeadObjects : filteredLeads;
    if (sourceList.length === 0) return;
    const headers = [
      "Company Name",
      "Owner / Principal",
      "Owner Title",
      "Specialty",
      "Status",
      "Phone",
      "Email",
      "Website",
      "Contact Form URL",
      "LinkedIn URL",
      "Facebook URL",
      "Instagram URL",
      "Address",
      "City",
      "State",
      "Monthly Retainer ($)",
      "Bookkeeping System",
      "Google Maps URL",
      "Notes",
    ];
    const escapeCsv = (val: unknown) =>
      `"${String(val ?? "").replace(/"/g, '""')}"`;

    const rows = sourceList.map((l) =>
      [
        l.companyName,
        l.ownerName,
        l.ownerTitle,
        l.specialty,
        l.status,
        l.phone,
        l.email,
        l.website,
        l.contactUrl,
        l.linkedinUrl,
        l.facebookUrl,
        l.instagramUrl,
        l.address,
        l.city,
        l.state,
        l.monthlyRetainerValue ?? (l.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950),
        l.bookkeepingSystem,
        l.googleMapsUrl,
        l.notes,
      ]
        .map(escapeCsv)
        .join(",")
    );

    const csvContent = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `accounting-tax-leads-pipeline-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const localBadEmailMatches = React.useMemo(() => {
    const out: Array<{ id: string; companyName: string; email: string; reason: string }> = [];
    for (const l of savedLeads) {
      const em = String(l.email || "").trim();
      if (!em) continue;
      const err = isLikelyCorruptedEmail(em, { website: l.website, companyName: l.companyName });
      if (err) {
        out.push({ id: l.id, companyName: l.companyName, email: em, reason: err });
      }
    }
    return out;
  }, [savedLeads]);

  const activeBadEmails = React.useMemo(() => {
    const byId = new Map<string, { id: string; companyName: string; email: string; reason: string }>();
    localBadEmailMatches.forEach((item) => byId.set(item.id, item));
    badEmailResults.forEach((item) => {
      const stillExists = savedLeads.find(
        (l) => l.id === item.id && String(l.email || "").trim().toLowerCase() === item.email.toLowerCase()
      );
      if (stillExists) byId.set(item.id, item);
    });
    return Array.from(byId.values());
  }, [localBadEmailMatches, badEmailResults, savedLeads]);

  const handleCheckBadEmails = async () => {
    const withEmails = savedLeads.filter((l) => String(l.email || "").trim().length > 0);
    if (withEmails.length === 0) {
      setBadEmailScanSummary("No saved emails to check yet.");
      return;
    }
    setCheckingBadEmails(true);
    setBadEmailScanSummary(null);
    const flagged: Array<{ id: string; companyName: string; email: string; reason: string }> = [];
    try {
      for (let i = 0; i < withEmails.length; i += 200) {
        const chunk = withEmails.slice(i, i + 200);
        const resp = await fetch("/api/leads/verify-emails", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            leads: chunk.map((l) => ({
              id: l.id,
              email: l.email,
              website: l.website,
              companyName: l.companyName,
            })),
          }),
        });
        const contentType = (resp.headers.get("content-type") || "").toLowerCase();
        if (!resp.ok || !contentType.includes("application/json")) {
          throw new Error("Server DNS check unavailable right now; showing pattern-based results.");
        }
        const data = await resp.json();
        for (const r of data.results || []) {
          if (r && r.valid === false && r.id) {
            const match = chunk.find((l) => l.id === r.id);
            flagged.push({
              id: r.id,
              companyName: match?.companyName || "Unknown",
              email: r.email || match?.email || "",
              reason: r.reason || "Invalid or unreachable email domain.",
            });
          }
        }
      }
      setBadEmailResults(flagged);
      setBadEmailScanSummary(
        flagged.length === 0
          ? `Checked ${withEmails.length} saved email${withEmails.length === 1 ? "" : "s"}. No corrupted or dead domains found.`
          : `Checked ${withEmails.length} saved email${withEmails.length === 1 ? "" : "s"} and found ${flagged.length} bad/unreachable address${flagged.length === 1 ? "" : "es"}.`
      );
    } catch {
      setBadEmailResults(localBadEmailMatches);
      setBadEmailScanSummary(
        localBadEmailMatches.length === 0
          ? "Pattern check found no corrupted emails. (Open the main app link to run full DNS domain verification.)"
          : `Pattern check found ${localBadEmailMatches.length} corrupted email${localBadEmailMatches.length === 1 ? "" : "s"}.`
      );
    } finally {
      setCheckingBadEmails(false);
    }
  };

  const handleClearBadEmails = async (idsToClear: string[]) => {
    if (idsToClear.length === 0) return;
    const idSet = new Set(idsToClear);
    const updated = savedLeads
      .filter((l) => idSet.has(l.id))
      .map((l) => ({ ...l, email: "" }));
    if (updated.length === 0) return;
    setBulkBusy(true);
    try {
      if (onBatchUpdateLeadDetails) {
        await onBatchUpdateLeadDetails(updated);
      } else if (onUpdateLeadDetails) {
        for (const u of updated) await onUpdateLeadDetails(u);
      }
      setBadEmailResults((prev) => prev.filter((item) => !idSet.has(item.id)));
      setBadEmailScanSummary(
        `Cleared ${updated.length} bad email${updated.length === 1 ? "" : "s"}. The business records remain saved safely.`
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const getStatusTextStyle = (status: LeadStatus) => {
    switch (status) {
      case LeadStatus.WON:
        return "text-emerald-700";
      case LeadStatus.BOOKED:
        return "text-amber-700";
      case LeadStatus.REPLIED:
      case LeadStatus.SENT:
        return "text-indigo-700";
      case LeadStatus.LOST:
        return "text-rose-700";
      default:
        return "text-slate-600";
    }
  };

  const handleExportJsonBackup = () => {
    if (savedLeads.length === 0) return;
    const blob = new Blob([JSON.stringify(savedLeads, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pipeline-backup-${savedLeads.length}-leads-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showNotice(`Exported ${savedLeads.length} lead(s) as a portable JSON backup file.`, "success", 4000);
  };

  const handleImportJsonBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !onImportLeadsBackup) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      if (!Array.isArray(parsed)) {
        showNotice(
          "Invalid backup file format. Please choose a .json pipeline backup exported from this app.",
          "error",
          5500
        );
        return;
      }
      setSyncingNow(true);
      const added = await onImportLeadsBackup(parsed);
      showNotice(
        added > 0
          ? `Imported & synced ${added} new lead(s) to your Cloud Pipeline.`
          : "All leads from this backup file are already in your pipeline.",
        added > 0 ? "success" : "info",
        5000
      );
    } catch {
      showNotice("Could not read JSON backup file. Make sure it is a valid exported backup.", "error", 5500);
    } finally {
      setSyncingNow(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleManualCloudSync = async () => {
    if (!onSyncNow) return;
    setSyncingNow(true);
    try {
      const report = await onSyncNow();
      if (report.uploadedCount > 0 && !report.lastError) {
        showNotice(
          `Uploaded ${report.uploadedCount} lead(s) from this browser. Cloud now holds ${report.cloudCount} lead(s) (${report.cloudEmailCount ?? ""} emails) for ${userEmail || "your account"}.`,
          "success",
          6500
        );
      } else if (report.lastError || report.skippedCount > 0) {
        showNotice(
          report.lastError
            ? `Cloud sync paused (${report.uploadedCount} uploaded, ${report.skippedCount} pending): ${report.lastError}`
            : `Warning: ${report.skippedCount} lead(s) could not sync. Use Backup (.json) as a fallback.`,
          "warning",
          8500
        );
      } else {
        showNotice(
          `Synced! Cloud currently has ${report.cloudCount} lead(s) (${report.cloudEmailCount ?? 0} with email) for ${userEmail || "your account"}.`,
          "info",
          5500
        );
      }
    } finally {
      setSyncingNow(false);
    }
  };

  const handleUpdateEmailFound = async () => {
    setUpdatingEmailFound(true);
    clearNotice();
    try {
      const sessionExtras: Lead[] = [...sessionDiscoveredEmailsRef.current.values()];
      const hadPendingOrSession = pendingNewEmailsCount > 0 || sessionExtras.length > 0;

      if (onSyncDiscoveredEmails) {
        const res = await onSyncDiscoveredEmails(sessionExtras);
        const syncedDelta = res.addedCount + res.upgradedCount;
        sessionDiscoveredEmailsRef.current.clear();
        setLastSessionFoundEmails(0);

        if (syncedDelta > 0 || res.totalSynced > 0 || hadPendingOrSession) {
          const addedMsg = res.addedCount > 0 ? `${res.addedCount} added` : "";
          const upgradedMsg = res.upgradedCount > 0 ? `${res.upgradedCount} moved to Email Found` : "";
          const detail = [addedMsg, upgradedMsg].filter(Boolean).join(", ");
          const reportedCount = Math.max(syncedDelta, res.totalSynced, sessionExtras.length);
          showNotice(
            `Updated "Email Found Only": ${reportedCount > 0 ? `${reportedCount} email lead(s) synced` : "all scanned emails synced"}${detail ? ` (${detail})` : ""}.`,
            "success",
            6000
          );
          setEmailSection("email_found");
          return;
        }
      }

      if (missingEmailLeads.length > 0 && (onBatchUpdateLeadDetails || onUpdateLeadDetails)) {
        const unscannedMissing = missingEmailLeads.filter((l) => !processedEnrichIds.has(l.id));
        const scanTargets = (unscannedMissing.length > 0 ? unscannedMissing : missingEmailLeads).slice(0, 10);
        await handleBulkEnrichSelected(false, scanTargets);
        return;
      }

      showNotice(
        `Email Found Only is already up to date with all collected leads (${intelCounts.hasEmail} email${intelCounts.hasEmail === 1 ? "" : "s"}).`,
        "info",
        4500
      );
      setEmailSection("email_found");
    } finally {
      setUpdatingEmailFound(false);
    }
  };

  React.useEffect(() => {
    if (!agentControllerRef) return;
    agentControllerRef.current.getPipelineSnapshot = () => ({
      emailSection,
      smartView,
      autoScanRunning,
    });
    agentControllerRef.current.runPipelineFilterAction = (action) => {
      if (
        action.emailSection === "all" ||
        action.emailSection === "email_found" ||
        action.emailSection === "no_email"
      ) {
        setEmailSection(action.emailSection);
      } else if (action.intelFilter || action.filterSpecialty) {
        setEmailSection("all");
      }
      if (
        action.smartView === "all" ||
        action.smartView === "ready_email" ||
        action.smartView === "free_channels" ||
        action.smartView === "needs_intel" ||
        action.smartView === "sent_replied" ||
        action.smartView === "booked_won"
      ) {
        setSmartView(action.smartView);
      } else if (action.intelFilter || action.filterSpecialty) {
        setSmartView("all");
      }
      if (action.intelFilter !== undefined) {
        const validIntel = new Set([
          "all",
          "has_email",
          "has_linkedin",
          "has_facebook",
          "has_instagram",
          "has_social",
          "has_owner",
          "reachable_free",
          "has_contact_form",
          "has_website",
          "missing_any",
          "missing_email",
          "missing_owner",
          "missing_social",
          "missing_website",
          "complete",
        ]);
        if (validIntel.has(action.intelFilter)) {
          setIntelFilter(action.intelFilter);
        }
      }
      if (action.filterSpecialty !== undefined) {
        setFilterSpecialty(action.filterSpecialty || "All");
      }
      if (action.filterCity !== undefined) {
        setFilterCity(action.filterCity || "All");
      }
      if (action.filterStatus !== undefined) {
        setFilterStatus(action.filterStatus || "All");
      }
      if (action.searchQuery !== undefined) {
        setSearchQuery(action.searchQuery);
      }
      setCurrentPage(1);
      return "Updated pipeline view & filters.";
    };
    agentControllerRef.current.runPipelineScanAction = async (action) => {
      if (action.mode === "stop_scan") {
        requestStopScan();
        return "Requested scan stop and saving active batch.";
      }
      if (action.mode === "update_email_found") {
        await handleUpdateEmailFound();
        return "Synced discovered emails into Email Found Only.";
      }
      if (action.mode === "start_auto_scan") {
        setEmailSection("no_email");
        if (missingEmailLeads.length === 0) {
          showNotice("All saved leads already have an email address.", "info", 4500);
          return "No leads missing email right now.";
        }
        if (autoScanRunning) {
          return "Email auto-scan is already running.";
        }
        void handleBulkEnrichSelected(true, missingEmailLeads);
        return `Started scanning ${missingEmailLeads.length} leads without emails.`;
      }
      return "Pipeline action completed.";
    };
    agentControllerRef.current.runPipelineBulkAction = async (action) => {
      if (action.bulkMode === "export_csv") {
        handleExportCsv(false);
        return `Exported ${savedLeads.length} leads to CSV.`;
      }
      if (action.bulkMode === "sync_cloud") {
        if (onSyncNow) {
          await onSyncNow();
          return "Cloud Firestore sync refreshed.";
        }
        return "Local sync is active.";
      }
      if (action.bulkMode === "delete_not_interested") {
        const targets = savedLeads.filter((l) => l.status === LeadStatus.LOST);
        if (targets.length === 0) {
          return "No Not Interested leads found to remove.";
        }
        await onBulkRemoveLeads(targets.map((l) => l.id));
        return `Removed ${targets.length} Not Interested leads from Pipeline.`;
      }
      if (action.bulkMode === "mark_status" && action.targetStatus) {
        const validStatus = Object.values(LeadStatus).find(
          (st) => st.toLowerCase() === action.targetStatus!.trim().toLowerCase()
        );
        if (!validStatus) {
          return `Unknown status "${action.targetStatus}".`;
        }
        const specNeedle = (action.filterSpecialty || "").trim().toLowerCase();
        const cityNeedle = (action.filterCity || "").trim().toLowerCase();
        const curStatusNeedle = (action.filterCurrentStatus || "").trim().toLowerCase();
        const matched = savedLeads
          .filter((l) => {
            if (action.onlyWithEmail && !hasLeadEmail(l)) return false;
            if (specNeedle && !l.specialty.toLowerCase().includes(specNeedle)) return false;
            if (cityNeedle && !`${l.city} ${l.state}`.toLowerCase().includes(cityNeedle)) {
              return false;
            }
            if (curStatusNeedle && l.status.toLowerCase() !== curStatusNeedle) return false;
            return true;
          })
          .slice(0, Math.min(Math.max(action.limit || 50, 1), 200));

        if (matched.length === 0) {
          return "No leads matched that bulk update filter.";
        }
        await onBulkUpdateLeadStatus(
          matched.map((l) => l.id),
          validStatus
        );
        return `Updated ${matched.length} leads to ${validStatus}.`;
      }
      return "Pipeline bulk action completed.";
    };
  }, [
    agentControllerRef,
    emailSection,
    smartView,
    autoScanRunning,
    missingEmailLeads,
    savedLeads,
    requestStopScan,
    handleUpdateEmailFound,
    handleBulkEnrichSelected,
    handleExportCsv,
    onSyncNow,
    onBulkRemoveLeads,
    onBulkUpdateLeadStatus,
  ]);

  return (
    <div className="space-y-6" id="saved-leads-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-end gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Client Acquisition Pipeline
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Manage saved prospects across restaurants, service businesses, law firms, and contractors—track retainers, QBO/Xero scope, and notes across all your devices.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={handleCheckBadEmails}
            disabled={checkingBadEmails || intelCounts.hasEmail === 0}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-2 px-3.5 rounded-lg transition flex items-center gap-2 text-xs cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            {checkingBadEmails ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            )}
            {checkingBadEmails
              ? "Checking..."
              : activeBadEmails.length > 0
                ? `Bad Emails (${activeBadEmails.length})`
                : "Check Bad Emails"}
          </button>

          <button
            type="button"
            onClick={() => handleExportCsv(false)}
            disabled={filteredLeads.length === 0}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-2 px-3.5 rounded-lg transition flex items-center gap-2 text-xs cursor-pointer whitespace-nowrap disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV ({filteredLeads.length})
          </button>

          <button
            onClick={() => setShowAddForm(!showAddForm)}
            type="button"
            className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 px-4 rounded-lg transition flex items-center gap-2 text-xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 text-indigo-400" />
            {showAddForm ? "Close Form" : "Add Prospect"}
          </button>
        </div>
      </div>

      {/* Pipeline Snapshot KPI Bar */}
      {savedLeads.length > 0 && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Saved Prospects
            </p>
            <p className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              {savedLeads.length.toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {pipelineKpis.ownersFoundCnt} owners · {intelCounts.hasEmail} emails
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Est. Monthly Pipeline
            </p>
            <p className="text-xl font-bold text-slate-900 mt-0.5 tabular-nums">
              ${pipelineKpis.totalMonthlyValue.toLocaleString()}/mo
            </p>
            <p className="text-[11px] text-emerald-700 font-medium mt-0.5 tabular-nums">
              {pipelineKpis.activeMonthlyValue > 0
                ? `$${pipelineKpis.activeMonthlyValue.toLocaleString()}/mo booked & won`
                : "Target recurring retainers"}
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Outreach Ready
            </p>
            <p className="text-xl font-bold text-indigo-700 mt-0.5 tabular-nums">
              {(smartCounts.readyEmail + smartCounts.freeChannels).toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {smartCounts.readyEmail} email · {smartCounts.freeChannels} free channels
            </p>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3">
            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Active Conversations
            </p>
            <p className="text-xl font-bold text-emerald-700 mt-0.5 tabular-nums">
              {pipelineKpis.activeOutreachCnt.toLocaleString()}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
              {smartCounts.sentReplied} sent/replied · {smartCounts.bookedWon} booked/won
            </p>
          </div>
        </div>
      )}

      {/* Cross-Device Cloud Sync & Portable Backup Bar */}
      {(() => {
        const trueCloudCount = syncDiagnostics?.cloudCount ?? savedLeads.length;
        const trueCloudEmails = syncDiagnostics?.cloudEmailCount ?? intelCounts.hasEmail;
        const localEmailTotal = intelCounts.hasEmail;
        const unsyncedEmailsDiff = userEmail
          ? Math.max(syncDiagnostics?.unsyncedToCloudCount || 0, Math.max(0, localEmailTotal - trueCloudEmails))
          : 0;
        const hasPendingCloudPush = Boolean(userEmail && unsyncedEmailsDiff > 0);
        return (
          <div
            className={`rounded-xl border px-4 py-3 space-y-2.5 text-xs ${
              !userEmail || hasPendingCloudPush
                ? "bg-amber-50 border-amber-300 text-amber-950"
                : "bg-emerald-50/70 border-emerald-200 text-emerald-950"
            }`}
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start sm:items-center gap-2.5">
                {userEmail ? (
                  <Cloud className={`w-4 h-4 shrink-0 mt-0.5 sm:mt-0 ${hasPendingCloudPush ? "text-amber-600" : "text-emerald-600"}`} />
                ) : (
                  <CloudOff className="w-4 h-4 text-amber-600 shrink-0 mt-0.5 sm:mt-0" />
                )}
                <div className="space-y-0.5">
                  {userEmail ? (
                    <>
                      <p>
                        <strong>{hasPendingCloudPush ? "Syncing Local Updates to Cloud:" : "Cloud Sync Active:"}</strong>{" "}
                        Signed in as <strong>{userEmail}</strong> · Cloud DB holds{" "}
                        <strong>{trueCloudCount.toLocaleString()}</strong> lead{trueCloudCount === 1 ? "" : "s"} (
                        <strong>{trueCloudEmails.toLocaleString()}</strong> with email)
                        {syncDiagnostics?.currentHost ? (
                          <span className="opacity-80"> ({syncDiagnostics.currentHost.split("-")[1] === "pre" ? "Shared URL" : "Dev URL"})</span>
                        ) : null}
                        .
                      </p>
                      {hasPendingCloudPush && (
                        <p className="text-amber-900 font-medium">
                          This browser holds <strong>{localEmailTotal.toLocaleString()}</strong> emails ({unsyncedEmailsDiff} more than Cloud). Auto-syncing in background — click <strong>Push to Cloud Now</strong> if another device shows fewer emails.
                        </p>
                      )}
                    </>
                  ) : (
                    <p>
                      <strong>Local Browser Only ({savedLeads.length} lead{savedLeads.length === 1 ? "" : "s"}):</strong>{" "}
                      Saved only on this device. Sign in with Google to push all {savedLeads.length} leads to Cloud, or export a JSON backup file.
                    </p>
                  )}
                  {syncDiagnostics && (syncDiagnostics.skippedCount > 0 || syncDiagnostics.lastError) && (
                    <p className="text-rose-700 font-medium">
                      {syncDiagnostics.skippedCount > 0
                        ? `${syncDiagnostics.skippedCount} local lead(s) skipped during sync: ${syncDiagnostics.lastError || "Check Backup (.json)"}`
                        : syncDiagnostics.lastError}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {!userEmail && onSignInWithGoogle && (
                  <button
                    type="button"
                    onClick={onSignInWithGoogle}
                    className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    Sign in &amp; Sync All
                  </button>
                )}
                {userEmail && onSyncNow && (
                  <>
                    <button
                      type="button"
                      onClick={handleManualCloudSync}
                      disabled={syncingNow || Boolean(syncProgress?.active) || syncStatus === "connecting"}
                      className={`font-semibold py-1.5 px-3 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-70 ${
                        hasPendingCloudPush
                          ? "bg-amber-600 hover:bg-amber-700 text-white border border-amber-700"
                          : "bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900"
                      }`}
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncingNow || syncProgress?.active ? "animate-spin" : ""}`} />
                      {syncProgress?.active
                        ? syncProgress.label
                        : syncingNow
                          ? "Starting Sync..."
                          : hasPendingCloudPush
                            ? `Push ${unsyncedEmailsDiff} to Cloud Now`
                            : "Sync Now"}
                    </button>
                    {(syncingNow || syncProgress?.active) && onCancelSync && (
                      <button
                        type="button"
                        onClick={onCancelSync}
                        className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold py-1.5 px-2.5 rounded-lg transition cursor-pointer whitespace-nowrap"
                      >
                        Stop
                      </button>
                    )}
                  </>
                )}
            <button
              type="button"
              onClick={handleExportJsonBackup}
              disabled={savedLeads.length === 0}
              className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold py-1.5 px-3 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Backup (.json)
            </button>
            {onImportLeadsBackup && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportJsonBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  disabled={syncingNow}
                  className="bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 font-semibold py-1.5 px-3 rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-50"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Import (.json)
                </button>
              </>
            )}
          </div>
        </div>

        {syncProgress?.active && syncProgress.total > 0 && (
          <div className="space-y-1 pt-0.5">
            <div className="flex items-center justify-between text-[11px] font-medium text-amber-900 tabular-nums">
              <span>{syncProgress.label}</span>
              <span>{Math.round((syncProgress.done / syncProgress.total) * 100)}%</span>
            </div>
            <progress
              value={syncProgress.done}
              max={syncProgress.total}
              className="w-full h-1.5 rounded-full overflow-hidden accent-amber-600"
            />
          </div>
        )}

        {userEmail && savedLeads.length <= 20 && (
          <div className="bg-white/80 border border-emerald-200/80 rounded-lg px-3 py-2 text-[11px] text-slate-700 leading-relaxed">
            <strong>Seeing fewer leads than your other device?</strong>{" "}
            <span>
              Open the same URL on the device that has the extra leads, sign in with <strong>{userEmail}</strong>, and tap <strong>Sync Now</strong> (or <strong>Backup (.json)</strong> / <strong>Import (.json)</strong>).
            </span>
          </div>
        )}
          </div>
        );
      })()}

      {(activeBadEmails.length > 0 || badEmailScanSummary) && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs space-y-2.5 ${
            activeBadEmails.length > 0
              ? "bg-rose-50 border-rose-200 text-rose-950"
              : "bg-emerald-50 border-emerald-200 text-emerald-950"
          }`}
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2">
              {activeBadEmails.length > 0 ? (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5 sm:mt-0" />
              ) : (
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
              )}
              <p className="font-semibold">
                {activeBadEmails.length > 0
                  ? `${activeBadEmails.length} corrupted or unreachable email${activeBadEmails.length === 1 ? "" : "s"} found in Saved Pipeline`
                  : badEmailScanSummary}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {activeBadEmails.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleClearBadEmails(activeBadEmails.map((x) => x.id))}
                  disabled={bulkBusy}
                  className="bg-rose-600 hover:bg-rose-700 text-white font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer disabled:opacity-50"
                >
                  Clear All Bad Emails ({activeBadEmails.length})
                </button>
              )}
              {activeBadEmails.length === 0 && (
                <button
                  type="button"
                  onClick={() => setBadEmailScanSummary(null)}
                  className="text-emerald-700 hover:text-emerald-900 font-semibold px-2 py-1 cursor-pointer"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>

          {activeBadEmails.length > 0 && (
            <div className="max-h-56 overflow-y-auto divide-y divide-rose-200/70 bg-white border border-rose-200/80 rounded-lg">
              {activeBadEmails.map((item) => (
                <div
                  key={item.id}
                  className="px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 truncate">
                        {item.companyName}
                      </span>
                      <span className="font-mono text-[11px] text-rose-700 break-all">
                        {item.email}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-600 mt-0.5">{item.reason}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleClearBadEmails([item.id])}
                    disabled={bulkBusy}
                    className="self-start sm:self-center text-[11px] font-semibold text-rose-700 hover:bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-md cursor-pointer shrink-0"
                  >
                    Clear Email
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Manual Entry Form */}
      {showAddForm && (
        <form
          onSubmit={handleAddManualLead}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5"
        >
          <h3 className="text-base font-bold text-slate-900">Add Custom Prospect</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Company Name *</label>
              <input
                type="text"
                required
                value={manualCompanyName}
                onChange={(e) => setManualCompanyName(e.target.value)}
                placeholder="e.g., Summit HVAC Contractors"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Owner Full Name *</label>
              <input
                type="text"
                required
                value={manualOwnerName}
                onChange={(e) => setManualOwnerName(e.target.value)}
                placeholder="e.g., Robert Vance"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Business Industry</label>
              <select
                value={manualSpecialty}
                onChange={(e) => setManualSpecialty(e.target.value as ConstructionSpecialty)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {INDUSTRY_GROUPS.map((group) => (
                  <optgroup key={group.label} label={group.label}>
                    {group.items.map((val) => (
                      <option key={val} value={val}>
                        {val}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Email</label>
              <input
                type="email"
                value={manualEmail}
                onChange={(e) => setManualEmail(e.target.value)}
                placeholder="robert@company.com"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Phone</label>
              <input
                type="text"
                value={manualPhone}
                onChange={(e) => setManualPhone(e.target.value)}
                placeholder="(407) 555-0199"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Website URL</label>
              <input
                type="text"
                value={manualWebsite}
                onChange={(e) => setManualWebsite(e.target.value)}
                placeholder="https://company.com"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Est. Retainer ($/mo)</label>
              <input
                type="number"
                min={0}
                step={50}
                value={manualRetainer}
                onChange={(e) => setManualRetainer(Math.max(0, Number(e.target.value) || 0))}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 tabular-nums"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">State</label>
              <select
                value={manualState}
                onChange={(e) => {
                  const newSt = e.target.value;
                  setManualState(newSt);
                  const stObj = getStateLocation(newSt);
                  if (stObj.cities[0]) setManualCity(stObj.cities[0]);
                }}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {US_STATES.map((st) => (
                  <option key={st.code} value={st.code}>
                    {st.name} ({st.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">City</label>
              <select
                value={manualCity || getStateLocation(manualState).cities[0] || "Orlando"}
                onChange={(e) => setManualCity(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {getStateLocation(manualState).cities.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Service Focus (QBO / Xero / Cleanup)</label>
              <select
                value={manualServiceFocus}
                onChange={(e) => setManualServiceFocus(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {Object.values(ServiceOffering).map((srv) => (
                  <option key={srv} value={srv}>
                    {srv}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-5 rounded-lg text-xs transition cursor-pointer"
            >
              Save to Pipeline
            </button>
          </div>
        </form>
      )}

      {/* Dedicated Saved Leads Enrichment Action Center */}
      {savedLeads.length > 0 &&
        onUpdateLeadDetails &&
        ((emailSection !== "email_found" &&
          (emailSection === "no_email" ? missingEmailLeads.length > 0 : missingOwnerOrEmailLeads.length > 0)) ||
          autoScanRunning) && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <UserSearch className="w-4 h-4 text-indigo-600 shrink-0" />
                <h2 className="text-sm font-bold text-slate-900">
                  {emailSection === "no_email"
                    ? "Missing Email Scan Queue"
                    : "Saved Businesses Enrichment Queue"}
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {intelCounts.missingEmail} missing email · {intelCounts.missingOwner} missing owner · {intelCounts.complete} complete
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Deep-scans saved company websites, Google News, US NPI Registry &amp; Google Search Grounding to attach Owner/Decision Maker names and business emails straight to your Cloud Pipeline.
              </p>
            </div>

            {(() => {
              const queueTargets =
                emailSection === "no_email" ? missingEmailLeads : missingOwnerOrEmailLeads;
              const queueLabel = emailSection === "no_email" ? "Missing Email" : "Missing";
              if (queueTargets.length === 0 && !autoScanRunning) return null;
              return (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {autoScanRunning ? (
                    <button
                      type="button"
                      disabled={stoppingScan}
                      onClick={requestStopScan}
                      className="bg-rose-600 hover:bg-rose-700 disabled:opacity-75 text-white font-semibold py-2 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      {stoppingScan ? "Stopping (saving batch)..." : "Stop Auto-Enrich"}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={batchEnriching || bulkBusy}
                        onClick={() =>
                          handleBulkEnrichSelected(false, queueTargets.slice(0, 10))
                        }
                        className="bg-white border border-slate-300 hover:border-indigo-400 hover:text-indigo-700 text-slate-800 font-semibold py-2 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <UserSearch className="w-3.5 h-3.5 text-indigo-600" />
                        Scan Next {Math.min(10, queueTargets.length)} {queueLabel}
                      </button>

                      <button
                        type="button"
                        disabled={batchEnriching || bulkBusy}
                        onClick={() => handleBulkEnrichSelected(true, queueTargets)}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-4 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Auto-Find All {queueLabel} ({queueTargets.length})
                      </button>
                    </>
                  )}
                </div>
              );
            })()}
          </div>

          {autoScanProgress && (
            <div className="space-y-1.5 pt-1">
              <div className="flex justify-between items-center text-xs tabular-nums">
                <span className="font-semibold text-indigo-700">
                  Progress: {autoScanProgress.done} / {autoScanProgress.total} businesses scanned
                </span>
                <span className="font-mono text-emerald-700 font-semibold">
                  +{autoScanProgress.newEmails} emails · +{autoScanProgress.newOwners} owners · +{autoScanProgress.newWebsites} sites
                </span>
              </div>
              <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-indigo-600 transition-all duration-300"
                  style={{
                    width: `${
                      autoScanProgress.total > 0
                        ? Math.min(100, Math.round((autoScanProgress.done / autoScanProgress.total) * 100))
                        : 0
                    }%`,
                  }}
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* Email Status Split Sections: Email Found Only vs No Email Yet */}
      {(savedLeads.length > 0 || pendingNewEmailsCount > 0) && (
        <div className="space-y-2.5">
          {savedLeads.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button
                type="button"
                onClick={() => {
                  setEmailSection("all");
                  if (intelFilter === "has_email" || intelFilter === "missing_email") {
                    setIntelFilter("all");
                  }
                }}
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
                  emailSection === "all"
                    ? "bg-slate-900 border-slate-900 text-white shadow-xs"
                    : "bg-white border-slate-200 hover:border-slate-300 text-slate-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold uppercase tracking-wide">
                    All Saved Leads
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums ${
                      emailSection === "all" ? "text-indigo-300" : "text-slate-900"
                    }`}
                  >
                    {savedLeads.length.toLocaleString()}
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-1 ${
                    emailSection === "all" ? "text-slate-300" : "text-slate-500"
                  }`}
                >
                  Combined pipeline across all businesses
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmailSection("email_found");
                  setSmartView("all");
                  setIntelFilter("all");
                }}
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
                  emailSection === "email_found"
                    ? "bg-emerald-700 border-emerald-700 text-white shadow-xs"
                    : "bg-emerald-50/60 border-emerald-200 hover:border-emerald-400 text-emerald-950"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
                    <Mail className="w-3.5 h-3.5" />
                    Email Found Only
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums ${
                      emailSection === "email_found" ? "text-emerald-200" : "text-emerald-700"
                    }`}
                  >
                    {intelCounts.hasEmail.toLocaleString()}
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-1 ${
                    emailSection === "email_found" ? "text-emerald-100" : "text-emerald-800/80"
                  }`}
                >
                  Verified emails ready to pitch or export
                </p>
              </button>

              <button
                type="button"
                onClick={() => {
                  setEmailSection("no_email");
                  setSmartView("all");
                  setIntelFilter("all");
                }}
                className={`text-left rounded-xl border p-3.5 transition cursor-pointer ${
                  emailSection === "no_email"
                    ? "bg-amber-600 border-amber-600 text-white shadow-xs"
                    : "bg-amber-50/70 border-amber-200 hover:border-amber-400 text-amber-950"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide">
                    <UserSearch className="w-3.5 h-3.5" />
                    No Email Yet
                  </span>
                  <span
                    className={`text-lg font-extrabold tabular-nums ${
                      emailSection === "no_email" ? "text-amber-100" : "text-amber-700"
                    }`}
                  >
                    {intelCounts.missingEmail.toLocaleString()}
                  </span>
                </div>
                <p
                  className={`text-[11px] mt-1 ${
                    emailSection === "no_email" ? "text-amber-50" : "text-amber-800/80"
                  }`}
                >
                  Find or add email to auto-move to Email Found
                </p>
              </button>
            </div>
          )}

          {/* Update Email Found Action Strip */}
          <div className="bg-emerald-50/60 border border-emerald-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div className="flex items-center gap-2 text-emerald-950">
              <Mail className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>
                {pendingNewEmailsCount > 0 ? (
                  <>
                    <strong className="text-emerald-800">
                      +{pendingNewEmailsCount} newly found email{pendingNewEmailsCount === 1 ? "" : "s"}
                    </strong>{" "}
                    ready from scan / local cache — click Update Email Found to sync them into{" "}
                    <strong>Email Found Only</strong>.
                  </>
                ) : lastSessionFoundEmails > 0 ? (
                  <>
                    <strong className="text-emerald-800">
                      +{lastSessionFoundEmails} scanned email{lastSessionFoundEmails === 1 ? "" : "s"}
                    </strong>{" "}
                    saved during this session — click Update Email Found to jump to{" "}
                    <strong>Email Found Only</strong> ({intelCounts.hasEmail}).
                  </>
                ) : (
                  <>
                    New emails found during scans move to <strong>Email Found Only</strong> ({intelCounts.hasEmail}) automatically — click Update to verify Cloud sync &amp; open Email Found.
                  </>
                )}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={updatingEmailFound || batchEnriching || bulkBusy}
                onClick={handleUpdateEmailFound}
                className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${updatingEmailFound || batchEnriching ? "animate-spin" : ""}`}
                />
                {pendingNewEmailsCount > 0
                  ? `Update Email Found (+${pendingNewEmailsCount} New)`
                  : lastSessionFoundEmails > 0
                    ? `Update Email Found (${lastSessionFoundEmails} Found)`
                    : updatingEmailFound
                      ? "Updating Email Found..."
                      : "Update Email Found"}
              </button>

              {missingEmailLeads.length > 0 && (onBatchUpdateLeadDetails || onUpdateLeadDetails) && (
                autoScanRunning ? (
                  <button
                    type="button"
                    disabled={stoppingScan}
                    onClick={requestStopScan}
                    className="bg-rose-600 hover:bg-rose-700 disabled:opacity-75 text-white font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {stoppingScan ? "Stopping & Saving..." : "Stop Scan"}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={updatingEmailFound || batchEnriching || bulkBusy}
                    onClick={() => handleBulkEnrichSelected(true, missingEmailLeads)}
                    className="bg-white border border-emerald-300 hover:bg-emerald-100 text-emerald-900 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
                    Scan Collected Leads ({missingEmailLeads.length} No-Email)
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      )}

      {/* Pro Smart Views + Multi-Facet Filter Bar */}
      {savedLeads.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3.5">
          {/* Segmented Smart Views */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg text-xs">
              {(
                [
                  { id: "all", label: "All Saved", count: smartCounts.all },
                  { id: "ready_email", label: "Ready to Email", count: smartCounts.readyEmail },
                  { id: "free_channels", label: "Free Channels Ready", count: smartCounts.freeChannels },
                  { id: "needs_intel", label: "Needs Owner / Email", count: smartCounts.needsIntel },
                  { id: "sent_replied", label: "Sent / Replied", count: smartCounts.sentReplied },
                  { id: "booked_won", label: "Booked & Won", count: smartCounts.bookedWon },
                ] as const
              ).map((tab) => {
                const isActive = smartView === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSmartView(tab.id)}
                    className={`px-2.5 py-1.5 rounded-md font-semibold transition cursor-pointer tabular-nums whitespace-nowrap ${
                      isActive
                        ? "bg-white text-slate-900 shadow-xs"
                        : "text-slate-600 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}{" "}
                    <span className={isActive ? "text-indigo-600" : "text-slate-400"}>
                      {tab.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-xs tabular-nums">
              <span className="text-slate-500">
                Showing <strong className="text-slate-900">{filteredLeads.length}</strong> of{" "}
                <strong className="text-slate-900">{savedLeads.length}</strong>
              </span>
              {activeFilterCount > 0 && (
                <button
                  type="button"
                  onClick={resetAllFilters}
                  className="text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
                >
                  Reset Filters ({activeFilterCount})
                </button>
              )}
            </div>
          </div>

          {/* Multi-Facet Dropdowns & Search */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative sm:col-span-2 lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search company, owner, email, phone, city..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 pl-8 pr-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <select
              value={filterState}
              onChange={(e) => {
                setFilterState(e.target.value);
                setFilterCity("All");
              }}
              className="bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="All">All States ({availableStates.length})</option>
              {availableStates.map(([st, cnt]) => (
                <option key={st} value={st}>
                  {st} ({cnt})
                </option>
              ))}
            </select>

            <select
              value={filterCity}
              onChange={(e) => setFilterCity(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="All">All Cities ({availableCities.length})</option>
              {availableCities.map(([c, cnt]) => (
                <option key={c} value={c}>
                  {c} ({cnt})
                </option>
              ))}
            </select>

            <select
              value={filterSpecialty}
              onChange={(e) => setFilterSpecialty(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="All">All Industries</option>
              {INDUSTRY_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((val) => (
                    <option key={val} value={val}>
                      {val}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>

            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="All">All Pipeline Stages</option>
              {Object.values(LeadStatus).map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-0.5">
            <select
              value={intelFilter}
              onChange={(e) => setIntelFilter(e.target.value as typeof intelFilter)}
              className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="all">Data Filter: Any Contact Info ({savedLeads.length})</option>
              <option value="complete">Owner + Email Complete ({intelCounts.complete})</option>
              <option value="has_email">Has Email ({intelCounts.hasEmail})</option>
              <option value="has_linkedin">Has LinkedIn Profile ({intelCounts.hasLinkedin})</option>
              <option value="has_facebook">Has Facebook Page ({intelCounts.hasFacebook})</option>
              <option value="has_instagram">Has Instagram ({intelCounts.hasInstagram})</option>
              <option value="has_social">Has Any Social Profile ({intelCounts.hasSocial})</option>
              <option value="has_owner">Decision Maker / Owner Known ({intelCounts.hasOwner})</option>
              <option value="reachable_free">No Email · Free Channels Ready ({intelCounts.reachableFree})</option>
              <option value="has_contact_form">Has Website Contact Form ({intelCounts.hasContactForm})</option>
              <option value="has_website">Has Website ({intelCounts.hasWebsite})</option>
              <option value="missing_email">Missing Email ({intelCounts.missingEmail})</option>
              <option value="missing_owner">Missing Decision Maker ({intelCounts.missingOwner})</option>
              <option value="missing_social">Missing Social Links ({intelCounts.missingSocial})</option>
              <option value="missing_website">Missing Website ({intelCounts.missingWebsite})</option>
              <option value="missing_any">Missing Any Intel ({intelCounts.missingAny})</option>
            </select>

            <select
              value={sortBy}
              onChange={(e) =>
                setSortBy(
                  e.target.value as "newest_first" | "top_rated" | "most_reviewed" | "recently_saved" | "highest_retainer"
                )
              }
              className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="newest_first">Sort: Newest Businesses First</option>
              <option value="recently_saved">Sort: Recently Saved</option>
              <option value="highest_retainer">Sort: Highest Monthly Retainer</option>
              <option value="top_rated">Sort: Highest Google Rating</option>
              <option value="most_reviewed">Sort: Most Reviewed</option>
            </select>
          </div>
        </div>
      )}

      {/* Multi-Select & Bulk Action Bar */}
      {filteredLeads.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={allFilteredSelected}
                onChange={toggleSelectAllFiltered}
                className="w-4 h-4 rounded border-slate-300 accent-indigo-600 cursor-pointer"
              />
              Select All ({filteredLeads.length})
            </label>

            {filteredLeads.length > paginatedLeads.length && (
              <button
                type="button"
                onClick={selectCurrentPage}
                className="text-slate-600 hover:text-slate-900 font-medium underline cursor-pointer"
              >
                Select Page ({paginatedLeads.length})
              </button>
            )}

            <button
              type="button"
              onClick={selectMissingInView}
              className="text-amber-800 hover:text-amber-950 font-medium underline cursor-pointer"
            >
              Select Missing Owner/Email
            </button>

            {selectedLeadObjects.length > 0 && (
              <>
                <span className="text-slate-300">|</span>
                <span className="font-semibold text-indigo-700 tabular-nums">
                  {selectedLeadObjects.length} selected
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedIds(new Set());
                    setConfirmBulkDelete(false);
                  }}
                  className="text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  Clear
                </button>
              </>
            )}
          </div>

          {selectedLeadObjects.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {onUpdateLeadDetails && (
                autoScanRunning ? (
                  <button
                    type="button"
                    disabled={stoppingScan}
                    onClick={requestStopScan}
                    className="bg-rose-50 border border-rose-300 hover:bg-rose-100 text-rose-700 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    {stoppingScan ? "Stopping & Saving..." : "Stop Auto-Find"}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={batchEnriching || bulkBusy}
                      onClick={() => handleBulkEnrichSelected(false)}
                      className="bg-white border border-slate-300 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50 text-slate-800 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      {batchEnriching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                      ) : (
                        <UserSearch className="w-3.5 h-3.5 text-indigo-600" />
                      )}
                      {batchEnriching
                        ? `Extracting ${nextBatchTargets.length}...`
                        : pendingSelectedEnrich.length === 0
                          ? `Re-scan Owners & Emails (${Math.min(selectedLeadObjects.length, 10)})`
                          : pendingSelectedEnrich.length < selectedLeadObjects.length
                            ? `Find Next ${nextBatchTargets.length} (${pendingSelectedEnrich.length} left)`
                            : `Find Owners & Emails (${nextBatchTargets.length})`}
                    </button>

                    {pendingSelectedEnrich.length > 10 && (
                      <button
                        type="button"
                        disabled={batchEnriching || bulkBusy}
                        onClick={() => handleBulkEnrichSelected(true)}
                        className="bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Auto-Find All ({pendingSelectedEnrich.length})
                      </button>
                    )}
                  </>
                )
              )}

              <select
                value=""
                disabled={bulkBusy}
                onChange={(e) => {
                  if (e.target.value) handleBulkStatusChange(e.target.value as LeadStatus);
                }}
                className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
              >
                <option value="">Move Stage...</option>
                {Object.values(LeadStatus).map((st) => (
                  <option key={st} value={st}>
                    Set: {st}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleExportCsv(true)}
                className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export ({selectedLeadObjects.length})
              </button>

              <button
                type="button"
                onClick={() => onStartBulkCampaign(selectedLeadObjects)}
                className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                Bulk Outreach ({selectedLeadObjects.length})
              </button>

              {confirmBulkDelete ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={bulkBusy}
                    onClick={handleBulkDeleteConfirmed}
                    className="bg-rose-600 hover:bg-rose-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer whitespace-nowrap"
                  >
                    Confirm Remove ({selectedLeadObjects.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(false)}
                    className="text-xs font-medium text-slate-500 hover:text-slate-800 px-2 py-1 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmBulkDelete(true)}
                  className="bg-white border border-slate-200 hover:border-rose-300 hover:text-rose-700 text-slate-600 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remove
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {lastBatchReport && (
        <div className="bg-white border border-indigo-200 rounded-xl px-4 py-3 text-xs space-y-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="font-bold text-slate-900">
                Batch Results ({lastBatchReport.batchSize} Checked):
              </span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {lastBatchReport.emailsFound}/{lastBatchReport.batchSize} Emails Found
                {lastBatchReport.newEmailsFound > 0 ? ` (+${lastBatchReport.newEmailsFound} new)` : ""}
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-semibold text-indigo-700 tabular-nums">
                {lastBatchReport.ownersFound}/{lastBatchReport.batchSize} Decision Makers
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-semibold text-blue-700 tabular-nums">
                {lastBatchReport.socialsFound}/{lastBatchReport.batchSize} Social Profiles
              </span>
            </div>
            <button
              type="button"
              onClick={() => setLastBatchReport(null)}
              aria-label="Dismiss batch report"
              className="text-slate-400 hover:text-slate-700 p-0.5 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            {lastBatchReport.remainingInQueue > 0
              ? `${lastBatchReport.remainingInQueue} selected lead(s) left — click "Find Next ${Math.min(10, lastBatchReport.remainingInQueue)}" to advance automatically.`
              : "All selected leads in this batch have been deep-scanned."}
            {lastBatchReport.aiQuotaLimited
              ? " (Gemini AI search quota limit hit; direct website, News & NPI checks ran.)"
              : ""}
            {providerStatus && (
              <>
                {" "}
                Active Waterfall: Website/News/NPI
                {providerStatus.rocketreach ? " · RocketReach" : ""}
                {providerStatus.apollo ? " · Apollo.io" : ""}
              </>
            )}
          </p>
        </div>
      )}

      {pipelineNotice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-3 ${
            pipelineNotice.tone === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : pipelineNotice.tone === "warning"
                ? "bg-amber-50 border-amber-200 text-amber-900"
                : pipelineNotice.tone === "info"
                  ? "bg-indigo-50 border-indigo-200 text-indigo-900"
                  : "bg-emerald-50 border-emerald-200 text-emerald-800"
          }`}
        >
          <span>{pipelineNotice.text}</span>
          <button
            type="button"
            onClick={clearNotice}
            aria-label="Dismiss notification"
            className="opacity-60 hover:opacity-100 p-0.5 cursor-pointer shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div ref={listTopRef} className="scroll-mt-4" />

      {/* Pagination Top Bar */}
      {filteredLeads.length > pageSize && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-600 tabular-nums">
            Showing <strong className="text-slate-900">{pageStartIdx + 1}–{Math.min(pageStartIdx + pageSize, filteredLeads.length)}</strong> of{" "}
            <strong className="text-slate-900">{filteredLeads.length}</strong> prospects
          </span>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Prospects per page"
              value={pageSize}
              onChange={(e) => setPageSize(Number(e.target.value))}
              className="bg-slate-50 border border-slate-200 rounded-md py-1 px-2 text-xs text-slate-700 cursor-pointer"
            >
              <option value={30}>30 / page</option>
              <option value={60}>60 / page</option>
              <option value={100}>100 / page</option>
            </select>

            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Prev
            </button>
            <span className="font-mono tabular-nums text-slate-700 px-1">
              Page {safePage} / {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="px-2.5 py-1 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}

      {/* Pipeline List (Paginated for instant 60fps tab switching) */}
      <div className="space-y-3">
        {paginatedLeads.length > 0 ? (
          paginatedLeads.map((lead) => {
            const defaultRetainer =
              lead.monthlyRetainerValue ??
              (lead.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950);
            const isChecked = selectedIds.has(lead.id);
            const shortUpdated = formatShortDateSafe(lead.updatedAt || lead.createdAt);

            return (
              <div
                key={lead.id}
                className={`bg-white border rounded-xl p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 items-start ${
                  isChecked ? "border-indigo-500 bg-indigo-50/15" : "border-slate-200"
                }`}
              >
                {/* Left Column */}
                <div className="lg:col-span-4 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => toggleSelectLead(lead.id)}
                      aria-label={`Select ${lead.companyName}`}
                      className="w-4 h-4 mt-1 rounded border-slate-300 accent-indigo-600 cursor-pointer shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs tabular-nums flex-wrap">
                        <span className="font-semibold text-slate-700">{lead.specialty}</span>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className={`font-semibold ${getStatusTextStyle(lead.status)}`}>
                          {lead.status}
                        </span>
                        {emailedStatuses.has(lead.status) && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-semibold text-emerald-700">
                              Emailed{shortUpdated ? ` · ${shortUpdated}` : ""}
                            </span>
                          </>
                        )}
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        {(() => {
                          const n = getNewBusinessRating(lead.userRatingCount, lead.rating);
                          return (
                            <span
                              className={`font-semibold ${
                                n.newnessRating >= 4.2
                                  ? "text-emerald-700"
                                  : n.newnessRating >= 3.2
                                    ? "text-indigo-700"
                                    : "text-slate-500"
                              }`}
                            >
                              Newness: {n.newnessRating.toFixed(1)}/5 ({n.stageLabel})
                            </span>
                          );
                        })()}
                        {typeof lead.rating === "number" && (
                          <>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="inline-flex items-center gap-0.5 text-amber-700 font-medium">
                              <Star className="w-3 h-3 fill-amber-500 text-amber-500" />
                              {lead.rating.toFixed(1)} ({lead.userRatingCount || 0})
                            </span>
                          </>
                        )}
                      </div>
                      <h3 className="text-base font-bold text-slate-900 mt-1">
                        {lead.companyName}
                      </h3>
                      <p className="text-xs text-slate-500 mt-0.5 flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>{lead.address || `${lead.city}, ${lead.state}`}</span>
                      </p>
                    </div>
                  </div>

                  <div className="space-y-1 text-xs text-slate-600 pt-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {findingOwnerIds[lead.id] ? (
                        <span className="text-amber-700 font-semibold italic">
                          Finding owner...
                        </span>
                      ) : isRealOwnerName(lead.ownerName) ? (
                        <>
                          <span className="font-semibold text-slate-800">{lead.ownerName}</span>
                          {lead.ownerTitle && (
                            <span className="text-slate-400">({lead.ownerTitle})</span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-400 italic">
                          Owner not identified yet
                        </span>
                      )}
                      {onUpdateLeadDetails && (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingLeadId === lead.id) {
                              setEditingLeadId(null);
                              setQuickEditError(null);
                            } else {
                              setEditingLeadId(lead.id);
                              setQuickEditOwner(isRealOwnerName(lead.ownerName) ? lead.ownerName : "");
                              setQuickEditTitle(isRealOwnerName(lead.ownerName) ? lead.ownerTitle || "" : "");
                              setQuickEditEmail(lead.email || "");
                              setQuickEditError(null);
                            }
                          }}
                          title="Quick-edit owner name or email"
                          className="text-indigo-600 hover:text-indigo-800 p-0.5 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                    {lead.email ? (
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`mailto:${lead.email}`} className="text-indigo-600 hover:underline truncate">
                          {lead.email}
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyContact(lead.email, `${lead.id}_email`)}
                          title="Copy email"
                          className="text-slate-400 hover:text-indigo-600 p-0.5 cursor-pointer shrink-0"
                        >
                          {copiedFieldId === `${lead.id}_email` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-indigo-700">
                        <span className="font-medium">No email — Free reach:</span>
                        {getContactFormUrl(lead) && (
                          <span className="font-semibold">Contact Form</span>
                        )}
                        {safeHttpUrl(lead.facebookUrl) && (
                          <span className="font-semibold">· FB DM</span>
                        )}
                        {safeHttpUrl(lead.instagramUrl) && (
                          <span className="font-semibold">· IG DM</span>
                        )}
                        {lead.phone && (
                          <span className="font-semibold">· SMS/Call</span>
                        )}
                      </div>
                    )}
                    {lead.phone && (
                      <div className="flex items-center gap-1.5 font-mono tabular-nums">
                        <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <a href={`tel:${lead.phone}`} className="text-slate-700 hover:text-indigo-600">
                          {lead.phone}
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopyContact(lead.phone, `${lead.id}_phone`)}
                          title="Copy phone"
                          className="text-slate-400 hover:text-indigo-600 p-0.5 cursor-pointer shrink-0"
                        >
                          {copiedFieldId === `${lead.id}_phone` ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    )}

                    {editingLeadId === lead.id && onUpdateLeadDetails && (
                      <form
                        noValidate
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setQuickEditError(null);
                          const rawOwner = quickEditOwner.trim();
                          const rawEmail = quickEditEmail.trim().toLowerCase();
                          if (!rawOwner && !rawEmail) {
                            setQuickEditError("Enter an owner name or email before saving.");
                            return;
                          }
                          setSavingQuickEdit(true);
                          try {
                            const parsed = parsePastedOwnerInput(rawOwner);
                            const cleanOwnerName = parsed.ownerName || rawOwner || lead.ownerName;
                            const cleanOwnerTitle =
                              quickEditTitle.trim() ||
                              parsed.ownerTitle ||
                              (cleanOwnerName && !isRealOwnerName(lead.ownerName)
                                ? "Owner / Decision Maker"
                                : lead.ownerTitle);
                            const hadEmailBefore = hasLeadEmail(lead);
                            await onUpdateLeadDetails({
                              ...lead,
                              ownerName: cleanOwnerName,
                              ownerTitle: cleanOwnerTitle,
                              email: rawEmail,
                            });
                            setEditingLeadId(null);
                            setQuickEditError(null);
                            if (!hadEmailBefore && rawEmail && rawEmail.includes("@")) {
                              showNotice(
                                `Saved email (${rawEmail}) for ${lead.companyName} — moved to "Email Found Only".`,
                                "success",
                                4500
                              );
                            } else if (isRealOwnerName(cleanOwnerName)) {
                              showNotice(`Saved owner "${cleanOwnerName}" to ${lead.companyName}.`, "success", 4000);
                            } else {
                              showNotice(`Saved contact details for ${lead.companyName}.`, "success", 4000);
                            }
                          } catch (err: unknown) {
                            const errMsg = err instanceof Error ? err.message : "";
                            const friendlyErr = /permission|insufficient/i.test(errMsg)
                              ? "Permission error saving this lead. Please try again or re-sign in."
                              : "Could not save contact edits right now. Check connection and try again.";
                            setQuickEditError(friendlyErr);
                            showNotice(friendlyErr, "error", 5000);
                          } finally {
                            setSavingQuickEdit(false);
                          }
                        }}
                        className="mt-2 pt-2 border-t border-slate-200 space-y-1.5"
                      >
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          <input
                            type="text"
                            value={quickEditOwner}
                            onChange={(e) => {
                              const val = e.target.value;
                              setQuickEditOwner(val);
                              setQuickEditError(null);
                              const autoParsed = parsePastedOwnerInput(val);
                              if (autoParsed.ownerTitle && !quickEditTitle) {
                                setQuickEditTitle(autoParsed.ownerTitle);
                              }
                            }}
                            placeholder="Owner name or paste line..."
                            className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                          <input
                            type="text"
                            value={quickEditTitle}
                            onChange={(e) => {
                              setQuickEditTitle(e.target.value);
                              setQuickEditError(null);
                            }}
                            placeholder="Title (e.g., Owner, CEO)"
                            className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                          />
                        </div>
                        <input
                          type="text"
                          inputMode="email"
                          value={quickEditEmail}
                          onChange={(e) => {
                            setQuickEditEmail(e.target.value);
                            setQuickEditError(null);
                          }}
                          placeholder="owner@company.com"
                          className="w-full bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        />
                        {quickEditError && (
                          <p className="text-[11px] font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded px-2 py-1">
                            {quickEditError}
                          </p>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <a
                            href={getOwnerResearchLinks(lead).googleOwnerSearch}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-800 hover:text-amber-950 underline"
                          >
                            <Search className="w-3 h-3" />
                            Search Google
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLeadId(null);
                                setQuickEditError(null);
                              }}
                              className="text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="submit"
                              disabled={savingQuickEdit}
                              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-2.5 py-1 rounded text-[11px] cursor-pointer disabled:opacity-60"
                            >
                              {savingQuickEdit ? "Saving..." : "Save"}
                            </button>
                          </div>
                        </div>
                      </form>
                    )}
                  </div>

                  <div className="flex items-center gap-2 flex-wrap pt-1 text-xs">
                    {safeHttpUrl(lead.website) && (
                      <a
                        href={safeHttpUrl(lead.website)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 font-medium transition"
                      >
                        <Globe className="w-3 h-3" />
                        Website
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    {safeHttpUrl(lead.contactUrl) && (
                      <a
                        href={safeHttpUrl(lead.contactUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 border border-emerald-200 bg-emerald-50/70 rounded-md px-2 py-1 text-emerald-800 hover:bg-emerald-100 font-semibold transition"
                      >
                        Contact Form
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    <a
                      href={
                        lead.googleMapsUrl ||
                        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                          `${lead.companyName} ${lead.city} ${lead.state}`
                        )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-700 hover:border-emerald-300 hover:text-emerald-700 font-medium transition"
                    >
                      <MapPin className="w-3 h-3" />
                      Maps
                      <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                    </a>
                    {(() => {
                      const dirUrl = safeHttpUrl(lead.directoryUrl);
                      if (!dirUrl) return null;
                      const dirLabel = getDirectoryLabel(dirUrl, lead.state);
                      if (dirLabel === "Sunbiz" || /sunbiz\.org/i.test(dirUrl)) return null;
                      return (
                        <a
                          href={dirUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-700 hover:border-slate-300 font-medium transition"
                        >
                          <Building2 className="w-3 h-3" />
                          {dirLabel}
                          <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                        </a>
                      );
                    })()}
                    <a
                      href={
                        lead.state?.toUpperCase() === "FL"
                          ? "https://search.sunbiz.org/Inquiry/CorporationSearch/ByName"
                          : `https://www.google.com/search?q=${encodeURIComponent(
                              `"${lead.companyName}" "${lead.state}" secretary of state entity`
                            )}`
                      }
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-700 hover:border-slate-300 font-medium transition"
                    >
                      <Building2 className="w-3 h-3" />
                      {lead.state?.toUpperCase() === "FL" ? "Sunbiz" : "Registry"}
                      <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                    </a>
                    {(() => {
                      const researchLinks = getOwnerResearchLinks(lead);
                      const dirLower = (lead.directoryUrl || "").toLowerCase();
                      return (
                        <>
                          {!dirLower.includes("wheree.com") && (
                            <a
                              href={researchLinks.whereeSearch}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition"
                            >
                              Wheree
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}
                          {!dirLower.includes("mapquest.com") && (
                            <a
                              href={researchLinks.mapquestSearch}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition"
                            >
                              MapQuest
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}
                          {!dirLower.includes("dandb.com") && !dirLower.includes("dnb.com") && (
                            <a
                              href={researchLinks.dandbSearch}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition"
                            >
                              D&amp;B
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}
                        </>
                      );
                    })()}
                    {(!hasLeadEmail(lead) || !isRealOwnerName(lead.ownerName)) && (
                      <div className="inline-flex items-center">
                        <button
                          type="button"
                          disabled={Boolean(findingOwnerIds[lead.id]) || Boolean(enrichingIds[lead.id])}
                          onClick={() => handleFindOwnerFree(lead)}
                          title="Automatically search website, Google News, NPI registry & Google Search and save the Owner/Decision Maker right onto this lead"
                          className="inline-flex items-center gap-1 border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-60 rounded-l-md px-2 py-1 text-amber-900 font-semibold transition cursor-pointer"
                        >
                          {findingOwnerIds[lead.id] ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <UserSearch className="w-3 h-3" />
                          )}
                          {findingOwnerIds[lead.id] ? "Finding Owner..." : "Find Owner Free"}
                        </button>
                        <a
                          href={getOwnerResearchLinks(lead).googleOwnerSearch}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Open raw Google Search in a new tab"
                          className="inline-flex items-center border border-l-0 border-amber-300 bg-amber-50/60 hover:bg-amber-100 rounded-r-md px-1.5 py-1 text-amber-800 transition"
                        >
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    )}
                    {safeHttpUrl(lead.linkedinUrl) && (
                      <a
                        href={safeHttpUrl(lead.linkedinUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-indigo-700 hover:border-indigo-300 font-medium transition"
                      >
                        LinkedIn
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    {safeHttpUrl(lead.facebookUrl) && (
                      <a
                        href={safeHttpUrl(lead.facebookUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-blue-700 hover:border-blue-300 font-medium transition"
                      >
                        Facebook
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                    {safeHttpUrl(lead.instagramUrl) && (
                      <a
                        href={safeHttpUrl(lead.instagramUrl)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 border border-slate-200 rounded-md px-2 py-1 text-pink-700 hover:border-pink-300 font-medium transition"
                      >
                        Instagram
                        <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                      </a>
                    )}
                  </div>
                </div>

                {/* Middle Column: Stage & Notes */}
                <div className="lg:col-span-5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600 block">
                        Pipeline Stage
                      </label>
                      <select
                        value={lead.status}
                        onChange={(e) => onUpdateLeadStatus(lead.id, e.target.value as LeadStatus)}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
                      >
                        {Object.values(LeadStatus).map((status) => (
                          <option key={status} value={status}>
                            {status}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-slate-600 block">
                        Target Retainer ($/mo)
                      </label>
                      <input
                        key={`${lead.id}_ret_${defaultRetainer}`}
                        type="number"
                        min={0}
                        step={50}
                        defaultValue={defaultRetainer}
                        onBlur={(e) => {
                          const parsed = Math.max(0, Math.round(Number(e.target.value) || 0));
                          if (parsed !== defaultRetainer) {
                            onUpdateLeadRetainer(lead.id, parsed);
                          }
                        }}
                        className="w-full bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-mono tabular-nums text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-slate-600 block">
                      Follow-Up Notes (Syncs Live)
                    </label>
                    <textarea
                      key={`${lead.id}_notes_${lead.notes || ""}`}
                      rows={2}
                      defaultValue={lead.notes || ""}
                      onBlur={(e) => {
                        if (e.target.value !== (lead.notes || "")) {
                          onUpdateLeadNotes(lead.id, e.target.value);
                        }
                      }}
                      placeholder="Log call notes, software details, or next follow-up date..."
                      className="w-full bg-slate-50 border border-slate-200 rounded-lg p-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                </div>

                {/* Right Column: Actions */}
                <div className="lg:col-span-3 flex flex-row lg:flex-col justify-between items-center lg:items-end self-stretch lg:border-l lg:border-slate-100 lg:pl-5 gap-3">
                  <div className="text-left lg:text-right">
                    <p className="text-xs text-slate-500">Est. Revenue / Software</p>
                    <p className="text-sm font-bold text-slate-900 mt-0.5 tabular-nums">
                      {lead.estimatedRevenue}
                    </p>
                    <p className="text-xs text-slate-500 font-mono mt-0.5">
                      {lead.bookkeepingSystem}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      onClick={() => handleEnrichSavedLead(lead)}
                      disabled={Boolean(enrichingIds[lead.id]) || Boolean(findingOwnerIds[lead.id])}
                      type="button"
                      title="Find Owner, Email & Social Links"
                      className="bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 font-semibold py-2 px-3 rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                      {enrichingIds[lead.id] ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserSearch className="w-3.5 h-3.5" />
                      )}
                      {enrichingIds[lead.id] ? "Finding..." : "Find Email/Owner"}
                    </button>

                    {confirmDeleteId === lead.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            onRemoveLead(lead.id);
                            setConfirmDeleteId(null);
                          }}
                          className="bg-rose-600 hover:bg-rose-700 text-white font-semibold py-1.5 px-2.5 rounded-lg text-xs cursor-pointer whitespace-nowrap"
                        >
                          Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-xs text-slate-500 hover:text-slate-800 px-1.5 py-1 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(lead.id)}
                        type="button"
                        title="Remove lead"
                        className="p-2 border border-slate-200 hover:bg-rose-50 hover:border-rose-200 rounded-lg text-slate-400 hover:text-rose-600 transition cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}

                    <button
                      onClick={() => onStartCampaign(lead)}
                      type="button"
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-3.5 rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                      <MessageSquare className="w-3.5 h-3.5" />
                      {hasLeadEmail(lead) ? "Draft Outreach" : "Pitch Free Channel"}
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        ) : savedLeads.length > 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center max-w-md mx-auto space-y-3">
            <Search className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">
              No saved leads match your active filters
            </h3>
            <p className="text-xs text-slate-500">
              You have {savedLeads.length} lead{savedLeads.length === 1 ? "" : "s"} in your pipeline, but none match the selected filters or search term.
            </p>
            <button
              type="button"
              onClick={resetAllFilters}
              className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-4 rounded-lg text-xs transition cursor-pointer"
            >
              Reset All Filters
            </button>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl p-12 text-center max-w-md mx-auto space-y-3">
            <FileSpreadsheet className="w-8 h-8 text-slate-400 mx-auto" />
            <h3 className="text-base font-bold text-slate-900">No leads in pipeline yet</h3>
            <p className="text-xs text-slate-500">
              Search live businesses on the Lead Scout tab and save them, or click "Add Prospect" above.
            </p>
          </div>
        )}
      </div>

      {/* Bottom Pagination Bar */}
      {filteredLeads.length > pageSize && (
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-slate-600 tabular-nums">
            Showing <strong className="text-slate-900">{pageStartIdx + 1}–{Math.min(pageStartIdx + pageSize, filteredLeads.length)}</strong> of{" "}
            <strong className="text-slate-900">{filteredLeads.length}</strong> prospects
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => goToPage(safePage - 1, true)}
              className="px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <span className="font-mono tabular-nums text-slate-700 px-1">
              Page {safePage} of {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => goToPage(safePage + 1, true)}
              className="px-3 py-1.5 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-semibold disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default React.memo(SavedLeads);
