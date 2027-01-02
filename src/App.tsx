import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { APIProvider } from "@vis.gl/react-google-maps";
import {
  ConstructionSpecialty,
  Lead,
  LeadStatus,
  SenderProfile,
  ServiceOffering,
  Template,
} from "./types";
import {
  useFirebaseWorkspace,
  sanitizeDocId,
  buildCompanyLocationKey,
  readDiscoveredEmailLeads,
  DISCOVERED_EMAILS_EVENT,
} from "./contexts/FirebaseContext";
import { DEFAULT_TEMPLATES } from "./data/templates";
import { hasLeadEmail } from "./utils/leadIntel";
import {
  AgentAction,
  AgentController,
  AgentTab,
  PendingEmailSendRequest,
} from "./utils/agentTypes";
import LeadSearch from "./components/LeadSearch";
import SavedLeads from "./components/SavedLeads";
import OutreachCampaigns from "./components/OutreachCampaigns";
import TemplateLibrary from "./components/TemplateLibrary";
import AnalyticsDashboard from "./components/AnalyticsDashboard";
import VoiceAgentDrawer from "./components/VoiceAgentDrawer";
import JobDescriptionEmailer from "./components/JobDescriptionEmailer";
import { PWAInstallButton, OfflineIndicator } from "./components/PWAInstallButton";
import {
  Search,
  Star,
  Sparkles,
  FileText,
  TrendingUp,
  AlertTriangle,
  Cloud,
  CloudOff,
  LogIn,
  LogOut,
  X,
  RefreshCw,
  Settings,
  Check,
  Mail,
  Mic,
  Briefcase,
} from "lucide-react";

type AppTab = "search" | "pipeline" | "outreach" | "job_mail" | "templates" | "analytics";

const KeepAliveTabPanel = React.memo(
  ({ active, children }: { active: boolean; children: React.ReactNode }) => (
    <div className={active ? "block" : "hidden"}>{children}</div>
  ),
  (prev, next) => !prev.active && !next.active
);

export default function App() {
  const {
    user,
    authReady,
    syncStatus,
    syncNotice,
    syncProgress,
    syncDiagnostics,
    authError,
    clearAuthError,
    leads,
    customTemplates,
    activities,
    senderProfile,
    hasGmailAccess,
    hasGmailReadAccess,
    gmailSenderEmail,
    signInWithGoogle,
    connectGmailAccess,
    connectGmailReadAccess,
    disconnectGmailSender,
    sendEmailViaGmail,
    checkGmailDeliveryReport,
    signOutUser,
    syncLocalToCloudNow,
    cancelCloudSync,
    syncDiscoveredEmailLeads,
    importLeadsBackup,
    updateSenderProfile,
    saveLead,
    saveLeadsBatch,
    removeLead,
    bulkRemoveLeads,
    updateLeadStatus,
    bulkUpdateLeadStatus,
    updateLeadNotes,
    updateLeadRetainer,
    updateLeadDetails,
    batchUpdateLeadDetails,
    addTemplate,
    updateTemplate,
    removeTemplate,
    saveOutreachActivity,
  } = useFirebaseWorkspace();

  const [currentTab, setCurrentTab] = useState<AppTab>("search");
  const [visitedTabs, setVisitedTabs] = useState<Set<AppTab>>(() => new Set(["search"]));
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [outreachSelectionNonce, setOutreachSelectionNonce] = useState<number>(0);
  const [preferredTemplateId, setPreferredTemplateId] = useState<string | null>(null);
  const [preferredTemplateNonce, setPreferredTemplateNonce] = useState<number>(0);
  const [queuedLeadIds, setQueuedLeadIds] = useState<string[]>([]);
  const [discoveredSearchEmailLeads, setDiscoveredSearchEmailLeads] = useState<Lead[]>([]);
  const discoveredSearchEmailLeadsRef = useRef<Lead[]>([]);
  const [discoveredBridgeTick, setDiscoveredBridgeTick] = useState<number>(0);
  const mainScrollRef = useRef<HTMLElement | null>(null);
  const tabScrollPosRef = useRef<Partial<Record<AppTab, number>>>({});
  const agentControllerRef = useRef<AgentController>({});
  const [showVoiceAgent, setShowVoiceAgent] = useState<boolean>(false);
  const [mapsApiKey, setMapsApiKey] = useState<string>(
    () => (import.meta.env.VITE_GOOGLE_MAPS_API_KEY || "").trim()
  );
  const [quotaExceeded, setQuotaExceeded] = useState<boolean>(false);
  const [dismissedQuotaBanner, setDismissedQuotaBanner] = useState<boolean>(false);
  const [showAuthNotice, setShowAuthNotice] = useState<boolean>(true);

  const [showSenderModal, setShowSenderModal] = useState<boolean>(false);
  const [profileForm, setProfileForm] = useState<SenderProfile>(senderProfile);
  const [savingProfile, setSavingProfile] = useState<boolean>(false);
  const [profileSavedNotice, setProfileSavedNotice] = useState<boolean>(false);

  const switchTab = useCallback(
    (nextTab: AppTab) => {
      if (nextTab === currentTab) return;
      if (mainScrollRef.current) {
        tabScrollPosRef.current[currentTab] = mainScrollRef.current.scrollTop;
      }
      setVisitedTabs((prev) => {
        if (prev.has(nextTab)) return prev;
        const next = new Set(prev);
        next.add(nextTab);
        return next;
      });
      setCurrentTab(nextTab);
      requestAnimationFrame(() => {
        if (mainScrollRef.current) {
          mainScrollRef.current.scrollTop = tabScrollPosRef.current[nextTab] ?? 0;
        }
        if (nextTab === "search") {
          window.dispatchEvent(new Event("resize"));
        }
      });
    },
    [currentTab]
  );

  useEffect(() => {
    setProfileForm(senderProfile);
  }, [senderProfile]);

  useEffect(() => {
    if (!showSenderModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowSenderModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showSenderModal]);

  // Load Google Maps Platform API key from backend runtime config if not embedded at build time
  useEffect(() => {
    if (mapsApiKey) return;
    let cancelled = false;
    fetch("/api/maps-config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data?.apiKey) {
          setMapsApiKey(String(data.apiKey).trim());
        }
      })
      .catch((err) => {
        console.warn("Unable to read /api/maps-config:", err);
      });
    return () => {
      cancelled = true;
    };
  }, [mapsApiKey]);

  // Listen for Demo Project quota exceeded errors
  useEffect(() => {
    const handleQuotaExceeded = () => {
      setQuotaExceeded(true);
      setDismissedQuotaBanner(false);
    };
    const handleBridgeUpdate = () => setDiscoveredBridgeTick((n) => n + 1);
    window.addEventListener("gmp-quota-exceeded", handleQuotaExceeded);
    window.addEventListener(DISCOVERED_EMAILS_EVENT, handleBridgeUpdate);
    return () => {
      window.removeEventListener("gmp-quota-exceeded", handleQuotaExceeded);
      window.removeEventListener(DISCOVERED_EMAILS_EVENT, handleBridgeUpdate);
    };
  }, []);

  const savedLeadIds = useMemo(() => {
    const set = new Set<string>();
    leads.forEach((l) => {
      set.add(l.id);
      if (l.placeId) {
        set.add(`gmp_${l.placeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`);
      }
    });
    return set;
  }, [leads]);

  const emailedLeadIds = useMemo(() => {
    const sentStatuses = new Set<LeadStatus>([
      LeadStatus.SENT,
      LeadStatus.REPLIED,
      LeadStatus.BOOKED,
      LeadStatus.WON,
    ]);
    const set = new Set<string>();
    leads.forEach((l) => {
      if (sentStatuses.has(l.status)) {
        set.add(l.id);
        if (l.placeId) {
          set.add(`gmp_${l.placeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`);
        }
      }
    });
    return set;
  }, [leads]);

  const handleSaveLead = useCallback(
    async (lead: Lead) => {
      await saveLead(lead);
    },
    [saveLead]
  );

  const handleSaveLeadsBatch = useCallback(
    async (targetLeads: Lead[]) => {
      return saveLeadsBatch(targetLeads);
    },
    [saveLeadsBatch]
  );

  const handleRemoveLead = useCallback(
    async (id: string) => {
      await removeLead(id);
      setSelectedLeadId((prev) => (prev === id ? null : prev));
      setQueuedLeadIds((prev) => prev.filter((qId) => qId !== id));
    },
    [removeLead]
  );

  const handleBulkRemoveLeads = useCallback(
    async (ids: string[]) => {
      await bulkRemoveLeads(ids);
      const idSet = new Set(ids);
      setSelectedLeadId((prev) => (prev && idSet.has(prev) ? null : prev));
      setQueuedLeadIds((prev) => prev.filter((qId) => !idSet.has(qId)));
    },
    [bulkRemoveLeads]
  );

  const handleStartCampaign = useCallback(
    async (lead: Lead) => {
      const docId = sanitizeDocId(lead.id, "lead");
      const isAlreadySaved = leads.some((l) => l.id === docId || l.id === lead.id);
      if (!isAlreadySaved) {
        await saveLeadsBatch([
          {
            ...lead,
            id: docId,
            saved: true,
            status: LeadStatus.DRAFT,
          },
        ]);
      }
      setSelectedLeadId(docId);
      setOutreachSelectionNonce((n) => n + 1);
      switchTab("outreach");
    },
    [leads, saveLeadsBatch, switchTab]
  );

  const handleStartBulkCampaign = useCallback(
    async (targetLeads: Lead[]) => {
      if (!targetLeads || targetLeads.length === 0) return;
      const normalized = targetLeads.map((l) => ({
        ...l,
        id: sanitizeDocId(l.id, "lead"),
        saved: true,
        status: l.status || LeadStatus.DRAFT,
      }));
      await saveLeadsBatch(normalized);
      const docIds = normalized.map((l) => l.id);
      setQueuedLeadIds(docIds);
      setSelectedLeadId(docIds[0]);
      setOutreachSelectionNonce((n) => n + 1);
      switchTab("outreach");
    },
    [saveLeadsBatch, switchTab]
  );

  const handleAddManualLead = useCallback(
    async (lead: Lead) => {
      await saveLead(lead);
    },
    [saveLead]
  );

  const handleClearQueue = useCallback(() => setQueuedLeadIds([]), []);
  const handleOpenSenderSettings = useCallback(() => setShowSenderModal(true), []);

  const handleCollectedLeadsUpdate = useCallback((emailLeads: Lead[]) => {
    discoveredSearchEmailLeadsRef.current = emailLeads;
    setDiscoveredSearchEmailLeads(emailLeads);
  }, []);

  const handleUseTemplateInOutreach = useCallback(
    (templateId: string) => {
      setPreferredTemplateId(templateId);
      setPreferredTemplateNonce((n) => n + 1);
      switchTab("outreach");
    },
    [switchTab]
  );

  const handleSyncDiscoveredEmails = useCallback(
    (extraCandidates: Lead[] = []) =>
      syncDiscoveredEmailLeads([...discoveredSearchEmailLeadsRef.current, ...extraCandidates]),
    [syncDiscoveredEmailLeads]
  );

  const pendingNewEmailsCount = useMemo(() => {
    const bridgeLeads = readDiscoveredEmailLeads();
    const allCandidates = [...discoveredSearchEmailLeads, ...bridgeLeads];
    if (allCandidates.length === 0) return 0;

    const existingEmailById = new Map<string, boolean>();
    const existingEmailByPlaceId = new Map<string, boolean>();
    const existingEmailByCompanyKey = new Map<string, boolean>();
    leads.forEach((l) => {
      const hasEm = hasLeadEmail(l);
      existingEmailById.set(l.id, hasEm);
      if (l.placeId) existingEmailByPlaceId.set(l.placeId, hasEm);
      const ck = buildCompanyLocationKey(l);
      if (ck && !existingEmailByCompanyKey.has(ck)) existingEmailByCompanyKey.set(ck, hasEm);
    });

    const seenPending = new Set<string>();
    for (const cand of allCandidates) {
      if (!cand || !hasLeadEmail(cand)) continue;
      const docId = sanitizeDocId(cand.id, "lead");
      const ck = buildCompanyLocationKey(cand);
      const existingHasEmail =
        existingEmailById.get(docId) ??
        (cand.placeId ? existingEmailByPlaceId.get(cand.placeId) : undefined) ??
        (ck ? existingEmailByCompanyKey.get(ck) : undefined);

      if (existingHasEmail === true) continue;
      seenPending.add(ck || docId);
    }
    return seenPending.size;
  }, [discoveredSearchEmailLeads, leads, discoveredBridgeTick]);

  const handleSaveSenderProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      await updateSenderProfile(profileForm);
      setProfileSavedNotice(true);
      setTimeout(() => {
        setProfileSavedNotice(false);
        setShowSenderModal(false);
      }, 900);
    } finally {
      setSavingProfile(false);
    }
  };

  const waitForControllerMethod = useCallback(
    async <K extends keyof AgentController>(
      tab: AgentTab,
      key: K
    ): Promise<NonNullable<AgentController[K]> | null> => {
      switchTab(tab);
      for (let attempt = 0; attempt < 25; attempt += 1) {
        const candidate = agentControllerRef.current[key];
        if (candidate) {
          return candidate as NonNullable<AgentController[K]>;
        }
        await new Promise((resolve) => setTimeout(resolve, 40));
      }
      return null;
    },
    [switchTab]
  );

  const resolveLeadByCommand = useCallback(
    (leadId?: string, companyQuery?: string, toEmail?: string): Lead | null => {
      if (leadId) {
        const direct = leads.find((l) => l.id === leadId);
        if (direct) return direct;
      }
      const emailNeedle = String(toEmail || "").trim().toLowerCase();
      if (emailNeedle) {
        const byEmail = leads.find((l) => (l.email || "").trim().toLowerCase() === emailNeedle);
        if (byEmail) return byEmail;
      }
      const queryNeedle = String(companyQuery || "").trim().toLowerCase();
      if (queryNeedle) {
        const exact = leads.find(
          (l) =>
            l.companyName.toLowerCase() === queryNeedle ||
            l.ownerName.toLowerCase() === queryNeedle
        );
        if (exact) return exact;
        const partial = leads.find(
          (l) =>
            l.companyName.toLowerCase().includes(queryNeedle) ||
            l.ownerName.toLowerCase().includes(queryNeedle) ||
            (l.email || "").toLowerCase().includes(queryNeedle)
        );
        if (partial) return partial;
        const tokens = queryNeedle.split(/\s+/).filter((t) => t.length >= 3);
        if (tokens.length > 0) {
          const tokenMatch = leads.find((l) => {
            const hay = `${l.companyName} ${l.ownerName} ${l.city}`.toLowerCase();
            return tokens.every((tok) => hay.includes(tok));
          });
          if (tokenMatch) return tokenMatch;
        }
      }
      const outreachActiveId = agentControllerRef.current.getOutreachSnapshot?.()?.activeLead?.id;
      const fallbackId = outreachActiveId || selectedLeadId;
      if (fallbackId) {
        return leads.find((l) => l.id === fallbackId) || null;
      }
      return null;
    },
    [leads, selectedLeadId]
  );

  const executeAgentActions = useCallback(
    async (actions: AgentAction[]): Promise<string[]> => {
      const steps: string[] = [];
      for (const action of actions) {
        if (action.type === "answer_only") {
          continue;
        }
        if (action.type === "navigate_tab") {
          switchTab(action.tab);
          const tabNames: Record<AgentTab, string> = {
            search: "Lead Scout",
            pipeline: "Saved Pipeline",
            outreach: "Outreach Studio",
            job_mail: "Job Mail",
            templates: "Hook Library",
            analytics: "Analytics",
          };
          steps.push(`Switched to ${tabNames[action.tab] || action.tab}`);
          continue;
        }
        if (action.type === "search_leads") {
          const fn = await waitForControllerMethod("search", "runSearchAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "search_save") {
          const fn = await waitForControllerMethod("search", "runSearchSaveAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "pipeline_filter") {
          const fn = await waitForControllerMethod("pipeline", "runPipelineFilterAction");
          if (fn) {
            const summary = fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "pipeline_scan") {
          const fn = await waitForControllerMethod("pipeline", "runPipelineScanAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "pipeline_bulk") {
          const fn = await waitForControllerMethod("pipeline", "runPipelineBulkAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "update_lead") {
          const target = resolveLeadByCommand(action.leadId, action.companyQuery, action.email);
          if (!target) {
            steps.push(
              action.companyQuery
                ? `No saved lead matched "${action.companyQuery}"`
                : "No target lead found to update"
            );
            continue;
          }
          const changes: string[] = [];
          const validStatus = action.status
            ? Object.values(LeadStatus).find(
                (st) => st.toLowerCase() === action.status!.trim().toLowerCase()
              )
            : undefined;
          if (validStatus && validStatus !== target.status) {
            await updateLeadStatus(target.id, validStatus);
            changes.push(`status → ${validStatus}`);
          }
          if (typeof action.notes === "string" && action.notes.trim()) {
            await updateLeadNotes(target.id, action.notes.trim());
            changes.push("updated notes");
          }
          if (typeof action.monthlyRetainerValue === "number" && action.monthlyRetainerValue > 0) {
            await updateLeadRetainer(target.id, action.monthlyRetainerValue);
            changes.push(`retainer → $${action.monthlyRetainerValue}/mo`);
          }
          const detailPatch: Partial<Lead> = {};
          if (action.ownerName && action.ownerName.trim()) {
            detailPatch.ownerName = action.ownerName.trim();
            changes.push("updated owner");
          }
          if (action.email && action.email.trim()) {
            detailPatch.email = action.email.trim();
            changes.push("updated email");
          }
          if (Object.keys(detailPatch).length > 0) {
            await updateLeadDetails({ ...target, ...detailPatch });
          }
          if (action.openInOutreach) {
            setSelectedLeadId(target.id);
            setOutreachSelectionNonce((n) => n + 1);
            switchTab("outreach");
            changes.push("opened in Outreach");
          }
          steps.push(
            changes.length > 0
              ? `Updated ${target.companyName}: ${changes.join(", ")}`
              : `Selected ${target.companyName}`
          );
          continue;
        }
        if (action.type === "batch_load_outreach") {
          const specNeedle = (action.specialty || "").trim().toLowerCase();
          const cityNeedle = (action.city || "").trim().toLowerCase();
          const statusNeedle = (action.status || "").trim().toLowerCase();
          const matched = leads
            .filter((l) => {
              if (action.requireEmail && !hasLeadEmail(l)) return false;
              if (
                specNeedle &&
                !l.specialty.toLowerCase().includes(specNeedle) &&
                !(l.primaryTypeDisplayName || "").toLowerCase().includes(specNeedle)
              ) {
                return false;
              }
              if (
                cityNeedle &&
                !`${l.city} ${l.state}`.toLowerCase().includes(cityNeedle)
              ) {
                return false;
              }
              if (statusNeedle && l.status.toLowerCase() !== statusNeedle) return false;
              return true;
            })
            .slice(0, Math.min(Math.max(action.limit || 40, 1), 100));

          if (matched.length === 0) {
            steps.push("No saved leads matched that Outreach queue filter");
          } else {
            await handleStartBulkCampaign(matched);
            steps.push(`Loaded ${matched.length} leads into Outreach queue`);
          }
          continue;
        }
        if (action.type === "outreach_configure") {
          const fn = await waitForControllerMethod("outreach", "runOutreachConfigureAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "outreach_lead_action") {
          const fn = await waitForControllerMethod("outreach", "runOutreachLeadAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "outreach_rewrite") {
          const fn = await waitForControllerMethod("outreach", "runOutreachRewriteAction");
          if (fn) {
            const summary = await fn(action);
            if (summary) steps.push(summary);
          }
          continue;
        }
        if (action.type === "prepare_send_email") {
          const target = resolveLeadByCommand(
            action.leadId,
            action.companyQuery,
            action.toEmail
          );
          if (target) {
            const currentOutreachId =
              agentControllerRef.current.getOutreachSnapshot?.()?.activeLead?.id;
            if (currentOutreachId !== target.id) {
              setSelectedLeadId(target.id);
              setOutreachSelectionNonce((n) => n + 1);
            }
          }
          const openConfirm = await waitForControllerMethod("outreach", "openSendEmailConfirm");
          if (openConfirm) {
            await new Promise((resolve) => setTimeout(resolve, 90));
            const snap = agentControllerRef.current.getOutreachSnapshot?.();
            const parsedSubj =
              (action.subject && action.subject.trim()) ||
              snap?.emailSubject ||
              `QuickBooks bookkeeping for ${target?.companyName || snap?.activeLead?.companyName || "your team"}`;
            const parsedBody =
              (action.body && action.body.trim()) || snap?.emailBody || "";
            const req: PendingEmailSendRequest = {
              leadId: target?.id || snap?.activeLead?.id,
              companyName:
                target?.companyName ||
                snap?.activeLead?.companyName ||
                action.companyQuery ||
                "Prospect",
              ownerName: target?.ownerName || snap?.activeLead?.ownerName,
              toEmail: (
                action.toEmail ||
                target?.email ||
                snap?.activeLead?.email ||
                ""
              ).trim(),
              subject: parsedSubj,
              body: parsedBody,
            };
            openConfirm(req);
            steps.push(`Opened Gmail confirmation for ${req.companyName}`);
          }
          continue;
        }
        if (action.type === "save_template") {
          const validSpecialty = action.specialtyFocus
            ? Object.values(ConstructionSpecialty).find(
                (sp) => sp.toLowerCase() === action.specialtyFocus!.trim().toLowerCase()
              )
            : undefined;
          const cleanName = action.name.trim().slice(0, 120) || "Custom AI Hook";
          const cleanSubject = action.subject.trim().slice(0, 200);
          const cleanBody = action.emailBody.trim().slice(0, 4000);
          const cleanLinkedin = (action.linkedinMessage || "").trim().slice(0, 1000);
          const cleanDesc = (action.description || "Created via AI Voice Agent").trim().slice(0, 300);

          if (action.mode === "update" && action.templateId) {
            const existing = customTemplates.find((t) => t.id === action.templateId);
            if (existing) {
              await updateTemplate({
                ...existing,
                name: cleanName,
                subject: cleanSubject,
                emailBody: cleanBody,
                linkedinMessage: cleanLinkedin || existing.linkedinMessage,
                specialtyFocus: validSpecialty || existing.specialtyFocus,
                serviceFocus: action.serviceFocus || existing.serviceFocus,
                description: cleanDesc,
                updatedAt: new Date().toISOString(),
              });
              steps.push(`Updated template "${cleanName}"`);
              switchTab("templates");
              continue;
            }
          }
          const newTpl: Template = {
            id: `tpl_ai_${Date.now()}`,
            name: cleanName,
            subject: cleanSubject,
            emailBody: cleanBody,
            linkedinMessage:
              cleanLinkedin ||
              "Hi {ownerName}, quick note about clean monthly QuickBooks bookkeeping for {companyName}.",
            specialtyFocus: validSpecialty,
            serviceFocus: action.serviceFocus || senderProfile.defaultServiceFocus,
            isDefault: false,
            description: cleanDesc,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          await addTemplate(newTpl);
          switchTab("templates");
          steps.push(`Saved template "${cleanName}"`);
          continue;
        }
        if (action.type === "delete_template") {
          const tplQuery = (action.templateNameQuery || "").trim().toLowerCase();
          const targetTpl =
            (action.templateId && customTemplates.find((t) => t.id === action.templateId)) ||
            (tplQuery &&
              customTemplates.find((t) => t.name.toLowerCase().includes(tplQuery)));
          if (!targetTpl) {
            steps.push("No custom template matched to remove (built-in templates stay safe).");
          } else {
            await removeTemplate(targetTpl.id);
            switchTab("templates");
            steps.push(`Removed custom template "${targetTpl.name}"`);
          }
          continue;
        }
        if (action.type === "update_sender_profile") {
          const patch: Partial<SenderProfile> = {};
          if (action.senderName?.trim()) patch.senderName = action.senderName.trim();
          if (action.senderEmail?.trim()) patch.senderEmail = action.senderEmail.trim();
          if (action.firmName?.trim()) patch.firmName = action.firmName.trim();
          if (action.senderTitle?.trim()) patch.senderTitle = action.senderTitle.trim();
          if (action.senderPhone !== undefined) patch.senderPhone = action.senderPhone.trim();
          if (action.bookingLink?.trim()) patch.bookingLink = action.bookingLink.trim();
          if (action.portfolioUrl?.trim()) patch.portfolioUrl = action.portfolioUrl.trim();
          if (action.upworkUrl?.trim()) patch.upworkUrl = action.upworkUrl.trim();
          if (action.linkedinProfileUrl?.trim()) {
            patch.linkedinProfileUrl = action.linkedinProfileUrl.trim();
          }
          if (Object.keys(patch).length > 0) {
            await updateSenderProfile(patch);
            steps.push("Updated Sender Profile & Signature");
          }
        }
      }
      return steps;
    },
    [
      addTemplate,
      customTemplates,
      handleStartBulkCampaign,
      handleStartCampaign,
      leads,
      removeTemplate,
      resolveLeadByCommand,
      senderProfile.defaultServiceFocus,
      switchTab,
      updateLeadDetails,
      updateLeadNotes,
      updateLeadRetainer,
      updateLeadStatus,
      updateSenderProfile,
      updateTemplate,
      waitForControllerMethod,
    ]
  );

  const navItems: Array<{
    id: AppTab;
    label: string;
    mobileLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    count?: number;
  }> = [
    { id: "search", label: "Lead Scout", mobileLabel: "Scout", icon: Search },
    {
      id: "pipeline",
      label: "Saved Pipeline",
      mobileLabel: "Pipeline",
      icon: Star,
      count: leads.length,
    },
    { id: "outreach", label: "Outreach", mobileLabel: "Outreach", icon: Sparkles },
    { id: "job_mail", label: "Job Mail", mobileLabel: "Job Mail", icon: Briefcase },
    { id: "templates", label: "Hook Library", mobileLabel: "Hooks", icon: FileText },
    { id: "analytics", label: "Analytics", mobileLabel: "Stats", icon: TrendingUp },
  ];

  const activeNavLabel = navItems.find((n) => n.id === currentTab)?.label || "Lead Scout";

  const appShell = (
    <div className="min-h-screen lg:h-screen overflow-x-hidden lg:overflow-hidden bg-slate-50 text-slate-900 flex flex-col lg:flex-row antialiased">
      {/* Section 8 Case A: Google Maps Quota Exceeded Banner */}
      {quotaExceeded && !dismissedQuotaBanner && (
        <div
          role="alert"
          className="fixed top-0 inset-x-0 z-50 bg-amber-50 border-b border-amber-300 px-4 py-2.5 text-xs text-amber-950 flex items-center justify-between gap-3 shadow-sm"
        >
          <div className="flex items-center gap-2 max-w-5xl mx-auto">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              Google Maps Platform quota limit reached. Live map tiles or search requests may pause briefly.{" "}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold underline hover:text-amber-800"
              >
                Quota guidance
              </a>
            </span>
          </div>
          <button
            type="button"
            onClick={() => setDismissedQuotaBanner(true)}
            className="text-amber-700 hover:text-amber-950 p-1 cursor-pointer"
            aria-label="Dismiss quota warning"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* DESKTOP SIDEBAR NAVIGATION */}
      <aside className="hidden lg:flex lg:w-64 lg:h-screen lg:sticky lg:top-0 bg-slate-900 text-slate-100 flex-col shrink-0 border-r border-slate-800">
        {/* Brand Header */}
        <div className="h-14 px-5 border-b border-slate-800 flex items-center gap-2.5 shrink-0">
          <div className="w-8 h-8 bg-indigo-500 rounded-lg flex items-center justify-center font-bold text-white text-sm shrink-0">
            CL
          </div>
          <div className="min-w-0">
            <span className="font-bold tracking-tight text-base text-white block leading-none truncate">
              ConstructLead AI
            </span>
            <span className="text-[11px] text-slate-400 block mt-0.5 truncate">
              QBO Bookkeeping &amp; Outreach
            </span>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = currentTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => switchTab(item.id)}
                className={`w-full text-left py-2.5 px-3 rounded-lg flex items-center justify-between transition cursor-pointer ${
                  isActive
                    ? "bg-indigo-600 text-white font-semibold"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 font-medium"
                }`}
              >
                <span className="flex items-center gap-2.5 text-sm">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === "number" && (
                  <span
                    className={`text-xs font-mono tabular-nums ${
                      isActive ? "text-indigo-100" : "text-slate-400"
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Account & Sender Profile Footer */}
        <div className="p-4 border-t border-slate-800 space-y-2.5">
          <div className="rounded-lg bg-slate-800/90 border border-slate-700/80 p-2.5 space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              <span>Gmail Sender</span>
              <span className={hasGmailAccess ? "text-emerald-400" : "text-amber-400"}>
                {hasGmailAccess ? "Connected" : "Not connected"}
              </span>
            </div>
            <p
              className="text-xs font-medium text-slate-100 truncate"
              title={gmailSenderEmail || senderProfile.senderEmail || "Pick Gmail account to send"}
            >
              {gmailSenderEmail || "Choose sending Gmail"}
            </p>
            <div className="flex items-center gap-1.5 pt-0.5">
              <button
                type="button"
                onClick={() =>
                  void connectGmailAccess(
                    hasGmailAccess ? undefined : senderProfile.senderEmail || undefined
                  )
                }
                className="flex-1 py-1 px-2 rounded bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-semibold transition cursor-pointer"
              >
                {hasGmailAccess ? "Switch Gmail" : "Connect Gmail"}
              </button>
              {hasGmailAccess && (
                <button
                  type="button"
                  onClick={() => void disconnectGmailSender()}
                  className="py-1 px-2 rounded border border-slate-600 hover:border-rose-400 hover:text-rose-200 text-slate-300 text-[11px] font-medium transition cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowSenderModal(true)}
            className="w-full py-2 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium flex items-center justify-between gap-2 transition cursor-pointer"
          >
            <span className="flex items-center gap-2 truncate">
              <Mail className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
              <span className="truncate">
                {senderProfile.senderEmail || "Set Sender Email"}
              </span>
            </span>
            <Settings className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </button>

          {user ? (
            <div className="space-y-2 pt-1">
              <div className="flex items-center gap-2.5">
                {user.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || "Account"}
                    className="w-8 h-8 rounded-full border border-slate-700 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-8 h-8 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-xs font-semibold text-white shrink-0">
                    {(user.displayName || user.email || "U").charAt(0).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white truncate">
                    {user.displayName || "Workspace Owner"}
                  </p>
                  <p className="text-[11px] text-slate-400 truncate">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={signOutUser}
                className="w-full py-1.5 px-3 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={signInWithGoogle}
              disabled={!authReady}
              className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-500 disabled:opacity-60 text-white text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Sync Across Devices
            </button>
          )}
          <div className="pt-1">
            <PWAInstallButton />
          </div>
          <p className="text-[11px] text-slate-500 leading-relaxed">
            Google Maps Platform · Cloud Firestore
          </p>
        </div>
      </aside>

      {/* RIGHT CONTENT SHELL */}
      <div className="flex-1 flex flex-col min-w-0 lg:h-screen lg:overflow-hidden">
        {/* Top Utility Header */}
        <header className="sticky top-0 z-30 h-14 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="lg:hidden w-7 h-7 bg-indigo-600 rounded-md flex items-center justify-center font-bold text-white text-xs shrink-0">
              CL
            </div>
            <span className="lg:hidden font-bold text-slate-900 text-sm truncate">
              {activeNavLabel}
            </span>
            <span className="hidden lg:inline text-sm font-semibold text-slate-800">
              {activeNavLabel}
            </span>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2.5 shrink-0">
            <div className="lg:hidden">
              <PWAInstallButton compact />
            </div>

            <button
              type="button"
              onClick={() => setShowVoiceAgent((v) => !v)}
              className={`py-1.5 px-2 sm:px-2.5 rounded-lg border text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                showVoiceAgent
                  ? "bg-indigo-600 border-indigo-600 text-white"
                  : "border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 text-indigo-700"
              }`}
              title="Open AI Voice & Command Agent"
            >
              <Mic className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">AI Agent</span>
              <span className="sm:hidden">AI</span>
            </button>

            <button
              type="button"
              onClick={() => setShowSenderModal(true)}
              className="p-2 sm:py-1.5 sm:px-2.5 rounded-lg border border-slate-200 hover:border-indigo-300 text-xs font-medium text-slate-700 hover:text-indigo-700 flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              title="Configure Sender Email & Signature"
              aria-label="Sender Profile"
            >
              <Mail className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
              <span className="hidden md:inline">
                {senderProfile.senderEmail ? senderProfile.senderEmail : "Sender Profile"}
              </span>
            </button>

            {user ? (
              <div className="flex items-center gap-1.5 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => syncLocalToCloudNow()}
                  title="Click to refresh Cloud Firestore sync"
                  className="inline-flex items-center gap-1.5 p-2 sm:p-0 rounded-lg border border-slate-200 sm:border-0 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
                  aria-label="Refresh Cloud sync"
                >
                  {syncStatus === "connecting" ? (
                    <RefreshCw className="w-3.5 h-3.5 text-indigo-600 animate-spin shrink-0" />
                  ) : syncStatus === "error" ? (
                    <CloudOff className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                  ) : (
                    <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  )}
                  <span className="hidden sm:inline truncate max-w-[160px]">
                    {syncStatus === "connecting"
                      ? "Syncing..."
                      : syncStatus === "error"
                        ? "Sync issue · Retry"
                        : `Cloud Live${user.email ? ` · ${user.email.split("@")[0]}` : ""}`}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={signOutUser}
                  className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Sign out"
                  aria-label="Sign out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={signInWithGoogle}
                disabled={!authReady}
                className="py-1.5 px-2.5 sm:px-3 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" />
                <span className="hidden sm:inline">Sign in to Sync</span>
                <span className="sm:hidden">Sign in</span>
              </button>
            )}
          </div>
        </header>

        {/* Cross-Device Sync Prompt when signed out */}
        {authReady && !user && showAuthNotice && (
          <div className="bg-indigo-50 border-b border-indigo-200 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 text-xs text-indigo-950">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span>
                Currently saving locally on this browser. Sign in with Google to sync your saved leads, sender profile, notes, and drafts live across phone, tablet, and desktop.
              </span>
              <button
                type="button"
                onClick={signInWithGoogle}
                className="font-semibold text-indigo-700 hover:text-indigo-900 underline cursor-pointer"
              >
                Connect Google Account
              </button>
            </div>
            <button
              type="button"
              onClick={() => setShowAuthNotice(false)}
              className="text-indigo-600 hover:text-indigo-900 p-1 shrink-0 cursor-pointer"
              aria-label="Dismiss sync notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Cloud Migration / Sync Confirmation Notice */}
        {syncNotice && (
          <div className="bg-emerald-50 border-b border-emerald-200 px-4 sm:px-6 py-2.5 text-xs text-emerald-900 flex items-center gap-2">
            <Cloud className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            <span>{syncNotice}</span>
          </div>
        )}

        {/* Auth Error Notice */}
        {authError && (
          <div className="bg-rose-50 border-b border-rose-200 px-4 sm:px-6 py-2.5 text-xs text-rose-800 flex items-center justify-between gap-2">
            <span>{authError}</span>
            <button
              type="button"
              onClick={clearAuthError}
              className="text-rose-600 hover:text-rose-900 p-1 shrink-0 cursor-pointer"
              aria-label="Dismiss auth notice"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Main Workspace Scrollable Area */}
        <main ref={mainScrollRef} className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-6 lg:p-8 pb-24 lg:pb-10">
          <div className="max-w-7xl mx-auto">
            {visitedTabs.has("search") && (
              <KeepAliveTabPanel active={currentTab === "search"}>
                <LeadSearch
                  onSaveLead={handleSaveLead}
                  onSaveLeadsBatch={handleSaveLeadsBatch}
                  onSyncEnrichedSavedLead={updateLeadDetails}
                  onBatchSyncEnrichedSavedLeads={batchUpdateLeadDetails}
                  onCollectedLeadsUpdate={handleCollectedLeadsUpdate}
                  savedLeadIds={savedLeadIds}
                  emailedLeadIds={emailedLeadIds}
                  onStartCampaign={handleStartCampaign}
                  onStartBulkCampaign={handleStartBulkCampaign}
                  mapsApiReady={Boolean(mapsApiKey)}
                  defaultServiceFocus={senderProfile.defaultServiceFocus}
                  agentControllerRef={agentControllerRef}
                />
              </KeepAliveTabPanel>
            )}

            {visitedTabs.has("pipeline") && (
              <KeepAliveTabPanel active={currentTab === "pipeline"}>
                <SavedLeads
                  savedLeads={leads}
                  userEmail={user?.email || null}
                  syncStatus={syncStatus}
                  syncProgress={syncProgress}
                  syncDiagnostics={syncDiagnostics}
                  pendingNewEmailsCount={pendingNewEmailsCount}
                  onSyncDiscoveredEmails={handleSyncDiscoveredEmails}
                  onSignInWithGoogle={signInWithGoogle}
                  onSyncNow={syncLocalToCloudNow}
                  onCancelSync={cancelCloudSync}
                  onImportLeadsBackup={importLeadsBackup}
                  onRemoveLead={handleRemoveLead}
                  onBulkRemoveLeads={handleBulkRemoveLeads}
                  onUpdateLeadNotes={updateLeadNotes}
                  onUpdateLeadStatus={updateLeadStatus}
                  onBulkUpdateLeadStatus={bulkUpdateLeadStatus}
                  onUpdateLeadRetainer={updateLeadRetainer}
                  onUpdateLeadDetails={updateLeadDetails}
                  onBatchUpdateLeadDetails={batchUpdateLeadDetails}
                  onStartCampaign={handleStartCampaign}
                  onStartBulkCampaign={handleStartBulkCampaign}
                  onAddManualLead={handleAddManualLead}
                  agentControllerRef={agentControllerRef}
                />
              </KeepAliveTabPanel>
            )}

            {visitedTabs.has("outreach") && (
              <KeepAliveTabPanel active={currentTab === "outreach"}>
                <OutreachCampaigns
                  savedLeads={leads}
                  selectedLeadId={selectedLeadId}
                  selectionNonce={outreachSelectionNonce}
                  preferredTemplateId={preferredTemplateId}
                  preferredTemplateNonce={preferredTemplateNonce}
                  queuedLeadIds={queuedLeadIds}
                  onClearQueue={handleClearQueue}
                  onUpdateLeadStatus={updateLeadStatus}
                  onUpdateLeadNotes={updateLeadNotes}
                  onUpdateLeadDetails={updateLeadDetails}
                  customTemplates={customTemplates}
                  activities={activities}
                  onSaveActivity={saveOutreachActivity}
                  senderProfile={senderProfile}
                  onOpenSenderSettings={handleOpenSenderSettings}
                  hasGmailAccess={hasGmailAccess}
                  hasGmailReadAccess={hasGmailReadAccess}
                  gmailSenderEmail={gmailSenderEmail}
                  onConnectGmail={connectGmailAccess}
                  onConnectGmailRead={connectGmailReadAccess}
                  onDisconnectGmailSender={disconnectGmailSender}
                  onSendEmailViaGmail={sendEmailViaGmail}
                  onCheckGmailDeliveryReport={checkGmailDeliveryReport}
                  agentControllerRef={agentControllerRef}
                />
              </KeepAliveTabPanel>
            )}

            {visitedTabs.has("job_mail") && (
              <KeepAliveTabPanel active={currentTab === "job_mail"}>
                <JobDescriptionEmailer
                  senderProfile={senderProfile}
                  onOpenSenderSettings={handleOpenSenderSettings}
                  hasGmailAccess={hasGmailAccess}
                  gmailSenderEmail={gmailSenderEmail}
                  onConnectGmail={connectGmailAccess}
                  onDisconnectGmailSender={disconnectGmailSender}
                  onSendEmailViaGmail={sendEmailViaGmail}
                />
              </KeepAliveTabPanel>
            )}

            {visitedTabs.has("templates") && (
              <KeepAliveTabPanel active={currentTab === "templates"}>
                <TemplateLibrary
                  customTemplates={customTemplates}
                  savedLeads={leads}
                  senderProfile={senderProfile}
                  onUseInOutreach={handleUseTemplateInOutreach}
                  onAddTemplate={addTemplate}
                  onUpdateTemplate={updateTemplate}
                  onRemoveTemplate={removeTemplate}
                />
              </KeepAliveTabPanel>
            )}

            {visitedTabs.has("analytics") && (
              <KeepAliveTabPanel active={currentTab === "analytics"}>
                <AnalyticsDashboard
                  savedLeads={leads}
                  activities={activities}
                  senderProfile={senderProfile}
                  onOpenLeadInOutreach={handleStartCampaign}
                  onNavigateTab={switchTab}
                />
              </KeepAliveTabPanel>
            )}
          </div>
        </main>
      </div>

      {/* SENDER PROFILE & SIGNATURE MODAL */}
      {showSenderModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          onClick={() => setShowSenderModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Sender Email and Practice Profile"
        >
          <div
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Sender Email &amp; Practice Profile
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Syncs across all your devices and auto-fills every email signature.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSenderModal(false)}
                className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSenderProfile} className="p-6 space-y-4 overflow-y-auto">
              <div className="bg-indigo-50 border border-indigo-200 rounded-lg p-3.5 space-y-2.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="bg-white border border-slate-200 rounded-md px-2.5 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                      Workspace Login (Saved Leads)
                    </p>
                    <p className="font-semibold text-slate-900 truncate mt-0.5">
                      {user?.email || "Not signed in"}
                    </p>
                  </div>
                  <div className="bg-white border border-emerald-200 rounded-md px-2.5 py-2">
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                      Active Gmail Sender
                    </p>
                    <p className="font-semibold text-slate-900 truncate mt-0.5">
                      {gmailSenderEmail || "Not connected yet"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-indigo-950 leading-relaxed">
                    Connect a separate Gmail for sending without changing your workspace login or losing saved leads.
                  </p>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        void connectGmailAccess(
                          hasGmailAccess ? undefined : profileForm.senderEmail || undefined
                        )
                      }
                      className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-1.5 px-3 rounded-lg text-xs cursor-pointer"
                    >
                      {hasGmailAccess ? "Switch Gmail" : "Connect Gmail"}
                    </button>
                    {hasGmailAccess && (
                      <button
                        type="button"
                        onClick={() => void disconnectGmailSender()}
                        className="bg-white border border-slate-300 hover:text-rose-700 text-slate-700 font-semibold py-1.5 px-2.5 rounded-lg text-xs cursor-pointer"
                      >
                        Disconnect
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Your Full Name *
                  </label>
                  <input
                    type="text"
                    required
                    value={profileForm.senderName}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, senderName: e.target.value }))
                    }
                    placeholder="e.g. Kaisar Ahmed"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Your Sender / Reply-To Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={profileForm.senderEmail}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, senderEmail: e.target.value }))
                    }
                    placeholder="you@yourfirm.com"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Firm / Practice Name
                  </label>
                  <input
                    type="text"
                    value={profileForm.firmName}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, firmName: e.target.value }))
                    }
                    placeholder="Optional (not shown in email signature)"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Role / Title
                  </label>
                  <input
                    type="text"
                    value={profileForm.senderTitle}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, senderTitle: e.target.value }))
                    }
                    placeholder="Accountant | Bookkeeper | US Tax Preparer"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Phone Number (Optional)
                  </label>
                  <input
                    type="text"
                    value={profileForm.senderPhone}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, senderPhone: e.target.value }))
                    }
                    placeholder="(555) 123-4567"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Default Service Focus
                  </label>
                  <select
                    value={profileForm.defaultServiceFocus}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, defaultServiceFocus: e.target.value }))
                    }
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  >
                    {Object.values(ServiceOffering).map((srv) => (
                      <option key={srv} value={srv}>
                        {srv}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Calendly / Booking Link (Optional)
                  </label>
                  <input
                    type="url"
                    value={profileForm.bookingLink}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, bookingLink: e.target.value }))
                    }
                    placeholder="https://calendly.com/asrafbookkeeping/30min"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1 sm:col-span-2">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Portfolio Website URL
                  </label>
                  <input
                    type="url"
                    value={profileForm.portfolioUrl || ""}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, portfolioUrl: e.target.value }))
                    }
                    placeholder="https://asrafbookkeeping.github.io/"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    Upwork Profile URL
                  </label>
                  <input
                    type="url"
                    value={profileForm.upworkUrl || ""}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, upworkUrl: e.target.value }))
                    }
                    placeholder="https://www.upwork.com/freelancers/asraf"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-slate-700 block">
                    LinkedIn Profile URL
                  </label>
                  <input
                    type="url"
                    value={profileForm.linkedinProfileUrl || ""}
                    onChange={(e) =>
                      setProfileForm((p) => ({ ...p, linkedinProfileUrl: e.target.value }))
                    }
                    placeholder="https://www.linkedin.com/in/md-asraf-ali-mba/"
                    className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowSenderModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2 px-5 rounded-lg text-xs transition flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {profileSavedNotice ? (
                    <>
                      <Check className="w-3.5 h-3.5" />
                      Saved &amp; Synced
                    </>
                  ) : savingProfile ? (
                    "Saving..."
                  ) : (
                    "Save Sender Profile"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DESKTOP FLOATING VOICE AGENT LAUNCHER */}
      {!showVoiceAgent && (
        <button
          type="button"
          onClick={() => setShowVoiceAgent(true)}
          className="hidden lg:inline-flex fixed bottom-5 right-5 z-40 items-center gap-2 px-4 py-2.5 rounded-full bg-slate-900 hover:bg-indigo-600 text-white text-xs font-semibold shadow-xl border border-slate-700 transition cursor-pointer"
        >
          <Mic className="w-4 h-4 text-indigo-300" />
          <span>Voice &amp; AI Agent</span>
        </button>
      )}

      {/* AI VOICE & COMMAND AGENT DRAWER */}
      <VoiceAgentDrawer
        open={showVoiceAgent}
        onClose={() => setShowVoiceAgent(false)}
        currentTab={currentTab}
        leads={leads}
        pendingNewEmailsCount={pendingNewEmailsCount}
        allTemplates={[...customTemplates, ...DEFAULT_TEMPLATES]}
        senderProfile={senderProfile}
        agentControllerRef={agentControllerRef}
        onExecuteActions={executeAgentActions}
      />

      <OfflineIndicator />

      {/* MOBILE BOTTOM NAVIGATION BAR */}
      <nav
        aria-label="Mobile Navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 bg-white/95 backdrop-blur border-t border-slate-200 z-40 grid grid-cols-6 pb-[env(safe-area-inset-bottom)]"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = currentTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => switchTab(item.id)}
              className={`h-14 flex flex-col items-center justify-center gap-0.5 px-0.5 text-[10px] font-medium whitespace-nowrap transition cursor-pointer ${
                isActive ? "text-indigo-600 font-semibold" : "text-slate-500 hover:text-slate-800"
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{item.mobileLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );

  if (!mapsApiKey) {
    return appShell;
  }

  return (
    <APIProvider
      apiKey={mapsApiKey}
      libraries={["places", "marker"]}
      language="en"
      region="US"
    >
      {appShell}
    </APIProvider>
  );
}
