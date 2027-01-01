export type AgentTab = "search" | "pipeline" | "outreach" | "job_mail" | "templates" | "analytics";

export type AgentVoiceName = "Kore" | "Puck" | "Zephyr" | "Charon" | "Fenrir";

export type AgentOutreachSection =
  | "email_subject"
  | "email_body"
  | "email_full"
  | "linkedin"
  | "contact_form"
  | "facebook_dm"
  | "instagram_dm"
  | "sms";

export type AgentAction =
  | {
      type: "navigate_tab";
      tab: AgentTab;
    }
  | {
      type: "search_leads";
      specialty?: string;
      city?: string;
      state?: string;
      customQuery?: string;
      searchDepth?: "standard" | "deep";
      onlySmallBusinesses?: boolean;
      runSearch?: boolean;
    }
  | {
      type: "search_save";
      mode:
        | "save_all"
        | "save_with_email"
        | "save_top_n"
        | "save_matching"
        | "enrich_search_results";
      limit?: number;
      companyQuery?: string;
      openInOutreach?: boolean;
    }
  | {
      type: "pipeline_filter";
      emailSection?: "all" | "email_found" | "no_email";
      smartView?:
        | "all"
        | "ready_email"
        | "free_channels"
        | "needs_intel"
        | "sent_replied"
        | "booked_won";
      intelFilter?:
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
        | "complete";
      filterSpecialty?: string;
      filterCity?: string;
      filterStatus?: string;
      searchQuery?: string;
    }
  | {
      type: "pipeline_scan";
      mode: "start_auto_scan" | "stop_scan" | "update_email_found";
    }
  | {
      type: "pipeline_bulk";
      bulkMode:
        | "mark_status"
        | "export_csv"
        | "sync_cloud"
        | "delete_not_interested";
      targetStatus?: string;
      filterSpecialty?: string;
      filterCity?: string;
      filterCurrentStatus?: string;
      onlyWithEmail?: boolean;
      limit?: number;
    }
  | {
      type: "update_lead";
      leadId?: string;
      companyQuery?: string;
      status?: string;
      notes?: string;
      ownerName?: string;
      email?: string;
      monthlyRetainerValue?: number;
      openInOutreach?: boolean;
    }
  | {
      type: "batch_load_outreach";
      specialty?: string;
      city?: string;
      status?: string;
      requireEmail?: boolean;
      limit?: number;
    }
  | {
      type: "outreach_configure";
      studioMode?: "desk" | "tracker" | "replies" | "proof_kit";
      activeChannel?:
        | "email"
        | "contact_form"
        | "facebook_dm"
        | "instagram_dm"
        | "phone_sms"
        | "linkedin";
      sequenceStep?: "day1" | "day3" | "day7" | "day14";
      pitchStyle?: "diagnostic" | "proof_led" | "ultra_short";
      templateId?: string;
      includePortfolio?: boolean;
      includeUpwork?: boolean;
      includeCalendly?: boolean;
      rebuildDraft?: boolean;
    }
  | {
      type: "outreach_lead_action";
      actionMode:
        | "enrich_active_lead"
        | "next_lead"
        | "prev_lead"
        | "load_due_followups"
        | "mark_sent"
        | "mark_replied"
        | "mark_booked"
        | "copy_active_channel";
    }
  | {
      type: "outreach_rewrite";
      section: AgentOutreachSection;
      updatedSubject?: string;
      updatedBody?: string;
      updatedText?: string;
      summaryNote?: string;
    }
  | {
      type: "prepare_send_email";
      leadId?: string;
      companyQuery?: string;
      toEmail?: string;
      subject?: string;
      body?: string;
    }
  | {
      type: "save_template";
      mode: "create" | "update";
      templateId?: string;
      name: string;
      subject: string;
      emailBody: string;
      linkedinMessage?: string;
      specialtyFocus?: string;
      serviceFocus?: string;
      description?: string;
    }
  | {
      type: "delete_template";
      templateId?: string;
      templateNameQuery?: string;
    }
  | {
      type: "update_sender_profile";
      senderName?: string;
      senderEmail?: string;
      firmName?: string;
      senderTitle?: string;
      senderPhone?: string;
      bookingLink?: string;
      portfolioUrl?: string;
      upworkUrl?: string;
      linkedinProfileUrl?: string;
    }
  | {
      type: "answer_only";
    };

export interface PendingEmailSendRequest {
  leadId?: string;
  companyName: string;
  ownerName?: string;
  toEmail: string;
  subject: string;
  body: string;
}

export interface AgentLeadSnapshot {
  id: string;
  companyName: string;
  ownerName: string;
  email: string;
  city: string;
  state: string;
  specialty: string;
  status: string;
  bookkeepingSystem?: string;
  website?: string;
}

export interface AgentOutreachSnapshot {
  studioMode: string;
  activeChannel: string;
  sequenceStep: string;
  pitchStyle: string;
  includePortfolio: boolean;
  includeUpwork: boolean;
  includeCalendly: boolean;
  selectedTemplateId?: string;
  selectedTemplateName?: string;
  queueCount?: number;
  activeLead: AgentLeadSnapshot | null;
  emailSubject: string;
  emailBody: string;
  linkedinDraft: string;
  contactFormSubject: string;
  contactFormBody: string;
  facebookDmText: string;
  instagramDmText: string;
  smsDraftText: string;
}

export interface AgentSearchSnapshot {
  specialty: string;
  city: string;
  state: string;
  searchDepth: "standard" | "deep";
  onlySmallBusinesses: boolean;
  resultsCount: number;
  resultsWithEmailCount?: number;
  sampleResults?: Array<{
    companyName: string;
    city: string;
    specialty: string;
    hasEmail: boolean;
  }>;
}

export interface AgentPipelineSnapshot {
  totalLeads: number;
  emailFoundCount: number;
  noEmailCount: number;
  emailSection: "all" | "email_found" | "no_email";
  smartView: string;
  autoScanRunning: boolean;
  pendingNewEmailsCount: number;
}

export interface AgentController {
  runSearchAction?: (
    action: Extract<AgentAction, { type: "search_leads" }>
  ) => string | Promise<string>;
  runSearchSaveAction?: (
    action: Extract<AgentAction, { type: "search_save" }>
  ) => string | Promise<string>;
  getSearchSnapshot?: () => AgentSearchSnapshot;
  runPipelineFilterAction?: (
    action: Extract<AgentAction, { type: "pipeline_filter" }>
  ) => string;
  runPipelineScanAction?: (
    action: Extract<AgentAction, { type: "pipeline_scan" }>
  ) => string | Promise<string>;
  runPipelineBulkAction?: (
    action: Extract<AgentAction, { type: "pipeline_bulk" }>
  ) => string | Promise<string>;
  getPipelineSnapshot?: () => Partial<AgentPipelineSnapshot>;
  runOutreachConfigureAction?: (
    action: Extract<AgentAction, { type: "outreach_configure" }>
  ) => string | Promise<string>;
  runOutreachLeadAction?: (
    action: Extract<AgentAction, { type: "outreach_lead_action" }>
  ) => string | Promise<string>;
  runOutreachRewriteAction?: (
    action: Extract<AgentAction, { type: "outreach_rewrite" }>
  ) => string | Promise<string>;
  getOutreachSnapshot?: () => AgentOutreachSnapshot;
  openSendEmailConfirm?: (req: PendingEmailSendRequest) => void;
}
