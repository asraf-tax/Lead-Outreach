import React, { useMemo, useState } from "react";
import {
  Lead,
  LeadStatus,
  ConstructionSpecialty,
  INDUSTRY_GROUPS,
  OutreachActivity,
  SenderProfile,
} from "../types";
import { hasLeadEmail, isRealOwnerName } from "../utils/leadIntel";
import {
  getContactFormUrl,
  hasFreeOutreachChannel,
  safeHttpUrl,
} from "../utils/outreachChannels";
import {
  DollarSign,
  Users,
  Send,
  CheckCircle2,
  ArrowUpDown,
  ArrowRight,
  MapPin,
  Sparkles,
  Filter,
  RotateCcw,
  MailCheck,
  UserCheck,
  Globe,
  MessageSquare,
} from "lucide-react";

type AnalyticsTabTarget = "search" | "pipeline" | "outreach" | "templates" | "analytics";

interface AnalyticsDashboardProps {
  savedLeads: Lead[];
  activities?: OutreachActivity[];
  senderProfile?: SenderProfile;
  onOpenLeadInOutreach?: (lead: Lead) => void;
  onNavigateTab?: (tab: AnalyticsTabTarget) => void;
}

type TimeframeFilter = "all" | "30d" | "7d";
type LeaderboardSortKey = "saved" | "emailRate" | "pipelineMrr";

function AnalyticsDashboard({
  savedLeads,
  activities = [],
  senderProfile,
  onOpenLeadInOutreach,
  onNavigateTab,
}: AnalyticsDashboardProps) {
  const [timeframe, setTimeframe] = useState<TimeframeFilter>("all");
  const [industryGroupFilter, setIndustryGroupFilter] = useState<string>("all");
  const [stateFilter, setStateFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<LeaderboardSortKey>("saved");
  const [sortDesc, setSortDesc] = useState<boolean>(true);

  const availableStates = useMemo(() => {
    const counts = new Map<string, number>();
    savedLeads.forEach((lead) => {
      const st = (lead.state || "").trim().toUpperCase();
      if (st) counts.set(st, (counts.get(st) || 0) + 1);
    });
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([state]) => state);
  }, [savedLeads]);

  const filteredLeads = useMemo(() => {
    const now = Date.now();
    const cutoffMs =
      timeframe === "7d"
        ? now - 7 * 24 * 60 * 60 * 1000
        : timeframe === "30d"
          ? now - 30 * 24 * 60 * 60 * 1000
          : 0;

    const allowedSpecialties =
      industryGroupFilter === "all"
        ? null
        : new Set<ConstructionSpecialty>(
            INDUSTRY_GROUPS.find((g) => g.label === industryGroupFilter)?.items || []
          );

    return savedLeads.filter((lead) => {
      if (cutoffMs > 0) {
        const ts = Date.parse(lead.updatedAt || lead.createdAt || "");
        if (!Number.isNaN(ts) && ts < cutoffMs) return false;
      }
      if (allowedSpecialties && !allowedSpecialties.has(lead.specialty)) {
        return false;
      }
      if (stateFilter !== "all" && (lead.state || "").trim().toUpperCase() !== stateFilter) {
        return false;
      }
      return true;
    });
  }, [savedLeads, timeframe, industryGroupFilter, stateFilter]);

  const hasActiveFilters =
    timeframe !== "all" || industryGroupFilter !== "all" || stateFilter !== "all";

  const resetFilters = () => {
    setTimeframe("all");
    setIndustryGroupFilter("all");
    setStateFilter("all");
  };

  const getRetainerValue = (lead: Lead) =>
    lead.monthlyRetainerValue ??
    (lead.specialty === ConstructionSpecialty.GENERAL_CONTRACTOR ? 1500 : 950);

  const metrics = useMemo(() => {
    const totalSaved = filteredLeads.length;
    let totalSent = 0;
    let totalReplied = 0;
    let totalBooked = 0;
    let totalWon = 0;
    let totalLost = 0;

    let withEmail = 0;
    let withOwner = 0;
    let completeOwnerAndEmail = 0;
    let withContactForm = 0;
    let reachableAny = 0;
    let freeChannelOnlyNoEmail = 0;
    let needsEnrichment = 0;
    let wonMRR = 0;
    let pipelineMRR = 0;

    const leadIdSet = new Set<string>();

    for (let i = 0; i < totalSaved; i++) {
      const l = filteredLeads[i];
      leadIdSet.add(l.id);

      const retainer = getRetainerValue(l);
      if (l.status === LeadStatus.SENT) totalSent += 1;
      else if (l.status === LeadStatus.REPLIED) totalReplied += 1;
      else if (l.status === LeadStatus.BOOKED) totalBooked += 1;
      else if (l.status === LeadStatus.WON) {
        totalWon += 1;
        wonMRR += retainer;
      } else if (l.status === LeadStatus.LOST) {
        totalLost += 1;
      }

      if (l.status !== LeadStatus.WON && l.status !== LeadStatus.LOST) {
        pipelineMRR += retainer;
      }

      const hasEmail = hasLeadEmail(l);
      const hasOwner = isRealOwnerName(l.ownerName);
      const hasFree = hasFreeOutreachChannel(l);

      if (hasEmail) withEmail += 1;
      if (hasOwner) withOwner += 1;
      if (hasEmail && hasOwner) completeOwnerAndEmail += 1;
      else needsEnrichment += 1;

      if (getContactFormUrl(l)) withContactForm += 1;
      if (hasFree) reachableAny += 1;
      if (!hasEmail && hasFree) freeChannelOnlyNoEmail += 1;
    }

    const totalContacted = totalSent + totalReplied + totalBooked + totalWon;
    const totalRepliedPlus = totalReplied + totalBooked + totalWon;
    const totalBookedPlus = totalBooked + totalWon;
    const totalDrafts = Math.max(0, totalSaved - totalContacted - totalLost);

    let savedDraftActivityCount = 0;
    for (let i = 0; i < activities.length; i++) {
      if (leadIdSet.has(activities[i].leadId)) savedDraftActivityCount += 1;
    }

    const pct = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 100) : 0);

    return {
      totalSaved,
      totalSent,
      totalReplied,
      totalBooked,
      totalWon,
      totalLost,
      totalDrafts,
      totalContacted,
      totalRepliedPlus,
      totalBookedPlus,
      savedDraftActivityCount,
      withEmail,
      withOwner,
      completeOwnerAndEmail,
      withContactForm,
      reachableAny,
      freeChannelOnlyNoEmail,
      needsEnrichment,
      wonMRR,
      wonARR: wonMRR * 12,
      pipelineMRR,
      completeCoveragePct: pct(completeOwnerAndEmail, totalSaved),
      outreachRate: pct(totalContacted, totalSaved),
      replyRate: pct(totalRepliedPlus, totalContacted),
      winRate: pct(totalWon, totalBookedPlus),
    };
  }, [filteredLeads, activities]);

  const funnelSteps = useMemo(() => {
    const base = Math.max(metrics.totalSaved, 1);
    const rawSteps = [
      {
        label: "Saved Prospects",
        count: metrics.totalSaved,
        barColor: "bg-slate-800",
        hint: "Synced leads in scope",
      },
      {
        label: "Reachable (Email or Free Channel)",
        count: metrics.reachableAny,
        barColor: "bg-sky-600",
        hint: "Email, contact form, FB/IG, or phone ready",
      },
      {
        label: "Contacted (Sent+)",
        count: metrics.totalContacted,
        barColor: "bg-indigo-600",
        hint: "Outreach logged across any channel",
      },
      {
        label: "Replied+",
        count: metrics.totalRepliedPlus,
        barColor: "bg-violet-600",
        hint: "Responded, booked, or closed",
      },
      {
        label: "Booked Call+",
        count: metrics.totalBookedPlus,
        barColor: "bg-amber-600",
        hint: "Diagnostic calls booked or won",
      },
      {
        label: "Closed Won",
        count: metrics.totalWon,
        barColor: "bg-emerald-600",
        hint: "Active monthly retainers",
      },
    ];

    return rawSteps.map((step, idx) => {
      const prevCount = idx === 0 ? step.count : rawSteps[idx - 1].count;
      const stepConv =
        idx === 0
          ? 100
          : prevCount > 0
            ? Math.round((step.count / prevCount) * 100)
            : 0;
      const shareOfSaved = metrics.totalSaved > 0 ? Math.round((step.count / base) * 100) : 0;
      return {
        ...step,
        stepConv,
        shareOfSaved,
        barWidth: step.count > 0 ? Math.max(shareOfSaved, 4) : 0,
      };
    });
  }, [metrics]);

  const readinessRows = useMemo(() => {
    const total = Math.max(metrics.totalSaved, 1);
    return [
      {
        label: "Direct Email Found",
        count: metrics.withEmail,
        pct: metrics.totalSaved > 0 ? Math.round((metrics.withEmail / total) * 100) : 0,
        color: "bg-emerald-600",
        icon: MailCheck,
      },
      {
        label: "Person / Owner Identified",
        count: metrics.withOwner,
        pct: metrics.totalSaved > 0 ? Math.round((metrics.withOwner / total) * 100) : 0,
        color: "bg-indigo-600",
        icon: UserCheck,
      },
      {
        label: "Both Owner + Email Complete",
        count: metrics.completeOwnerAndEmail,
        pct:
          metrics.totalSaved > 0
            ? Math.round((metrics.completeOwnerAndEmail / total) * 100)
            : 0,
        color: "bg-slate-900",
        icon: CheckCircle2,
      },
      {
        label: "Website Contact Form Ready",
        count: metrics.withContactForm,
        pct: metrics.totalSaved > 0 ? Math.round((metrics.withContactForm / total) * 100) : 0,
        color: "bg-sky-600",
        icon: Globe,
      },
      {
        label: "FB / IG / SMS Free Reach Only",
        count: metrics.freeChannelOnlyNoEmail,
        pct:
          metrics.totalSaved > 0
            ? Math.round((metrics.freeChannelOnlyNoEmail / total) * 100)
            : 0,
        color: "bg-amber-600",
        icon: MessageSquare,
      },
      {
        label: "Needs Owner / Email Enrichment",
        count: metrics.needsEnrichment,
        pct: metrics.totalSaved > 0 ? Math.round((metrics.needsEnrichment / total) * 100) : 0,
        color: "bg-rose-500",
        icon: Sparkles,
      },
    ];
  }, [metrics]);

  const industryLeaderboard = useMemo(() => {
    const map = new Map<
      string,
      {
        industry: string;
        saved: number;
        withEmail: number;
        contacted: number;
        won: number;
        pipelineMrr: number;
        totalTicket: number;
      }
    >();

    filteredLeads.forEach((lead) => {
      const key = lead.specialty || "Other";
      const existing = map.get(key) || {
        industry: key,
        saved: 0,
        withEmail: 0,
        contacted: 0,
        won: 0,
        pipelineMrr: 0,
        totalTicket: 0,
      };
      const retainer = getRetainerValue(lead);
      existing.saved += 1;
      if (hasLeadEmail(lead)) existing.withEmail += 1;
      if (
        lead.status === LeadStatus.SENT ||
        lead.status === LeadStatus.REPLIED ||
        lead.status === LeadStatus.BOOKED ||
        lead.status === LeadStatus.WON
      ) {
        existing.contacted += 1;
      }
      if (lead.status === LeadStatus.WON) existing.won += 1;
      if (lead.status !== LeadStatus.WON && lead.status !== LeadStatus.LOST) {
        existing.pipelineMrr += retainer;
      }
      existing.totalTicket += retainer;
      map.set(key, existing);
    });

    const rows = Array.from(map.values()).map((row) => ({
      ...row,
      emailRate: row.saved > 0 ? Math.round((row.withEmail / row.saved) * 100) : 0,
      avgTicket: row.saved > 0 ? Math.round(row.totalTicket / row.saved) : 0,
    }));

    rows.sort((a, b) => {
      const diff =
        sortBy === "saved"
          ? a.saved - b.saved
          : sortBy === "emailRate"
            ? a.emailRate - b.emailRate
            : a.pipelineMrr - b.pipelineMrr;
      return sortDesc ? -diff : diff;
    });

    return rows;
  }, [filteredLeads, sortBy, sortDesc]);

  const topMarkets = useMemo(() => {
    const map = new Map<
      string,
      { market: string; count: number; withEmail: number; pipelineMrr: number }
    >();
    filteredLeads.forEach((lead) => {
      const city = (lead.city || "").trim();
      const state = (lead.state || "").trim().toUpperCase();
      const market = city && state ? `${city}, ${state}` : city || state || "Unspecified";
      const existing = map.get(market) || {
        market,
        count: 0,
        withEmail: 0,
        pipelineMrr: 0,
      };
      existing.count += 1;
      if (hasLeadEmail(lead)) existing.withEmail += 1;
      if (lead.status !== LeadStatus.WON && lead.status !== LeadStatus.LOST) {
        existing.pipelineMrr += getRetainerValue(lead);
      }
      map.set(market, existing);
    });

    return Array.from(map.values())
      .sort((a, b) => b.count - a.count || b.pipelineMrr - a.pipelineMrr)
      .slice(0, 7);
  }, [filteredLeads]);

  const priorityQueue = useMemo(() => {
    const getPriorityScore = (lead: Lead) => {
      if (lead.status === LeadStatus.BOOKED) return 500;
      if (lead.status === LeadStatus.REPLIED) return 400;
      if (lead.status === LeadStatus.DRAFT && hasLeadEmail(lead) && isRealOwnerName(lead.ownerName))
        return 300;
      if (lead.status === LeadStatus.DRAFT && hasLeadEmail(lead)) return 250;
      if (lead.status === LeadStatus.DRAFT && hasFreeOutreachChannel(lead)) return 200;
      if (lead.status === LeadStatus.SENT) return 100;
      return 0;
    };

    return filteredLeads
      .filter((l) => l.status !== LeadStatus.WON && l.status !== LeadStatus.LOST)
      .sort((a, b) => {
        const pDiff = getPriorityScore(b) - getPriorityScore(a);
        if (pDiff !== 0) return pDiff;
        return getRetainerValue(b) - getRetainerValue(a);
      })
      .slice(0, 8);
  }, [filteredLeads]);

  const toggleSort = (key: LeaderboardSortKey) => {
    if (sortBy === key) {
      setSortDesc((d) => !d);
    } else {
      setSortBy(key);
      setSortDesc(true);
    }
  };

  return (
    <div className="space-y-6" id="analytics-view">
      {/* Header & Interactive Filter Bar */}
      <div className="border-b border-slate-200 pb-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Pipeline &amp; Revenue Analytics
            </h1>
            <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
              Live conversion funnel, owner/email enrichment coverage, free outreach readiness, and retainer velocity for{" "}
              {senderProfile?.firmName || "Asraf Bookkeeping"}.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-mono tabular-nums text-slate-600 bg-white border border-slate-200 rounded-lg px-3 py-1.5">
              Showing {filteredLeads.length} of {savedLeads.length} prospects
            </span>
            {onNavigateTab && (
              <button
                type="button"
                onClick={() => onNavigateTab("outreach")}
                className="inline-flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold px-3.5 py-1.5 rounded-lg transition cursor-pointer"
              >
                Open Outreach Studio
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Filter Toolbar */}
        <div className="bg-white border border-slate-200 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 px-1">
            <Filter className="w-3.5 h-3.5 text-slate-400" />
            Filters
          </span>

          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            {(
              [
                { id: "all", label: "All Time" },
                { id: "30d", label: "Last 30 Days" },
                { id: "7d", label: "Last 7 Days" },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setTimeframe(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition cursor-pointer ${
                  timeframe === opt.id
                    ? "bg-white text-slate-900 shadow-xs border border-slate-200"
                    : "text-slate-600 hover:text-slate-900"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <select
            aria-label="Filter by industry group"
            value={industryGroupFilter}
            onChange={(e) => setIndustryGroupFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All Industry Groups</option>
            {INDUSTRY_GROUPS.map((group) => (
              <option key={group.label} value={group.label}>
                {group.label}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by state"
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            <option value="all">All States ({availableStates.length})</option>
            {availableStates.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-indigo-700 hover:text-indigo-900 px-2.5 py-1.5 rounded-lg hover:bg-indigo-50 transition cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredLeads.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
          <p className="text-base font-bold text-slate-900">
            {savedLeads.length === 0
              ? "No prospects saved yet"
              : "No prospects match the active analytics filters"}
          </p>
          <p className="text-xs text-slate-600 max-w-md mx-auto">
            {savedLeads.length === 0
              ? "Search local businesses in Lead Scout and save prospects to unlock conversion funnel, contact coverage, and MRR tracking."
              : "Widen your timeframe, industry group, or state filter to inspect full pipeline metrics."}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2.5">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
              >
                Reset Filters
              </button>
            )}
            {onNavigateTab && savedLeads.length === 0 && (
              <button
                type="button"
                onClick={() => onNavigateTab("search")}
                className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold px-4 py-2 rounded-lg cursor-pointer"
              >
                Go to Lead Scout
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Executive KPI Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Saved Prospects</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {metrics.totalSaved}
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 tabular-nums">
                  {metrics.completeCoveragePct}% owner + email ({metrics.completeOwnerAndEmail})
                </p>
              </div>
              <div className="rounded-lg bg-slate-100 p-2.5 shrink-0">
                <Users className="w-5 h-5 text-slate-700" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Outreach Sent</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                  {metrics.totalContacted}
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 tabular-nums">
                  {metrics.outreachRate}% reached · {metrics.totalDrafts} unsent
                  {metrics.totalLost > 0 ? ` · ${metrics.totalLost} archived` : ""}
                </p>
              </div>
              <div className="rounded-lg bg-indigo-50 p-2.5 shrink-0">
                <Send className="w-5 h-5 text-indigo-600" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Reply &amp; Booking Velocity</p>
                <h3 className="text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {metrics.replyRate}% reply
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 tabular-nums">
                  {metrics.totalRepliedPlus} replies · {metrics.totalBookedPlus} booked/won ({metrics.winRate}%
                  win)
                </p>
              </div>
              <div className="rounded-lg bg-emerald-50 p-2.5 shrink-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-600" />
              </div>
            </div>

            <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Closed MRR</p>
                <h3 className="text-2xl font-bold text-slate-900 mt-1 font-mono tabular-nums">
                  ${metrics.wonMRR.toLocaleString()}/mo
                </h3>
                <p className="text-xs text-slate-600 mt-1.5 tabular-nums">
                  ${metrics.wonARR.toLocaleString()}/yr · ${metrics.pipelineMRR.toLocaleString()}/mo open
                </p>
              </div>
              <div className="rounded-lg bg-indigo-50 p-2.5 shrink-0">
                <DollarSign className="w-5 h-5 text-indigo-600" />
              </div>
            </div>
          </div>

          {/* Conversion Funnel + Contact Readiness Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Acquisition Conversion Funnel */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Acquisition Conversion Funnel
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Stage-by-stage volume and step-to-step progression across saved leads.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {metrics.totalWon} won
                </span>
              </div>

              <div className="space-y-3.5">
                {funnelSteps.map((step, idx) => (
                  <div key={step.label} className="space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-800">{step.label}</span>
                      <span className="font-mono tabular-nums text-slate-600 shrink-0">
                        <strong className="text-slate-900">{step.count}</strong> · {step.shareOfSaved}% of
                        saved
                        {idx > 0 ? ` · ${step.stepConv}% step` : ""}
                      </span>
                    </div>
                    <div className="w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                      <div
                        className={`${step.barColor} h-full rounded-full transition-all duration-300`}
                        style={{ width: `${step.barWidth}%` }}
                      />
                    </div>
                    <p className="text-[11px] text-slate-500">{step.hint}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Contact Readiness & Free-Channel Coverage Matrix */}
            <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Contact Readiness &amp; Free-Channel Matrix
                    </h2>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Verified email, decision-maker coverage, and zero-cost fallback channels.
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-indigo-700 font-semibold">
                    {metrics.reachableAny}/{metrics.totalSaved} reachable
                  </span>
                </div>

                <div className="space-y-3">
                  {readinessRows.map((row) => {
                    const Icon = row.icon;
                    return (
                      <div key={row.label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-700 flex items-center gap-1.5">
                            <Icon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            {row.label}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            <strong>{row.count}</strong> ({row.pct}%)
                          </span>
                        </div>
                        <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
                          <div
                            className={`${row.color} h-full rounded-full transition-all duration-300`}
                            style={{ width: `${row.count > 0 ? Math.max(row.pct, 4) : 0}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {onNavigateTab && (
                <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-slate-600 tabular-nums">
                    {metrics.needsEnrichment > 0
                      ? `${metrics.needsEnrichment} prospects still missing owner or email.`
                      : "All filtered prospects have verified owner and email."}
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      onNavigateTab(metrics.needsEnrichment > 0 ? "pipeline" : "outreach")
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-700 hover:text-indigo-900 bg-indigo-50 hover:bg-indigo-100 px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    {metrics.needsEnrichment > 0
                      ? "Enrich Missing in Pipeline"
                      : "Launch Outreach Studio"}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Sortable Industry Leaderboard + Top Markets */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Industry Revenue &amp; Email Coverage Leaderboard
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Click column headers to rank niches by saved count, email hit rate, or open retainer value.
                  </p>
                </div>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {industryLeaderboard.length} industries
                </span>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                      <th className="py-2.5 px-4">Industry</th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort("saved")}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          Saved
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort("emailRate")}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          With Email
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-3 text-right">Contacted</th>
                      <th className="py-2.5 px-3 text-right">Won</th>
                      <th className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => toggleSort("pipelineMrr")}
                          className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                        >
                          Open Retainer
                          <ArrowUpDown className="w-3 h-3" />
                        </button>
                      </th>
                      <th className="py-2.5 px-4 text-right">Avg Ticket</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {industryLeaderboard.map((row) => (
                      <tr key={row.industry} className="hover:bg-slate-50/80 transition">
                        <td className="py-2.5 px-4 font-semibold text-slate-900">
                          {row.industry}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.saved}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.emailRate}% ({row.withEmail})
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700">
                          {row.contacted}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          {row.won}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          ${row.pipelineMrr.toLocaleString()}/mo
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-600">
                          ${row.avgTicket.toLocaleString()}/mo
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Top Cities / States Geo Breakdown */}
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">Top Local Markets</h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Highest prospect concentration, verified email %, and open monthly value.
                </p>
              </div>

              <div className="space-y-3">
                {topMarkets.map((mkt) => {
                  const emailPct = mkt.count > 0 ? Math.round((mkt.withEmail / mkt.count) * 100) : 0;
                  const sharePct =
                    metrics.totalSaved > 0 ? Math.round((mkt.count / metrics.totalSaved) * 100) : 0;
                  const stateCode = mkt.market.includes(",")
                    ? mkt.market.split(",").pop()?.trim().toUpperCase() || ""
                    : "";
                  const canFilterState = Boolean(stateCode && availableStates.includes(stateCode));
                  const isActiveState = canFilterState && stateFilter === stateCode;

                  return (
                    <button
                      key={mkt.market}
                      type="button"
                      disabled={!canFilterState}
                      onClick={() => {
                        if (!canFilterState) return;
                        setStateFilter((prev) => (prev === stateCode ? "all" : stateCode));
                      }}
                      title={
                        canFilterState
                          ? isActiveState
                            ? `Clear ${stateCode} filter`
                            : `Filter analytics by ${stateCode}`
                          : undefined
                      }
                      className={`w-full text-left p-3 rounded-lg border space-y-1.5 transition ${
                        isActiveState
                          ? "border-indigo-400 bg-indigo-50/70"
                          : canFilterState
                            ? "border-slate-200 bg-slate-50/70 hover:border-indigo-300 cursor-pointer"
                            : "border-slate-200 bg-slate-50/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-900 flex items-center gap-1.5 truncate">
                          <MapPin className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                          <span className="truncate">{mkt.market}</span>
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 shrink-0">
                          {mkt.count} ({sharePct}%)
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[11px] text-slate-600 font-mono tabular-nums">
                        <span>{emailPct}% with email</span>
                        <span>${mkt.pipelineMrr.toLocaleString()}/mo open</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Actionable Follow-Up & High-Value Ready Queue */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  High-Priority Follow-Up &amp; Pitch Queue
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Prioritizes booked calls and warm replies first, followed by highest-retainer prospects with owner &amp; email ready.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                Top {priorityQueue.length} active prospects
              </span>
            </div>

            {priorityQueue.length === 0 ? (
              <div className="p-6 text-xs text-slate-500 text-center">
                No active open prospects in this filter range.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {priorityQueue.map((lead) => {
                  const hasEmail = hasLeadEmail(lead);
                  const hasOwner = isRealOwnerName(lead.ownerName);
                  const retainer = getRetainerValue(lead);
                  const channelSummary = hasEmail
                    ? lead.email
                    : getContactFormUrl(lead)
                      ? "Website Contact Form"
                      : safeHttpUrl(lead.facebookUrl)
                        ? "Facebook DM"
                        : safeHttpUrl(lead.instagramUrl)
                          ? "Instagram DM"
                          : lead.phone
                            ? `Phone/SMS · ${lead.phone}`
                            : "Needs enrichment";

                  return (
                    <div
                      key={lead.id}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/70 transition"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="text-sm font-semibold text-slate-900 truncate">
                            {lead.companyName}
                          </span>
                          <span className="text-xs text-slate-400">·</span>
                          <span className="text-xs font-medium text-indigo-700">{lead.status}</span>
                          <span className="text-xs text-slate-400">·</span>
                          <span className="text-xs text-slate-600">{lead.specialty}</span>
                        </div>
                        <p className="text-xs text-slate-600 truncate">
                          {hasOwner ? `${lead.ownerName}` : "Owner not yet identified"} · {channelSummary} ·{" "}
                          {lead.city}, {lead.state}
                        </p>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-mono tabular-nums font-semibold text-slate-900">
                          ${retainer.toLocaleString()}/mo
                        </span>
                        {onOpenLeadInOutreach && (
                          <button
                            type="button"
                            onClick={() => onOpenLeadInOutreach(lead)}
                            className="inline-flex items-center gap-1.5 bg-slate-900 hover:bg-indigo-600 text-white text-xs font-semibold px-3 py-1.5 rounded-lg transition cursor-pointer"
                          >
                            Pitch in Studio
                            <ArrowRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}

export default React.memo(AnalyticsDashboard);
