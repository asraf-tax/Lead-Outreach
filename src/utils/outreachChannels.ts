import { Lead, SenderProfile } from "../types";
import { hasLeadEmail, isRealOwnerName } from "./leadIntel";

export type OutreachChannelId =
  | "email"
  | "contact_form"
  | "facebook_dm"
  | "instagram_dm"
  | "phone_sms"
  | "linkedin";

export interface ChannelDescriptor {
  id: OutreachChannelId;
  label: string;
  shortLabel: string;
  ready: boolean;
  targetValue: string;
  hint: string;
}

export interface PortfolioProofSnippet {
  id: string;
  label: string;
  shortTag: string;
  line: string;
}

export const ASRAF_DEFAULT_LINKS = {
  portfolioUrl: "https://asrafbookkeeping.github.io/",
  upworkUrl: "https://www.upwork.com/freelancers/asraf",
  upworkDirectUrl: "https://www.upwork.com/freelancers/~01eb9c4b0da0563654",
  calendlyUrl: "https://calendly.com/asrafbookkeeping/30min",
  linkedinUrl: "https://www.linkedin.com/in/md-asraf-ali-mba/",
  email: "asraf.mba77@gmail.com",
};

export const ASRAF_CERTIFICATIONS = [
  "QuickBooks Online Advanced Certified ProAdvisor",
  "QuickBooks Online Certified",
  "Xero Advisor Certified",
  "A2X Certified (E-Commerce & Bookkeeping)",
  "Buildium Platform Certified (6 Modules)",
];

export const ASRAF_PROOF_SNIPPETS: PortfolioProofSnippet[] = [
  {
    id: "proof_construction",
    label: "Construction Cleanup (2,195+ Txns)",
    shortTag: "Construction",
    line: "Recently reviewed, coded, and reconciled 2,195+ uncategorized transactions for America Home Renovation Inc. and rebuilt Buildertrend/JobTread cost-code mapping in QuickBooks Online.",
  },
  {
    id: "proof_restaurant",
    label: "Restaurant Square POS Automation",
    shortTag: "Restaurant POS",
    line: "Set up automated daily Square POS sales sync into QuickBooks Online, reconciling merchant fees and net deposits while cleaning up 18 months of backlogged books in under 2 weeks.",
  },
  {
    id: "proof_escrow",
    label: "Trust & Escrow ($159k Resolved)",
    shortTag: "Reconciliation",
    line: "Resolved $159,000 in overdue escrow journal entries and brought multi-account checking & credit card reconciliations fully current for Schaffert Law Corp.",
  },
  {
    id: "proof_ar_ap",
    label: "A/R & A/P Collections Boost",
    shortTag: "A/R & A/P",
    line: "Implemented weekly A/R & A/P aging reports and payment matching in QuickBooks Online, improving client invoice collections within the very first month.",
  },
];

const SAFE_URL_CACHE = new Map<string, string>();

export function safeHttpUrl(raw?: string): string {
  if (!raw || typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const cached = SAFE_URL_CACHE.get(trimmed);
  if (cached !== undefined) return cached;

  let result = "";
  try {
    const normalized =
      trimmed.startsWith("http://") || trimmed.startsWith("https://")
        ? trimmed
        : `https://${trimmed}`;
    const parsed = new URL(normalized);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      result = parsed.toString();
    }
  } catch {
    result = "";
  }

  if (SAFE_URL_CACHE.size > 6000) {
    SAFE_URL_CACHE.clear();
  }
  SAFE_URL_CACHE.set(trimmed, result);
  return result;
}

export function isCpaOrTaxFirm(lead: Pick<Lead, "specialty" | "companyName">): boolean {
  const spec = (lead.specialty || "").toLowerCase();
  const comp = (lead.companyName || "").toLowerCase();
  return (
    spec.includes("cpa") ||
    spec.includes("accounting") ||
    spec.includes("tax") ||
    /\b(cpa|accounting|accountant|tax\s*prep|tax\s*service|tax\s*firm|enrolled\s*agent|bookkeeping\s*firm)\b/i.test(
      comp
    )
  );
}

export function getDisplayGreetingName(ownerName?: string, companyName?: string): string {
  if (isRealOwnerName(ownerName)) {
    return ownerName!.trim().split(/\s+/)[0];
  }
  const cleanCo = (companyName || "").trim();
  return cleanCo ? `${cleanCo} Team` : "there";
}

export function getDisplayFullOwnerOrFallback(ownerName?: string): string {
  return isRealOwnerName(ownerName) ? ownerName!.trim() : "Owner / General Manager";
}

export function getContactFormUrl(lead: Pick<Lead, "contactUrl" | "website">): string {
  return safeHttpUrl(lead.contactUrl) || safeHttpUrl(lead.website);
}

export function hasFreeOutreachChannel(lead: Lead): boolean {
  if (hasLeadEmail(lead) || (lead.phone && lead.phone.trim())) {
    return true;
  }
  return Boolean(
    getContactFormUrl(lead) ||
      safeHttpUrl(lead.facebookUrl) ||
      safeHttpUrl(lead.instagramUrl) ||
      safeHttpUrl(lead.linkedinUrl)
  );
}

export function getAvailableChannels(lead: Lead): ChannelDescriptor[] {
  const contactUrl = getContactFormUrl(lead);
  const fbUrl = safeHttpUrl(lead.facebookUrl);
  const igUrl = safeHttpUrl(lead.instagramUrl);
  const liUrl = safeHttpUrl(lead.linkedinUrl);
  const cleanPhone = (lead.phone || "").trim();

  return [
    {
      id: "email",
      label: "Email (Gmail / Mail App)",
      shortLabel: "Email",
      ready: hasLeadEmail(lead),
      targetValue: lead.email || "No email found yet",
      hint: "Direct 1-on-1 email from your Gmail or Mail App",
    },
    {
      id: "contact_form",
      label: "Website Contact Form",
      shortLabel: "Contact Form",
      ready: Boolean(contactUrl),
      targetValue: contactUrl || "No website listed",
      hint: "100% free. Submits straight to the owner/manager inbox via their site form",
    },
    {
      id: "facebook_dm",
      label: "Facebook Page DM",
      shortLabel: "Facebook DM",
      ready: Boolean(fbUrl),
      targetValue: fbUrl || "Search Facebook Page",
      hint: "100% free. Local owners check Facebook Messenger daily",
    },
    {
      id: "instagram_dm",
      label: "Instagram DM",
      shortLabel: "Instagram DM",
      ready: Boolean(igUrl),
      targetValue: igUrl || "No Instagram profile saved",
      hint: "100% free. Short casual DM straight to the business account",
    },
    {
      id: "phone_sms",
      label: "Phone / Free SMS / Call",
      shortLabel: "Phone / SMS",
      ready: Boolean(cleanPhone),
      targetValue: cleanPhone || "No phone listed",
      hint: "100% free. Call to get owner email or send a 1-tap text message",
    },
    {
      id: "linkedin",
      label: "LinkedIn DM / Search",
      shortLabel: "LinkedIn",
      ready: Boolean(liUrl),
      targetValue: liUrl || "1-click free People search",
      hint: "100% free. Find the owner/principal on LinkedIn and send a short note",
    },
  ];
}

export function getBestFreeChannel(lead: Lead): OutreachChannelId {
  if (hasLeadEmail(lead)) return "email";
  if (getContactFormUrl(lead)) return "contact_form";
  if (safeHttpUrl(lead.facebookUrl)) return "facebook_dm";
  if (safeHttpUrl(lead.instagramUrl)) return "instagram_dm";
  if (lead.phone && lead.phone.trim()) return "phone_sms";
  return "linkedin";
}

export function buildSmsHref(phone: string, body: string): string {
  const cleaned = phone.replace(/[^+\d]/g, "");
  if (!cleaned) return "#";
  return `sms:${cleaned}?&body=${encodeURIComponent(body)}`;
}

export function getOwnerResearchLinks(lead: Lead) {
  const company = lead.companyName || "";
  const city = lead.city || "";
  const state = lead.state || "";
  const fb = safeHttpUrl(lead.facebookUrl);
  const ig = safeHttpUrl(lead.instagramUrl);
  const li = safeHttpUrl(lead.linkedinUrl);

  return {
    googleOwnerSearch: `https://www.google.com/search?q=${encodeURIComponent(
      `"${company}" "${city}" owner OR founder OR ceo OR president OR email`
    )}`,
    linkedinPeopleSearch:
      li ||
      `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(
        `${company} ${city} owner founder`
      )}`,
    facebookSearch:
      fb ||
      `https://www.facebook.com/search/top/?q=${encodeURIComponent(`${company} ${city}`)}`,
    instagramSearch:
      ig ||
      `https://www.google.com/search?q=${encodeURIComponent(`site:instagram.com "${company}" "${city}"`)}`,
    whereeSearch: `https://www.google.com/search?q=${encodeURIComponent(`site:wheree.com "${company}" "${city}" ${state}`)}`,
    mapquestSearch: `https://www.mapquest.com/search/results?query=${encodeURIComponent(`${company} ${city} ${state}`)}`,
    dandbSearch: `https://www.google.com/search?q=${encodeURIComponent(`site:dandb.com/businessdirectory OR site:dnb.com "${company}" "${city}" ${state}`)}`,
    zillowSearch: `https://www.google.com/search?q=${encodeURIComponent(`site:zillow.com "${company}" "${city}" ${state}`)}`,
    bbbSearch: `https://www.bbb.org/search?find_text=${encodeURIComponent(company)}&find_loc=${encodeURIComponent(`${city}, ${state}`)}`,
    stateRegistry:
      safeHttpUrl(lead.directoryUrl) ||
      (state.toUpperCase() === "FL"
        ? "https://search.sunbiz.org/Inquiry/CorporationSearch/ByName"
        : `https://www.google.com/search?q=${encodeURIComponent(`"${company}" "${state}" secretary of state entity`)}`),
  };
}

export function getDirectoryLabel(directoryUrl?: string, state?: string): string {
  const lower = (directoryUrl || "").toLowerCase();
  if (lower.includes("dandb.com") || lower.includes("dnb.com")) return "D&B Directory";
  if (lower.includes("wheree.com")) return "Wheree";
  if (lower.includes("mapquest.com")) return "MapQuest";
  if (lower.includes("zillow.com")) return "Zillow";
  if (lower.includes("coldwellbanker")) return "Coldwell Banker";
  if (lower.includes("realtor.com")) return "Realtor.com";
  if (lower.includes("houzz.com")) return "Houzz";
  if (lower.includes("bbb.org")) return "BBB";
  if (lower.includes("yelp.com")) return "Yelp";
  if (lower.includes("yellowpages.com")) return "YellowPages";
  if (lower.includes("angi.com")) return "Angi";
  if (lower.includes("compass.com")) return "Compass";
  if (lower.includes("doordash.com")) return "DoorDash";
  if (lower.includes("opentable.com")) return "OpenTable";
  if (lower.includes("immirail.com")) return "Immirail";
  if (lower.includes("ailalawyer.com")) return "AILALawyer";
  if (lower.includes("sunbiz.org") || (state || "").toUpperCase() === "FL") return "Sunbiz";
  return "Directory";
}

export function getMatchedProofForSpecialty(specialty?: string): PortfolioProofSnippet {
  const specLower = (specialty || "").toLowerCase();
  if (/law|attorney|legal|esquire|immigration/.test(specLower)) {
    return ASRAF_PROOF_SNIPPETS[2]; // Trust & Escrow ($159k Resolved)
  }
  if (/contractor|roof|plumb|hvac|electr|renovat|landscap|paint|floor/.test(specLower)) {
    return ASRAF_PROOF_SNIPPETS[0]; // Construction Cleanup (2,195+ Txns)
  }
  if (/restaurant|cafe|bakery|cater|retail/.test(specLower)) {
    return ASRAF_PROOF_SNIPPETS[1]; // Restaurant Square POS Automation
  }
  return ASRAF_PROOF_SNIPPETS[3]; // A/R & A/P Collections Boost
}

export interface IndustrySoftwareStack {
  isConstruction: boolean;
  isLaw: boolean;
  isRestaurant: boolean;
  isPosService: boolean;
  isCpa: boolean;
  corePlatforms: string;
  industryTools: string;
  taxSoftware: string;
  /** Concise phrase for 1-to-1 cold emails */
  emailStackPhrase: string;
  /** Compact bookkeeping + scope wording */
  booksLabel: string;
}

export function getIndustrySoftwareStack(leadOrSpecialty: Pick<Lead, "specialty" | "companyName"> | string): IndustrySoftwareStack {
  const spec = typeof leadOrSpecialty === "string"
    ? leadOrSpecialty
    : `${leadOrSpecialty.specialty || ""} ${leadOrSpecialty.companyName || ""}`;
  const lower = spec.toLowerCase();
  const isCpa = typeof leadOrSpecialty === "string"
    ? /cpa|tax\s*firm|accounting\s*firm|bookkeeping\s*firm|enrolled\s*agent/.test(lower)
    : isCpaOrTaxFirm(leadOrSpecialty as Lead);
  const isConstruction =
    /general contractor|contractor|construct|roof|plumb|hvac|electr|renovat|remodel|landscap|lawn|paint|floor|carpentr|mason|concrete|drywall|framing|foundation|architecture|interior design/.test(lower);
  const isLaw = /law|attorney|legal|esquire|immigration|litigation|paralegal/.test(lower);
  const isRestaurant = /restaurant|cafe|coffee|bakery|cater|bistro|diner|food truck|pizzeria|bar & grill/.test(lower);
  const isPosService =
    !isRestaurant &&
    /retail|e-?commerce|shopify|amazon|salon|spa|wellness|fitness|martial arts|vet|pet|childcare|tutoring|auto repair|detailing|cleaning|photography|event/.test(lower);

  const corePlatforms = "QuickBooks Online, Xero, Wave, FreshBooks";
  const taxSoftware = "ProSeries, Drake";

  if (isCpa) {
    return {
      isConstruction: false,
      isLaw: false,
      isRestaurant: false,
      isPosService: false,
      isCpa: true,
      corePlatforms,
      industryTools: "",
      taxSoftware,
      emailStackPhrase: `${corePlatforms}, plus ${taxSoftware}`,
      booksLabel: "client bookkeeping (general & job costing)",
    };
  }
  if (isConstruction) {
    return {
      isConstruction: true,
      isLaw: false,
      isRestaurant: false,
      isPosService: false,
      isCpa: false,
      corePlatforms,
      industryTools: "Buildertrend, JobTread",
      taxSoftware,
      emailStackPhrase: `${corePlatforms} with Buildertrend/JobTread`,
      booksLabel: "general bookkeeping and job costing",
    };
  }
  if (isLaw) {
    return {
      isConstruction: false,
      isLaw: true,
      isRestaurant: false,
      isPosService: false,
      isCpa: false,
      corePlatforms,
      industryTools: "MyCase, Clio, LEAP",
      taxSoftware,
      emailStackPhrase: `${corePlatforms} with MyCase, Clio, and LEAP`,
      booksLabel: "general and trust/IOLTA bookkeeping",
    };
  }
  if (isRestaurant) {
    return {
      isConstruction: false,
      isLaw: false,
      isRestaurant: true,
      isPosService: false,
      isCpa: false,
      corePlatforms,
      industryTools: "Restaurant365, Square",
      taxSoftware,
      emailStackPhrase: `${corePlatforms} with Restaurant365 and Square`,
      booksLabel: "monthly bookkeeping and POS reconciliation",
    };
  }
  if (isPosService) {
    return {
      isConstruction: false,
      isLaw: false,
      isRestaurant: false,
      isPosService: true,
      isCpa: false,
      corePlatforms,
      industryTools: "Square",
      taxSoftware,
      emailStackPhrase: `${corePlatforms} and Square`,
      booksLabel: "monthly bookkeeping and POS reconciliation",
    };
  }
  return {
    isConstruction: false,
    isLaw: false,
    isRestaurant: false,
    isPosService: false,
    isCpa: false,
    corePlatforms,
    industryTools: "",
    taxSoftware,
    emailStackPhrase: corePlatforms,
    booksLabel: "monthly bookkeeping",
  };
}

export function buildFreeChannelMessages(
  lead: Lead,
  senderProfile: SenderProfile,
  serviceFocus: string,
  options?: {
    includePortfolio?: boolean;
    includeUpwork?: boolean;
    includeCalendly?: boolean;
  }
) {
  const hasRealOwner = isRealOwnerName(lead.ownerName);
  const firstName = hasRealOwner ? lead.ownerName.trim().split(/\s+/)[0] : "";
  const greeting = firstName ? `Hi ${firstName},` : `Hi ${lead.companyName} Team,`;
  const casualGreeting = firstName ? `Hey ${firstName}` : `Hi there`;

  const sName = senderProfile.senderName?.trim() || "Asraf";
  const fName = senderProfile.firmName?.trim() || "";
  const sTitle =
    senderProfile.senderTitle?.trim() || "Accountant | Bookkeeper | US Tax Preparer";
  const sEmail = senderProfile.senderEmail?.trim() || ASRAF_DEFAULT_LINKS.email;
  const sPhone = senderProfile.senderPhone?.trim() || "";
  const portfolioUrl =
    safeHttpUrl(senderProfile.portfolioUrl) || ASRAF_DEFAULT_LINKS.portfolioUrl;
  const upworkUrl = safeHttpUrl(senderProfile.upworkUrl) || ASRAF_DEFAULT_LINKS.upworkUrl;
  const calendlyUrl = safeHttpUrl(senderProfile.bookingLink) || ASRAF_DEFAULT_LINKS.calendlyUrl;

  const includePortfolio = options?.includePortfolio ?? true;
  const includeUpwork = options?.includeUpwork ?? false;
  const includeCalendly = options?.includeCalendly ?? false;

  const proofLinks: string[] = [];
  if (includePortfolio && portfolioUrl) proofLinks.push(`Portfolio & Case Studies: ${portfolioUrl}`);
  if (includeUpwork && upworkUrl) proofLinks.push(`Upwork Profile: ${upworkUrl}`);
  if (includeCalendly && calendlyUrl) proofLinks.push(`Book a 30-Min Diagnostic: ${calendlyUrl}`);

  const signatureLines = [
    sName,
    sTitle,
    [sEmail, sPhone].filter(Boolean).join(" · "),
    ...proofLinks,
  ]
    .filter(Boolean)
    .join("\n");

  const pain = (
    lead.painPoints?.[0] || "keeping QuickBooks Online reconciled and monthly financials audit-ready"
  ).replace(/\.$/, "");
  const isAllServices = /^all services\b/i.test(serviceFocus || "");
  const cleanService = isAllServices
    ? "full-service QuickBooks Online / Xero bookkeeping, catch-up cleanup, reconciliations, job costing, POS/e-commerce sync, A/P & A/R, year-end 1099-NEC prep"
    : (
        serviceFocus || "QuickBooks Online bookkeeping, catch-up cleanup, and monthly reconciliations"
      ).toLowerCase();
  const cleanIndustry = (lead.specialty || "local business").toLowerCase();

  const specLower = `${lead.specialty}`.toLowerCase();
  const matchedProof =
    /law|attorney|legal|esquire|immigration/.test(specLower)
      ? "Recently resolved $159,000 in overdue escrow journal entries and brought multi-account checking and credit card reconciliations current for Schaffert Law Corp."
      : /contractor|roof|plumb|hvac|electr|renovat|landscap|paint|floor/.test(specLower)
        ? "Recently reviewed & reconciled 2,195+ transactions for America Home Renovation Inc. and synced Buildertrend/JobTread cost codes into QuickBooks Online."
        : /restaurant|cafe|bakery|cater|retail/.test(specLower)
          ? "Recently cleaned up 18 months of backlogged restaurant books in under 2 weeks and automated daily Square POS sales into QuickBooks Online."
          : "Recently brought 14-18+ months of neglected records current in 2-3 weeks and set up weekly A/P & A/R tracking to improve cash collections.";

  const isCpa = isCpaOrTaxFirm(lead);
  const stack = getIndustrySoftwareStack(lead);
  const bizToolLine = stack.industryTools ? ` (${stack.industryTools})` : "";
  const softwareSummary = stack.isCpa
    ? `${stack.corePlatforms}, plus tax prep in ${stack.taxSoftware}`
    : `${stack.corePlatforms}${bizToolLine}`;

  const contactFormSubject = isCpa
    ? hasRealOwner
      ? `Client file overflow support for ${firstName} at ${lead.companyName}`
      : `Client bookkeeping & tax prep support for ${lead.companyName}`
    : stack.isConstruction
      ? hasRealOwner
        ? `General bookkeeping & job costing note for ${firstName} at ${lead.companyName}`
        : `General bookkeeping & job costing note for ${lead.companyName}`
      : hasRealOwner
        ? `Quick bookkeeping question for ${firstName} at ${lead.companyName}`
        : `Quick bookkeeping note for the ${lead.companyName} owner`;

  const contactFormBody = isCpa
    ? `${greeting}

I'm ${sName}${fName ? ` with ${fName}` : ""} (QBO & Xero Certified). I work across ${stack.corePlatforms}, plus ${stack.taxSoftware} for US tax preparation. I have experience working with a US tax firm and currently work under an Enrolled Agent (EA).

I'm not reaching out about ${lead.companyName}'s own books. I support CPA and tax firms with their clients' files: client bookkeeping and reconciliations, client payroll and payroll tax support (941, 940, W-2, 1099-NEC), and tax return preparation by filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S in ${stack.taxSoftware} from the documents you provide for your firm's review (I do not file returns directly).

${hasRealOwner ? `Would ${firstName} be open to a brief 10-minute chat or a small paid trial on one client file?` : `Could you forward this to a partner or share their best email?`}

If your team is already covered, no worries, just let me know and I won't follow up.

Best,
${signatureLines}`
    : `${greeting}

I'm ${sName}${fName ? ` with ${fName}` : ""} (QBO & Xero Certified). I have experience working with a US tax firm and currently work under an Enrolled Agent (EA). I help ${cleanIndustry} businesses in ${lead.city} with ${stack.isConstruction ? "both general bookkeeping and job costing" : cleanService} across ${softwareSummary}, plus payroll and payroll tax (941, W-2, 1099-NEC) and US personal and business tax return preparation (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S in ${stack.taxSoftware}) from your documents.

${hasRealOwner ? `Would ${firstName} be open to a quick 10-minute chat on your ${stack.isConstruction ? "general books, job costing" : lead.bookkeepingSystem || "QuickBooks Online"}, payroll, or upcoming tax prep?` : `Could you forward this to the owner or share their best email?`}

If you're already covered, no worries, just let me know and I won't follow up.

Best,
${signatureLines}`;

  const firstSenderName = sName.replace(/,.*$/, "").trim().split(/\s+/)[0] || sName;
  const displayPortfolioHost = portfolioUrl.replace(/^https?:\/\//i, "").replace(/\/+$/, "");

  const facebookDm = isCpa
    ? `${casualGreeting}, quick note for ${lead.companyName} in ${lead.city}. I work across ${stack.corePlatforms}, plus ${stack.taxSoftware}, with US tax firm experience under an EA. I help CPA and tax firms with their clients' bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your review (not direct filing). Open to a small paid trial? Portfolio: ${portfolioUrl}`
    : `${casualGreeting}, love what you're doing at ${lead.companyName} in ${lead.city}. Quick question: do you handle your ${stack.booksLabel}${bizToolLine}, payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S) in-house? I work with ${stack.corePlatforms} plus ${stack.taxSoftware} under an EA. Happy to share my portfolio (${portfolioUrl}) or a quick note if you share the owner's email.`;

  const instagramDm = isCpa
    ? `${casualGreeting}, I'm ${firstSenderName}, working under an EA with US tax firm experience across ${stack.corePlatforms} and ${stack.taxSoftware}. I help CPA and tax firms with their clients' bookkeeping, payroll/payroll tax (941/W-2), and Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S prep from provided docs for your review (${portfolioUrl}). What's the best email for a brief intro?`
    : `${casualGreeting}, big fan of ${lead.companyName} in ${lead.city}. I'm ${firstSenderName}, working under an EA with US tax firm experience. I help ${cleanIndustry} owners with ${stack.booksLabel} (${softwareSummary}), payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S) (${portfolioUrl}). What's the best email for a brief intro?`;

  const smsText = isCpa
    ? `${casualGreeting}, this is ${sName}${fName ? ` (${fName})` : ""}. Working under an EA across ${stack.corePlatforms} & ${stack.taxSoftware}, I support CPA firms with clients' bookkeeping, payroll/payroll tax (941/W-2), and Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S prep for review (${portfolioUrl}). Open to a quick chat, or best email?`
    : `${casualGreeting}, this is ${sName}${fName ? ` (${fName})` : ""}. Working under an EA, I help ${cleanIndustry} owners in ${lead.city} with ${stack.booksLabel} (${softwareSummary}), payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S) (${portfolioUrl}). Open to a quick chat, or best email?`;

  const targetPerson = hasRealOwner ? firstName : isCpa ? "a partner or managing CPA" : "the owner or general manager";
  const callAndGatekeeperScript = isCpa
    ? `--- SCENARIO A: Receptionist / Staff Answers (Get Partner Email Free) ---
"Hi, quick question. I'm ${sName}${fName ? ` with ${fName}` : ""}. I'm trying to get a brief note about client-file bookkeeping, payroll, and tax form prep support over to ${targetPerson}. What's the best email address for them, and who should I address it to?"
(Tip: Once they tell you the name & email, click Edit Contact and save it right into your pipeline.)

--- SCENARIO B: Partner / Manager Answers (30-Sec Pitch) ---
"Hi ${hasRealOwner ? firstName : "there"}, this is ${sName}${fName ? ` with ${fName}` : ""}. I have US tax firm experience, currently working under an Enrolled Agent, and work across ${stack.corePlatforms}, plus ${stack.taxSoftware}. I support firms like ${lead.companyName} with their clients' files only: client bookkeeping, payroll and payroll tax support (941, 940, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from the documents you provide for your review. I don't file returns directly. Quick question: could your team use extra hands on overflow client files?"
"I can send over my portfolio (${portfolioUrl}). What's your best email?"

--- SCENARIO C: Voicemail (18-Sec Drop) ---
"Hi ${targetPerson}, this is ${sName}${fName ? ` with ${fName}` : ""} calling for ${lead.companyName}. I work under an EA across ${stack.corePlatforms} and ${stack.taxSoftware}, helping firms with clients' bookkeeping, payroll/payroll tax (941/W-2), and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S prep for review. Portfolio is at ${displayPortfolioHost} or reach me at ${sPhone || sEmail}. Have a great day."`
    : `--- SCENARIO A: Receptionist / Staff Answers (Get Owner Name & Email Free) ---
"Hi, quick question. I'm ${sName}${fName ? ` with ${fName}` : ""}. I'm trying to get a brief ${stack.isConstruction ? "general bookkeeping, job costing" : "bookkeeping, payroll"}, and tax prep note over to ${targetPerson}. What's the best email address for them, and who should I address it to?"
(Tip: Once they tell you the name & email, click Edit Contact and save it right into your pipeline.)

--- SCENARIO B: Owner / Manager Answers (30-Sec Pitch) ---
"Hi ${hasRealOwner ? firstName : "there"}, this is ${sName}${fName ? ` with ${fName}` : ""}. I have US tax firm experience, currently working under an Enrolled Agent. I help ${cleanIndustry} owners around ${lead.city} with ${stack.isConstruction ? "both general bookkeeping and job costing" : cleanService} across ${softwareSummary}, plus payroll and payroll tax (941, W-2, 1099-NEC) and US tax return preparation (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S in ${stack.taxSoftware}) from your documents. ${matchedProof} Quick question: are your ${stack.isConstruction ? "general books, job costing" : "monthly reconciliations"}, payroll filings, and tax prep handled smoothly, or taking up too much of your own time?"
"I can send over my portfolio (${portfolioUrl}). What's your best email?"

--- SCENARIO C: Voicemail (18-Sec Drop) ---
"Hi ${targetPerson}, this is ${sName}${fName ? ` with ${fName}` : ""} calling about ${lead.companyName}. I work under an EA with US tax firm experience and help ${cleanIndustry} businesses in ${lead.city} with ${stack.booksLabel} (${softwareSummary}), payroll and payroll tax (941/W-2), plus US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S in ${stack.taxSoftware}). Case studies are at ${displayPortfolioHost} or reach me at ${sPhone || sEmail}. Have a great day."`;

  const linkedinDraft = isCpa
    ? `${casualGreeting}, saw ${lead.companyName} in ${lead.city} and wanted to connect. Working under an EA across ${stack.corePlatforms} and ${stack.taxSoftware}, I help CPA/tax firms with their clients' bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S for your review (${portfolioUrl}). Happy to connect.`
    : `${casualGreeting}, saw ${lead.companyName} in ${lead.city} and wanted to connect. Working under an EA, I help ${cleanIndustry} owners with ${stack.booksLabel} (${softwareSummary}), payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S) (${portfolioUrl}${upworkUrl ? ` | Upwork: ${upworkUrl}` : ""}). Happy to connect.`;

  return {
    greeting,
    hasRealOwner,
    contactFormSubject,
    contactFormBody,
    facebookDm,
    instagramDm,
    smsText,
    callAndGatekeeperScript,
    linkedinDraft,
  };
}

function stableLeadHash(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function pickVariant<T>(items: T[], seed: number, offset: number): T {
  const idx = Math.abs(seed + offset * 7919) % items.length;
  return items[idx];
}

export interface UniqueEmailOptions {
  step?: "day1" | "day3" | "day7" | "day14";
  style?: "diagnostic" | "proof_led" | "ultra_short";
  serviceFocus?: string;
  signOff?: string;
  variationSeed?: string;
}

export function buildUniqueShortEmail(
  lead: Lead,
  senderProfile: SenderProfile,
  options: UniqueEmailOptions = {}
): { subject: string; body: string } {
  const step = options.step || "day1";
  const style = options.style || "diagnostic";
  const hasRealOwner = isRealOwnerName(lead.ownerName);
  const firstName = hasRealOwner ? lead.ownerName.trim().split(/\s+/)[0] : "";
  const greeting = firstName ? `Hi ${firstName},` : `Hi ${lead.companyName} team,`;
  const company = (lead.companyName || "your business").trim();
  const city = (lead.city || "").trim();
  const state = (lead.state || "").trim();
  const loc = city || state || "your area";
  const industry = (lead.specialty || "local business").toLowerCase();
  const system = (lead.bookkeepingSystem || "QuickBooks Online").trim();
  const sName = senderProfile.senderName?.trim() || "Asraf";
  const sTitle =
    senderProfile.senderTitle?.trim() || "Accountant | Bookkeeper | US Tax Preparer";
  const sEmail = senderProfile.senderEmail?.trim() || ASRAF_DEFAULT_LINKS.email;
  const sPhone = senderProfile.senderPhone?.trim() || "";
  const defaultSignOff = `${sName}\n${sTitle}${sEmail ? `\n${sEmail}` : ""}${
    sPhone ? `\n${sPhone}` : ""
  }`;
  const signOff = options.signOff || defaultSignOff;

  const seedStr = `${lead.id || ""}|${company}|${city}|${step}|${style}|${options.variationSeed || ""}`;
  const seed = stableLeadHash(seedStr);

  const ratingMention =
    typeof lead.rating === "number" && lead.rating >= 4.2 && (lead.userRatingCount || 0) >= 10
      ? `Noticed ${company}'s ${lead.rating.toFixed(1)}-star reputation in ${loc}`
      : "";

  const isCpa = isCpaOrTaxFirm(lead);
  const stack = getIndustrySoftwareStack(lead);
  const toolsInline = stack.industryTools ? ` (${stack.industryTools})` : "";
  const bizSoftwareLine = `${stack.corePlatforms}${toolsInline}`;
  const taxToolsInline = ` in ${stack.taxSoftware}`;

  const shortProof = (() => {
    if (isCpa) {
      return "I have experience working with a US tax firm and currently work under an Enrolled Agent (EA).";
    }
    if (stack.isLaw) {
      return "Recently reconciled $159k in overdue trust entries for a law firm (working with MyCase, Clio, and LEAP).";
    }
    if (stack.isConstruction) {
      return "Recently cleaned up 2,195+ transactions for a US renovation contractor across general books and Buildertrend/JobTread job costing.";
    }
    if (stack.isRestaurant) {
      return "Recently automated Square POS and Restaurant365 workflows and cleared 18 months of backlog.";
    }
    if (stack.isPosService) {
      return "Recently reconciled Square POS deposits and brought 14+ months of messy books current in under 3 weeks.";
    }
    return "Recently brought 14+ months of messy books current in under 3 weeks.";
  })();

  if (step === "day3") {
    const subjects = isCpa
      ? [
          `Client file support for ${company}`,
          `Quick follow up for ${company}`,
          `Overflow help for ${company}'s clients`,
          `Checking in on ${company}`,
        ]
      : stack.isConstruction
        ? [
            `General books & job costing for ${company}`,
            `Quick follow up for ${company}`,
            `Bumping my note on ${company}`,
            `Books, job costing & tax prep for ${company}`,
          ]
        : [
            `Quick follow up for ${company}`,
            `Bumping my note on ${company}`,
            `Books, payroll & tax prep for ${company}`,
            `Checking in on ${company}`,
          ];
    const bodies = isCpa
      ? [
          `${greeting}\n\nSending a quick follow up in case my last note got buried this week.\n\nTo clarify, I'm offering support for your clients' files only: client bookkeeping across ${stack.corePlatforms}, payroll and payroll tax (941, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} from provided documents for your review (I don't file returns directly). I have US tax firm experience and currently work under an EA.\n\nOpen to a small paid trial on one client file? If your team is already covered, just reply and I won't follow up.`,
          `${greeting}\n\nJust following up on my earlier email for ${company}. If your team needs overflow help on client bookkeeping (${stack.corePlatforms}), payroll/payroll tax (941/W-2), or preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} from client documents for your review, I'd be glad to help under your process.\n\nNo pressure at all. If you're all set right now, just let me know.`,
        ]
      : [
          `${greeting}\n\nSending a quick follow up in case my last note got buried this week.\n\nI work under an EA with US tax firm experience and help ${industry} owners in ${loc} with ${stack.booksLabel} (${bizSoftwareLine}), plus payroll and payroll tax (941, W-2, 1099-NEC) and US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) from your documents.\n\nOpen to a brief 10-minute chat this week?\n\nIf you're already covered, just reply and I won't follow up.`,
          `${greeting}\n\nJust following up on my earlier email for ${company}. Alongside ${stack.booksLabel} in ${bizSoftwareLine}, I also help owners with payroll/payroll tax (941, W-2) and US personal and business tax return prep (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}), backed by US tax firm experience and working under an EA.\n\nWorth a short look before month-end or tax season gets busy? If you're all set, no worries, just let me know.`,
          `${greeting}\n\nWanted to briefly check back on ${company}. If ${stack.booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941, W-2, 1099-NEC), or US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) are on your list this quarter, I'd be glad to help.\n\nNo pressure at all. If you already have someone handling it, just let me know and I won't follow up.`,
        ];
    const closing = pickVariant(["Best,", "Thanks,", "Regards,"], seed, 11);
    return {
      subject: pickVariant(subjects, seed, 1),
      body: `${pickVariant(bodies, seed, 2)}\n\n${closing}\n${signOff}`,
    };
  }

  if (step === "day7") {
    const subjects = isCpa
      ? [
          `Extra hands for ${company}'s client files`,
          `Short note for ${company}`,
          `One quick idea for ${company}`,
        ]
      : stack.isConstruction
        ? [
            `${company} books, job costing & tax prep`,
            `Short note for ${company}`,
            `One quick idea for ${company}`,
          ]
        : [
            `${company} books and tax prep`,
            `Short note for ${company}`,
            `One quick idea for ${company}`,
          ];
    const bodies = isCpa
      ? [
          `${greeting}\n\n${shortProof} I support CPA and tax firms with their clients' bookkeeping (${stack.corePlatforms}), payroll/payroll tax (941, W-2, 1099-NEC), and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} from the documents your team provides (your firm keeps all review and filing).\n\nHappy to start with a small paid trial on one client file if helpful. If you're all set, just let me know and I won't reach out again.`,
          `${greeting}\n\nWhen client bookkeeping, payroll, and tax prep pile up at the same time, overflow support helps your staff stay focused on review and advisory. I assist strictly with client files across ${stack.corePlatforms} and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} (plus 941/W-2/1099-NEC) from provided documents, never direct filing.\n\nOpen to a quick 10-minute intro chat? If not needed right now, no worries at all.`,
        ]
      : [
          `${greeting}\n\n${shortProof} I work across ${bizSoftwareLine} and also handle payroll/payroll tax (941, W-2, 1099-NEC) plus US personal and business tax return preparation (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}), working under an EA with US tax firm experience.\n\nHappy to take a brief 10-minute look at ${company}'s setup if useful. If you're already all set, just let me know and I won't reach out again.`,
          `${greeting}\n\nMost ${industry} owners in ${loc} tell me juggling ${stack.booksLabel} (${bizSoftwareLine}), payroll (941/W-2), and tax deadlines gets busy fast. Backed by US tax firm experience and working under an EA, I handle ${stack.booksLabel}, payroll/payroll tax, and US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}).\n\nOpen to a quick intro call? If not needed right now, no worries at all.`,
        ];
    const closing = pickVariant(["Warm regards,", "Best,", "Regards,"], seed, 12);
    return {
      subject: pickVariant(subjects, seed, 3),
      body: `${pickVariant(bodies, seed, 4)}\n\n${closing}\n${signOff}`,
    };
  }

  if (step === "day14") {
    const subjects = [
      `Closing the loop on ${company}`,
      `Should I close your file at ${company}?`,
      `Quick goodbye note for ${company}`,
    ];
    const bodies = isCpa
      ? [
          `${greeting}\n\nI'll assume ${company}'s team has client overflow well covered right now.\n\nKeep my info handy whenever you need reliable remote support for your clients' bookkeeping (${stack.corePlatforms}), payroll/payroll tax (941/W-2/1099-NEC), or preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} from provided documents under your firm's review.\n\nWishing you a strong season ahead.`,
          `${greeting}\n\nHaven't heard back, so I won't keep filling your inbox.\n\nFeel free to reach out anytime if ${company} ever wants an EA-experienced hand for your clients' bookkeeping (${stack.corePlatforms}), payroll/payroll tax (941/W-2), or Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} prep support.`,
        ]
      : [
          `${greeting}\n\nI'll assume ${company}'s books, payroll, and tax prep are in good hands right now.\n\nKeep my info handy whenever you need ${stack.booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941/W-2/1099-NEC), or US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) working under an EA.\n\nWishing you a strong quarter ahead.`,
          `${greeting}\n\nHaven't heard back, so I won't keep filling your inbox.\n\nFeel free to reach out anytime if you ever need ${stack.booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941/W-2), or US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) help for ${company}.`,
        ];
    const closing = pickVariant(["Best,", "All the best,", "Regards,"], seed, 13);
    return {
      subject: pickVariant(subjects, seed, 5),
      body: `${pickVariant(bodies, seed, 6)}\n\n${closing}\n${signOff}`,
    };
  }

  // Day 1: strictly branched between CPA/Tax Firm client-file support vs Direct Business EA-backed services
  const subjectTemplates = isCpa
    ? [
        `Client file support for ${company}`,
        `Overflow help for ${company}'s clients`,
        `Client bookkeeping & tax prep for ${company}`,
        `Remote client support for ${company}`,
        `${hasRealOwner ? `${firstName}, q` : "Q"}uick question on ${company}`,
        `Short note for ${company} in ${loc}`,
      ]
    : stack.isConstruction
      ? [
          `Bookkeeping & job costing for ${company}`,
          `General books & job costing at ${company}`,
          `${company} books, job costing & tax prep`,
          `Buildertrend/JobTread & books for ${company}`,
          `Short note about ${company} in ${loc}`,
          `${hasRealOwner ? `${firstName}, q` : "Q"}uick question on ${company}`,
        ]
      : [
          `Quick question for ${company}`,
          `${company} books, payroll & tax prep`,
          `Short note about ${company} in ${loc}`,
          `Bookkeeping, payroll & tax prep for ${company}`,
          `Monthly books for ${company}`,
          `Tax prep & payroll note for ${company}`,
          `${hasRealOwner ? `${firstName}, q` : "Q"}uick question on ${company}`,
          `Idea for ${company}'s books & payroll`,
        ];

  const openers = isCpa
    ? [
        `Came across ${company} in ${loc} and wanted to send a brief note about supporting your clients' files.`,
        `Quick question for ${company}: does your team ever need extra hands on client bookkeeping, payroll, or tax form prep during busy weeks?`,
        `Reaching out to share overflow support for ${company}'s clients, not your firm's own books.`,
        `Saw ${company} in ${loc} and thought I'd introduce myself as remote back-office support for your client work.`,
      ]
    : [
        ratingMention
          ? `${ratingMention} and wanted to send a quick note.`
          : `Came across ${company} in ${loc} and thought I'd reach out briefly.`,
        stack.isConstruction
          ? `Quick question for ${company}: are your general books and per-job costing staying synced and caught up each month?`
          : `Quick question for ${company}: are your ${system} reconciliations staying caught up each month?`,
        `I work with ${industry} owners around ${loc} and noticed ${company} while looking at local businesses.`,
        stack.isConstruction
          ? `Reaching out briefly because busy ${industry} teams in ${loc} rarely get time to keep both general books and job costing current.`
          : `Reaching out briefly because busy ${industry} teams in ${loc} rarely get time to stay on top of monthly books.`,
        `Saw ${company} in ${loc} and wanted to share a quick note on ${stack.booksLabel}, payroll, and tax prep.`,
        `Hope your week at ${company} is going well.`,
      ];

  const valueLines = isCpa
    ? style === "ultra_short"
      ? [
          `I have US tax firm experience and currently work under an EA. Working across ${stack.corePlatforms} and ${stack.taxSoftware}, I help firms with clients' bookkeeping, payroll/payroll tax (941, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S for your review (I don't file directly).`,
          `Working under an EA across ${stack.corePlatforms} and ${stack.taxSoftware}, I support your clients' books, payroll/payroll tax (941/W-2), and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S prep so your team handles final review and filing.`,
        ]
      : [
          `I'm ${sName}, working under an Enrolled Agent (EA) with US tax firm experience. Across ${stack.corePlatforms}, plus ${stack.taxSoftware}, I help firms with clients' bookkeeping, payroll/payroll tax (941, 940, W-2, 1099-NEC), and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your review. I don't file returns directly.`,
          `With US tax firm experience and current work under an EA, I take on your clients' bookkeeping (${stack.corePlatforms}), reconciliations, payroll/payroll tax (941/W-2/1099-NEC), and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S preparation${taxToolsInline} from client documents. Your firm keeps full review and filing control.`,
          `I support CPA and tax firms strictly with their clients' files: bookkeeping (${stack.corePlatforms}), payroll and payroll tax (941, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S${taxToolsInline} for your review (never direct filing). Currently working under an EA with US tax firm experience.`,
        ]
    : style === "proof_led"
      ? [
          `${shortProof} Working across ${bizSoftwareLine} under an EA, I also help owners with payroll/payroll tax (941, W-2, 1099-NEC) and US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}).`,
          `I'm ${sName}, working under an EA. ${shortProof} Across ${bizSoftwareLine}, I cover ${stack.booksLabel}, payroll/payroll tax (941/W-2), and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S prep${taxToolsInline} from your documents.`,
          `${shortProof} Backed by US tax firm experience and working under an EA, I handle ${stack.booksLabel}, payroll/payroll tax (941, W-2, 1099-NEC), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}).`,
        ]
      : style === "ultra_short"
        ? [
            `I work under an EA with US tax firm experience, helping ${industry} owners with ${stack.booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}).`,
            `Working under an EA across ${bizSoftwareLine}, I support small businesses with ${stack.booksLabel}, payroll/payroll tax (941, W-2, 1099-NEC), and Forms 1040 (Schedules C, E, F), 1065, 1120, 1120-S prep${taxToolsInline}.`,
            `Along with ${stack.booksLabel} (${bizSoftwareLine}), I assist with payroll/payroll tax (941/W-2) and US tax return prep (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) while working under an EA.`,
          ]
        : [
            `I'm ${sName}, with US tax firm experience and currently working under an Enrolled Agent (EA). I help ${industry} businesses handle ${stack.booksLabel} across ${bizSoftwareLine}, plus payroll/payroll tax (941, W-2, 1099-NEC) and US tax prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}).`,
            `Backed by US tax firm experience and working under an EA, I support business owners with ${stack.booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941, W-2, 1099-NEC), and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S prep${taxToolsInline} from your documents.`,
            `I handle ${stack.booksLabel} across ${bizSoftwareLine}, payroll/payroll tax (941/W-2), and US personal and business tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}), working under an EA with US tax firm experience.`,
            `I help ${industry} owners in ${loc} keep ${stack.isConstruction ? "general books and job costing" : "monthly books"} accurate in ${bizSoftwareLine} and cover payroll/payroll tax (941, W-2, 1099-NEC), plus US tax return preparation (1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}) from provided records.`,
            `Whether you need ${stack.isConstruction ? "general bookkeeping, job costing, cleanup" : `${system} cleanup`}, payroll/payroll tax (941, W-2), or US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S${taxToolsInline}), I work across ${bizSoftwareLine} under an EA.`,
          ];

  const ctas = isCpa
    ? [
        `Open to a small paid trial on one client file? Also happy to ask how you handle client consent and data security.`,
        `Worth a brief 10-minute chat to see if overflow client support could help your team?`,
        `Would a small paid trial on one client file be useful before the next deadline?`,
      ]
    : [
        `Open to a brief 10-minute chat this week?`,
        `Worth a quick reply if you'd like to compare notes?`,
        `Would a short 10-minute call be helpful next week?`,
        `Happy to share a brief portfolio note if you're open to taking a look.`,
        `Interested in a quick chat before your next filing or month-end close?`,
      ];

  const optOuts = isCpa
    ? [
        `If your team is already fully staffed, no worries, just let me know and I won't follow up.`,
        `No pressure at all. If you don't need client-file support right now, just drop a quick note.`,
      ]
    : [
        `If you're already covered, no worries, just let me know and I won't follow up.`,
        `If your books and taxes are already handled well, just reply "all set" and I won't bother you again.`,
        `No pressure. If you don't need support right now, just let me know and I won't follow up.`,
        `If you already have someone great handling this, no worries at all, just drop a quick note.`,
      ];

  const closings = ["Best,", "Warm regards,", "Regards,", "Thanks,"];

  const chosenSubject = pickVariant(subjectTemplates, seed, 1);
  const chosenOpener = pickVariant(openers, seed, 2);
  const chosenValue = pickVariant(valueLines, seed, 3);
  const chosenCta = pickVariant(ctas, seed, 4);
  const chosenOptOut = pickVariant(optOuts, seed, 5);
  const chosenClosing = pickVariant(closings, seed, 6);

  const body =
    style === "ultra_short"
      ? `${greeting}\n\n${chosenOpener} ${chosenValue}\n\n${chosenCta} ${chosenOptOut}\n\n${chosenClosing}\n${signOff}`
      : `${greeting}\n\n${chosenOpener}\n\n${chosenValue}\n\n${chosenCta} ${chosenOptOut}\n\n${chosenClosing}\n${signOff}`;

  return { subject: chosenSubject, body };
}
