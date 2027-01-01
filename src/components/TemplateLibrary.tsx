import React, { useMemo, useRef, useState } from "react";
import {
  Template,
  ConstructionSpecialty,
  ServiceOffering,
  INDUSTRY_GROUPS,
  Lead,
  LeadStatus,
  SenderProfile,
} from "../types";
import { DEFAULT_TEMPLATES } from "../data/templates";
import {
  analyzeEmailDeliverability,
  optimizeDraftForInbox,
  parseSubjectAndBody,
} from "../utils/deliverability";
import { isRealOwnerName } from "../utils/leadIntel";
import { ASRAF_DEFAULT_LINKS } from "../utils/outreachChannels";
import {
  Plus,
  Trash2,
  Mail,
  MessageSquare,
  Pencil,
  Copy,
  Check,
  X,
  Search,
  Eye,
  Code2,
  Send,
  Sparkles,
  Wand2,
  Upload,
  Download,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

interface TemplateLibraryProps {
  customTemplates: Template[];
  savedLeads?: Lead[];
  senderProfile?: SenderProfile;
  onUseInOutreach?: (templateId: string) => void;
  onAddTemplate: (temp: Template) => Promise<void> | void;
  onUpdateTemplate?: (temp: Template) => Promise<void> | void;
  onRemoveTemplate: (id: string) => Promise<void> | void;
}

const VARIABLE_TOKENS: Array<{ token: string; label: string }> = [
  { token: "{ownerName}", label: "Owner First Name" },
  { token: "{companyName}", label: "Company Name" },
  { token: "{city}", label: "City" },
  { token: "{state}", label: "State" },
  { token: "{specialty}", label: "Industry" },
  { token: "{bookkeepingSystem}", label: "Accounting/POS" },
  { token: "{serviceFocus}", label: "Service Focus" },
  { token: "{senderName}", label: "Sender Name" },
  { token: "{firmName}", label: "Firm Name" },
  { token: "{senderTitle}", label: "Sender Title" },
  { token: "{senderEmail}", label: "Sender Email" },
  { token: "{senderPhone}", label: "Sender Phone" },
  { token: "{bookingLink}", label: "Booking Link" },
  { token: "{portfolioUrl}", label: "Portfolio URL" },
];

const DEFAULT_SAMPLE_PROFILE: SenderProfile = {
  senderName: "Md Asraf Ali, MBA",
  senderEmail: ASRAF_DEFAULT_LINKS.email,
  firmName: "Asraf Bookkeeping",
  senderTitle: "QuickBooks Online Advanced Certified ProAdvisor",
  senderPhone: "",
  bookingLink: ASRAF_DEFAULT_LINKS.calendlyUrl,
  portfolioUrl: ASRAF_DEFAULT_LINKS.portfolioUrl,
  upworkUrl: ASRAF_DEFAULT_LINKS.upworkUrl,
  linkedinProfileUrl: ASRAF_DEFAULT_LINKS.linkedinUrl,
  defaultServiceFocus: ServiceOffering.BOOKKEEPING,
};

function createSampleLead(specialty?: ConstructionSpecialty): Lead {
  return {
    id: "sample_preview_lead",
    companyName: "Suncoast Builders & Remodeling",
    ownerName: "David Miller",
    ownerTitle: "Owner",
    email: "david@suncoastbuilders.example",
    phone: "(407) 555-0192",
    city: "Orlando",
    state: "FL",
    specialty: specialty || ConstructionSpecialty.GENERAL_CONTRACTOR,
    employeeCount: 12,
    estimatedRevenue: "$1.8M",
    bookkeepingSystem: "QuickBooks Online",
    painPoints: [
      "Monthly bank & credit card reconciliation backlog",
      "Per-job labor & subcontractor cost visibility",
    ],
    saved: true,
    status: LeadStatus.DRAFT,
    createdAt: new Date().toISOString(),
  };
}

function renderTemplateText(
  rawText: string,
  lead: Lead,
  senderProfile: SenderProfile,
  serviceFocusFallback?: string
): string {
  if (!rawText) return "";
  const safeFirst = isRealOwnerName(lead.ownerName)
    ? lead.ownerName.trim().split(/\s+/)[0]
    : `${lead.companyName} Team`;
  const sName = senderProfile.senderName || DEFAULT_SAMPLE_PROFILE.senderName;
  const fName = senderProfile.firmName || DEFAULT_SAMPLE_PROFILE.firmName;
  const sTitle = senderProfile.senderTitle || DEFAULT_SAMPLE_PROFILE.senderTitle;
  const sEmail = senderProfile.senderEmail || DEFAULT_SAMPLE_PROFILE.senderEmail;
  const sPhone = senderProfile.senderPhone || "";
  const bookingLink = senderProfile.bookingLink || ASRAF_DEFAULT_LINKS.calendlyUrl;
  const portfolioUrl = senderProfile.portfolioUrl || ASRAF_DEFAULT_LINKS.portfolioUrl;
  const upworkUrl = senderProfile.upworkUrl || ASRAF_DEFAULT_LINKS.upworkUrl;

  return rawText
    .replace(
      /\{\{?(?:ownerFirstName|owner_first_name|first_name|firstName|ownerName|owner_name)\}\}?/gi,
      safeFirst
    )
    .replace(/\{\{?(?:companyName|company_name)\}\}?/gi, lead.companyName)
    .replace(/\{\{?city\}\}?/gi, lead.city || "your area")
    .replace(/\{\{?state\}\}?/gi, lead.state || "US")
    .replace(/\{\{?specialty\}\}?/gi, lead.specialty)
    .replace(
      /\{\{?(?:serviceFocus|service_focus)\}\}?/gi,
      lead.serviceFocus || serviceFocusFallback || senderProfile.defaultServiceFocus || ServiceOffering.BOOKKEEPING
    )
    .replace(
      /\{\{?(?:bookkeepingSystem|bookkeeping_system)\}\}?/gi,
      lead.bookkeepingSystem || "QuickBooks Online"
    )
    .replace(
      /\{\{?(?:painPoint|pain_point)\}\}?/gi,
      lead.painPoints?.[0] || "monthly bank reconciliations and clean financials"
    )
    .replace(/\[Your Name\]|\{\{?(?:senderName|sender_name)\}\}?/gi, sName)
    .replace(/\[Your Bookkeeping Business\]|\{\{?(?:firmName|firm_name)\}\}?/gi, fName)
    .replace(/\{\{?(?:senderTitle|sender_title)\}\}?/gi, sTitle)
    .replace(/\{\{?(?:senderEmail|sender_email)\}\}?/gi, sEmail)
    .replace(/\{\{?(?:senderPhone|sender_phone)\}\}?/gi, sPhone)
    .replace(/\{\{?(?:bookingLink|booking_link)\}\}?/gi, bookingLink)
    .replace(/\{\{?(?:portfolioUrl|portfolio_url)\}\}?/gi, portfolioUrl)
    .replace(/\{\{?(?:upworkUrl|upwork_url)\}\}?/gi, upworkUrl)
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function TemplateLibrary({
  customTemplates,
  savedLeads = [],
  senderProfile,
  onUseInOutreach,
  onAddTemplate,
  onUpdateTemplate,
  onRemoveTemplate,
}: TemplateLibraryProps) {
  const activeSender = senderProfile || DEFAULT_SAMPLE_PROFILE;

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [emailBody, setEmailBody] = useState("");
  const [linkedinMessage, setLinkedinMessage] = useState("");
  const [specialtyFocus, setSpecialtyFocus] = useState<ConstructionSpecialty | "None">("None");
  const [serviceFocus, setServiceFocus] = useState<string>(
    activeSender.defaultServiceFocus || ServiceOffering.FULL_SUITE
  );
  const [description, setDescription] = useState("");

  // Search, Filters & Preview Controls
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<"all" | "builtin" | "custom">("all");
  const [industryFilter, setIndustryFilter] = useState<string>("All");
  const [serviceFilter, setServiceFilter] = useState<string>("All");
  const [previewMode, setPreviewMode] = useState<"raw" | "live">("raw");
  const [selectedPreviewLeadId, setSelectedPreviewLeadId] = useState<string>("sample");
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});

  // Form Helpers
  const [saving, setSaving] = useState(false);
  const [aiPolishing, setAiPolishing] = useState(false);
  const [importingJson, setImportingJson] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; tone: "success" | "error" } | null>(null);

  const [activeField, setActiveField] = useState<"subject" | "emailBody" | "linkedinMessage">(
    "emailBody"
  );
  const subjectInputRef = useRef<HTMLInputElement | null>(null);
  const bodyTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const linkedinTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  const allTemplates = useMemo(
    () => [...customTemplates, ...DEFAULT_TEMPLATES],
    [customTemplates]
  );

  // Rank saved leads with owner name & email first for clean preview selection
  const previewableLeads = useMemo(() => {
    return [...savedLeads]
      .sort((a, b) => {
        const scoreA = (a.email?.trim() ? 2 : 0) + (isRealOwnerName(a.ownerName) ? 1 : 0);
        const scoreB = (b.email?.trim() ? 2 : 0) + (isRealOwnerName(b.ownerName) ? 1 : 0);
        return scoreB - scoreA;
      })
      .slice(0, 60);
  }, [savedLeads]);

  const activePreviewLead = useMemo(() => {
    if (selectedPreviewLeadId !== "sample") {
      const found = savedLeads.find((l) => l.id === selectedPreviewLeadId);
      if (found) return found;
    }
    return createSampleLead(
      specialtyFocus !== "None"
        ? specialtyFocus
        : industryFilter !== "All"
          ? (industryFilter as ConstructionSpecialty)
          : undefined
    );
  }, [selectedPreviewLeadId, savedLeads, specialtyFocus, industryFilter]);

  const filteredTemplates = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allTemplates.filter((temp) => {
      if (sourceFilter === "builtin" && !temp.isDefault) return false;
      if (sourceFilter === "custom" && temp.isDefault) return false;
      if (industryFilter !== "All" && temp.specialtyFocus !== industryFilter) return false;
      if (serviceFilter !== "All" && temp.serviceFocus !== serviceFilter) return false;
      if (q) {
        const haystack = [
          temp.name,
          temp.subject,
          temp.emailBody,
          temp.description,
          temp.specialtyFocus || "",
          temp.serviceFocus || "",
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allTemplates, searchQuery, sourceFilter, industryFilter, serviceFilter]);

  // Precompute deliverability reports for each visible template
  const templateAnalysisMap = useMemo(() => {
    const map = new Map<
      string,
      {
        renderedSubject: string;
        renderedBody: string;
        renderedLinkedin: string;
        score: number;
        grade: string;
        wordCount: number;
      }
    >();

    for (const temp of filteredTemplates) {
      const sampleForTemp =
        selectedPreviewLeadId !== "sample"
          ? activePreviewLead
          : createSampleLead(temp.specialtyFocus);
      const renderedSubject = renderTemplateText(
        temp.subject,
        sampleForTemp,
        activeSender,
        temp.serviceFocus
      );
      const renderedBody = renderTemplateText(
        temp.emailBody,
        sampleForTemp,
        activeSender,
        temp.serviceFocus
      );
      const renderedLinkedin = renderTemplateText(
        temp.linkedinMessage || "",
        sampleForTemp,
        activeSender,
        temp.serviceFocus
      );
      const report = analyzeEmailDeliverability(
        `Subject: ${renderedSubject}\n\n${renderedBody}`,
        sampleForTemp.email,
        activeSender
      );
      map.set(temp.id, {
        renderedSubject,
        renderedBody,
        renderedLinkedin,
        score: report.score,
        grade: report.grade,
        wordCount: report.wordCount,
      });
    }
    return map;
  }, [filteredTemplates, selectedPreviewLeadId, activePreviewLead, activeSender]);

  // Live editor deliverability check
  const editorReport = useMemo(() => {
    const previewLead =
      selectedPreviewLeadId !== "sample"
        ? activePreviewLead
        : createSampleLead(specialtyFocus !== "None" ? specialtyFocus : undefined);
    const rSubj = renderTemplateText(subject || "Quick question", previewLead, activeSender, serviceFocus);
    const rBody = renderTemplateText(emailBody || "", previewLead, activeSender, serviceFocus);
    return analyzeEmailDeliverability(
      `Subject: ${rSubj}\n\n${rBody}`,
      previewLead.email,
      activeSender
    );
  }, [subject, emailBody, selectedPreviewLeadId, activePreviewLead, specialtyFocus, activeSender, serviceFocus]);

  const showToast = (text: string, tone: "success" | "error" = "success") => {
    setNotice({ text, tone });
    setTimeout(() => setNotice(null), 4000);
  };

  const resetForm = () => {
    setShowForm(false);
    setEditingId(null);
    setName("");
    setSubject("");
    setEmailBody("");
    setLinkedinMessage("");
    setSpecialtyFocus("None");
    setServiceFocus(activeSender.defaultServiceFocus || ServiceOffering.FULL_SUITE);
    setDescription("");
  };

  const openCreateForm = () => {
    resetForm();
    setShowForm(true);
  };

  const openEditForm = (temp: Template) => {
    setEditingId(temp.id);
    setName(temp.name);
    setSubject(temp.subject);
    setEmailBody(temp.emailBody);
    setLinkedinMessage(temp.linkedinMessage || "");
    setSpecialtyFocus(temp.specialtyFocus || "None");
    setServiceFocus(temp.serviceFocus || ServiceOffering.FULL_SUITE);
    setDescription(temp.description || "");
    setShowForm(true);
  };

  const openDuplicateForm = (temp: Template) => {
    setEditingId(null);
    setName(`${temp.name} (Custom)`);
    setSubject(temp.subject);
    setEmailBody(temp.emailBody);
    setLinkedinMessage(temp.linkedinMessage || "");
    setSpecialtyFocus(temp.specialtyFocus || "None");
    setServiceFocus(temp.serviceFocus || ServiceOffering.FULL_SUITE);
    setDescription(temp.description || "");
    setShowForm(true);
  };

  const insertTokenAtCursor = (token: string) => {
    const insertInto = (
      currentValue: string,
      setter: (val: string) => void,
      el: HTMLInputElement | HTMLTextAreaElement | null
    ) => {
      if (!el) {
        setter(currentValue ? `${currentValue} ${token}` : token);
        return;
      }
      const start = typeof el.selectionStart === "number" ? el.selectionStart : currentValue.length;
      const end = typeof el.selectionEnd === "number" ? el.selectionEnd : currentValue.length;
      const updated = currentValue.slice(0, start) + token + currentValue.slice(end);
      setter(updated);
      requestAnimationFrame(() => {
        el.focus();
        const cursorPos = start + token.length;
        try {
          el.setSelectionRange(cursorPos, cursorPos);
        } catch {
          // ignore selection issues on unsupported inputs
        }
      });
    };

    if (activeField === "subject") {
      insertInto(subject, setSubject, subjectInputRef.current);
    } else if (activeField === "linkedinMessage") {
      insertInto(linkedinMessage, setLinkedinMessage, linkedinTextareaRef.current);
    } else {
      insertInto(emailBody, setEmailBody, bodyTextareaRef.current);
    }
  };

  const handleOptimizeEditor = () => {
    if (!subject.trim() && !emailBody.trim()) {
      showToast("Write a subject and body first so Inbox Optimizer can clean spam triggers.", "error");
      return;
    }
    const combined = `Subject: ${subject.trim()}\n\n${emailBody.trim()}`;
    const optimized = optimizeDraftForInbox(combined);
    const parsed = parseSubjectAndBody(optimized);
    if (parsed.subject) setSubject(parsed.subject);
    if (parsed.body) setEmailBody(parsed.body);
    showToast("Optimized phrasing & punctuation for primary inbox deliverability.");
  };

  const handleAiPolishEditor = async () => {
    setAiPolishing(true);
    try {
      const targetSpecialty =
        specialtyFocus !== "None"
          ? specialtyFocus
          : ConstructionSpecialty.GENERAL_CONTRACTOR;
      const matchingLead =
        savedLeads.find((l) => l.specialty === targetSpecialty) ||
        createSampleLead(targetSpecialty);

      const tempDraft: Template = {
        id: editingId || "draft_preview",
        name: name.trim() || `${targetSpecialty} Outreach Hook`,
        subject:
          subject.trim() || "QuickBooks reconciliation question for {companyName}",
        emailBody:
          emailBody.trim() ||
          `Hi {ownerName},\n\nI have US tax firm experience and currently work under an Enrolled Agent (EA). I work with {specialty} businesses in {city} on ${serviceFocus}, payroll/payroll tax (941, W-2, 1099-NEC), and US tax return prep (Forms 1040, 1065, 1120, 1120-S) from your documents.\n\nOpen to a brief 15-minute diagnostic look at your {bookkeepingSystem} setup? If you already have bookkeeping covered well, no worries, just let me know and I won't follow up.\n\nBest regards,\n{senderName}\n{senderTitle} | {firmName}\n{senderEmail}`,
        linkedinMessage:
          linkedinMessage.trim() ||
          `Hi {ownerName}, saw {companyName} in {city}. I help {specialty} owners keep QBO reconciled cleanly. Let's connect.`,
        specialtyFocus: specialtyFocus === "None" ? undefined : specialtyFocus,
        serviceFocus,
        isDefault: false,
        description: description.trim() || "Custom hook",
      };

      const res = await fetch("/api/outreach/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          lead: matchingLead,
          template: tempDraft,
          senderProfile: activeSender,
          serviceFocus,
        }),
      });
      if (!res.ok) {
        throw new Error("AI generation unavailable");
      }
      const data = await res.json();
      if (data.emailDraft) {
        const parsed = parseSubjectAndBody(String(data.emailDraft));
        // Convert literal sample lead strings back into reusable template variables
        const retokenize = (txt: string) => {
          let out = txt;
          const leadFirst = isRealOwnerName(matchingLead.ownerName)
            ? matchingLead.ownerName.trim().split(/\s+/)[0]
            : "";
          if (leadFirst && leadFirst.length >= 3) {
            out = out.replace(new RegExp(`\\b${leadFirst.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"), "{ownerName}");
          }
          if (matchingLead.companyName) {
            out = out.replace(
              new RegExp(matchingLead.companyName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
              "{companyName}"
            );
          }
          if (matchingLead.city && matchingLead.city.length >= 3) {
            out = out.replace(
              new RegExp(`\\b${matchingLead.city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "g"),
              "{city}"
            );
          }
          if (activeSender.senderName) {
            out = out.replace(
              new RegExp(activeSender.senderName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
              "{senderName}"
            );
          }
          if (activeSender.firmName) {
            out = out.replace(
              new RegExp(activeSender.firmName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"),
              "{firmName}"
            );
          }
          if (activeSender.senderEmail) {
            out = out.replace(
              new RegExp(activeSender.senderEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"),
              "{senderEmail}"
            );
          }
          return out;
        };

        if (parsed.subject) setSubject(retokenize(parsed.subject));
        if (parsed.body) setEmailBody(retokenize(parsed.body));
        if (data.linkedinDraft) setLinkedinMessage(retokenize(String(data.linkedinDraft)));
        if (!name.trim()) {
          setName(`${targetSpecialty}: AI-Polished Bookkeeping Hook`);
        }
        showToast("Generated & tokenized hook draft. Review variables before saving.");
      }
    } catch {
      showToast("AI polish could not connect right now. Check connection and try again.", "error");
    } finally {
      setAiPolishing(false);
    }
  };

  const handleSubmitTemplate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !subject.trim() || !emailBody.trim()) return;
    setSaving(true);
    try {
      const payload: Template = {
        id: editingId || `template_${Date.now()}`,
        name: name.trim(),
        subject: subject.trim(),
        emailBody: emailBody.trim(),
        linkedinMessage: linkedinMessage.trim(),
        specialtyFocus: specialtyFocus === "None" ? undefined : specialtyFocus,
        serviceFocus: serviceFocus || undefined,
        isDefault: false,
        description:
          description.trim() ||
          "Custom outreach template for QBO/Xero bookkeeping, cleanup & reconciliation.",
      };

      if (editingId && onUpdateTemplate) {
        await onUpdateTemplate(payload);
        showToast(`Updated "${payload.name}" and synced to cloud.`);
      } else {
        await onAddTemplate(payload);
        showToast(`Saved "${payload.name}" to your synced Hook Library.`);
      }
      resetForm();
    } catch {
      showToast("Could not save template right now. Check connection and try again.", "error");
    } finally {
      setSaving(false);
    }
  };

  const handleCopyTemplate = async (temp: Template) => {
    const analysis = templateAnalysisMap.get(temp.id);
    const subj =
      previewMode === "live" && analysis ? analysis.renderedSubject : temp.subject;
    const body =
      previewMode === "live" && analysis ? analysis.renderedBody : temp.emailBody;
    const content = `Subject: ${subj}\n\n${body}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(content);
      } else {
        throw new Error("clipboard_unavailable");
      }
    } catch {
      try {
        const ta = document.createElement("textarea");
        ta.value = content;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      } catch {
        showToast("Unable to copy template. Please select text manually.", "error");
        return;
      }
    }
    setCopiedId(temp.id);
    setTimeout(() => setCopiedId((prev) => (prev === temp.id ? null : prev)), 1800);
  };

  const handleConfirmDelete = async (temp: Template) => {
    try {
      await onRemoveTemplate(temp.id);
      setConfirmDeleteId(null);
      if (editingId === temp.id) resetForm();
      showToast(`Deleted "${temp.name}".`);
    } catch {
      showToast("Unable to delete template right now.", "error");
    }
  };

  const handleExportCustomTemplates = () => {
    if (customTemplates.length === 0) {
      showToast("No custom templates to export yet. Clone or create one first.", "error");
      return;
    }
    const payload = JSON.stringify(customTemplates, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `hook-library-custom-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast(`Exported ${customTemplates.length} custom hook(s) to JSON.`);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingJson(true);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const list = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.templates)
          ? parsed.templates
          : null;
      if (!list) {
        throw new Error("Expected a JSON array of templates.");
      }

      let importedCount = 0;
      for (let i = 0; i < list.length; i += 1) {
        const item = list[i];
        if (
          !item ||
          typeof item.name !== "string" ||
          typeof item.subject !== "string" ||
          typeof item.emailBody !== "string"
        ) {
          continue;
        }
        const safeSpecialty = Object.values(ConstructionSpecialty).includes(
          item.specialtyFocus
        )
          ? (item.specialtyFocus as ConstructionSpecialty)
          : undefined;
        const cleanTemplate: Template = {
          id: `template_imp_${Date.now()}_${i}`,
          name: item.name.trim().slice(0, 140),
          subject: item.subject.trim().slice(0, 220),
          emailBody: item.emailBody.trim(),
          linkedinMessage:
            typeof item.linkedinMessage === "string" ? item.linkedinMessage.trim() : "",
          specialtyFocus: safeSpecialty,
          serviceFocus:
            typeof item.serviceFocus === "string" && item.serviceFocus.trim()
              ? item.serviceFocus.trim()
              : undefined,
          isDefault: false,
          description:
            typeof item.description === "string" && item.description.trim()
              ? item.description.trim()
              : "Imported custom outreach hook.",
        };
        await onAddTemplate(cleanTemplate);
        importedCount += 1;
      }

      if (importedCount === 0) {
        showToast("No valid templates found in that JSON file.", "error");
      } else {
        showToast(`Imported & synced ${importedCount} custom hook(s).`);
      }
    } catch {
      showToast("Invalid JSON file. Make sure it contains template objects with name, subject, and emailBody.", "error");
    } finally {
      setImportingJson(false);
      e.target.value = "";
    }
  };

  const clearFilters = () => {
    setSearchQuery("");
    setSourceFilter("all");
    setIndustryFilter("All");
    setServiceFilter("All");
  };

  const isFiltered =
    Boolean(searchQuery.trim()) ||
    sourceFilter !== "all" ||
    industryFilter !== "All" ||
    serviceFilter !== "All";

  return (
    <div className="space-y-6" id="template-library-view">
      {/* HEADER */}
      <div className="flex flex-col lg:flex-row justify-between items-start lg:items-end gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            QBO Bookkeeping &amp; Outreach Hook Library
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Browse {DEFAULT_TEMPLATES.length} industry-specific built-in hooks and{" "}
            {customTemplates.length} custom synced hooks. Preview them with real saved leads,
            check inbox deliverability scores, and send straight to the Outreach Pitch Desk.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={importInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importInputRef.current?.click()}
            disabled={importingJson}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-2 px-3 rounded-lg transition flex items-center gap-1.5 text-xs cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5 text-slate-500" />
            {importingJson ? "Importing..." : "Import JSON"}
          </button>

          <button
            type="button"
            onClick={handleExportCustomTemplates}
            className="bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold py-2 px-3 rounded-lg transition flex items-center gap-1.5 text-xs cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            Export Custom ({customTemplates.length})
          </button>

          <button
            onClick={() => (showForm ? resetForm() : openCreateForm())}
            type="button"
            className="bg-slate-900 hover:bg-slate-800 text-white font-semibold py-2 px-4 rounded-lg transition flex items-center gap-2 text-xs cursor-pointer whitespace-nowrap"
          >
            {showForm ? (
              <X className="w-3.5 h-3.5" />
            ) : (
              <Plus className="w-3.5 h-3.5 text-indigo-400" />
            )}
            {showForm ? "Close Editor" : "New Hook"}
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-2.5 text-xs font-medium flex items-center justify-between gap-2 ${
            notice.tone === "error"
              ? "bg-rose-50 border-rose-200 text-rose-800"
              : "bg-emerald-50 border-emerald-200 text-emerald-900"
          }`}
        >
          <span className="flex items-center gap-2">
            <Check className="w-4 h-4 shrink-0" />
            <span>{notice.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="opacity-70 hover:opacity-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* CREATE / EDIT HOOK EDITOR */}
      {showForm && (
        <form
          onSubmit={handleSubmitTemplate}
          className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                {editingId ? "Edit Custom Pitch Hook" : "Create Custom Pitch Hook"}
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Click any variable button below to insert it directly into whichever field you are editing.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-xs font-semibold tabular-nums ${
                  editorReport.score >= 85
                    ? "text-emerald-700"
                    : editorReport.score >= 65
                      ? "text-amber-700"
                      : "text-rose-700"
                }`}
              >
                Inbox {editorReport.score}/100 · {editorReport.wordCount}w
              </span>

              <button
                type="button"
                onClick={handleOptimizeEditor}
                className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
              >
                <Wand2 className="w-3.5 h-3.5 text-emerald-600" />
                Optimize Inbox
              </button>

              <button
                type="button"
                onClick={handleAiPolishEditor}
                disabled={aiPolishing}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {aiPolishing ? "Drafting..." : "AI Draft / Polish"}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Hook Title *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g., Commercial GC WIP Audit Offer"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">Industry Focus</label>
              <select
                value={specialtyFocus}
                onChange={(e) =>
                  setSpecialtyFocus(e.target.value as ConstructionSpecialty | "None")
                }
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="None">All Industries (Universal)</option>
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
              <label className="text-xs font-semibold text-slate-700">Service Focus</label>
              <select
                value={serviceFocus}
                onChange={(e) => setServiceFocus(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                {Object.values(ServiceOffering).map((srv) => (
                  <option key={srv} value={srv}>
                    {srv}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-slate-700">When to Use (Note)</label>
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Short note on ideal prospects for this hook"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {/* Variable Insertion Strip */}
            <div className="md:col-span-2 bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-semibold text-slate-600">
                <span>
                  Click variable to insert into{" "}
                  <span className="text-indigo-700">
                    {activeField === "subject"
                      ? "Email Subject"
                      : activeField === "linkedinMessage"
                        ? "LinkedIn Message"
                        : "Email Body"}
                  </span>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {VARIABLE_TOKENS.map((item) => (
                  <button
                    key={item.token}
                    type="button"
                    onClick={() => insertTokenAtCursor(item.token)}
                    title={`Insert ${item.token} (${item.label})`}
                    className="px-2 py-1 text-[11px] font-mono bg-white border border-slate-200 hover:border-indigo-400 hover:text-indigo-700 rounded text-slate-700 transition cursor-pointer"
                  >
                    {item.token}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-slate-700">Email Subject *</label>
              <input
                ref={subjectInputRef}
                type="text"
                required
                value={subject}
                onFocus={() => setActiveField("subject")}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="QuickBooks reconciliation for {companyName} in {city}"
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-slate-700">Email Body *</label>
              <textarea
                ref={bodyTextareaRef}
                rows={7}
                required
                value={emailBody}
                onFocus={() => setActiveField("emailBody")}
                onChange={(e) => setEmailBody(e.target.value)}
                placeholder="Hi {ownerName}, ..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="space-y-1.5 md:col-span-2">
              <label className="text-xs font-semibold text-slate-700">LinkedIn Message</label>
              <textarea
                ref={linkedinTextareaRef}
                rows={3}
                value={linkedinMessage}
                onFocus={() => setActiveField("linkedinMessage")}
                onChange={(e) => setLinkedinMessage(e.target.value)}
                placeholder="Hi {ownerName}, saw {companyName} in {city}..."
                className="w-full bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            {editorReport.issues.length > 0 && (
              <div className="md:col-span-2 bg-amber-50/70 border border-amber-200 rounded-lg p-3 space-y-1">
                <p className="text-[11px] font-semibold text-amber-900">
                  Deliverability notes (previewed with lead context):
                </p>
                {editorReport.issues.slice(0, 3).map((issue, idx) => (
                  <p key={idx} className="text-xs text-amber-800">
                    • {issue.message}: <span className="text-amber-700">{issue.fixHint}</span>
                  </p>
                ))}
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={resetForm}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white font-semibold py-2 px-5 rounded-lg text-xs transition cursor-pointer"
            >
              {saving ? "Saving..." : editingId ? "Update Hook" : "Save Hook"}
            </button>
          </div>
        </form>
      )}

      {/* SEARCH, FILTER & LIVE PREVIEW TOOLBAR */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search hooks by industry, keyword, or subject..."
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 pl-9 pr-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <div className="md:col-span-3">
            <select
              value={industryFilter}
              onChange={(e) => setIndustryFilter(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
          </div>

          <div className="md:col-span-3">
            <select
              value={serviceFilter}
              onChange={(e) => setServiceFilter(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="All">All Service Focuses</option>
              {Object.values(ServiceOffering).map((srv) => (
                <option key={srv} value={srv}>
                  {srv}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2 flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
            {(
              [
                { id: "all", label: "All" },
                { id: "builtin", label: "Built-in" },
                { id: "custom", label: "Custom" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSourceFilter(tab.id)}
                className={`flex-1 py-1.5 rounded-md font-semibold transition cursor-pointer ${
                  sourceFilter === tab.id
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex items-center gap-3 text-xs text-slate-600">
            <span className="tabular-nums font-medium">
              Showing {filteredTemplates.length} of {allTemplates.length} hooks
            </span>
            {isFiltered && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-indigo-600 hover:text-indigo-800 font-semibold cursor-pointer"
              >
                Reset filters
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPreviewMode("raw")}
                className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                  previewMode === "raw"
                    ? "bg-white text-slate-900 shadow-xs"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Code2 className="w-3.5 h-3.5" />
                Variables
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode("live")}
                className={`px-2.5 py-1 rounded-md font-semibold flex items-center gap-1.5 cursor-pointer transition ${
                  previewMode === "live"
                    ? "bg-indigo-600 text-white"
                    : "text-slate-500 hover:text-slate-800"
                }`}
              >
                <Eye className="w-3.5 h-3.5" />
                Live Lead Preview
              </button>
            </div>

            {previewMode === "live" && (
              <select
                value={selectedPreviewLeadId}
                onChange={(e) => setSelectedPreviewLeadId(e.target.value)}
                className="bg-slate-50 border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs text-slate-800 max-w-[230px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="sample">Sample Lead (Auto-Matched)</option>
                {previewableLeads.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.companyName} ({l.city})
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* HOOK CARDS GRID */}
      {filteredTemplates.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-800">
            No hooks match your current filters.
          </p>
          <p className="text-xs text-slate-500">
            Clear your search or create a custom hook tailored to that industry.
          </p>
          <div className="pt-2 flex justify-center gap-2">
            <button
              type="button"
              onClick={clearFilters}
              className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer"
            >
              Clear Filters
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="px-3 py-1.5 rounded-lg bg-slate-900 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
            >
              Create Custom Hook
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {filteredTemplates.map((temp) => {
            const analysis = templateAnalysisMap.get(temp.id);
            const displaySubject =
              previewMode === "live" && analysis ? analysis.renderedSubject : temp.subject;
            const displayBody =
              previewMode === "live" && analysis ? analysis.renderedBody : temp.emailBody;
            const displayLinkedin =
              previewMode === "live" && analysis
                ? analysis.renderedLinkedin
                : temp.linkedinMessage;
            const isExpanded = Boolean(expandedCardIds[temp.id]);
            const score = analysis?.score ?? 95;
            const wordCount = analysis?.wordCount ?? 110;

            return (
              <div
                key={temp.id}
                className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex justify-between items-start gap-3">
                    <div className="min-w-0">
                      <h3 className="font-bold text-base text-slate-900">{temp.name}</h3>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 mt-1">
                        <span
                          className={
                            temp.isDefault
                              ? "text-emerald-700 font-medium"
                              : "text-indigo-700 font-medium"
                          }
                        >
                          {temp.isDefault ? "Built-in" : "Custom Synced"}
                        </span>
                        {temp.specialtyFocus && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{temp.specialtyFocus}</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold tabular-nums ${
                            score >= 85
                              ? "text-emerald-700"
                              : score >= 65
                                ? "text-amber-700"
                                : "text-rose-700"
                          }`}
                        >
                          Inbox {score}/100 · {wordCount}w
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => handleCopyTemplate(temp)}
                        type="button"
                        title={
                          previewMode === "live"
                            ? "Copy personalized Subject & Body"
                            : "Copy raw template Subject & Body"
                        }
                        className="p-1.5 text-slate-400 hover:text-indigo-700 rounded-lg transition cursor-pointer"
                      >
                        {copiedId === temp.id ? (
                          <Check className="w-4 h-4 text-emerald-600" />
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>

                      {!temp.isDefault && onUpdateTemplate ? (
                        <button
                          onClick={() => openEditForm(temp)}
                          type="button"
                          title="Edit hook"
                          className="p-1.5 text-slate-400 hover:text-indigo-700 rounded-lg transition cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                      ) : (
                        <button
                          onClick={() => openDuplicateForm(temp)}
                          type="button"
                          title="Clone & customize as new hook"
                          className="px-2 py-1 text-[11px] font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-md transition cursor-pointer"
                        >
                          Customize
                        </button>
                      )}

                      {!temp.isDefault &&
                        (confirmDeleteId === temp.id ? (
                          <div className="inline-flex items-center gap-1 ml-1">
                            <button
                              onClick={() => handleConfirmDelete(temp)}
                              type="button"
                              className="px-2 py-1 text-[11px] font-semibold bg-rose-600 hover:bg-rose-700 text-white rounded-md cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              onClick={() => setConfirmDeleteId(null)}
                              type="button"
                              className="px-1.5 py-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmDeleteId(temp.id)}
                            type="button"
                            title="Delete hook"
                            className="p-1.5 text-slate-400 hover:text-rose-600 rounded-lg transition cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        ))}
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 leading-relaxed">{temp.description}</p>

                  <div className="bg-slate-50 rounded-lg p-3 space-y-1.5 text-xs">
                    <div className="flex items-center gap-1.5 text-slate-800 font-semibold">
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{displaySubject}</span>
                    </div>
                    <p
                      className={`text-slate-600 leading-relaxed whitespace-pre-line ${
                        isExpanded ? "" : "line-clamp-4"
                      }`}
                    >
                      {displayBody}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedCardIds((prev) => ({
                          ...prev,
                          [temp.id]: !prev[temp.id],
                        }))
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 pt-0.5 cursor-pointer"
                    >
                      {isExpanded ? (
                        <>
                          <ChevronUp className="w-3 h-3" /> Show less
                        </>
                      ) : (
                        <>
                          <ChevronDown className="w-3 h-3" /> Read full hook
                        </>
                      )}
                    </button>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3">
                  {displayLinkedin ? (
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 min-w-0">
                      <MessageSquare className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span className="truncate">{displayLinkedin}</span>
                    </div>
                  ) : (
                    <span className="text-[11px] text-slate-400">No LinkedIn snippet</span>
                  )}

                  {onUseInOutreach && (
                    <button
                      type="button"
                      onClick={() => onUseInOutreach(temp.id)}
                      className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-indigo-600 text-white text-[11px] font-semibold transition cursor-pointer"
                    >
                      <Send className="w-3 h-3" />
                      Use in Outreach
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export default React.memo(TemplateLibrary);
