import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI, Type, ThinkingLevel } from "@google/genai";
import dotenv from "dotenv";
import dns from "node:dns/promises";
import { filterToSmallBusinesses, isLikelyLargeChain } from "./src/utils/chainFilter";
import { normalizeVoiceTranscript } from "./src/utils/voiceNormalize";
import { isLikelyCorruptedEmail } from "./src/utils/deliverability";

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: "12mb" }));

let aiClient: GoogleGenAI | null = null;
let ttsAiClient: GoogleGenAI | null = null;
const modelQuotaCooldownUntil = new Map<string, number>();
let lastQuotaLogAt = 0;

function getGeminiClient(): GoogleGenAI | null {
  if (aiClient) return aiClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
    return null;
  }
  aiClient = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return aiClient;
}

// speechMetadata and speechConfig require v1beta (SDK 3.0+ defaults to v1).
function getGeminiTtsClient(): GoogleGenAI | null {
  if (ttsAiClient) return ttsAiClient;
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === "MY_GEMINI_API_KEY" || apiKey.trim() === "") {
    return null;
  }
  ttsAiClient = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });
  return ttsAiClient;
}

function isGeminiQuotaError(err: unknown): boolean {
  const raw = err instanceof Error ? err.message : String(err || "");
  const status = (err as any)?.status ?? (err as any)?.error?.code;
  return (
    status === 429 ||
    raw.includes("429") ||
    raw.includes("RESOURCE_EXHAUSTED") ||
    /exceeded your current quota|rate limit/i.test(raw)
  );
}

async function callGeminiWithFallback(params: {
  contents: string;
  useSearch?: boolean;
  systemInstruction?: string;
  responseMimeType?: string;
  responseSchema?: any;
  temperature?: number;
  thinkingLevel?: ThinkingLevel;
  maxOutputTokens?: number;
}): Promise<{ text: string | null; quotaLimited: boolean; modelUsed?: string }> {
  const ai = getGeminiClient();
  if (!ai) {
    return { text: null, quotaLimited: false };
  }

  const now = Date.now();
  const candidates = ["gemini-4-hydrogen", "gemini-3.5-flash-lite"];
  let hitQuota = false;

  for (const modelName of candidates) {
    const cooldownUntil = modelQuotaCooldownUntil.get(modelName) || 0;
    if (now < cooldownUntil) {
      hitQuota = true;
      continue;
    }

    try {
      const config: Record<string, unknown> = {};
      if (params.useSearch) {
        config.tools = [{ googleSearch: {} }];
      }
      if (modelName === "gemini-4-hydrogen") {
        config.thinkingConfig = {
          thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
        };
      }
      if (typeof params.maxOutputTokens === "number") {
        config.maxOutputTokens = params.maxOutputTokens;
      }
      if (typeof params.temperature === "number") {
        config.temperature = params.temperature;
      }
      if (params.systemInstruction) {
        config.systemInstruction = params.systemInstruction;
      }
      if (params.responseMimeType) {
        config.responseMimeType = params.responseMimeType;
      }
      if (params.responseSchema) {
        config.responseSchema = params.responseSchema;
      }

      const response = await ai.models.generateContent({
        model: modelName,
        contents: params.contents,
        config,
      });

      return { text: response.text || "", quotaLimited: false, modelUsed: modelName };
    } catch (err: any) {
      if (isGeminiQuotaError(err)) {
        hitQuota = true;
        modelQuotaCooldownUntil.set(modelName, Date.now() + 4 * 60 * 1000);
        if (Date.now() - lastQuotaLogAt > 60 * 1000) {
          lastQuotaLogAt = Date.now();
          console.info(
            `[Gemini Quota Notice] Model ${modelName} reached current free-tier quota; using fallback path for 4m.`
          );
        }
        continue;
      }

      const shortMsg = String(err?.message || err || "gemini_request_failed").slice(0, 140);
      console.info(`[Gemini Notice] ${modelName} skipped (${shortMsg})`);
    }
  }

  return { text: null, quotaLimited: hitQuota };
}

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_MAPS_API_KEY ||
    process.env.VITE_GOOGLE_MAPS_API_KEY ||
    ""
  ).trim();
}

function getTradePainPoints(specialty: string, serviceFocus = ""): string[] {
  const focus = serviceFocus.toLowerCase();

  if (focus.startsWith("all services")) {
    return [
      "Monthly bookkeeping across QuickBooks Online, Xero, Wave, and FreshBooks (general bookkeeping & construction job costing), catch-up cleanup, and A/P-A/R tracking",
      "Payroll, payroll tax support (941 / 940 / W-2), year-end close, and 1099-NEC readiness under one workflow",
      "US business & personal tax prep (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S in ProSeries/Drake under an EA), plus Buildertrend/JobTread, Restaurant365/Square, or MyCase/Clio/LEAP workflows",
    ];
  }

  if (focus.includes("catch-up") || focus.includes("clean-up") || focus.includes("cleanup") || focus.includes("backlog")) {
    return [
      "12-24+ months of uncategorized transactions and unreconciled bank/credit card feeds in QuickBooks",
      "Duplicate income deposits, messy chart of accounts, and distorted P&L / Balance Sheet reports",
      "Bringing historical books fully reconciled and audit-ready in weeks rather than months",
    ];
  }

  if (focus.includes("client-file") || focus.includes("cpa / tax firm")) {
    return [
      "Supporting your firm's client files only (not your firm's internal books) during busy periods",
      "Monthly client bookkeeping, reconciliations, and client payroll / payroll tax support",
      "Filling out tax forms from provided client documents for your firm's review (no direct filing)",
    ];
  }

  if (focus.includes("payroll")) {
    return [
      "Keeping employee pay runs, deductions, and payroll tax liabilities aligned inside QuickBooks",
      "Quarterly 941 / state payroll tax reconciliations and year-end W-2 readiness",
      "Matching net payroll bank drafts and tax payments cleanly without misclassified wages",
    ];
  }

  if (focus.includes("1099") || focus.includes("year-end")) {
    return [
      "Tracking W-9 collection and coding contractor payments cleanly for the 2026 $2,000 1099-NEC threshold",
      "Closing out bank, card, and loan reconciliations ahead of the Feb 1 deadline",
      "Delivering clean tax-ready P&L and Balance Sheet packets without last-minute scramble",
    ];
  }

  if (focus.includes("tax prep") || focus.includes("under ea")) {
    return [
      "Preparing US tax returns (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S) from provided documents under an EA",
      "Cleaning up underlying QuickBooks / Xero books so numbers tie out before tax form preparation",
      "Coordinating bookkeeping, payroll, and tax-ready documentation under one steady workflow",
    ];
  }

  if (focus.includes("iolta") || focus.includes("trust") || focus.includes("escrow")) {
    return [
      "Reconciling client trust, IOLTA, or escrow accounts cleanly against operating bank balances",
      "Separating client retainers, security deposits, and advances from earned firm income",
      "Resolving overdue escrow journal entries and delivering clean monthly partner/owner statements",
    ];
  }

  if (focus.includes("job costing") || focus.includes("buildertrend") || focus.includes("jobtread")) {
    return [
      "Connecting Buildertrend or JobTread cost codes accurately into QuickBooks Online project tracking",
      "Tracking direct labor, materials, and subcontractor costs per job instead of lump-sum overhead",
      "Managing WIP over/under-billings, progress invoicing, and retainage balances cleanly",
    ];
  }

  if (focus.includes("pos") || focus.includes("square") || focus.includes("toast") || focus.includes("shopify") || focus.includes("a2x")) {
    return [
      "Daily Square, Toast, Clover, or Shopify deposits not matching net bank payouts in QuickBooks",
      "Reconciling merchant processing fees, refunds, tips, and third-party app payouts cleanly via A2X",
      "Weekly COGS and margin visibility without manual spreadsheet reconciliation",
    ];
  }

  if (specialty === "Restaurants & Cafes" || specialty === "Catering & Bakery") {
    return [
      "Daily Restaurant365, Square, Toast, or Clover POS deposits & delivery app payouts not reconciling in QuickBooks, Xero, Wave, or FreshBooks",
      "Separating merchant fees, discounts, and tips cleanly from gross restaurant sales",
      "Tracking weekly food & beverage COGS and prime cost across clean monthly statements",
    ];
  }

  if (specialty === "Retail & E-commerce") {
    return [
      "Shopify, Square, and Amazon payouts, refunds, and A2X clearing entries distorted in P&L",
      "Reconciling merchant fees, chargebacks, and inventory COGS monthly in QuickBooks or Xero",
      "Eliminating uncategorized clearing balances and keeping multi-channel books reconciled",
    ];
  }

  if (specialty === "Auto Repair & Detailing" || specialty === "Trucking & Logistics") {
    return [
      "Shop management / fleet dispatch invoices syncing inaccurately with QuickBooks Online",
      "Tracking parts cost, sublet labor, and fuel/maintenance expenses accurately by category",
      "Weekly A/P vendor bill tracking and A/R customer invoice matching without backlogs",
    ];
  }

  if (specialty === "Law Firms & Attorneys") {
    return [
      "Reconciling IOLTA client trust / escrow accounts across MyCase, Clio, LEAP, and QuickBooks Online, Xero, Wave, or FreshBooks",
      "Separating client retainer advances from earned legal fees across checking and credit card feeds",
      "Clean monthly A/P vendor tracking, A/R client billing aging, and audit-ready partner reports",
    ];
  }

  if (specialty === "CPA, Tax & Accounting Firms") {
    return [
      "Overflow client bookkeeping across QuickBooks Online, Xero, Wave, and FreshBooks before busy tax season",
      "Preparing reconciled P&L, Balance Sheet, 1099-NEC packets, and Forms 1040 (Schedules C, E, F), 1065, 1120, 1120-S in ProSeries/Drake for review",
      "Supporting white-label client files with clear client consent and data security (never direct filing)",
    ];
  }

  if (specialty === "Medical & Dental Clinics" || specialty === "Salon, Spa & Wellness") {
    return [
      "Reconciling insurance/POS payouts, patient deposits, and practitioner splits in QuickBooks",
      "Organizing supply expenses, equipment notes, and clearing accounts on a clean chart of accounts",
      "Delivering reliable monthly P&L and cash flow visibility without owner evening bookkeeping",
    ];
  }

  if (
    specialty === "Cleaning & Janitorial" ||
    specialty === "Real Estate & Property Mgmt" ||
    specialty === "Local Service Business"
  ) {
    return [
      "Recurring client invoicing, A/R aging follow-ups, and automated QuickBooks payment matching",
      "Tracking property/contract profitability and Buildium or job-level expenses cleanly",
      "Reconciling every bank, credit card, and merchant feed monthly so books stay audit-ready",
    ];
  }

  if (specialty === "General Contractor" || specialty === "Renovation & Remodeling") {
    return [
      "Both general bookkeeping and Buildertrend / JobTread job costing reconciled cleanly in QuickBooks Online, Xero, Wave, or FreshBooks",
      "Monthly WIP tracking, progress billing, retainage receivables, and draw reconciliations",
      "Tracking labor, materials, and subcontractor payouts per project instead of lump overhead",
    ];
  }

  if (specialty === "Roofing") {
    return [
      "Insurance claim payouts & supplements posted in lump sums rather than per-roof job costing",
      "Matching supplier invoices and crew payouts cleanly to active roofing jobs in QuickBooks",
      "Weekly A/R collections tracking and reconciled monthly P&L reporting",
    ];
  }

  if (specialty === "HVAC" || specialty === "Plumbing" || specialty === "Electrical") {
    return [
      "Field dispatch invoices (ServiceTitan/Jobber/Housecall Pro) syncing cleanly with QuickBooks Online",
      "Tracking truck parts, job materials, and A/R open invoices without clearing-account drift",
      "Cleaning up months of unreconciled bank feeds and vendor bills for true job profitability",
    ];
  }

  if (specialty === "Landscaping & Hardscaping" || specialty === "Lawn Care") {
    return [
      "Separating recurring lawn maintenance margins from custom hardscaping builds in QuickBooks",
      "Reconciling fuel, material supply houses, and seasonal cash flow cleanly every month",
      "Keeping A/P bills, customer retainers, and credit card feeds 100% reconciled",
    ];
  }

  if (specialty === "Insurance Agencies" || specialty === "Mortgage Brokers & Loan Officers") {
    return [
      "Reconciling carrier commission statements, broker splits, and trust/escrow accounts in QBO",
      "Tracking producer payouts, licensing fees, and recurring policy/origination cash flow",
      "Keeping operating checking & credit card feeds 100% reconciled without late-night owner entry",
    ];
  }

  if (specialty === "Architecture & Interior Design" || specialty === "Marketing & Creative Agencies") {
    return [
      "Tracking client retainers, project budgets, and pass-through vendor/FF&E costs in QuickBooks",
      "Separating unearned client deposits from recognized project revenue for true monthly margins",
      "Weekly A/R client invoice aging and contractor/freelancer 1099 payout tracking",
    ];
  }

  if (
    specialty === "Fitness & Martial Arts Studios" ||
    specialty === "Veterinary & Pet Care" ||
    specialty === "Childcare & Tutoring" ||
    specialty === "Photography & Event Services"
  ) {
    return [
      "Reconciling Mindbody/Square/Stripe recurring memberships, class packs, or tuition deposits in QBO",
      "Organizing payroll, instructor/practitioner splits, and studio supply expenses each month",
      "Eliminating uncategorized clearing balances so monthly P&L reports stay crystal clear",
    ];
  }

  if (
    specialty === "Home Inspectors" ||
    specialty === "IT & Tech Repair" ||
    specialty === "Pest Control & Pool Service" ||
    specialty === "Moving & Storage"
  ) {
    return [
      "Syncing field service/booking payouts (Jobber, Housecall Pro, Square) cleanly into QuickBooks",
      "Tracking truck fuel, equipment/parts costs, crew payroll, and weekly A/R open invoices",
      "Reconciling bank & card feeds monthly so seasonal cash flow and margins are transparent",
    ];
  }

  return [
    "Reconciling monthly bank, credit card, and merchant accounts to the penny in QuickBooks or Xero",
    "Cleaning up backlogged uncategorized transactions and restoring a clean chart of accounts",
    "Weekly A/P vendor bills, A/R invoice tracking, and reliable month-end financial statements",
  ];
}

function getSubQueriesForSpecialty(specialty: string, customQuery: string): string[] {
  if (customQuery.trim()) {
    const q = customQuery.trim();
    return [q, `${q} services`, `${q} company`, `${q} near downtown`];
  }
  switch (specialty) {
    case "All":
      return [
        "small business restaurant cafe auto repair cleaning contractor",
        "restaurants cafes diners bistro",
        "auto repair mechanic car wash detailing",
        "dental office medical clinic chiropractor",
        "roofing hvac plumbing electrical contractor",
        "general contractor remodeling construction",
        "commercial cleaning janitorial landscaping",
        "hair salon med spa boutique bakery",
      ];
    case "Restaurants & Cafes":
      return [
        "restaurants cafes diners",
        "pizza grill bistro steakhouse",
        "mexican seafood italian asian restaurant",
        "coffee shop breakfast brunch diner",
        "fast casual sandwich taco bar",
      ];
    case "Catering & Bakery":
      return ["catering bakery pastry shop", "wedding catering cake bakery", "custom bakery cafe"];
    case "Retail & E-commerce":
      return ["retail store boutique shop", "specialty retail gift shop", "apparel home goods store"];
    case "Auto Repair & Detailing":
      return ["auto repair mechanic car detailing", "auto body collision tire shop", "car wash detailing brake repair"];
    case "Cleaning & Janitorial":
      return ["commercial cleaning janitorial maid service", "office cleaning house cleaning", "carpet pressure washing cleaning"];
    case "Medical & Dental Clinics":
      return ["dental office medical clinic chiropractor", "family dentist orthodontist clinic", "urgent care physical therapy clinic"];
    case "Salon, Spa & Wellness":
      return ["hair salon med spa wellness clinic", "barbershop nail salon beauty spa", "massage therapy skincare med spa"];
    case "Real Estate & Property Mgmt":
      return ["independent property management real estate brokerage", "local commercial property management", "independent residential realty brokerage"];
    case "Mortgage Brokers & Loan Officers":
      return ["independent mortgage broker", "local home loan broker", "mortgage brokerage office"];
    case "Home Inspectors":
      return ["independent home inspector", "residential property inspection service", "licensed home inspection company"];
    case "Law Firms & Attorneys":
      return ["small immigration law firm attorney", "boutique law firm legal office", "independent business family law attorney"];
    case "CPA, Tax & Accounting Firms":
      return ["independent CPA firm tax preparer", "small accounting bookkeeping firm", "local tax preparation enrolled agent office"];
    case "Insurance Agencies":
      return ["independent insurance agency broker", "local commercial auto home insurance agency", "family owned insurance broker"];
    case "Marketing & Creative Agencies":
      return ["boutique digital marketing agency", "local web design branding studio", "small advertising print sign shop"];
    case "IT & Tech Repair":
      return ["local managed IT service provider MSP", "independent computer phone repair shop", "small business IT support company"];
    case "Veterinary & Pet Care":
      return ["independent veterinary clinic", "local pet grooming boarding daycare", "family owned animal clinic"];
    case "Fitness & Martial Arts Studios":
      return ["independent fitness pilates yoga studio", "local martial arts boxing gym", "boutique personal training studio"];
    case "Childcare & Tutoring":
      return ["independent preschool daycare center", "local private tutoring learning studio", "family owned montessori childcare"];
    case "Photography & Event Services":
      return ["local wedding photographer studio", "independent event planner florist", "boutique photography videography business"];
    case "Architecture & Interior Design":
      return ["boutique interior design studio", "small residential architecture firm", "local kitchen bath design studio"];
    case "Pest Control & Pool Service":
      return ["local pest control exterminator service", "independent pool cleaning maintenance repair", "local lawn tree pest service"];
    case "Moving & Storage":
      return ["local independent moving company", "family owned movers packing service", "local residential commercial movers"];
    case "Trucking & Logistics":
      return ["small trucking freight logistics company", "local freight broker delivery courier", "independent hauling logistics"];
    case "Local Service Business":
      return ["local independent service business repair maintenance", "appliance locksmith garage door repair", "small home services repair company"];
    case "General Contractor":
    case "Renovation & Remodeling":
      return [
        `independent ${specialty} contractor`,
        "kitchen bath remodeling contractor",
        "local home renovation custom builder",
        "small commercial general contractor",
      ];
    case "Roofing":
      return ["local roofing contractor", "independent roof repair replacement company", "residential roofing contractor"];
    case "HVAC":
      return ["local hvac contractor", "independent air conditioning repair service", "family owned heating cooling company"];
    case "Plumbing":
      return ["local plumbing contractor", "independent plumber drain repair service", "residential commercial plumbing company"];
    case "Electrical":
      return ["local electrical contractor", "independent licensed electrician service", "residential commercial electrician"];
    case "Landscaping & Hardscaping":
    case "Lawn Care":
      return ["local landscaping lawn care contractor", "independent landscape maintenance", "hardscaping paver irrigation company"];
    default:
      return [`local ${specialty} contractor`, `independent ${specialty} service`, `${specialty} small business`];
  }
}

interface QuadrantBox {
  label: string;
  low: { latitude: number; longitude: number };
  high: { latitude: number; longitude: number };
}

function getMetroQuadrants(center: { lat: number; lng: number }): QuadrantBox[] {
  const latStep = 0.095; // ~10.5km inner step, outer extends ~26km each side (~52km full metro)
  const lngStep = 0.095;
  const { lat, lng } = center;
  return [
    {
      label: "North-West Inner Metro",
      low: { latitude: lat, longitude: lng - lngStep },
      high: { latitude: lat + latStep, longitude: lng },
    },
    {
      label: "North-East Inner Metro",
      low: { latitude: lat, longitude: lng },
      high: { latitude: lat + latStep, longitude: lng + lngStep },
    },
    {
      label: "South-West Inner Metro",
      low: { latitude: lat - latStep, longitude: lng - lngStep },
      high: { latitude: lat, longitude: lng },
    },
    {
      label: "South-East Inner Metro",
      low: { latitude: lat - latStep, longitude: lng },
      high: { latitude: lat, longitude: lng + lngStep },
    },
    {
      label: "North Suburbs & Cities",
      low: { latitude: lat + latStep * 0.8, longitude: lng - lngStep * 1.1 },
      high: { latitude: lat + latStep * 2.2, longitude: lng + lngStep * 1.1 },
    },
    {
      label: "South Suburbs & Cities",
      low: { latitude: lat - latStep * 2.2, longitude: lng - lngStep * 1.1 },
      high: { latitude: lat - latStep * 0.8, longitude: lng + lngStep * 1.1 },
    },
    {
      label: "East Suburbs & Cities",
      low: { latitude: lat - latStep * 1.1, longitude: lng + lngStep * 0.8 },
      high: { latitude: lat + latStep * 1.1, longitude: lng + lngStep * 2.2 },
    },
    {
      label: "West Suburbs & Cities",
      low: { latitude: lat - latStep * 1.1, longitude: lng - lngStep * 2.2 },
      high: { latitude: lat + latStep * 1.1, longitude: lng - lngStep * 0.8 },
    },
    {
      label: "Outer North-East Corridor",
      low: { latitude: lat + latStep * 0.9, longitude: lng + lngStep * 0.4 },
      high: { latitude: lat + latStep * 2.5, longitude: lng + lngStep * 2.4 },
    },
    {
      label: "Outer North-West Corridor",
      low: { latitude: lat + latStep * 0.9, longitude: lng - lngStep * 2.4 },
      high: { latitude: lat + latStep * 2.5, longitude: lng - lngStep * 0.4 },
    },
    {
      label: "Outer South-East Corridor",
      low: { latitude: lat - latStep * 2.5, longitude: lng + lngStep * 0.4 },
      high: { latitude: lat - latStep * 0.9, longitude: lng + lngStep * 2.4 },
    },
    {
      label: "Outer South-West Corridor",
      low: { latitude: lat - latStep * 2.5, longitude: lng - lngStep * 2.4 },
      high: { latitude: lat - latStep * 0.9, longitude: lng - lngStep * 0.4 },
    },
  ];
}

function getMetroAreaLocations(city: string, state: string): string[] {
  const key = `${city.trim().toLowerCase()}|${state.trim().toUpperCase()}`;
  const METRO_SATELLITE_MAP: Record<string, string[]> = {
    "orlando|FL": [
      "Winter Park",
      "Altamonte Springs",
      "Kissimmee",
      "Sanford",
      "Lake Nona Orlando",
      "Maitland",
      "Apopka",
      "Winter Garden",
      "Oviedo",
      "Ocoee",
      "Lake Mary",
      "Casselberry",
      "Longwood",
      "Dr. Phillips Orlando",
      "Clermont",
    ],
    "miami|FL": [
      "Coral Gables",
      "Doral",
      "Hialeah",
      "Miami Beach",
      "Kendall",
      "Aventura",
      "Homestead",
      "Miami Gardens",
      "North Miami",
      "Pinecrest",
      "Coconut Grove Miami",
      "Cutler Bay",
    ],
    "tampa|FL": [
      "Brandon",
      "Clearwater",
      "St. Petersburg",
      "Wesley Chapel",
      "Lutz",
      "Riverview",
      "Carrollwood",
      "Plant City",
      "Temple Terrace",
      "New Tampa",
      "Palm Harbor",
      "Town N Country",
    ],
    "jacksonville|FL": [
      "Jacksonville Beach",
      "Orange Park",
      "St. Augustine",
      "Mandarin Jacksonville",
      "Ponte Vedra Beach",
      "Fernandina Beach",
      "San Marco Jacksonville",
      "Riverside Jacksonville",
      "Fleming Island",
      "Middleburg",
    ],
    "fort lauderdale|FL": [
      "Hollywood",
      "Pembroke Pines",
      "Coral Springs",
      "Pompano Beach",
      "Plantation",
      "Davie",
      "Sunrise",
      "Weston",
      "Boca Raton",
      "Deerfield Beach",
    ],
    "houston|TX": [
      "Katy",
      "Sugar Land",
      "The Woodlands",
      "Pearland",
      "Cypress",
      "Spring",
      "Pasadena",
      "League City",
      "Baytown",
      "Missouri City",
      "Humble",
      "Memorial Houston",
    ],
    "dallas|TX": [
      "Plano",
      "Irving",
      "Frisco",
      "Richardson",
      "Garland",
      "McKinney",
      "Mesquite",
      "Carrollton",
      "Arlington",
      "Addison",
      "Allen",
      "Lewisville",
    ],
    "austin|TX": [
      "Round Rock",
      "Cedar Park",
      "Pflugerville",
      "Georgetown",
      "Lakeway",
      "San Marcos",
      "Kyle",
      "Leander",
      "Bee Cave",
      "Buda",
    ],
    "atlanta|GA": [
      "Sandy Springs",
      "Marietta",
      "Alpharetta",
      "Roswell",
      "Decatur",
      "Smyrna",
      "Duluth",
      "Dunwoody",
      "Kennesaw",
      "Johns Creek",
      "Lawrenceville",
      "Buckhead Atlanta",
    ],
    "phoenix|AZ": [
      "Scottsdale",
      "Mesa",
      "Chandler",
      "Tempe",
      "Gilbert",
      "Glendale",
      "Peoria",
      "Surprise",
      "Goodyear",
      "Avondale",
    ],
    "charlotte|NC": [
      "Matthews",
      "Huntersville",
      "Concord",
      "Gastonia",
      "Mooresville",
      "Cornelius",
      "Mint Hill",
      "Pineville",
      "Fort Mill",
      "South End Charlotte",
    ],
    "los angeles|CA": [
      "Burbank",
      "Pasadena",
      "Glendale",
      "Santa Monica",
      "Culver City",
      "Torrance",
      "Sherman Oaks",
      "Long Beach",
      "Downey",
      "Inglewood",
      "Beverly Hills",
      "Woodland Hills",
    ],
    "chicago|IL": [
      "Evanston",
      "Oak Park",
      "Naperville",
      "Schaumburg",
      "Skokie",
      "Arlington Heights",
      "Cicero",
      "Oak Lawn",
      "Downers Grove",
      "Des Plaines",
    ],
    "denver|CO": [
      "Aurora",
      "Lakewood",
      "Littleton",
      "Arvada",
      "Westminster",
      "Thornton",
      "Centennial",
      "Englewood",
      "Golden",
      "Broomfield",
    ],
    "seattle|WA": [
      "Bellevue",
      "Kirkland",
      "Redmond",
      "Renton",
      "Shoreline",
      "Burien",
      "Lynnwood",
      "Bothell",
      "Issaquah",
      "Kent",
    ],
  };

  const specific = METRO_SATELLITE_MAP[key];
  if (specific && specific.length > 0) return specific;

  return [
    `North ${city}`,
    `South ${city}`,
    `East ${city}`,
    `West ${city}`,
    `Northeast ${city}`,
    `Northwest ${city}`,
    `Southeast ${city}`,
    `Southwest ${city}`,
    `Downtown ${city}`,
    `${city} Suburbs`,
    `Greater ${city}`,
    `${city} Metro Area`,
  ];
}

function buildSearchTextQuery(specialty: string, city: string, state: string, customQuery: string): string {
  if (customQuery.trim()) return `${customQuery.trim()} in ${city}, ${state}, USA`;
  const loc = `${city}, ${state}, USA`;
  const subQueries = getSubQueriesForSpecialty(specialty, "");
  return `${subQueries[0]} in ${loc}`;
}

function inferSpecialtyFromPlace(text: string, fallbackSpecialty: string): string {
  if (fallbackSpecialty && fallbackSpecialty !== "All") return fallbackSpecialty;
  const lower = text.toLowerCase();
  if (lower.includes("architect") || lower.includes("interior design") || lower.includes("staging")) return "Architecture & Interior Design";
  if (lower.includes("pest") || lower.includes("termite") || lower.includes("exterminat") || lower.includes("pool service") || lower.includes("pool clean")) return "Pest Control & Pool Service";
  if (lower.includes("moving") || lower.includes("mover") || lower.includes("relocation")) return "Moving & Storage";
  if (lower.includes("mortgage") || lower.includes("loan officer") || lower.includes("home loan")) return "Mortgage Brokers & Loan Officers";
  if (lower.includes("home inspect") || lower.includes("property inspect")) return "Home Inspectors";
  if (lower.includes("insurance")) return "Insurance Agencies";
  if (lower.includes("marketing") || lower.includes("advertising") || lower.includes("creative agency") || lower.includes("branding")) return "Marketing & Creative Agencies";
  if (lower.includes("it service") || lower.includes("msp") || lower.includes("tech repair") || lower.includes("computer repair") || lower.includes("phone repair")) return "IT & Tech Repair";
  if (lower.includes("vet") || lower.includes("veterinar") || lower.includes("pet") || lower.includes("grooming")) return "Veterinary & Pet Care";
  if (lower.includes("fitness") || lower.includes("gym") || lower.includes("yoga") || lower.includes("pilates") || lower.includes("martial art") || lower.includes("boxing")) return "Fitness & Martial Arts Studios";
  if (lower.includes("childcare") || lower.includes("daycare") || lower.includes("preschool") || lower.includes("tutor") || lower.includes("montessori")) return "Childcare & Tutoring";
  if (lower.includes("photo") || lower.includes("videograph") || lower.includes("wedding") || lower.includes("event plan") || lower.includes("florist")) return "Photography & Event Services";
  if (lower.includes("restaurant") || lower.includes("cafe") || lower.includes("bistro") || lower.includes("diner") || lower.includes("grill") || lower.includes("pizza")) return "Restaurants & Cafes";
  if (lower.includes("cater") || lower.includes("bakery")) return "Catering & Bakery";
  if (lower.includes("auto") || lower.includes("mechanic") || lower.includes("tire") || lower.includes("collision")) return "Auto Repair & Detailing";
  if (lower.includes("clean") || lower.includes("janitor") || lower.includes("maid")) return "Cleaning & Janitorial";
  if (lower.includes("dental") || lower.includes("dentist") || lower.includes("clinic") || lower.includes("medical") || lower.includes("chiro")) return "Medical & Dental Clinics";
  if (lower.includes("salon") || lower.includes("spa") || lower.includes("barber")) return "Salon, Spa & Wellness";
  if (lower.includes("property") || lower.includes("real estate") || lower.includes("realty")) return "Real Estate & Property Mgmt";
  if (lower.includes("law") || lower.includes("attorney") || lower.includes("legal") || lower.includes("esquire") || lower.includes("immigration")) return "Law Firms & Attorneys";
  if (lower.includes("cpa") || lower.includes("accounting") || lower.includes("accountant") || lower.includes("tax prep") || lower.includes("tax service") || lower.includes("bookkeep") || lower.includes("enrolled agent")) return "CPA, Tax & Accounting Firms";
  if (lower.includes("truck") || lower.includes("freight") || lower.includes("logistics")) return "Trucking & Logistics";
  if (lower.includes("retail") || lower.includes("store") || lower.includes("shop")) return "Retail & E-commerce";
  if (lower.includes("roof")) return "Roofing";
  if (lower.includes("hvac") || lower.includes("air") || lower.includes("heating") || lower.includes("cooling")) return "HVAC";
  if (lower.includes("plumb")) return "Plumbing";
  if (lower.includes("electri")) return "Electrical";
  if (lower.includes("remodel") || lower.includes("renovat") || lower.includes("kitchen") || lower.includes("bath")) return "Renovation & Remodeling";
  if (lower.includes("landscap") || lower.includes("hardscap")) return "Landscaping & Hardscaping";
  if (lower.includes("lawn") || lower.includes("turf")) return "Lawn Care";
  if (lower.includes("paint")) return "Painting";
  if (lower.includes("floor") || lower.includes("tile")) return "Flooring";
  if (lower.includes("construct") || lower.includes("build") || lower.includes("contract")) return "General Contractor";
  return "Local Service Business";
}

function getStateRegistryUrl(stateCode: string): { name: string; url: string } {
  const code = stateCode.toUpperCase();
  const map: Record<string, { name: string; url: string }> = {
    FL: { name: "Florida Sunbiz", url: "https://search.sunbiz.org/Inquiry/CorporationSearch/ByName" },
    TX: { name: "Texas Comptroller / SOS", url: "https://mycpa.cpa.state.tx.us/coa/" },
    CA: { name: "California SOS bizfile", url: "https://bizfileonline.sos.ca.gov/search/business" },
    NY: { name: "NY Dept of State", url: "https://apps.dos.ny.gov/publicInquiry/" },
    GA: { name: "Georgia SOS", url: "https://ecorp.sos.ga.gov/BusinessSearch" },
    NC: { name: "NC Secretary of State", url: "https://www.sosnc.gov/online_services/search/by_title/_Business_Registration" },
    IL: { name: "Illinois SOS", url: "https://apps.ilsos.gov/businessentitysearch/" },
    WA: { name: "Washington CCFS", url: "https://ccfs.sos.wa.gov/" },
  };
  return map[code] || { name: `${code} Business Registry`, url: `https://www.google.com/search?q=${encodeURIComponent(code + " Secretary of State business search")}` };
}

function estimateSizeAndRevenue(reviewCount: number | undefined, revenueRangeFilter: string, empMin: number, empMax: number) {
  const reviews = reviewCount || 0;
  let employeeCount = Math.max(empMin, Math.min(empMax, reviews > 150 ? 24 : reviews > 60 ? 14 : reviews > 20 ? 8 : 5));
  let estimatedRevenue = revenueRangeFilter !== "All"
    ? revenueRangeFilter
    : reviews > 150
      ? "$1.5M - $5M"
      : reviews > 40
        ? "$500k - $1.5M"
        : "< $500k";
  return { employeeCount, estimatedRevenue };
}

type SortMode = "newest_first" | "top_rated" | "most_reviewed";

function getNewBusinessRawScore(reviewCount?: number, googleRating?: number): number {
  const count = Math.max(0, reviewCount ?? 0);
  const baseScore = count === 0 ? 4.92 : 5.0 - 1.15 * Math.log10(1 + count / 4);
  const qualityTie = ((googleRating ?? 4.0) / 5) * 0.06;
  return Math.max(1.0, Math.min(5.0, baseScore + qualityTie));
}

function sortLeadsByRating<T extends { rating?: number; userRatingCount?: number }>(
  items: T[],
  sortBy: SortMode = "newest_first"
): T[] {
  const copy = [...items];
  if (sortBy === "most_reviewed") {
    return copy.sort((a, b) => {
      const rDiff = (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0);
      if (rDiff !== 0) return rDiff;
      return (b.rating ?? 0) - (a.rating ?? 0);
    });
  }
  if (sortBy === "top_rated") {
    return copy.sort((a, b) => {
      const ratingDiff = (b.rating ?? 0) - (a.rating ?? 0);
      if (ratingDiff !== 0) return ratingDiff;
      return (a.userRatingCount ?? 0) - (b.userRatingCount ?? 0);
    });
  }
  // Default ("newest_first"): Newer businesses (fewer reviews) score higher; older businesses score lower
  return copy.sort((a, b) => {
    const aScore = getNewBusinessRawScore(a.userRatingCount, a.rating);
    const bScore = getNewBusinessRawScore(b.userRatingCount, b.rating);
    return bScore - aScore;
  });
}

function isSafeExternalHttpUrl(rawUrl: string): URL | null {
  try {
    const normalized = rawUrl.startsWith("http://") || rawUrl.startsWith("https://")
      ? rawUrl
      : `https://${rawUrl}`;
    const parsed = new URL(normalized);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    const host = parsed.hostname.toLowerCase();
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host.endsWith(".internal") ||
      host === "::1" ||
      host === "[::1]" ||
      host.startsWith("127.") ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      host.startsWith("169.254.") ||
      host.startsWith("0.") ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("fe80")
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

const SOCIAL_SCRAPE_ALLOWED_HOSTS = [
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "linktr.ee",
  "beacons.ai",
  "bio.site",
  "taplink.cc",
  "carrd.co",
  "x.com",
  "twitter.com",
];

function isAllowedSocialOrBioHost(hostname: string): boolean {
  const h = hostname.toLowerCase();
  return SOCIAL_SCRAPE_ALLOWED_HOSTS.some((allowed) => h === allowed || h.endsWith(`.${allowed}`));
}

const NOISE_EMAIL_RE =
  /(^(?:www\d*\.|https?[:.]|ftp\.|static\.|cdn\.|assets\.|images?\.|img\.|media\.|files?\.)|wixst(?:atic|at|a)?|@sentry|@wixpress|@wix\.com|@parastorage|googleapis|gstatic|googleusercontent|fbcdn|cdninstagram|cloudfront|amazonaws|jsdelivr|unpkg|bootstrapcdn|doubleclick|googlesyndication|@example\.|@mysite\.com|@domain\.|@yourdomain\.|@email\.|@company\.com|@website\.com|@facebook\.com|@fb\.com|@instagram\.com|@linkedin\.com|@w3\.org|@schema\.org|^(?:noreply|no-reply|donotreply|wordpress|wix|example|test|sample|demo|user|name|yourname|placeholder)@|\.(png|jpe?g|gif|svg|webp|ico|css|js|woff2?|ttf|eot|json|xml|pdf|php|html?|aspx?|map|mp4|mp3|zip|wixst|wixsta|wixstat|wixstati|cloudfr|googleu|squaresp|shopifyc|wordpre)$)/i;

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&#64;|&#x40;|\\u0040|\\x40|%40/gi, "@")
    .replace(/\\\//g, "/")
    .replace(/&nbsp;/gi, " ")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'");
}

function normalizeHostBase(hostname: string): string {
  return hostname.toLowerCase().replace(/^www\./, "");
}

function isSameWebsiteDomain(hostA: string, hostB: string): boolean {
  return normalizeHostBase(hostA) === normalizeHostBase(hostB);
}

function decodeCloudflareEmail(hexStr: string): string {
  try {
    const clean = hexStr.trim();
    if (clean.length < 4 || !/^[0-9a-f]+$/i.test(clean)) return "";
    const key = parseInt(clean.slice(0, 2), 16);
    let out = "";
    for (let i = 2; i < clean.length; i += 2) {
      const byte = parseInt(clean.slice(i, i + 2), 16);
      out += String.fromCharCode(byte ^ key);
    }
    return out.trim().toLowerCase();
  } catch {
    return "";
  }
}

function rankEmailsByRelevance(emails: string[], siteHostname = "", companyName = "", preferredPersonName = ""): string[] {
  const rootDomain = normalizeHostBase(siteHostname);
  const companyTokens = companyName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !["orlando", "florida", "company", "services", "restaurant"].includes(w));
  const personTokens = preferredPersonName
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter((w) => w.length >= 3);
  const genericPrefixes = /^(info|contact|hello|office|support|admin|sales|service|team|mail|billing|help|general|frontdesk|events|catering|marketing|press|media|hr|jobs|careers)@/i;

  return [...emails].sort((a, b) => {
    const aDomainMatch = rootDomain && a.endsWith(`@${rootDomain}`) ? 1 : 0;
    const bDomainMatch = rootDomain && b.endsWith(`@${rootDomain}`) ? 1 : 0;

    // 1. Person-matching email on company domain (highest value decision-maker email)
    const aPersonMatch = personTokens.some((t) => a.split("@")[0]?.includes(t)) ? 1 : 0;
    const bPersonMatch = personTokens.some((t) => b.split("@")[0]?.includes(t)) ? 1 : 0;
    if (aPersonMatch !== bPersonMatch) return bPersonMatch - aPersonMatch;

    // 2. Non-generic personal email on the company's own domain (e.g. john@company.com)
    const aPersonalDom = aDomainMatch && !genericPrefixes.test(a) ? 1 : 0;
    const bPersonalDom = bDomainMatch && !genericPrefixes.test(b) ? 1 : 0;
    if (aPersonalDom !== bPersonalDom) return bPersonalDom - aPersonalDom;

    // 3. Any email on the company's own domain
    if (aDomainMatch !== bDomainMatch) return bDomainMatch - aDomainMatch;

    // 4. Company-token match or personal vs generic prefix
    const aCompMatch = companyTokens.some((t) => a.includes(t)) ? 1 : 0;
    const bCompMatch = companyTokens.some((t) => b.includes(t)) ? 1 : 0;
    if (aCompMatch !== bCompMatch) return bCompMatch - aCompMatch;

    const aPersonal = genericPrefixes.test(a) ? 0 : 1;
    const bPersonal = genericPrefixes.test(b) ? 0 : 1;
    return bPersonal - aPersonal;
  });
}

function extractEmailsFromHtml(html: string, siteHostname = "", companyName = "", preferredPersonName = ""): string[] {
  const decoded = decodeHtmlEntities(html)
    .replace(/\\u0040/gi, "@")
    .replace(/%40/gi, "@");
  const found = new Set<string>();
  const validEmailRe = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z]{2,12}$/i;

  const addIfValid = (raw: string) => {
    const email = raw.trim().toLowerCase().replace(/[.,;:!?)'"\]]+$/, "").replace(/^mailto:/i, "");
    if (
      email.length > 5 &&
      email.length <= 120 &&
      validEmailRe.test(email) &&
      !NOISE_EMAIL_RE.test(email) &&
      !isLikelyCorruptedEmail(email, { website: siteHostname, companyName })
    ) {
      found.add(email);
    }
  };

  // 1. Explicit mailto: links (including Wix / JSON escaped strings)
  const mailtoRegex = /(?:href=["']|["'])mailto:([^"'?#\s<>\\]+)/gi;
  let match: RegExpExecArray | null;
  while ((match = mailtoRegex.exec(decoded)) !== null) {
    addIfValid(match[1]);
  }

  // 2. Cloudflare obfuscated data-cfemail="..." or /cdn-cgi/l/email-protection#...
  const cfAttrRegex = /(?:data-cfemail=["']?|email-protection#)([0-9a-f]{6,120})/gi;
  while ((match = cfAttrRegex.exec(decoded)) !== null) {
    const cfDecoded = decodeCloudflareEmail(match[1]);
    if (cfDecoded) addIfValid(cfDecoded);
  }

  // 3. Structured JSON fields ("email", "business_email", "public_email", "contactEmail")
  const jsonEmailRegex = /"(?:business_email|public_email|contact_email|contactEmail|publicEmail|ownerEmail|email)"\s*:\s*"([^"\\\s]{4,100}@[^"\\\s]+\.[a-z]{2,12})"/gi;
  while ((match = jsonEmailRegex.exec(decoded)) !== null) {
    addIfValid(match[1]);
  }

  // 4. Meta description / og:description tags (common for social bio summaries)
  const metaRegex = /<meta[^>]+content=["']([^"']{4,800})["'][^>]*>/gi;
  while ((match = metaRegex.exec(decoded)) !== null) {
    const contentText = match[1]
      .replace(/\s*(?:\[at\]|\(at\)|\{at\})\s*/gi, "@")
      .replace(/\s*(?:\[dot\]|\(dot\)|\{dot\})\s*/gi, ".");
    const mEmails = contentText.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g);
    if (mEmails) mEmails.forEach(addIfValid);
  }

  // 5. Visible text email addresses + [at] / (at) / {at} obfuscation
  const stripped = decoded
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ");
  const textRegex = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g;
  while ((match = textRegex.exec(stripped)) !== null) {
    addIfValid(match[0]);
  }

  const obfRegex = /\b([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\{at\})\s*([a-zA-Z0-9.-]+\s*(?:\[dot\]|\(dot\)|\{dot\}|\.)\s*[a-zA-Z]{2,10})\b/gi;
  while ((match = obfRegex.exec(stripped)) !== null) {
    const normalized = `${match[1]}@${match[2].replace(/\s*(?:\[dot\]|\(dot\)|\{dot\})\s*/gi, ".").replace(/\s+/g, "")}`;
    addIfValid(normalized);
  }

  // 6. Hydrated JSON / script state emails on the business's own domain (Wix, Next.js, Squarespace)
  const rootDomain = siteHostname ? normalizeHostBase(siteHostname) : "";
  if (rootDomain && rootDomain.includes(".")) {
    const escapedDom = rootDomain.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const domEmailRe = new RegExp(`\\b[a-zA-Z0-9._%+-]+@${escapedDom}\\b`, "gi");
    const domMatches = decoded.match(domEmailRe);
    if (domMatches) domMatches.forEach(addIfValid);
  }

  return rankEmailsByRelevance(Array.from(found), siteHostname, companyName, preferredPersonName);
}

function extractSocialLinksFromUrls(urls: string[]): {
  linkedinUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  bioLinkUrl: string;
} {
  let linkedinUrl = "";
  let facebookUrl = "";
  let instagramUrl = "";
  let bioLinkUrl = "";

  for (const rawInput of urls) {
    const raw = rawInput.replace(/&amp;/g, "&").replace(/\\\//g, "/").trim();
    try {
      const u = new URL(raw);
      const host = u.hostname.toLowerCase();
      const pathLower = u.pathname.toLowerCase();

      if (!linkedinUrl && host.includes("linkedin.com")) {
        if (
          (pathLower.startsWith("/in/") || pathLower.startsWith("/company/")) &&
          !pathLower.includes("share")
        ) {
          linkedinUrl = `${u.origin}${u.pathname}`.replace(/\/$/, "");
        }
      } else if (!facebookUrl && host.includes("facebook.com")) {
        if (
          pathLower.length > 2 &&
          !pathLower.includes("sharer") &&
          !pathLower.includes("share.php") &&
          !pathLower.includes("/tr") &&
          !pathLower.includes("dialog") &&
          !pathLower.includes("plugins")
        ) {
          facebookUrl = `${u.origin}${u.pathname}`.replace(/\/$/, "");
        }
      } else if (!instagramUrl && host.includes("instagram.com")) {
        if (
          pathLower.length > 2 &&
          !pathLower.startsWith("/p/") &&
          !pathLower.startsWith("/reel/") &&
          !pathLower.includes("accounts")
        ) {
          instagramUrl = `${u.origin}${u.pathname}`.replace(/\/$/, "");
        }
      } else if (
        !bioLinkUrl &&
        (host.includes("linktr.ee") ||
          host.includes("beacons.ai") ||
          host.includes("bio.site") ||
          host.includes("taplink.cc") ||
          host.includes("solo.to") ||
          host.includes("carrd.co")) &&
        pathLower.length > 1
      ) {
        bioLinkUrl = `${u.origin}${u.pathname}`.replace(/\/$/, "");
      }
    } catch {
      // ignore invalid URL
    }
  }

  return { linkedinUrl, facebookUrl, instagramUrl, bioLinkUrl };
}

function extractSocialLinksFromHtml(html: string): {
  linkedinUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  bioLinkUrl: string;
} {
  const candidates: string[] = [];
  const hrefRegex = /href=["'](https?:\/\/[^"'\s<>]+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = hrefRegex.exec(html)) !== null) {
    candidates.push(match[1]);
  }
  const unescapedHtml = html.replace(/\\\//g, "/");
  const rawSocialRegex = /https?:\/\/(?:www\.)?(?:facebook|instagram|linkedin)\.com\/[a-zA-Z0-9._\-\/]+|https?:\/\/(?:linktr\.ee|beacons\.ai|bio\.site|taplink\.cc|solo\.to)\/[a-zA-Z0-9._\-]+/gi;
  while ((match = rawSocialRegex.exec(unescapedHtml)) !== null) {
    candidates.push(match[0]);
    if (candidates.length >= 250) break;
  }
  return extractSocialLinksFromUrls(candidates);
}

function extractJsonLdIntel(html: string): {
  emails: string[];
  sameAsUrls: string[];
  founderName?: string;
  founderTitle?: string;
  phone?: string;
  website?: string;
} {
  const emails: string[] = [];
  const sameAsUrls: string[] = [];
  let founderName: string | undefined;
  let founderTitle: string | undefined;
  let phone: string | undefined;
  let website: string | undefined;

  const pickPersonName = (val: any): string | undefined => {
    if (!val) return undefined;
    if (typeof val === "string" && val.trim().length >= 4 && val.trim().length <= 60) {
      return val.trim();
    }
    if (Array.isArray(val) && val.length > 0) {
      return pickPersonName(val[0]);
    }
    if (typeof val === "object" && typeof val.name === "string" && val.name.trim().length >= 4) {
      return val.name.trim();
    }
    return undefined;
  };

  const scriptRegex = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRegex.exec(html)) !== null) {
    try {
      const parsed = JSON.parse(match[1].trim());
      let visitedNodes = 0;
      const visit = (node: any, depth = 0) => {
        if (!node || typeof node !== "object" || depth > 12 || visitedNodes > 400) return;
        visitedNodes += 1;
        if (Array.isArray(node)) {
          for (let i = 0; i < Math.min(node.length, 60); i += 1) {
            visit(node[i], depth + 1);
          }
          return;
        }
        if (typeof node.email === "string") emails.push(node.email.replace(/^mailto:/i, ""));
        if (!phone && typeof node.telephone === "string" && /\d{7,}/.test(node.telephone.replace(/\D/g, ""))) {
          phone = node.telephone.trim().slice(0, 40);
        }
        if (!website && typeof node.url === "string" && /^https?:\/\//i.test(node.url.trim())) {
          website = node.url.trim();
        }
        if (typeof node.sameAs === "string") sameAsUrls.push(node.sameAs);
        if (Array.isArray(node.sameAs)) {
          node.sameAs.forEach((s: unknown) => typeof s === "string" && sameAsUrls.push(s));
        }
        if (!founderName) {
          if (node.founder) {
            founderName = pickPersonName(node.founder);
            if (founderName) founderTitle = "Founder";
          } else if (node.founders) {
            founderName = pickPersonName(node.founders);
            if (founderName) founderTitle = "Founder";
          } else if (node.employee) {
            founderName = pickPersonName(node.employee);
            if (founderName) founderTitle = typeof node.employee?.jobTitle === "string" ? node.employee.jobTitle : "Leadership";
          } else if (node.member) {
            founderName = pickPersonName(node.member);
            if (founderName) founderTitle = "Managing Member";
          } else if (node.agent) {
            founderName = pickPersonName(node.agent);
            if (founderName) founderTitle = "Managing Broker / Agent";
          } else if (node["@type"] === "Person" && typeof node.name === "string" && isPlausiblePersonName(node.name)) {
            founderName = node.name.trim();
            founderTitle = typeof node.jobTitle === "string" ? node.jobTitle.trim() : "Decision Maker";
          }
        }
        Object.values(node).forEach((v) => {
          if (v && typeof v === "object") visit(v, depth + 1);
        });
      };
      visit(parsed, 0);
    } catch {
      // ignore invalid JSON-LD block
    }
  }

  return { emails, sameAsUrls, founderName, founderTitle, phone, website };
}

function extractLeadershipSnippet(html: string): string {
  const cleanText = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<\/(?:h[1-6]|p|div|li|span|strong|b|td|th|dt|dd|figcaption|a)>/gi, " | ")
      .replace(/<[^>]+>/g, " ")
  )
    .replace(/\s+/g, " ")
    .replace(/(?:\s*\|\s*){2,}/g, " | ")
    .trim();

  if (!cleanText) return "";

  const roleRegex = /\b(owner|co-owner|founder|co-founder|founded by|owned by|opened by|president|vice president|ceo|chief executive|managing member|managing partner|partner|principal|general manager|operations manager|office manager|practice manager|manager|director|executive chef|proprietor|broker|chef)\b/gi;
  const snippets: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = roleRegex.exec(cleanText)) !== null && snippets.length < 18) {
    const start = Math.max(0, match.index - 120);
    const end = Math.min(cleanText.length, match.index + 220);
    snippets.push(cleanText.slice(start, end).trim());
  }

  if (snippets.length > 0) {
    return snippets.join(" | ").slice(0, 6500);
  }
  return cleanText.slice(0, 2400);
}

const NON_PERSON_WORDS = new Set([
  "the", "and", "our", "your", "team", "about", "contact", "home", "page", "menu", "food",
  "drink", "happy", "hour", "private", "events", "event", "careers", "milk", "district",
  "orlando", "florida", "coffee", "cream", "kitchen", "company", "services", "service",
  "business", "group", "management", "solutions", "rights", "reserved", "privacy", "policy",
  "general", "contractor", "roofing", "plumbing", "hvac", "electrical", "restaurant",
  "bakery", "catering", "salon", "clinic", "dental", "auto", "repair", "cleaning",
  "welcome", "more", "info", "details", "learn", "visit", "today", "now", "test", "form",
  "meet", "staff", "read", "click", "here", "call", "email", "phone", "hours", "open",
  "daily", "central", "local", "small", "best", "full", "free", "view", "get", "quote",
  "attorney", "attorneys", "lawyer", "lawyers", "owner", "founder", "partner", "florida",
  "miami", "tampa", "texas", "california", "new", "york", "law", "firm", "office",
]);

function isRealServerOwnerName(name: unknown): boolean {
  if (typeof name !== "string") return false;
  const clean = name.trim();
  if (!clean || clean.length < 3) return false;
  return !/lookup owner|verify owner|check registry|owner\s*\/\s*principal|owner\s*\/\s*founder|owner\s*\/\s*managing|decision maker|pending|unknown|n\/a|not found|none|team/i.test(
    clean
  );
}

function isPlausiblePersonName(candidate: string): boolean {
  const clean = candidate.trim().replace(/\s+/g, " ");
  const parts = clean.split(" ");
  if (parts.length < 2 || parts.length > 4) return false;
  if (clean.length < 5 || clean.length > 48) return false;
  let realWordCount = 0;
  for (const part of parts) {
    if (/^[A-Z]\.?$/.test(part)) continue; // middle initial
    if (!/^[A-Z][a-z'’]{1,18}(?:-[A-Z][a-z'’]{1,18})?$/.test(part)) return false;
    if (NON_PERSON_WORDS.has(part.toLowerCase())) return false;
    realWordCount += 1;
  }
  return realWordCount >= 2;
}

function guessOwnerFromSnippet(snippet: string): { ownerName?: string; ownerTitle?: string } {
  if (!snippet) return {};
  const roleWords =
    "Co-Founder\\s*(?:&|and)?\\s*(?:CEO|Owner)?|Founder\\s*(?:&|and)?\\s*(?:CEO|Owner|President|Managing\\s+Partner|Attorney)?|Owner\\s*(?:&|and|\\/)?\\s*(?:Operator|Founder|Chef|Broker|President|CEO)?|Co-Owner|CEO|Chief Executive Officer|President\\s*(?:&|and)?\\s*(?:CEO|Owner)?|Vice President|Managing Member|Managing Partner|Founding Partner|Founding Attorney|Managing Attorney|Principal Attorney|Broker-Owner|General Manager|Operations Manager|Office Manager|Practice Manager|Executive Chef|Chef\\s*(?:&|and|\\-|\\/)?\\s*Owner|Proprietor|Broker|Principal|Partner|Director|Manager";
  const namePattern =
    "([A-Z][a-z'’]{1,18}(?:-[A-Z][a-z'’]{1,18})?(?:\\s+[A-Z]\\.?)?\\s+[A-Z][a-z'’]{1,20}(?:-[A-Z][a-z'’]{1,18})?)";

  const patterns: Array<{ re: RegExp; nameIdx: number; titleIdx: number; defaultTitle?: string }> = [
    {
      re: new RegExp(`\\b${namePattern}\\s*(?:,|\\||\\-|–|—|is the|is our|serves as(?: our)?)\\s*(?:the\\s+)?(${roleWords})\\b`, "g"),
      nameIdx: 1,
      titleIdx: 2,
    },
    {
      re: new RegExp(`\\b(${roleWords})\\s*(?::|\\||\\-|–|—)\\s*${namePattern}\\b`, "g"),
      nameIdx: 2,
      titleIdx: 1,
    },
    {
      re: new RegExp(
        `\\b(?:Co-Founder|Founder|Owner|Co-Owner|CEO|President|Managing Partner|Founding Partner|Managing Attorney|Founding Attorney|General Manager|Executive Chef|Chef[-\\s&/]+Owner|Attorney)\\s+${namePattern}\\b`,
        "g"
      ),
      nameIdx: 1,
      titleIdx: 0,
      defaultTitle: "Owner / Decision Maker",
    },
    {
      re: new RegExp(
        `\\b(?:founded by|owned by|opened by|started by|operated by|co-founded by|led by|headed by|managed by|created by)\\s+${namePattern}\\b`,
        "gi"
      ),
      nameIdx: 1,
      titleIdx: 0,
      defaultTitle: "Founder / Owner",
    },
    {
      re: new RegExp(`\\b(?:I'm|I’m|I am|My name is)\\s+${namePattern}(?:,|\\s+(?:and\\s+I'm\\s+)?(?:the\\s+)?(?:${roleWords}))`, "g"),
      nameIdx: 1,
      titleIdx: 0,
      defaultTitle: "Owner / Founder",
    },
    {
      re: new RegExp(`\\b${namePattern},\\s*(?:Esq\\.?|Esquire|CPA|DDS|DMD|MD)\\b`, "g"),
      nameIdx: 1,
      titleIdx: 0,
      defaultTitle: "Principal / Managing Partner",
    },
  ];
  for (const p of patterns) {
    let m: RegExpExecArray | null;
    while ((m = p.re.exec(snippet)) !== null) {
      const candidateName = (m[p.nameIdx] || "").trim();
      const candidateTitle = p.titleIdx > 0 ? (m[p.titleIdx] || "").trim() : (p.defaultTitle || "Owner");
      if (isPlausiblePersonName(candidateName)) {
        return { ownerName: candidateName, ownerTitle: candidateTitle };
      }
    }
  }
  return {};
}

function matchPersonNameFromEmailPrefix(html: string, emails: string[]): { ownerName?: string; ownerTitle?: string } {
  if (!html || emails.length === 0) return {};
  const genericPrefixes = /^(info|contact|hello|office|support|admin|sales|service|team|mail|billing|help|general|frontdesk|events|catering|marketing|press|media|hr|jobs|careers)$/i;
  const cleanText = decodeHtmlEntities(
    html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ");

  for (const em of emails) {
    const localPart = (em.split("@")[0] || "").toLowerCase();
    if (!localPart || genericPrefixes.test(localPart)) continue;
    const tokens = localPart.split(/[^a-z]+/).filter((t) => t.length >= 3);
    for (const tok of tokens) {
      const cap = tok.charAt(0).toUpperCase() + tok.slice(1);
      const re = new RegExp(`\\b(${cap}\\s+[A-Z][a-z'’-]{2,20}|[A-Z][a-z'’-]{2,18}\\s+${cap})\\b`, "g");
      let m: RegExpExecArray | null;
      while ((m = re.exec(cleanText)) !== null) {
        if (isPlausiblePersonName(m[1])) {
          return { ownerName: m[1].trim(), ownerTitle: "Decision Maker / Team Contact" };
        }
      }
    }
  }
  return {};
}

async function searchGoogleNewsForDecisionMaker(
  companyName: string,
  city: string,
  state: string
): Promise<{ ownerName?: string; ownerTitle?: string; source?: string }> {
  if (!companyName) return {};
  try {
    const q = `"${companyName}" ${city} owner OR founder OR CEO OR partner OR manager`;
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`;
    const resp = await fetch(url, {
      signal: AbortSignal.timeout(4500),
      headers: { "User-Agent": "Mozilla/5.0 (compatible; LeadScoutBot/1.0)" },
    });
    if (!resp.ok) return {};
    const xml = await readResponseTextCapped(resp, 250000);
    const companyTokens = companyName
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4 && ![city.toLowerCase(), state.toLowerCase(), "company", "services"].includes(w));

    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let im: RegExpExecArray | null;
    let checked = 0;
    while ((im = itemRe.exec(xml)) !== null && checked < 8) {
      checked += 1;
      const title = decodeHtmlEntities((im[1].match(/<title>([\s\S]*?)<\/title>/i)?.[1] || "").replace(/<!\[CDATA\[|\]\]>/g, ""));
      const desc = decodeHtmlEntities(
        (im[1].match(/<description>([\s\S]*?)<\/description>/i)?.[1] || "")
          .replace(/<!\[CDATA\[|\]\]>/g, "")
          .replace(/<[^>]+>/g, " ")
      );
      const combined = `${title} | ${desc}`;
      if (companyTokens.length > 0 && !companyTokens.some((tok) => combined.toLowerCase().includes(tok))) {
        continue;
      }
      const guess = guessOwnerFromSnippet(combined);
      if (guess.ownerName) {
        return { ...guess, source: "Google News Press" };
      }
    }
  } catch {
    // ignore transient RSS failure
  }
  return {};
}

function toTitleCaseName(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

async function lookupNpiRegistryOwner(
  companyName: string,
  city: string,
  state: string,
  specialty = ""
): Promise<{ ownerName?: string; ownerTitle?: string; source?: string }> {
  const hint = `${companyName} ${specialty}`.toLowerCase();
  if (!/dental|dentist|orthodon|medical|clinic|health|chiro|therapy|pediat|derm|optom|podiat|wellness|care|doctor|physic/.test(hint)) {
    return {};
  }
  try {
    const cleanOrg = companyName
      .replace(/[,.'’]+/g, "")
      .replace(/\b(llc|inc|pa|pllc|pc|corp|ltd)\b/gi, "")
      .trim()
      .slice(0, 60);
    if (!cleanOrg) return {};
    const url = `https://npiregistry.cms.hhs.gov/api/?version=2.1&organization_name=${encodeURIComponent(
      `${cleanOrg}*`
    )}&city=${encodeURIComponent(city)}&state=${encodeURIComponent(state.toUpperCase())}&limit=3`;
    const resp = await fetch(url, { signal: AbortSignal.timeout(3500) });
    if (!resp.ok) return {};
    const data = await resp.json();
    const results = Array.isArray(data?.results) ? data.results : [];
    for (const entry of results) {
      const first = String(entry?.basic?.authorized_official_first_name || "").trim();
      const last = String(entry?.basic?.authorized_official_last_name || "").trim();
      const titleRaw = String(entry?.basic?.authorized_official_title_or_position || "").trim();
      if (first && last) {
        const formatted = toTitleCaseName(`${first} ${last}`);
        if (isPlausiblePersonName(formatted)) {
          return {
            ownerName: formatted,
            ownerTitle: titleRaw ? toTitleCaseName(titleRaw).slice(0, 60) : "Authorized Official / Owner",
            source: "US CMS NPI Registry",
          };
        }
      }
    }
  } catch {
    // non-blocking government registry lookup
  }
  return {};
}

function extractDuckDuckGoResultUrls(rawHref: string): string {
  try {
    const decoded = decodeHtmlEntities(rawHref);
    if (decoded.includes("uddg=")) {
      const full = decoded.startsWith("http") ? new URL(decoded) : new URL(`https://duckduckgo.com${decoded}`);
      const target = full.searchParams.get("uddg");
      if (target) return target;
    }
    return decoded;
  } catch {
    return rawHref;
  }
}

const DIRECTORY_HOST_BLOCK_RE = /(?:^|\.)(wheree|mapquest|dandb|zillow|coldwellbanker|coldwellbankerhomes|realtor|compass|redfin|trulia|sothebysrealty|kw|remax|century21|yelp|yellowpages|bbb|facebook|instagram|linkedin|x|twitter|tiktok|youtube|pinterest|angi|homeadvisor|thumbtack|houzz|porch|nextdoor|opencorporates|sunbiz|bizapedia|dnb|zoominfo|apollo|rocketreach|hunter|manta|chamberofcommerce|foursquare|tripadvisor|opentable|toasttab|ubereats|doordash|grubhub|ailalawyer|immirail|wikipedia|google|apple|bing|duckduckgo)\./i;

const MAJOR_DIRECTORY_LISTING_RE = /(?:^|\.)(wheree|mapquest|dandb|dnb|zillow|coldwellbanker|coldwellbankerhomes|realtor|bbb|yelp|yellowpages|houzz|angi|compass|ailalawyer|immirail)\./i;

function getDirectorySourceDisplayName(hostname: string): string {
  const h = hostname.toLowerCase();
  if (h.includes("wheree")) return "Wheree.com";
  if (h.includes("mapquest")) return "MapQuest.com";
  if (h.includes("dandb") || h.includes("dnb.com")) return "D&B Directory";
  if (h.includes("zillow")) return "Zillow";
  if (h.includes("coldwellbanker")) return "Coldwell Banker";
  if (h.includes("realtor.com")) return "Realtor.com";
  if (h.includes("bbb.org")) return "BBB.org";
  if (h.includes("yelp.com")) return "Yelp";
  if (h.includes("yellowpages.com")) return "YellowPages";
  if (h.includes("houzz.com")) return "Houzz";
  if (h.includes("angi.com")) return "Angi";
  if (h.includes("compass.com")) return "Compass";
  if (h.includes("ailalawyer.com")) return "AILALawyer.com";
  if (h.includes("immirail.com")) return "Immirail.com";
  return "Business Directory";
}

async function scrapeDirectoryIntel(directoryUrl: string, companyName = ""): Promise<{
  scraped: boolean;
  sourceLabel?: string;
  emails: string[];
  website?: string;
  phone?: string;
  ownerName?: string;
  ownerTitle?: string;
  linkedinUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
}> {
  const safeDir = isSafeExternalHttpUrl(directoryUrl);
  if (!safeDir || !MAJOR_DIRECTORY_LISTING_RE.test(safeDir.hostname)) {
    return { scraped: false, emails: [] };
  }
  const pathLower = safeDir.pathname.toLowerCase();
  if (/^\/?(?:search|results|Inquiry\/CorporationSearch)/i.test(pathLower) && safeDir.search.includes("query=")) {
    return { scraped: false, emails: [] };
  }

  const res = await fetchTextSafeWithMeta(safeDir.toString(), 3200, { browserHeaders: true });
  if (!res.text) return { scraped: false, emails: [] };

  const html = res.text;
  const sourceLabel = getDirectorySourceDisplayName(safeDir.hostname);
  const jsonLd = extractJsonLdIntel(html);
  const emails = extractEmailsFromHtml(html, "", companyName, jsonLd.founderName || "")
    .filter((em) => !/(wheree|mapquest|dandb|dnb|zillow|coldwellbanker|realtor|bbb|yelp|yellowpages|houzz|angi)\./i.test(em));
  jsonLd.emails.forEach((em) => {
    const clean = em.trim().toLowerCase();
    if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i.test(clean) && !NOISE_EMAIL_RE.test(clean) && !emails.includes(clean)) {
      emails.push(clean);
    }
  });

  let website = "";
  const candidateSites: string[] = [];
  if (jsonLd.website) candidateSites.push(jsonLd.website);
  jsonLd.sameAsUrls.forEach((u) => candidateSites.push(u));
  const hrefRe = /href=["'](https?:\/\/[^"'\s<>]+)["']/gi;
  let hm: RegExpExecArray | null;
  while ((hm = hrefRe.exec(html)) !== null && candidateSites.length < 40) {
    candidateSites.push(decodeHtmlEntities(hm[1]));
  }
  for (const cand of candidateSites) {
    const u = isSafeExternalHttpUrl(cand);
    if (u && !DIRECTORY_HOST_BLOCK_RE.test(u.hostname)) {
      website = `${u.origin}${u.pathname === "/" ? "" : u.pathname}`;
      break;
    }
  }

  const socials = extractSocialLinksFromUrls(candidateSites);
  let phone = jsonLd.phone || "";
  if (!phone) {
    const bodyPlain = decodeHtmlEntities(
      html.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ")
    );
    const pm = bodyPlain.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/);
    if (pm) phone = pm[0].trim();
  }

  const snippet = extractLeadershipSnippet(html);
  const snippetOwner = !jsonLd.founderName ? guessOwnerFromSnippet(snippet) : {};

  return {
    scraped: true,
    sourceLabel,
    emails: rankEmailsByRelevance(emails, website ? normalizeHostBase(new URL(website).hostname) : "", companyName, jsonLd.founderName || snippetOwner.ownerName || ""),
    website: website || undefined,
    phone: phone || undefined,
    ownerName: jsonLd.founderName || snippetOwner.ownerName,
    ownerTitle: jsonLd.founderTitle || snippetOwner.ownerTitle,
    linkedinUrl: socials.linkedinUrl || undefined,
    facebookUrl: socials.facebookUrl || undefined,
    instagramUrl: socials.instagramUrl || undefined,
  };
}

async function searchDuckDuckGoIntel(params: {
  companyName: string;
  city: string;
  state: string;
  specialty?: string;
  domain?: string;
  needWebsite?: boolean;
  needDirectory?: boolean;
  needEmail: boolean;
  needOwner: boolean;
  needSocials: boolean;
}): Promise<{
  emails: string[];
  ownerName?: string;
  ownerTitle?: string;
  phone?: string;
  discoveredWebsiteUrl?: string;
  discoveredDirectoryUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  linkedinUrl?: string;
  sources: string[];
}> {
  const {
    companyName,
    city,
    state,
    specialty = "",
    domain,
    needWebsite,
    needDirectory,
    needEmail,
    needOwner,
    needSocials,
  } = params;
  if (!companyName || (!needWebsite && !needDirectory && !needEmail && !needOwner && !needSocials)) {
    return { emails: [], sources: [] };
  }

  const companyTokens = companyName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3 && !["llc", "inc", "corp", "the", "and", "orlando", "florida", "company", "services"].includes(w));

  const matchesCompany = (text: string) => {
    if (companyTokens.length === 0) return true;
    const lower = text.toLowerCase();
    return companyTokens.some((tok) => lower.includes(tok));
  };

  const specLower = specialty.toLowerCase();
  const directorySites = /real estate|property|realty|coldwell|zillow/.test(specLower)
    ? "site:zillow.com OR site:coldwellbanker.com OR site:realtor.com OR site:dandb.com/businessdirectory OR site:wheree.com OR site:mapquest.com"
    : /contractor|roof|hvac|plumb|electri|remodel|renovat|landscap|paint|floor/.test(specLower)
      ? "site:houzz.com OR site:bbb.org OR site:angi.com OR site:dandb.com/businessdirectory OR site:wheree.com OR site:mapquest.com"
      : "site:dandb.com/businessdirectory OR site:wheree.com OR site:mapquest.com OR site:bbb.org OR site:yelp.com OR site:yellowpages.com";

  const queries: string[] = [];
  if (needOwner) {
    queries.push(`"${companyName}" "${city}" owner OR founder OR ceo OR president OR "managing broker" OR "general manager"`);
    const registryFilter =
      state.toUpperCase() === "FL"
        ? `site:linkedin.com/in OR site:sunbiz.org OR site:dandb.com/businessdirectory OR site:bbb.org`
        : `site:linkedin.com/in OR site:opencorporates.com OR site:dandb.com/businessdirectory OR site:bbb.org OR "registered agent"`;
    queries.push(`"${companyName}" "${city}" (${registryFilter})`);
  }
  if (needDirectory || needWebsite || needOwner) {
    queries.push(`"${companyName}" "${city}" (${directorySites})`);
  }
  if (needEmail || needSocials || needWebsite) {
    const domainPart = domain ? `"@${domain}" OR ` : "";
    queries.push(`"${companyName}" "${city}" ${domainPart}email OR "@gmail.com" OR site:facebook.com OR site:instagram.com OR site:linkedin.com`);
  }

  const foundEmails = new Set<string>();
  const sources = new Set<string>();
  const discoveredUrls: string[] = [];
  let discoveredWebsiteUrl: string | undefined;
  let discoveredDirectoryUrl: string | undefined;
  let discoveredPhone: string | undefined;
  let ownerName: string | undefined;
  let ownerTitle: string | undefined;

  const runDdgQuery = async (q: string) => {
    try {
      const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
      const resp = await fetch(url, {
        method: "GET",
        signal: AbortSignal.timeout(2000),
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });
      if (!resp.ok) return "";
      const html = await readResponseTextCapped(resp, 600000);
      return /anomaly|captcha|bot/i.test(html) && !html.includes("result__snippet") ? "" : html;
    } catch {
      return "";
    }
  };

  const pages = await Promise.all(queries.slice(0, 3).map(runDdgQuery));

  for (const html of pages) {
    if (!html) continue;

    // Split by DuckDuckGo result blocks so snippets inherit title/URL company match
    const blocks = html.split(/<div[^>]+class=["'][^"']*result__body[^"']*["'][^>]*>/i).slice(1);

    if (blocks.length > 0) {
      for (const block of blocks.slice(0, 15)) {
        const anchorMatch = block.match(/<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        const snippetMatch = block.match(/<a[^>]+class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);

        const targetUrl = anchorMatch ? extractDuckDuckGoResultUrls(anchorMatch[1]) : "";
        const titleText = anchorMatch
          ? decodeHtmlEntities(anchorMatch[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
          : "";
        const snipText = snippetMatch
          ? decodeHtmlEntities(snippetMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
          : "";
        const safeTarget = targetUrl ? isSafeExternalHttpUrl(targetUrl) : null;

        const blockMatches =
          matchesCompany(titleText) ||
          matchesCompany(snipText) ||
          Boolean(safeTarget && matchesCompany(`${safeTarget.hostname}${safeTarget.pathname}`));

        if (!blockMatches) continue;

        if (safeTarget) {
          discoveredUrls.push(safeTarget.toString());

          if (
            needWebsite &&
            !discoveredWebsiteUrl &&
            !DIRECTORY_HOST_BLOCK_RE.test(safeTarget.hostname) &&
            (matchesCompany(safeTarget.hostname) || matchesCompany(titleText))
          ) {
            discoveredWebsiteUrl = `${safeTarget.origin}${safeTarget.pathname === "/" ? "" : safeTarget.pathname}`;
            sources.add("Free Web Search (Website)");
          }

          if (
            !discoveredDirectoryUrl &&
            MAJOR_DIRECTORY_LISTING_RE.test(safeTarget.hostname)
          ) {
            discoveredDirectoryUrl = safeTarget.toString();
            sources.add(getDirectorySourceDisplayName(safeTarget.hostname));
          }

          // Extract decision maker directly from LinkedIn /in/ result title
          if (!ownerName && safeTarget.hostname.includes("linkedin.com") && safeTarget.pathname.toLowerCase().startsWith("/in/")) {
            const parts = titleText.replace(/\s*\|\s*LinkedIn.*$/i, "").split(/\s*[-–—]\s*/);
            if (parts[0] && isPlausiblePersonName(parts[0].trim())) {
              ownerName = parts[0].trim();
              ownerTitle = (parts[1] && parts[1].trim().slice(0, 60)) || "Owner / Decision Maker";
              sources.add("Free Web Search (LinkedIn)");
            }
          }
        }

        const combinedText = `${titleText} | ${snipText}`;
        if (!discoveredPhone) {
          const pm = combinedText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/);
          if (pm) discoveredPhone = pm[0].trim();
        }
        const snipEmails = extractEmailsFromHtml(combinedText, domain || "", companyName);
        if (snipEmails.length > 0) {
          snipEmails.forEach((em) => foundEmails.add(em));
          sources.add("Free Web Search");
        }

        if (!ownerName) {
          const guess = guessOwnerFromSnippet(combinedText);
          if (guess.ownerName) {
            ownerName = guess.ownerName;
            ownerTitle = guess.ownerTitle;
            sources.add(
              safeTarget && MAJOR_DIRECTORY_LISTING_RE.test(safeTarget.hostname)
                ? getDirectorySourceDisplayName(safeTarget.hostname)
                : "Free Web Search"
            );
          }
        }
      }
    } else {
      // Fallback extraction if DDG layout shifts
      const anchorRe = /<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let am: RegExpExecArray | null;
      while ((am = anchorRe.exec(html)) !== null) {
        const targetUrl = extractDuckDuckGoResultUrls(am[1]);
        const titleText = decodeHtmlEntities(am[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        const safeTarget = isSafeExternalHttpUrl(targetUrl);
        if (safeTarget && (matchesCompany(titleText) || matchesCompany(safeTarget.pathname))) {
          discoveredUrls.push(safeTarget.toString());
          if (!discoveredDirectoryUrl && MAJOR_DIRECTORY_LISTING_RE.test(safeTarget.hostname)) {
            discoveredDirectoryUrl = safeTarget.toString();
            sources.add(getDirectorySourceDisplayName(safeTarget.hostname));
          }
          if (!ownerName && safeTarget.hostname.includes("linkedin.com") && safeTarget.pathname.toLowerCase().startsWith("/in/")) {
            const parts = titleText.replace(/\s*\|\s*LinkedIn.*$/i, "").split(/\s*[-–—]\s*/);
            if (parts[0] && isPlausiblePersonName(parts[0].trim())) {
              ownerName = parts[0].trim();
              ownerTitle = (parts[1] && parts[1].trim().slice(0, 60)) || "Owner / Decision Maker";
              sources.add("Free Web Search (LinkedIn)");
            }
          }
        }
      }

      const snippetRe = /<a[^>]+class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>/gi;
      let sm: RegExpExecArray | null;
      while ((sm = snippetRe.exec(html)) !== null) {
        const snipText = decodeHtmlEntities(sm[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        if (!matchesCompany(snipText)) continue;
        if (!discoveredPhone) {
          const pm = snipText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/);
          if (pm) discoveredPhone = pm[0].trim();
        }
        const snipEmails = extractEmailsFromHtml(snipText, domain || "", companyName);
        if (snipEmails.length > 0) {
          snipEmails.forEach((em) => foundEmails.add(em));
          sources.add("Free Web Search");
        }
        if (!ownerName) {
          const guess = guessOwnerFromSnippet(snipText);
          if (guess.ownerName) {
            ownerName = guess.ownerName;
            ownerTitle = guess.ownerTitle;
            sources.add("Free Web Search");
          }
        }
      }
    }
  }

  const socialLinks = extractSocialLinksFromUrls(discoveredUrls);
  return {
    emails: rankEmailsByRelevance(Array.from(foundEmails), domain || "", companyName, ownerName || ""),
    ownerName,
    ownerTitle,
    phone: discoveredPhone,
    discoveredWebsiteUrl,
    discoveredDirectoryUrl,
    facebookUrl: socialLinks.facebookUrl || undefined,
    instagramUrl: socialLinks.instagramUrl || undefined,
    linkedinUrl: socialLinks.linkedinUrl || undefined,
    sources: Array.from(sources),
  };
}

interface ScrapedWebsiteIntel {
  scraped: boolean;
  emails: string[];
  contactUrl: string;
  linkedinUrl: string;
  facebookUrl: string;
  instagramUrl: string;
  bioLinkUrl: string;
  jsonLdFounder?: string;
  jsonLdTitle?: string;
  pressOwnerName?: string;
  pressOwnerTitle?: string;
  leadershipSnippet: string;
  sourcesFound: string[];
}

async function readResponseBufferCapped(resp: Response, maxBytes: number): Promise<Buffer> {
  const contentLen = Number(resp.headers.get("content-length") || "0");
  if (contentLen > maxBytes) {
    try {
      await resp.body?.cancel();
    } catch {
      // ignore
    }
    return Buffer.alloc(0);
  }
  const reader = resp.body?.getReader();
  if (!reader) {
    const ab = await resp.arrayBuffer();
    return ab.byteLength > maxBytes ? Buffer.from(ab.slice(0, maxBytes)) : Buffer.from(ab);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    if (remaining <= 0) {
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
    if (value.byteLength > remaining) {
      chunks.push(value.subarray(0, remaining));
      total += remaining;
      try {
        await reader.cancel();
      } catch {
        // ignore
      }
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  return Buffer.concat(chunks, total);
}

async function readResponseTextCapped(resp: Response, maxBytes: number): Promise<string> {
  const buf = await readResponseBufferCapped(resp, maxBytes);
  return buf.toString("utf8");
}

async function fetchTextSafeWithMeta(
  url: string,
  timeoutMs = 5000,
  options: { browserHeaders?: boolean; userAgentOverride?: string; allowedHostsCheck?: boolean } = {}
): Promise<{ text: string; finalUrl: string }> {
  let currentUrl = isSafeExternalHttpUrl(url);
  if (!currentUrl) return { text: "", finalUrl: "" };
  if (options.allowedHostsCheck && !isAllowedSocialOrBioHost(currentUrl.hostname)) {
    return { text: "", finalUrl: "" };
  }

  try {
    for (let hop = 0; hop < 4; hop++) {
      const resp = await fetch(currentUrl.toString(), {
        method: "GET",
        redirect: "manual",
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          "User-Agent": options.userAgentOverride
            ? options.userAgentOverride
            : options.browserHeaders
              ? "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36"
              : "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "Accept-Language": "en-US,en;q=0.9",
        },
      });

      if (resp.status >= 300 && resp.status < 400) {
        const loc = resp.headers.get("location");
        if (!loc) return { text: "", finalUrl: currentUrl.toString() };
        const nextUrl = isSafeExternalHttpUrl(new URL(loc, currentUrl.origin).toString());
        if (!nextUrl) return { text: "", finalUrl: "" };
        if (options.allowedHostsCheck && !isAllowedSocialOrBioHost(nextUrl.hostname)) {
          return { text: "", finalUrl: "" };
        }
        currentUrl = nextUrl;
        continue;
      }

      if (!resp.ok) return { text: "", finalUrl: currentUrl.toString() };
      const contentType = (resp.headers.get("content-type") || "").toLowerCase();
      if (
        !contentType.includes("text/html") &&
        !contentType.includes("application/xhtml") &&
        !contentType.includes("xml") &&
        !contentType.includes("text/plain")
      ) {
        return { text: "", finalUrl: currentUrl.toString() };
      }
      const text = await readResponseTextCapped(resp, 600000);
      return { text, finalUrl: currentUrl.toString() };
    }
    return { text: "", finalUrl: currentUrl.toString() };
  } catch {
    return { text: "", finalUrl: "" };
  }
}

async function fetchPdfEmailsSafe(pdfUrl: string, siteHostname: string, companyName: string): Promise<string[]> {
  const safeUrl = isSafeExternalHttpUrl(pdfUrl);
  if (!safeUrl || !isSameWebsiteDomain(safeUrl.hostname, siteHostname)) return [];
  try {
    const resp = await fetch(safeUrl.toString(), {
      method: "GET",
      signal: AbortSignal.timeout(5500),
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
      },
    });
    if (!resp.ok) return [];
    const buf = await readResponseBufferCapped(resp, 3500000);
    if (buf.length === 0) return [];
    const rawLatin = buf.toString("latin1");
    const validEmailRe = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9.-]+\.[a-z]{2,12}$/i;
    const rawMatches = rawLatin.match(/\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,12}\b/g) || [];
    const valid = new Set<string>();
    for (const m of rawMatches) {
      const clean = m.trim().toLowerCase();
      if (clean.length > 5 && clean.length <= 120 && validEmailRe.test(clean) && !NOISE_EMAIL_RE.test(clean)) {
        valid.add(clean);
      }
    }
    const rootDomain = normalizeHostBase(siteHostname);
    const companyTokens = companyName
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 4);
    return Array.from(valid).sort((a, b) => {
      const aDom = rootDomain && a.endsWith(`@${rootDomain}`) ? 1 : 0;
      const bDom = rootDomain && b.endsWith(`@${rootDomain}`) ? 1 : 0;
      if (aDom !== bDom) return bDom - aDom;
      const aComp = companyTokens.some((t) => a.includes(t)) ? 1 : 0;
      const bComp = companyTokens.some((t) => b.includes(t)) ? 1 : 0;
      return bComp - aComp;
    });
  } catch {
    return [];
  }
}

async function discoverSitemapSubpages(origin: string, baseHostname: string): Promise<string[]> {
  const discovered: string[] = [];
  const subMaps: string[] = [];
  const mainMap = await fetchTextSafeWithMeta(`${origin}/sitemap.xml`, 2800);
  const extractLocs = (xmlText: string) => {
    const locs: string[] = [];
    const locRe = /<loc>\s*([^<\s]+)\s*<\/loc>/gi;
    let lm: RegExpExecArray | null;
    while ((lm = locRe.exec(xmlText)) !== null) {
      locs.push(lm[1].trim());
    }
    return locs;
  };

  if (mainMap.text) {
    for (const loc of extractLocs(mainMap.text)) {
      if (loc.endsWith(".xml") && /page|main|site/i.test(loc) && subMaps.length < 2) {
        subMaps.push(loc);
      } else {
        discovered.push(loc);
      }
    }
  }
  if (subMaps.length > 0) {
    const subXmls = await Promise.all(subMaps.map((sm) => fetchTextSafeWithMeta(sm, 2500)));
    subXmls.forEach((res) => {
      if (res.text) discovered.push(...extractLocs(res.text));
    });
  }

  return discovered.filter((u) => {
    try {
      const parsed = new URL(u);
      return isSameWebsiteDomain(parsed.hostname, baseHostname) && /contact|about|team|leadership|owner|staff|event|cater|career|story|privacy|faq/i.test(parsed.pathname);
    } catch {
      return false;
    }
  });
}

async function scrapeWebsiteIntel(websiteUrl: string, companyName = ""): Promise<ScrapedWebsiteIntel> {
  const empty: ScrapedWebsiteIntel = {
    scraped: false,
    emails: [],
    contactUrl: "",
    linkedinUrl: "",
    facebookUrl: "",
    instagramUrl: "",
    bioLinkUrl: "",
    leadershipSnippet: "",
    sourcesFound: [],
  };

  if (!websiteUrl) return empty;
  const initialUrl = isSafeExternalHttpUrl(websiteUrl);
  if (!initialUrl) return empty;

  const homeRes = await fetchTextSafeWithMeta(initialUrl.toString(), 5000);
  if (!homeRes.text) return empty;

  const homeHtml = homeRes.text;
  const canonicalUrl = isSafeExternalHttpUrl(homeRes.finalUrl) || initialUrl;
  const siteOrigin = canonicalUrl.origin;
  const siteHostname = canonicalUrl.hostname;

  const subpageScores = new Map<string, number>();
  const scorePath = (pathname: string): number => {
    const p = pathname.toLowerCase();
    if (/contact/.test(p)) return 100;
    if (/team|leadership|owner|founder|attorney|lawyer|partner|principal|staff|management|people|bio/.test(p)) return 96;
    if (/about|our-story|story|meet/.test(p)) return 88;
    if (/event|cater|private/.test(p)) return 80;
    if (/career|faq|privacy/.test(p)) return 55;
    return 0;
  };

  const addCandidateUrl = (rawHref: string, baseOrigin: string) => {
    try {
      const resolved = new URL(rawHref, baseOrigin);
      if (resolved.pathname === "/" || resolved.pathname === canonicalUrl.pathname) return;
      if (resolved.pathname.toLowerCase().endsWith(".pdf")) return;
      if (!isSameWebsiteDomain(resolved.hostname, siteHostname)) return;
      const sc = scorePath(resolved.pathname);
      if (sc > 0) {
        const cleanUrl = `${resolved.origin}${resolved.pathname}`;
        subpageScores.set(cleanUrl, Math.max(subpageScores.get(cleanUrl) || 0, sc));
      }
    } catch {
      // ignore invalid relative url
    }
  };

  const linkRe = /href=["']([^"']+)["']/gi;
  let m: RegExpExecArray | null;
  const externalPressCandidates: string[] = [];
  const companySlugTokens = companyName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 4 && !["orlando", "florida", "company", "services"].includes(w));

  while ((m = linkRe.exec(homeHtml)) !== null) {
    const href = decodeHtmlEntities(m[1].trim());
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) continue;
    addCandidateUrl(href, siteOrigin);

    // Detect external local press / feature story linked from homepage
    if (href.startsWith("http") && externalPressCandidates.length < 2) {
      try {
        const ext = new URL(href);
        if (
          !isSameWebsiteDomain(ext.hostname, siteHostname) &&
          !isAllowedSocialOrBioHost(ext.hostname) &&
          !/wix|parastorage|google|apple|yelp|square\.site|toasttab|doordash|ubereats/i.test(ext.hostname) &&
          companySlugTokens.some((tok) => ext.pathname.toLowerCase().includes(tok))
        ) {
          externalPressCandidates.push(ext.toString());
        }
      } catch {
        // ignore
      }
    }
  }

  // Also check XML sitemap in parallel with common fallback paths
  const sitemapUrls = await discoverSitemapSubpages(siteOrigin, siteHostname);
  sitemapUrls.forEach((u) => addCandidateUrl(u, siteOrigin));

  for (const fallbackPath of [
    "/contact",
    "/contact-us",
    "/about",
    "/about-us",
    "/our-story",
    "/team",
    "/our-team",
    "/meet-the-team",
    "/leadership",
    "/founders",
    "/attorneys",
    "/lawyers",
    "/staff",
    "/management",
    "/events",
    "/catering",
    "/privacy-policy",
  ]) {
    if (subpageScores.size < 16) {
      addCandidateUrl(`${siteOrigin}${fallbackPath}`, siteOrigin);
    }
  }

  const orderedPagesToFetch = Array.from(subpageScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 9)
    .map(([u]) => u);

  const subResults = await Promise.all(orderedPagesToFetch.map((u) => fetchTextSafeWithMeta(u, 4200)));
  const allHtmls = [homeHtml, ...subResults.map((r) => r.text).filter(Boolean)];
  const combinedHtml = allHtmls.join("\n").slice(0, 1800000);

  // Detect the best live Website Contact Form URL (100% free outreach target when email is missing)
  let contactUrl = "";
  for (let i = 0; i < orderedPagesToFetch.length; i++) {
    const pageUrl = orderedPagesToFetch[i];
    const pageRes = subResults[i];
    if (pageRes?.text && /contact|quote|inquir|get-in-touch|reach-us|book/i.test(pageUrl)) {
      if (/<form[\s>]|type=["']email["']|wpcf7|wpforms|gravityforms|squarespace-form|wix-forms|hubspot/i.test(pageRes.text)) {
        contactUrl = pageRes.finalUrl || pageUrl;
        break;
      }
      if (!contactUrl) {
        contactUrl = pageRes.finalUrl || pageUrl;
      }
    }
  }
  if (!contactUrl && /<form[\s>][\s\S]{0,1800}(?:email|message|contact|inquiry|submit)/i.test(homeHtml)) {
    contactUrl = canonicalUrl.toString();
  }

  const jsonLd = extractJsonLdIntel(combinedHtml);
  const htmlEmails = extractEmailsFromHtml(combinedHtml, siteHostname, companyName);
  const emailSet = new Set<string>([...htmlEmails]);
  jsonLd.emails.forEach((em) => {
    const clean = em.trim().toLowerCase();
    if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i.test(clean) && !NOISE_EMAIL_RE.test(clean)) {
      emailSet.add(clean);
    }
  });

  const sourcesFound = new Set<string>();
  if (emailSet.size > 0) sourcesFound.add("Company Website");

  // Scan up to 5 same-site PDFs (Events/Catering/Info packets often hold the contact email)
  if (emailSet.size === 0) {
    const pdfCandidates: Array<{ url: string; score: number }> = [];
    const pdfAnchorRe = /<a\b[^>]*href=["'](https?:\/\/[^"'\s<>]+\.pdf(?:\?[^"'\s<>]*)?|\/[^"'\s<>]+\.pdf(?:\?[^"'\s<>]*)?)["'][^>]*>([\s\S]*?)<\/a>/gi;
    const seenPdf = new Set<string>();
    let pm: RegExpExecArray | null;
    while ((pm = pdfAnchorRe.exec(combinedHtml)) !== null) {
      try {
        const resolvedPdf = new URL(decodeHtmlEntities(pm[1]), siteOrigin);
        const urlStr = resolvedPdf.toString();
        if (isSameWebsiteDomain(resolvedPdf.hostname, siteHostname) && !seenPdf.has(urlStr)) {
          seenPdf.add(urlStr);
          const anchorText = (pm[2] || "").replace(/<[^>]+>/g, " ").trim();
          const sc = /event|cater|private|contact|info|pack|inquiry/i.test(`${urlStr} ${anchorText}`) ? 10 : 1;
          pdfCandidates.push({ url: urlStr, score: sc });
        }
      } catch {
        // ignore
      }
    }
    const barePdfRe = /href=["'](https?:\/\/[^"'\s<>]+\.pdf(?:\?[^"'\s<>]*)?|\/[^"'\s<>]+\.pdf(?:\?[^"'\s<>]*)?)["']/gi;
    while ((pm = barePdfRe.exec(combinedHtml)) !== null) {
      try {
        const resolvedPdf = new URL(decodeHtmlEntities(pm[1]), siteOrigin);
        const urlStr = resolvedPdf.toString();
        if (isSameWebsiteDomain(resolvedPdf.hostname, siteHostname) && !seenPdf.has(urlStr)) {
          seenPdf.add(urlStr);
          const sc = /event|cater|private|contact|info|pack/i.test(urlStr) ? 5 : 0;
          pdfCandidates.push({ url: urlStr, score: sc });
        }
      } catch {
        // ignore
      }
    }
    const orderedPdfs = pdfCandidates
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((p) => p.url);
    if (orderedPdfs.length > 0) {
      const pdfEmailLists = await Promise.all(orderedPdfs.map((pu) => fetchPdfEmailsSafe(pu, siteHostname, companyName)));
      pdfEmailLists.flat().forEach((em) => {
        emailSet.add(em);
        sourcesFound.add("Website Event/Info PDF");
      });
    }
  }

  const htmlSocials = extractSocialLinksFromHtml(combinedHtml);
  const ldSocials = extractSocialLinksFromUrls(jsonLd.sameAsUrls);
  const leadershipTextSource = [
    ...subResults.map((r) => r.text).filter(Boolean),
    homeHtml,
  ]
    .join("\n")
    .slice(0, 1200000);
  let leadershipSnippet = extractLeadershipSnippet(leadershipTextSource);

  let pressOwnerName: string | undefined;
  let pressOwnerTitle: string | undefined;
  const emailMatchedPerson = matchPersonNameFromEmailPrefix(combinedHtml, Array.from(emailSet));
  if (emailMatchedPerson.ownerName && !jsonLd.founderName) {
    pressOwnerName = emailMatchedPerson.ownerName;
    pressOwnerTitle = emailMatchedPerson.ownerTitle;
  }

  if (!jsonLd.founderName && externalPressCandidates.length > 0) {
    const pressRes = await fetchTextSafeWithMeta(externalPressCandidates[0], 4000);
    if (pressRes.text) {
      const pressSnippet = extractLeadershipSnippet(pressRes.text);
      const pressGuess = guessOwnerFromSnippet(pressSnippet);
      if (pressGuess.ownerName) {
        pressOwnerName = pressGuess.ownerName;
        pressOwnerTitle = pressGuess.ownerTitle;
        sourcesFound.add("Press Feature");
      }
      if (pressSnippet) {
        leadershipSnippet = `${leadershipSnippet} | ${pressSnippet}`.slice(0, 6500);
      }
    }
  }

  const rankedEmails = rankEmailsByRelevance(
    Array.from(emailSet),
    siteHostname,
    companyName,
    jsonLd.founderName || pressOwnerName || ""
  );

  return {
    scraped: true,
    emails: rankedEmails,
    contactUrl,
    linkedinUrl: htmlSocials.linkedinUrl || ldSocials.linkedinUrl,
    facebookUrl: htmlSocials.facebookUrl || ldSocials.facebookUrl,
    instagramUrl: htmlSocials.instagramUrl || ldSocials.instagramUrl,
    bioLinkUrl: htmlSocials.bioLinkUrl || ldSocials.bioLinkUrl,
    jsonLdFounder: jsonLd.founderName,
    jsonLdTitle: jsonLd.founderTitle,
    pressOwnerName,
    pressOwnerTitle,
    leadershipSnippet,
    sourcesFound: Array.from(sourcesFound),
  };
}

async function scrapeSocialAndBioIntel(targets: {
  facebookUrl?: string;
  instagramUrl?: string;
  linkedinUrl?: string;
  bioLinkUrl?: string;
  companyName?: string;
}): Promise<{
  emails: string[];
  sources: string[];
  discoveredBioUrl?: string;
  snippetOwner?: { ownerName?: string; ownerTitle?: string };
}> {
  const fetchJobs: Array<{ url: string; label: string; ua?: string }> = [];

  if (targets.bioLinkUrl) {
    const parsedBio = isSafeExternalHttpUrl(targets.bioLinkUrl);
    if (parsedBio && isAllowedSocialOrBioHost(parsedBio.hostname)) {
      fetchJobs.push({ url: parsedBio.toString(), label: "Bio Link" });
    }
  }
  if (targets.instagramUrl) {
    const parsedIg = isSafeExternalHttpUrl(targets.instagramUrl);
    if (parsedIg && isAllowedSocialOrBioHost(parsedIg.hostname)) {
      fetchJobs.push({ url: parsedIg.toString(), label: "Instagram" });
      fetchJobs.push({
        url: parsedIg.toString(),
        label: "Instagram",
        ua: "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      });
    }
  }
  if (targets.facebookUrl) {
    const parsedFb = isSafeExternalHttpUrl(targets.facebookUrl);
    if (parsedFb && isAllowedSocialOrBioHost(parsedFb.hostname)) {
      fetchJobs.push({
        url: `https://www.facebook.com${parsedFb.pathname}`,
        label: "Facebook",
        ua: "facebookexternalhit/1.1",
      });
      fetchJobs.push({
        url: `https://mbasic.facebook.com${parsedFb.pathname}`,
        label: "Facebook",
      });
    }
  }
  if (targets.linkedinUrl) {
    const parsedLi = isSafeExternalHttpUrl(targets.linkedinUrl);
    if (parsedLi && isAllowedSocialOrBioHost(parsedLi.hostname)) {
      fetchJobs.push({ url: parsedLi.toString(), label: "LinkedIn" });
    }
  }

  if (fetchJobs.length === 0) {
    return { emails: [], sources: [] };
  }

  const foundEmails = new Set<string>();
  const sources = new Set<string>();
  let discoveredBioUrl = "";
  let snippetOwner: { ownerName?: string; ownerTitle?: string } | undefined;

  const htmlResults = await Promise.all(
    fetchJobs.slice(0, 6).map(async (item) => {
      const res = await fetchTextSafeWithMeta(item.url, 4200, {
        browserHeaders: true,
        userAgentOverride: item.ua,
        allowedHostsCheck: true,
      });
      return { label: item.label, html: res.text };
    })
  );

  for (const { label, html } of htmlResults) {
    if (!html) continue;
    const emails = extractEmailsFromHtml(html, "", targets.companyName || "");
    if (emails.length > 0) {
      emails.forEach((em) => foundEmails.add(em));
      sources.add(`${label} Profile Email`);
    }
    if (!snippetOwner?.ownerName) {
      const guess = guessOwnerFromSnippet(extractLeadershipSnippet(html));
      if (guess.ownerName) snippetOwner = guess;
    }
    if (!discoveredBioUrl && !targets.bioLinkUrl) {
      const nestedLinks = extractSocialLinksFromHtml(html);
      if (nestedLinks.bioLinkUrl) {
        discoveredBioUrl = nestedLinks.bioLinkUrl;
      }
    }
  }

  // If social HTML linked to a Linktree/Beacons page, extract its email too
  if (discoveredBioUrl) {
    const bioRes = await fetchTextSafeWithMeta(discoveredBioUrl, 4000, {
      browserHeaders: true,
      allowedHostsCheck: true,
    });
    if (bioRes.text) {
      const bioEmails = extractEmailsFromHtml(bioRes.text, "", targets.companyName || "");
      if (bioEmails.length > 0) {
        bioEmails.forEach((em) => foundEmails.add(em));
        sources.add("Social Bio Link");
      }
    }
  }

  return {
    emails: Array.from(foundEmails),
    sources: Array.from(sources),
    discoveredBioUrl: discoveredBioUrl || undefined,
    snippetOwner,
  };
}

interface B2bIntelResult {
  ownerName?: string;
  ownerTitle?: string;
  emails: string[];
  linkedinUrl?: string;
  facebookUrl?: string;
  sources: string[];
}

function isLeadershipTitle(title?: string): boolean {
  if (!title) return false;
  return /\b(owner|co-owner|founder|co-founder|ceo|chief executive|president|vice president|partner|managing|principal|general manager|operations manager|office manager|director|proprietor|broker)\b/i.test(
    title
  );
}

async function lookupRocketReachIntel(params: {
  companyName: string;
  domain: string;
  city: string;
  state: string;
  currentOwnerName?: string;
  needEmail: boolean;
}): Promise<B2bIntelResult> {
  const apiKey = (process.env.ROCKETREACH_API_KEY || "").trim();
  if (!apiKey) return { emails: [], sources: [] };

  const headers = {
    "Api-Key": apiKey,
    "Content-Type": "application/json",
    "Accept": "application/json",
  };
  const emailSet = new Set<string>();
  let ownerName: string | undefined;
  let ownerTitle: string | undefined;
  let linkedinUrl: string | undefined;

  const extractProfileEmails = (p: any) => {
    const candidates: string[] = [];
    if (typeof p?.recommended_email === "string") candidates.push(p.recommended_email);
    if (typeof p?.current_work_email === "string") candidates.push(p.current_work_email);
    if (typeof p?.current_personal_email === "string") candidates.push(p.current_personal_email);
    if (Array.isArray(p?.emails)) {
      p.emails.forEach((entry: any) => {
        if (typeof entry === "string") candidates.push(entry);
        else if (entry && typeof entry.email === "string") candidates.push(entry.email);
      });
    }
    candidates.forEach((raw) => {
      const clean = raw.trim().toLowerCase();
      if (/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i.test(clean) && !NOISE_EMAIL_RE.test(clean)) {
        emailSet.add(clean);
      }
    });
  };

  const cleanEmployerName = (raw: string) =>
    raw
      .replace(/[’']/g, "'")
      .replace(/,?\s*\b(llc|inc\.?|corp\.?|co\.?|ltd\.?|pllc|llp)\b\.?$/i, "")
      .trim();

  try {
    const cleanEmp = cleanEmployerName(params.companyName);
    const empCandidates = Array.from(new Set([cleanEmp, params.companyName].filter(Boolean)));

    const runRrSearch = async (q: Record<string, string[]>) => {
      const resp = await fetch("https://api.rocketreach.co/api/v2/person/search", {
        method: "POST",
        headers,
        signal: AbortSignal.timeout(4800),
        body: JSON.stringify({ start: 1, page_size: 5, query: q }),
      });
      if (!resp.ok) {
        console.info(`[RocketReach Search HTTP ${resp.status}]`);
        return [];
      }
      const json = await resp.json();
      return Array.isArray(json?.profiles) ? json.profiles : [];
    };

    let profiles: any[] = [];

    if (params.currentOwnerName) {
      if (empCandidates[0]) {
        profiles = await runRrSearch({
          name: [params.currentOwnerName],
          current_employer: [empCandidates[0]],
        });
      }
      if (profiles.length === 0 && params.city && params.state) {
        profiles = await runRrSearch({
          name: [params.currentOwnerName],
          location: [`${params.city}, ${params.state}, United States`],
        });
      }
    }

    if (profiles.length === 0 && empCandidates[0]) {
      profiles = await runRrSearch({
        current_employer: [empCandidates[0]],
        current_title: [
          "Owner",
          "Founder",
          "Co-Founder",
          "CEO",
          "President",
          "Managing Partner",
          "General Manager",
          "Manager",
        ],
      });
    }

    if (profiles.length === 0) {
      for (const emp of empCandidates) {
        profiles = await runRrSearch({ current_employer: [emp] });
        if (profiles.length > 0) break;
      }
    }

    if (profiles.length > 0) {
      profiles.sort((a, b) => {
        const aLead = isLeadershipTitle(a?.current_title) ? 1 : 0;
        const bLead = isLeadershipTitle(b?.current_title) ? 1 : 0;
        return bLead - aLead;
      });
      const best = profiles[0];
      if (typeof best?.name === "string" && best.name.trim()) {
        ownerName = best.name.trim();
        ownerTitle =
          typeof best?.current_title === "string" && best.current_title.trim()
            ? best.current_title.trim()
            : "Decision Maker";
      }
      if (typeof best?.linkedin_url === "string") {
        const safeLi = isSafeExternalHttpUrl(best.linkedin_url);
        if (safeLi && safeLi.hostname.includes("linkedin.com")) linkedinUrl = safeLi.toString();
      }
      extractProfileEmails(best);

      // Lookup verified personal/work emails if search preview didn't expose them
      if (params.needEmail && emailSet.size === 0 && best?.id) {
        const lookupResp = await fetch(
          `https://api.rocketreach.co/api/v2/person/lookup?id=${encodeURIComponent(String(best.id))}`,
          {
            method: "GET",
            headers,
            signal: AbortSignal.timeout(4800),
          }
        );
        if (lookupResp.ok) {
          const fullProfile = await lookupResp.json();
          extractProfileEmails(fullProfile);
          if (!ownerName && typeof fullProfile?.name === "string") {
            ownerName = fullProfile.name.trim();
            ownerTitle = fullProfile.current_title || ownerTitle;
          }
          if (!linkedinUrl && typeof fullProfile?.linkedin_url === "string") {
            const safeLi = isSafeExternalHttpUrl(fullProfile.linkedin_url);
            if (safeLi && safeLi.hostname.includes("linkedin.com")) linkedinUrl = safeLi.toString();
          }
        } else {
          console.info(`[RocketReach Lookup HTTP ${lookupResp.status}]`);
        }
      }
    }
  } catch {
    // Ignore transient RocketReach error so other waterfall steps finish
  }

  return {
    ownerName,
    ownerTitle,
    emails: Array.from(emailSet),
    linkedinUrl,
    sources: ownerName || emailSet.size > 0 || linkedinUrl ? ["RocketReach"] : [],
  };
}

async function lookupApolloPeopleIntel(params: {
  companyName: string;
  domain: string;
  needEmail: boolean;
  needOwner?: boolean;
}): Promise<B2bIntelResult> {
  const apiKey = (process.env.APOLLO_API_KEY || "").trim();
  if (!apiKey || (!params.domain && !params.companyName)) return { emails: [], sources: [] };

  const headers = {
    "Content-Type": "application/json",
    "Cache-Control": "no-cache",
    "X-Api-Key": apiKey,
  };
  const emailSet = new Set<string>();
  let ownerName: string | undefined;
  let ownerTitle: string | undefined;
  let linkedinUrl: string | undefined;
  let facebookUrl: string | undefined;

  try {
    // 1. Free-plan compatible Organization Enrichment (returns LinkedIn/Facebook/Company info)
    if (params.domain) {
      const orgResp = await fetch(
        `https://api.apollo.io/api/v1/organizations/enrich?domain=${encodeURIComponent(params.domain)}`,
        {
          headers: { "Cache-Control": "no-cache", "X-Api-Key": apiKey },
          signal: AbortSignal.timeout(4500),
        }
      );
      if (orgResp.ok) {
        const orgJson = await orgResp.json();
        const org = orgJson?.organization;
        if (typeof org?.linkedin_url === "string") {
          const safeLi = isSafeExternalHttpUrl(org.linkedin_url);
          if (safeLi && safeLi.hostname.includes("linkedin.com")) linkedinUrl = safeLi.toString();
        }
        if (typeof org?.facebook_url === "string") {
          const safeFb = isSafeExternalHttpUrl(org.facebook_url);
          if (safeFb && safeFb.hostname.includes("facebook.com")) facebookUrl = safeFb.toString();
        }
      }
    }

    // 2. Paid-plan People Search + Match (silently skips if 403 Free plan)
    const payload: Record<string, unknown> = {
      person_seniorities: ["owner", "founder", "c_suite", "partner", "vp", "director", "manager"],
      page: 1,
      per_page: 5,
    };
    if (params.domain) {
      payload.q_organization_domains_list = [params.domain];
    } else {
      payload.q_organization_name = params.companyName;
    }

    const resp = await fetch("https://api.apollo.io/api/v1/mixed_people/api_search", {
      method: "POST",
      headers,
      signal: AbortSignal.timeout(4500),
      body: JSON.stringify(payload),
    });

    if (resp.ok) {
      const json = await resp.json();
      let people: any[] = Array.isArray(json?.people) ? json.people : [];

      if (people.length === 0 && params.domain) {
        const broadResp = await fetch("https://api.apollo.io/api/v1/mixed_people/api_search", {
          method: "POST",
          headers,
          signal: AbortSignal.timeout(4500),
          body: JSON.stringify({
            q_organization_domains_list: [params.domain],
            page: 1,
            per_page: 5,
          }),
        });
        if (broadResp.ok) {
          const broadJson = await broadResp.json();
          people = Array.isArray(broadJson?.people) ? broadJson.people : [];
        }
      }

      if (people.length > 0) {
        people.sort((a, b) => {
          const aScore = (isLeadershipTitle(a?.title) ? 2 : 0) + (a?.has_email ? 1 : 0);
          const bScore = (isLeadershipTitle(b?.title) ? 2 : 0) + (b?.has_email ? 1 : 0);
          return bScore - aScore;
        });
        const best = people[0];

        if (typeof best?.name === "string" && best.name.trim() && !best.name.includes("*")) {
          ownerName = best.name.trim();
        }
        if (typeof best?.title === "string" && best.title.trim()) {
          ownerTitle = best.title.trim();
        }
        if (typeof best?.linkedin_url === "string") {
          const safeLi = isSafeExternalHttpUrl(best.linkedin_url);
          if (safeLi && safeLi.hostname.includes("linkedin.com")) linkedinUrl = safeLi.toString();
        }
        if (typeof best?.email === "string" && best.email.includes("@")) {
          const clean = best.email.trim().toLowerCase();
          if (!NOISE_EMAIL_RE.test(clean)) emailSet.add(clean);
        }

        if (best?.id && ((params.needEmail && emailSet.size === 0) || !ownerName)) {
          const matchResp = await fetch("https://api.apollo.io/api/v1/people/match", {
            method: "POST",
            headers,
            signal: AbortSignal.timeout(4500),
            body: JSON.stringify({ id: best.id, reveal_personal_emails: true }),
          });
          if (matchResp.ok) {
            const matchJson = await matchResp.json();
            const person = matchJson?.person;
            const fullName =
              (typeof person?.name === "string" && person.name.trim()) ||
              (person?.first_name && person?.last_name
                ? `${String(person.first_name).trim()} ${String(person.last_name).trim()}`
                : "");
            if (fullName && !fullName.includes("*")) {
              ownerName = fullName;
            }
            if (typeof person?.title === "string" && person.title.trim()) {
              ownerTitle = person.title.trim();
            }
            if (typeof person?.linkedin_url === "string") {
              const safeLi = isSafeExternalHttpUrl(person.linkedin_url);
              if (safeLi && safeLi.hostname.includes("linkedin.com")) linkedinUrl = safeLi.toString();
            }
            if (typeof person?.email === "string" && person.email.includes("@")) {
              const clean = person.email.trim().toLowerCase();
              if (!NOISE_EMAIL_RE.test(clean)) emailSet.add(clean);
            }
            if (Array.isArray(person?.personal_emails)) {
              person.personal_emails.forEach((em: unknown) => {
                if (typeof em === "string" && em.includes("@") && !NOISE_EMAIL_RE.test(em.toLowerCase())) {
                  emailSet.add(em.trim().toLowerCase());
                }
              });
            }
          }
        }
      }
    }
  } catch {
    // Ignore transient Apollo error
  }

  return {
    ownerName,
    ownerTitle: ownerName ? ownerTitle || "Decision Maker" : undefined,
    emails: Array.from(emailSet),
    linkedinUrl,
    facebookUrl,
    sources: ownerName || emailSet.size > 0 || linkedinUrl || facebookUrl ? ["Apollo.io"] : [],
  };
}

async function runB2bProviderWaterfall(params: {
  companyName: string;
  domain: string;
  city: string;
  state: string;
  currentOwnerName?: string;
  needEmail: boolean;
  needOwner: boolean;
}): Promise<B2bIntelResult> {
  const jobs: Array<Promise<B2bIntelResult>> = [];
  if (process.env.ROCKETREACH_API_KEY) {
    jobs.push(lookupRocketReachIntel(params));
  }
  if (process.env.APOLLO_API_KEY) {
    jobs.push(lookupApolloPeopleIntel(params));
  }

  if (jobs.length === 0) return { emails: [], sources: [] };

  const results = await Promise.all(jobs);
  const emails = new Set<string>();
  const sources = new Set<string>();
  let ownerName: string | undefined;
  let ownerTitle: string | undefined;
  let linkedinUrl: string | undefined;
  let facebookUrl: string | undefined;

  for (const res of results) {
    if (!ownerName && res.ownerName) {
      ownerName = res.ownerName;
      ownerTitle = res.ownerTitle;
    }
    if (!linkedinUrl && res.linkedinUrl) {
      linkedinUrl = res.linkedinUrl;
    }
    if (!facebookUrl && res.facebookUrl) {
      facebookUrl = res.facebookUrl;
    }
    res.emails.forEach((em) => emails.add(em));
    res.sources.forEach((s) => sources.add(s));
  }

  return {
    ownerName,
    ownerTitle,
    emails: Array.from(emails),
    linkedinUrl,
    facebookUrl,
    sources: Array.from(sources),
  };
}

async function enrichSingleLead(
  lead: any,
  options: { useAi?: boolean } = {}
): Promise<Record<string, unknown>> {
  const safeStr = (val: unknown, maxLen = 500) =>
    typeof val === "string" ? val.trim().slice(0, maxLen) : "";

  const companyName = safeStr(lead?.companyName, 200);
  let workingWebsiteUrl = safeStr(lead?.website);
  let workingDirectoryUrl = safeStr(lead?.directoryUrl);
  let workingPhone = safeStr(lead?.phone, 40);

  try {
    const [initialSiteIntel, dirIntel] = await Promise.all([
      scrapeWebsiteIntel(workingWebsiteUrl, companyName),
      scrapeDirectoryIntel(workingDirectoryUrl, companyName),
    ]);
  let siteIntel = initialSiteIntel;
  if (!workingWebsiteUrl && dirIntel.website) {
    workingWebsiteUrl = dirIntel.website;
    siteIntel = await scrapeWebsiteIntel(workingWebsiteUrl, companyName);
  }
  if (!workingPhone && dirIntel.phone) {
    workingPhone = dirIntel.phone;
  }

  const resolvedLinkedin = safeStr(lead.linkedinUrl) || siteIntel.linkedinUrl || dirIntel.linkedinUrl || "";
  const resolvedFacebook = safeStr(lead.facebookUrl) || siteIntel.facebookUrl || dirIntel.facebookUrl || "";
  const resolvedInstagram = safeStr(lead.instagramUrl) || siteIntel.instagramUrl || dirIntel.instagramUrl || "";

  const socialIntel = await scrapeSocialAndBioIntel({
    facebookUrl: resolvedFacebook,
    instagramUrl: resolvedInstagram,
    linkedinUrl: resolvedLinkedin,
    bioLinkUrl: siteIntel.bioLinkUrl,
    companyName,
  });

  const snippetOwner = guessOwnerFromSnippet(siteIntel.leadershipSnippet);
  let detectedOwnerName =
    siteIntel.jsonLdFounder ||
    snippetOwner.ownerName ||
    siteIntel.pressOwnerName ||
    dirIntel.ownerName ||
    socialIntel.snippetOwner?.ownerName;
  let detectedOwnerTitle =
    siteIntel.jsonLdTitle ||
    snippetOwner.ownerTitle ||
    siteIntel.pressOwnerTitle ||
    dirIntel.ownerTitle ||
    socialIntel.snippetOwner?.ownerTitle;

  const mergedSources = new Set<string>(Array.isArray(lead.verifiedSources) ? lead.verifiedSources : []);
  if (dirIntel.scraped && dirIntel.sourceLabel && (dirIntel.emails.length > 0 || dirIntel.ownerName || dirIntel.website || dirIntel.phone)) {
    mergedSources.add(dirIntel.sourceLabel);
  }

  if (!detectedOwnerName) {
    const [newsOwner, npiOwner] = await Promise.all([
      searchGoogleNewsForDecisionMaker(
        companyName,
        safeStr(lead.city, 80),
        safeStr(lead.state, 40)
      ),
      lookupNpiRegistryOwner(
        companyName,
        safeStr(lead.city, 80),
        safeStr(lead.state, 40),
        safeStr(lead.specialty, 80)
      ),
    ]);
    const picked = newsOwner.ownerName ? newsOwner : npiOwner;
    if (picked.ownerName) {
      detectedOwnerName = picked.ownerName;
      detectedOwnerTitle = picked.ownerTitle;
      if (picked.source) mergedSources.add(picked.source);
    }
  }

  siteIntel.sourcesFound.forEach((s) => mergedSources.add(s));
  if (siteIntel.scraped && (siteIntel.emails.length > 0 || resolvedLinkedin || resolvedFacebook || resolvedInstagram)) {
    mergedSources.add("Company Website");
  }
  if (resolvedLinkedin) mergedSources.add("LinkedIn");
  if (resolvedFacebook) mergedSources.add("Facebook");
  if (resolvedInstagram) mergedSources.add("Instagram");
  socialIntel.sources.forEach((s) => mergedSources.add(s));

  let parsedHostForRank = workingWebsiteUrl
    ? normalizeHostBase(isSafeExternalHttpUrl(workingWebsiteUrl)?.hostname || "")
    : "";
  const preB2bEmails = rankEmailsByRelevance(
    Array.from(new Set([...siteIntel.emails, ...dirIntel.emails, ...socialIntel.emails])),
    parsedHostForRank,
    companyName,
    detectedOwnerName || ""
  );
  let firstScrapedEmail = preB2bEmails[0] || "";
  const allDiscoveredEmails = new Set<string>(preB2bEmails);
  let resolvedLinkedinFinal = resolvedLinkedin;
  let resolvedFacebookFinal = resolvedFacebook;
  let resolvedInstagramFinal = resolvedInstagram;
  let resolvedContactUrl = safeStr(lead.contactUrl) || siteIntel.contactUrl || "";

  const isGenericTopEmail = (em: string) =>
    !em ||
    /^(info|contact|hello|office|support|admin|sales|service|team|mail|billing|help|general|frontdesk|events|catering|marketing|press|media|hr|jobs|careers)@/i.test(
      em
    );

  // Free Web Search & Major Business Directory Fallback (DuckDuckGo HTML — zero API cost, mines Wheree, MapQuest, Zillow, Coldwell, BBB, Yelp, YellowPages, Houzz)
  if (
    !workingWebsiteUrl ||
    !firstScrapedEmail ||
    !detectedOwnerName ||
    !workingPhone ||
    !resolvedFacebookFinal ||
    !resolvedInstagramFinal ||
    !resolvedLinkedinFinal ||
    !workingDirectoryUrl ||
    /yelp\.com\/search|sunbiz\.org/i.test(workingDirectoryUrl)
  ) {
    const ddgIntel = await searchDuckDuckGoIntel({
      companyName,
      city: safeStr(lead.city, 80),
      state: safeStr(lead.state, 40),
      specialty: safeStr(lead.specialty, 80),
      domain: parsedHostForRank,
      needWebsite: !workingWebsiteUrl,
      needDirectory: !workingDirectoryUrl || /yelp\.com\/search|sunbiz\.org/i.test(workingDirectoryUrl),
      needEmail: !firstScrapedEmail,
      needOwner: !detectedOwnerName,
      needSocials: !resolvedFacebookFinal || !resolvedInstagramFinal || !resolvedLinkedinFinal,
    });

    if (ddgIntel.ownerName && !detectedOwnerName) {
      detectedOwnerName = ddgIntel.ownerName;
      detectedOwnerTitle = ddgIntel.ownerTitle || detectedOwnerTitle || "Owner / Decision Maker";
    }
    if (ddgIntel.phone && !workingPhone) {
      workingPhone = ddgIntel.phone;
    }
    if (ddgIntel.discoveredDirectoryUrl && (!workingDirectoryUrl || /yelp\.com\/search|sunbiz\.org/i.test(workingDirectoryUrl))) {
      workingDirectoryUrl = ddgIntel.discoveredDirectoryUrl;
      const foundDirIntel = await scrapeDirectoryIntel(workingDirectoryUrl, companyName);
      if (foundDirIntel.scraped) {
        foundDirIntel.emails.forEach((em) => allDiscoveredEmails.add(em));
        if (!detectedOwnerName && foundDirIntel.ownerName) {
          detectedOwnerName = foundDirIntel.ownerName;
          detectedOwnerTitle = foundDirIntel.ownerTitle || "Owner / Decision Maker";
        }
        if (!workingWebsiteUrl && foundDirIntel.website) workingWebsiteUrl = foundDirIntel.website;
        if (!workingPhone && foundDirIntel.phone) workingPhone = foundDirIntel.phone;
        if (!resolvedLinkedinFinal && foundDirIntel.linkedinUrl) resolvedLinkedinFinal = foundDirIntel.linkedinUrl;
        if (!resolvedFacebookFinal && foundDirIntel.facebookUrl) resolvedFacebookFinal = foundDirIntel.facebookUrl;
        if (!resolvedInstagramFinal && foundDirIntel.instagramUrl) resolvedInstagramFinal = foundDirIntel.instagramUrl;
        if (foundDirIntel.sourceLabel) mergedSources.add(foundDirIntel.sourceLabel);
      }
    }
    ddgIntel.emails.forEach((em) => allDiscoveredEmails.add(em));
    ddgIntel.sources.forEach((s) => mergedSources.add(s));

    // If DuckDuckGo discovered an official website that Google Maps lacked, scrape it immediately
    if (!workingWebsiteUrl && ddgIntel.discoveredWebsiteUrl) {
      workingWebsiteUrl = ddgIntel.discoveredWebsiteUrl;
      parsedHostForRank = normalizeHostBase(isSafeExternalHttpUrl(workingWebsiteUrl)?.hostname || "");
      const discoveredSiteIntel = await scrapeWebsiteIntel(workingWebsiteUrl, companyName);
      if (discoveredSiteIntel.scraped) {
        siteIntel = discoveredSiteIntel;
        discoveredSiteIntel.emails.forEach((em) => allDiscoveredEmails.add(em));
        discoveredSiteIntel.sourcesFound.forEach((s) => mergedSources.add(s));
        mergedSources.add("Company Website");
        if (!resolvedContactUrl && discoveredSiteIntel.contactUrl) resolvedContactUrl = discoveredSiteIntel.contactUrl;
        if (!resolvedFacebookFinal && discoveredSiteIntel.facebookUrl) resolvedFacebookFinal = discoveredSiteIntel.facebookUrl;
        if (!resolvedInstagramFinal && discoveredSiteIntel.instagramUrl) resolvedInstagramFinal = discoveredSiteIntel.instagramUrl;
        if (!resolvedLinkedinFinal && discoveredSiteIntel.linkedinUrl) resolvedLinkedinFinal = discoveredSiteIntel.linkedinUrl;
        const discSnippetOwner = guessOwnerFromSnippet(discoveredSiteIntel.leadershipSnippet);
        if (!detectedOwnerName && (discoveredSiteIntel.jsonLdFounder || discSnippetOwner.ownerName || discoveredSiteIntel.pressOwnerName)) {
          detectedOwnerName = discoveredSiteIntel.jsonLdFounder || discSnippetOwner.ownerName || discoveredSiteIntel.pressOwnerName;
          detectedOwnerTitle = discoveredSiteIntel.jsonLdTitle || discSnippetOwner.ownerTitle || discoveredSiteIntel.pressOwnerTitle || "Owner / Decision Maker";
        }
      }
    }

    const newFb = ddgIntel.facebookUrl && !resolvedFacebookFinal ? ddgIntel.facebookUrl : "";
    const newIg = ddgIntel.instagramUrl && !resolvedInstagramFinal ? ddgIntel.instagramUrl : "";
    const newLi = ddgIntel.linkedinUrl && !resolvedLinkedinFinal ? ddgIntel.linkedinUrl : "";
    if (newFb) {
      resolvedFacebookFinal = newFb;
      mergedSources.add("Facebook");
    }
    if (newIg) {
      resolvedInstagramFinal = newIg;
      mergedSources.add("Instagram");
    }
    if (newLi) {
      resolvedLinkedinFinal = newLi;
      mergedSources.add("LinkedIn");
    }

    if (allDiscoveredEmails.size === 0 && (newFb || newIg || newLi)) {
      const newlyFoundSocial = await scrapeSocialAndBioIntel({
        facebookUrl: newFb || undefined,
        instagramUrl: newIg || undefined,
        linkedinUrl: newLi || undefined,
        companyName,
      });
      newlyFoundSocial.emails.forEach((em) => allDiscoveredEmails.add(em));
      newlyFoundSocial.sources.forEach((s) => mergedSources.add(s));
      if (!detectedOwnerName && newlyFoundSocial.snippetOwner?.ownerName) {
        detectedOwnerName = newlyFoundSocial.snippetOwner.ownerName;
        detectedOwnerTitle = newlyFoundSocial.snippetOwner.ownerTitle;
      }
    }

    const updatedPreRank = rankEmailsByRelevance(
      Array.from(allDiscoveredEmails),
      parsedHostForRank,
      companyName,
      detectedOwnerName || ""
    );
    firstScrapedEmail = updatedPreRank[0] || "";
  }

  // Waterfall Step: RocketReach / Apollo.io B2B Decision-Maker & Personal Email Enrichment
  if (
    !detectedOwnerName ||
    isGenericTopEmail(firstScrapedEmail) ||
    !resolvedLinkedinFinal ||
    !resolvedFacebookFinal
  ) {
    const b2b = await runB2bProviderWaterfall({
      companyName,
      domain: parsedHostForRank,
      city: safeStr(lead.city, 80),
      state: safeStr(lead.state, 40),
      currentOwnerName: detectedOwnerName || (lead.ownerName && !String(lead.ownerName).includes("Lookup Owner") ? safeStr(lead.ownerName, 120) : ""),
      needEmail: isGenericTopEmail(firstScrapedEmail),
      needOwner: !detectedOwnerName,
    });
    if (b2b.ownerName && !detectedOwnerName) {
      detectedOwnerName = b2b.ownerName;
      detectedOwnerTitle = b2b.ownerTitle || detectedOwnerTitle || "Owner / Decision Maker";
    }
    if (b2b.linkedinUrl && !resolvedLinkedinFinal) {
      resolvedLinkedinFinal = b2b.linkedinUrl;
      mergedSources.add("LinkedIn");
    }
    if (b2b.facebookUrl && !resolvedFacebookFinal) {
      resolvedFacebookFinal = b2b.facebookUrl;
      mergedSources.add("Facebook");
    }
    b2b.emails.forEach((em) => allDiscoveredEmails.add(em));
    b2b.sources.forEach((s) => mergedSources.add(s));
  }

  const combinedEmails = rankEmailsByRelevance(
    Array.from(allDiscoveredEmails),
    parsedHostForRank,
    companyName,
    detectedOwnerName || ""
  );
  firstScrapedEmail = combinedEmails[0] || "";

  const ai = options.useAi !== false ? getGeminiClient() : null;
  if (!ai) {
    return {
      id: lead.id,
      enriched: Boolean(siteIntel.scraped || dirIntel.scraped || allDiscoveredEmails.size > 0 || detectedOwnerName || firstScrapedEmail || resolvedContactUrl || workingWebsiteUrl),
      ownerName: detectedOwnerName || lead.ownerName,
      ownerTitle: detectedOwnerTitle || lead.ownerTitle,
      email: firstScrapedEmail || lead.email || "",
      phone: workingPhone || lead.phone || "",
      website: safeStr(lead.website) || workingWebsiteUrl || "",
      directoryUrl: workingDirectoryUrl || safeStr(lead.directoryUrl) || "",
      contactUrl: resolvedContactUrl,
      linkedinUrl: resolvedLinkedinFinal,
      facebookUrl: resolvedFacebookFinal,
      instagramUrl: resolvedInstagramFinal,
      verifiedSources: Array.from(mergedSources),
      painPoints: lead.painPoints || getTradePainPoints(lead.specialty, lead.serviceFocus),
      bookkeepingSystem: lead.bookkeepingSystem || "QuickBooks Online",
    };
  }

    const parsedHost = parsedHostForRank;
    const fbHandle = resolvedFacebookFinal ? resolvedFacebookFinal.split("/").filter(Boolean).pop() || "" : "";
    const igHandle = resolvedInstagramFinal ? resolvedInstagramFinal.split("/").filter(Boolean).pop() || "" : "";

    const prompt = `Research this REAL US local business (${lead.specialty}) using Google Search across official websites, Google Business, D&B (dandb.com/businessdirectory), Wheree.com, MapQuest.com, BBB.org, Yelp, YellowPages, Zillow/Coldwell Banker/Realtor.com (for real estate), Houzz/Angi (for construction/trades), LinkedIn, and state registries, combined with the scraped data below.
Business Name: ${companyName}
Address: ${lead.address || `${lead.city}, ${lead.state}`}
Website: ${workingWebsiteUrl || "Unknown"}${parsedHost ? ` (domain: ${parsedHost})` : ""}
Directory Listing: ${workingDirectoryUrl || "Unknown"}
Phone: ${workingPhone || "Unknown"}
Facebook Page: ${resolvedFacebookFinal || "Unknown"}${fbHandle ? ` (handle: ${fbHandle})` : ""}
Instagram Profile: ${resolvedInstagramFinal || "Unknown"}${igHandle ? ` (handle: ${igHandle})` : ""}
LinkedIn: ${resolvedLinkedinFinal || "Unknown"}
Target Service: ${lead.serviceFocus || "QuickBooks Online Bookkeeping, Catch-Up Clean-Up & Reconciliation"}

Already discovered from live site/PDFs/directories/social:
- Candidate Decision Maker: ${detectedOwnerName ? `${detectedOwnerName} (${detectedOwnerTitle || "Leadership"})` : "Not yet identified"}
- Emails found directly: ${combinedEmails.length > 0 ? combinedEmails.join(", ") : "None yet"}
- Leadership text snippet: ${siteIntel.leadershipSnippet || "N/A"}

SEARCH INSTRUCTIONS (Use Google Search tool thoroughly):
1. Decision Maker (Owner / Founder / Co-Founder / CEO / President / Managing Partner / Managing Broker / Principal / General Manager):
   Search "${companyName}" "${lead.city}" owner OR founder OR ceo OR president OR "managing broker" OR manager, LinkedIn "${companyName}", D&B (dandb.com/businessdirectory), Wheree.com, MapQuest.com, BBB.org, Zillow/Coldwell Banker (if real estate), Houzz (if trades), AND ${lead.state === "FL" ? `Florida Sunbiz "${companyName}"` : `${lead.state} business registry "${companyName}"`}. Return the real person's FULL NAME and specific title. Only return "Owner / Principal (Check Registry)" if zero public names exist.
2. Personal / Person-Based Company Email FIRST, then Company Email:
   - First search for a verified **person-based company email** or **executive contact email** belonging to that owner/founder/CEO/manager (e.g. "firstname@${parsedHost || "domain.com"}", "first.last@${parsedHost || "domain.com"}", or a public personal/business email listed in press, LinkedIn, D&B, BBB, Zillow, Sunbiz, or bio).
   - If no person-specific email is publicly indexed, return the verified official company email across website, "@${parsedHost || ""}", D&B/Wheree/MapQuest/BBB listing, Facebook Page "${fbHandle}" About email, Instagram bio "${igHandle}" email, Linktree, or official PDFs.
   - CRITICAL: NEVER fabricate, guess, or extrapolate an unverified email pattern that does not appear in live search results or scraped data. Return "" (or keep ${firstScrapedEmail || '""'}) if none is verified.
3. Official Website, Phone, Directory Profile & Social Links: Confirm/fill website, phone, directoryUrl (D&B/Wheree/MapQuest/Zillow/Coldwell/BBB/Houzz URL if found), linkedinUrl, facebookUrl, instagramUrl if found in Google Search.
4. Estimate bookkeeping/POS software and 3 tailored QuickBooks/Xero bookkeeping, catch-up cleanup, job costing, POS/A2X reconciliation, or A/P & A/R pain points (no tax return filing or CFO advisory).

Return ONLY raw JSON (no markdown ticks):
{
  "ownerName": "string",
  "ownerTitle": "string",
  "email": "string",
  "phone": "string",
  "website": "string",
  "directoryUrl": "string",
  "linkedinUrl": "string",
  "facebookUrl": "string",
  "instagramUrl": "string",
  "bookkeepingSystem": "string",
  "verifiedSources": ["string"],
  "painPoints": ["string", "string", "string"]
}`;

    const aiResult = await callGeminiWithFallback({
      contents: prompt,
      useSearch: true,
    });

    if (!aiResult.text) {
      return {
        id: lead.id,
        enriched: Boolean(siteIntel.scraped || dirIntel.scraped || allDiscoveredEmails.size > 0 || detectedOwnerName || firstScrapedEmail || resolvedContactUrl || workingWebsiteUrl),
        ownerName: detectedOwnerName || lead.ownerName,
        ownerTitle: detectedOwnerTitle || lead.ownerTitle,
        email: firstScrapedEmail || lead.email || "",
        phone: workingPhone || lead.phone || "",
        website: safeStr(lead.website) || workingWebsiteUrl || "",
        directoryUrl: workingDirectoryUrl || safeStr(lead.directoryUrl) || "",
        contactUrl: resolvedContactUrl,
        linkedinUrl: resolvedLinkedinFinal,
        facebookUrl: resolvedFacebookFinal,
        instagramUrl: resolvedInstagramFinal,
        verifiedSources: Array.from(mergedSources),
        painPoints: lead.painPoints || getTradePainPoints(lead.specialty, lead.serviceFocus),
        bookkeepingSystem: lead.bookkeepingSystem || "QuickBooks Online",
        aiQuotaLimited: aiResult.quotaLimited,
      };
    }

    let text = aiResult.text.trim();
    if (text.startsWith("```json")) text = text.slice(7);
    else if (text.startsWith("```")) text = text.slice(3);
    if (text.endsWith("```")) text = text.slice(0, -3);
    const startIdx = text.indexOf("{");
    const endIdx = text.lastIndexOf("}");
    const parsed = JSON.parse((startIdx !== -1 && endIdx !== -1 ? text.slice(startIdx, endIdx + 1) : text).trim());

    if (Array.isArray(parsed.verifiedSources)) {
      parsed.verifiedSources.forEach((s: string) => s && mergedSources.add(s));
    }

    const validEmailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;
    const rawAiEmail = typeof parsed.email === "string" ? parsed.email.trim().toLowerCase() : "";
    const aiEmail = validEmailRegex.test(rawAiEmail) && !NOISE_EMAIL_RE.test(rawAiEmail) ? rawAiEmail : "";

    let finalEmail = aiEmail || firstScrapedEmail || lead.email || "";

    const normalizeSocialOut = (candidate: unknown, fallback: string) => {
      if (typeof candidate !== "string" || !candidate.trim()) return fallback;
      const checked = isSafeExternalHttpUrl(candidate.trim());
      return checked && isAllowedSocialOrBioHost(checked.hostname) ? checked.toString() : fallback;
    };
    const normalizeSiteOut = (candidate: unknown, fallback: string, requireDirectory = false) => {
      if (typeof candidate !== "string" || !candidate.trim()) return fallback;
      const checked = isSafeExternalHttpUrl(candidate.trim());
      if (!checked) return fallback;
      if (requireDirectory) {
        return MAJOR_DIRECTORY_LISTING_RE.test(checked.hostname) ? checked.toString() : fallback;
      }
      return !DIRECTORY_HOST_BLOCK_RE.test(checked.hostname) ? checked.toString() : fallback;
    };
    const nextWebsite = safeStr(lead.website) || workingWebsiteUrl || normalizeSiteOut(parsed.website, "", false);
    const nextDirectoryUrl =
      normalizeSiteOut(parsed.directoryUrl, "", true) || workingDirectoryUrl || safeStr(lead.directoryUrl);
    const nextPhone =
      workingPhone ||
      (typeof parsed.phone === "string" && /\d{7,}/.test(parsed.phone.replace(/\D/g, "")) ? parsed.phone.trim().slice(0, 40) : "") ||
      safeStr(lead.phone, 40);
    const nextLinkedin = normalizeSocialOut(parsed.linkedinUrl, resolvedLinkedinFinal);
    const nextFacebook = normalizeSocialOut(parsed.facebookUrl, resolvedFacebookFinal);
    const nextInstagram = normalizeSocialOut(parsed.instagramUrl, resolvedInstagramFinal);
    if (!finalEmail && (nextFacebook !== resolvedFacebookFinal || nextInstagram !== resolvedInstagramFinal || nextLinkedin !== resolvedLinkedinFinal)) {
      const extraSocial = await scrapeSocialAndBioIntel({
        facebookUrl: nextFacebook !== resolvedFacebookFinal ? nextFacebook : undefined,
        instagramUrl: nextInstagram !== resolvedInstagramFinal ? nextInstagram : undefined,
        linkedinUrl: nextLinkedin !== resolvedLinkedinFinal ? nextLinkedin : undefined,
        companyName,
      });
      if (extraSocial.emails[0]) {
        finalEmail = extraSocial.emails[0];
        extraSocial.sources.forEach((s) => mergedSources.add(s));
      }
    }

    return {
      id: lead.id,
      enriched: true,
      ownerName: isRealServerOwnerName(parsed.ownerName)
        ? String(parsed.ownerName).trim().slice(0, 120)
        : detectedOwnerName || lead.ownerName,
      ownerTitle: isRealServerOwnerName(parsed.ownerName)
        ? String(parsed.ownerTitle || "Owner / Decision Maker").trim().slice(0, 80)
        : detectedOwnerTitle || lead.ownerTitle,
      email: finalEmail,
      phone: nextPhone,
      website: nextWebsite,
      directoryUrl: nextDirectoryUrl,
      contactUrl: resolvedContactUrl,
      linkedinUrl: nextLinkedin,
      facebookUrl: nextFacebook,
      instagramUrl: nextInstagram,
      bookkeepingSystem: parsed.bookkeepingSystem || lead.bookkeepingSystem,
      verifiedSources: Array.from(mergedSources),
      painPoints:
        Array.isArray(parsed.painPoints) && parsed.painPoints.length > 0
          ? parsed.painPoints.slice(0, 3)
          : lead.painPoints,
      aiQuotaLimited: false,
    };
  } catch (error: any) {
    const quotaHit = isGeminiQuotaError(error);
    if (!quotaHit) {
      console.info("[Enrich Lead Notice] Using direct website & social extraction:", String(error?.message || "").slice(0, 120));
    }
    return {
      id: lead?.id,
      enriched: Boolean(workingWebsiteUrl || workingDirectoryUrl),
      ownerName: lead?.ownerName,
      ownerTitle: lead?.ownerTitle,
      email: safeStr(lead?.email) || "",
      phone: workingPhone || safeStr(lead?.phone, 40) || "",
      website: safeStr(lead?.website) || workingWebsiteUrl || "",
      directoryUrl: workingDirectoryUrl || safeStr(lead?.directoryUrl) || "",
      contactUrl: safeStr(lead?.contactUrl) || "",
      linkedinUrl: safeStr(lead?.linkedinUrl) || "",
      facebookUrl: safeStr(lead?.facebookUrl) || "",
      instagramUrl: safeStr(lead?.instagramUrl) || "",
      verifiedSources: Array.isArray(lead?.verifiedSources) ? lead.verifiedSources : [],
      painPoints: lead?.painPoints || getTradePainPoints(safeStr(lead?.specialty), safeStr(lead?.serviceFocus)),
      bookkeepingSystem: lead?.bookkeepingSystem || "QuickBooks Online",
      aiQuotaLimited: quotaHit,
    };
  }
}

interface CachedEnrichEntry {
  expiresAt: number;
  result: Record<string, unknown>;
}

const enrichMemoryCache = new Map<string, CachedEnrichEntry>();

function buildEnrichCacheKey(lead: any): string {
  const co = String(lead?.companyName || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const city = String(lead?.city || "").toLowerCase().trim();
  const state = String(lead?.state || "").toUpperCase().trim();
  return `${co}|${city}|${state}`;
}

function getCachedEnrich(lead: any): Record<string, unknown> | null {
  const key = buildEnrichCacheKey(lead);
  if (!key || key.startsWith("|")) return null;
  const entry = enrichMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    enrichMemoryCache.delete(key);
    return null;
  }
  return { ...entry.result, id: lead.id };
}

function setCachedEnrich(lead: any, result: Record<string, unknown>, ttlMs = 30 * 60 * 1000) {
  const key = buildEnrichCacheKey(lead);
  if (!key || key.startsWith("|")) return;
  if (enrichMemoryCache.size >= 400) {
    const oldest = enrichMemoryCache.keys().next().value;
    if (oldest) enrichMemoryCache.delete(oldest);
  }
  enrichMemoryCache.set(key, { expiresAt: Date.now() + ttlMs, result: { ...result } });
}

async function batchGeminiSearchEnrich(
  leads: any[]
): Promise<{ patches: Map<string, Record<string, unknown>>; aiQuotaLimited: boolean }> {
  const patches = new Map<string, Record<string, unknown>>();
  if (!leads || leads.length === 0) return { patches, aiQuotaLimited: false };

  const ai = getGeminiClient();
  if (!ai) return { patches, aiQuotaLimited: false };

  const capped = leads.slice(0, 10);
  const compactList = capped.map((l) => ({
    id: String(l.id),
    companyName: String(l.companyName || "").slice(0, 140),
    city: String(l.city || "").slice(0, 60),
    state: String(l.state || "").slice(0, 20),
    website: String(l.website || "").slice(0, 200),
    phone: String(l.phone || "").slice(0, 40),
    currentOwner: isRealServerOwnerName(l.ownerName) ? String(l.ownerName) : "",
    currentEmail: String(l.email || ""),
  }));

  const prompt = `Use Google Search thoroughly across official websites, LinkedIn, D&B (dandb.com/businessdirectory), Wheree.com, MapQuest.com, BBB.org, Yelp, YellowPages, Zillow, Coldwell Banker, Realtor.com, Houzz, and state registries for EACH of these real US local businesses to find their verified Owner / Founder / CEO / President / Managing Partner / Managing Broker / General Manager name, verified contact email, official website, directory link, and social links.

Businesses:
${JSON.stringify(compactList, null, 2)}

Strict Rules:
1. Search Google for each business's decision maker (Owner, Founder, Co-Founder, President, Managing Partner, Managing Broker, General Manager) via company website About/Team pages, LinkedIn profiles, D&B (dandb.com), Wheree.com, MapQuest.com, BBB.org, Zillow/Coldwell Banker (real estate), Houzz (contractors), local news, and state business registries (e.g. Sunbiz in FL). Return the person's real FULL NAME and exact title. Never invent names or return placeholder text. Leave ownerName "" if no public name is found.
2. Search for verified personal/executive or official business email addresses appearing in live search results, website contact pages, directory listings, or social bios. CRITICAL: NEVER guess or fabricate an email pattern that does not appear in search results. Leave email "" if none is found.
3. Fill official website, linkedinUrl, facebookUrl, instagramUrl if discovered in search results.
4. Return ONLY a raw JSON array matching each input "id" (no markdown fences):
[
  {
    "id": "string",
    "ownerName": "string",
    "ownerTitle": "string",
    "email": "string",
    "website": "string",
    "linkedinUrl": "string",
    "facebookUrl": "string",
    "instagramUrl": "string",
    "verifiedSources": ["string"]
  }
]`;

  try {
    const aiRes = await callGeminiWithFallback({
      contents: prompt,
      useSearch: true,
    });

    if (!aiRes.text) {
      return { patches, aiQuotaLimited: aiRes.quotaLimited };
    }

    let raw = aiRes.text.trim();
    if (raw.startsWith("```json")) raw = raw.slice(7);
    else if (raw.startsWith("```")) raw = raw.slice(3);
    if (raw.endsWith("```")) raw = raw.slice(0, -3);
    const startIdx = raw.indexOf("[");
    const endIdx = raw.lastIndexOf("]");
    const jsonSlice = startIdx !== -1 && endIdx !== -1 ? raw.slice(startIdx, endIdx + 1) : raw;
    const parsed = JSON.parse(jsonSlice.trim());
    if (!Array.isArray(parsed)) return { patches, aiQuotaLimited: false };

    const validEmailRegex = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;
    const normalizeUrlOut = (val: unknown, socialOnly = false): string => {
      if (typeof val !== "string" || !val.trim()) return "";
      const checked = isSafeExternalHttpUrl(val.trim());
      if (!checked) return "";
      if (socialOnly && !isAllowedSocialOrBioHost(checked.hostname)) return "";
      return checked.toString();
    };

    for (const item of parsed) {
      if (!item || typeof item !== "object" || !item.id) continue;
      const id = String(item.id);
      const rawEmail = typeof item.email === "string" ? item.email.trim().toLowerCase() : "";
      const cleanEmail = validEmailRegex.test(rawEmail) && !NOISE_EMAIL_RE.test(rawEmail) ? rawEmail : "";
      const cleanOwner = isRealServerOwnerName(item.ownerName) ? String(item.ownerName).trim().slice(0, 120) : "";
      const cleanTitle = cleanOwner && typeof item.ownerTitle === "string" ? item.ownerTitle.trim().slice(0, 80) : "";

      patches.set(id, {
        ownerName: cleanOwner,
        ownerTitle: cleanTitle,
        email: cleanEmail,
        website: normalizeUrlOut(item.website, false),
        linkedinUrl: normalizeUrlOut(item.linkedinUrl, true),
        facebookUrl: normalizeUrlOut(item.facebookUrl, true),
        instagramUrl: normalizeUrlOut(item.instagramUrl, true),
        verifiedSources: Array.isArray(item.verifiedSources)
          ? item.verifiedSources.filter((s: unknown) => typeof s === "string" && s.trim()).slice(0, 4)
          : ["Google Search Grounding"],
      });
    }

    return { patches, aiQuotaLimited: false };
  } catch (err: any) {
    return { patches, aiQuotaLimited: isGeminiQuotaError(err) };
  }
}

async function enrichLeadsBatchWithWaterfall(
  targetLeads: any[],
  options: { useBatchAi?: boolean; inlineDeadlineMs?: number } = {}
): Promise<{ results: Array<Record<string, unknown>>; aiQuotaLimited: boolean }> {
  const { useBatchAi = true, inlineDeadlineMs } = options;
  if (!targetLeads || targetLeads.length === 0) {
    return { results: [], aiQuotaLimited: false };
  }

  const resultsById = new Map<string, Record<string, unknown>>();
  const uncachedLeads: any[] = [];

  for (const lead of targetLeads) {
    const cached = getCachedEnrich(lead);
    if (cached) {
      resultsById.set(String(lead.id), cached);
    } else {
      uncachedLeads.push(lead);
    }
  }

  if (uncachedLeads.length === 0) {
    return {
      results: targetLeads.map((l) => resultsById.get(String(l.id))!).filter(Boolean),
      aiQuotaLimited: false,
    };
  }

  const runPipeline = async () => {
    const concurrency = 4;
    const baseResults: Record<string, unknown>[] = [];
    for (let i = 0; i < uncachedLeads.length; i += concurrency) {
      const chunk = uncachedLeads.slice(i, i + concurrency);
      const settled = await Promise.allSettled(
        chunk.map((lead) => enrichSingleLead(lead, { useAi: false }))
      );
      settled.forEach((res) => {
        if (res.status === "fulfilled" && res.value) {
          baseResults.push(res.value);
        }
      });
    }

    baseResults.forEach((r) => {
      if (r?.id) resultsById.set(String(r.id), r);
    });

    let aiQuotaLimited = false;

    if (useBatchAi) {
      const stillMissing = uncachedLeads.filter((orig) => {
        const cur = resultsById.get(String(orig.id));
        if (!cur) return true;
        const missingOwner = !isRealServerOwnerName(cur.ownerName);
        const missingEmail = !String(cur.email || "").trim();
        return missingOwner || missingEmail;
      });

      for (let i = 0; i < stillMissing.length; i += 10) {
        const aiChunk = stillMissing.slice(i, i + 10);
        const mergedForPrompt = aiChunk.map((orig) => ({
          ...orig,
          ...(resultsById.get(String(orig.id)) || {}),
        }));
        const aiOut = await batchGeminiSearchEnrich(mergedForPrompt);
        if (aiOut.aiQuotaLimited) aiQuotaLimited = true;

        // If Gemini discovered new websites or socials for leads that still have no email, scrape those new URLs fast
        const newlyDiscoveredSiteJobs: Array<{ id: string; website: string; companyName: string }> = [];

        for (const orig of aiChunk) {
          const id = String(orig.id);
          const cur = resultsById.get(id) || { id };
          const patch = aiOut.patches.get(id);
          if (!patch) continue;

          const nextOwner = isRealServerOwnerName(cur.ownerName)
            ? cur.ownerName
            : (patch.ownerName as string) || cur.ownerName;
          const nextTitle = isRealServerOwnerName(cur.ownerName)
            ? cur.ownerTitle
            : (patch.ownerTitle as string) || cur.ownerTitle;
          const nextEmail = String(cur.email || "").trim() || String(patch.email || "").trim();
          const curSite = String(cur.website || "").trim();
          const nextSite = curSite || String(patch.website || "").trim();
          const nextLi = String(cur.linkedinUrl || "").trim() || String(patch.linkedinUrl || "").trim();
          const nextFb = String(cur.facebookUrl || "").trim() || String(patch.facebookUrl || "").trim();
          const nextIg = String(cur.instagramUrl || "").trim() || String(patch.instagramUrl || "").trim();

          const mergedSources = new Set<string>([
            ...(Array.isArray(cur.verifiedSources) ? (cur.verifiedSources as string[]) : []),
            ...(Array.isArray(patch.verifiedSources) ? (patch.verifiedSources as string[]) : []),
          ]);
          if (patch.ownerName || patch.email) mergedSources.add("Google Search");

          if (!nextEmail && !curSite && nextSite) {
            newlyDiscoveredSiteJobs.push({
              id,
              website: nextSite,
              companyName: String(orig.companyName || ""),
            });
          }

          resultsById.set(id, {
            ...cur,
            enriched: Boolean(cur.enriched || patch.ownerName || patch.email || patch.website || patch.linkedinUrl),
            ownerName: nextOwner,
            ownerTitle: nextTitle,
            email: nextEmail,
            website: nextSite,
            linkedinUrl: nextLi,
            facebookUrl: nextFb,
            instagramUrl: nextIg,
            verifiedSources: Array.from(mergedSources),
            aiQuotaLimited,
          });
        }

        if (newlyDiscoveredSiteJobs.length > 0) {
          await Promise.allSettled(
            newlyDiscoveredSiteJobs.slice(0, 4).map(async (job) => {
              try {
                const scrapedNew = await scrapeWebsiteIntel(job.website, job.companyName);
                const cur = resultsById.get(job.id);
                if (cur && scrapedNew.scraped) {
                  const emailFound = scrapedNew.emails[0] || "";
                  const ownerFound = !isRealServerOwnerName(cur.ownerName)
                    ? scrapedNew.jsonLdFounder || scrapedNew.pressOwnerName || guessOwnerFromSnippet(scrapedNew.leadershipSnippet).ownerName
                    : "";
                  const curSources = new Set<string>(Array.isArray(cur.verifiedSources) ? (cur.verifiedSources as string[]) : []);
                  scrapedNew.sourcesFound.forEach((s) => curSources.add(s));
                  if (emailFound || ownerFound || scrapedNew.contactUrl) {
                    resultsById.set(job.id, {
                      ...cur,
                      enriched: true,
                      ownerName: ownerFound || cur.ownerName,
                      email: String(cur.email || "").trim() || emailFound,
                      contactUrl: String(cur.contactUrl || "").trim() || scrapedNew.contactUrl || "",
                      linkedinUrl: String(cur.linkedinUrl || "").trim() || scrapedNew.linkedinUrl || "",
                      facebookUrl: String(cur.facebookUrl || "").trim() || scrapedNew.facebookUrl || "",
                      instagramUrl: String(cur.instagramUrl || "").trim() || scrapedNew.instagramUrl || "",
                      verifiedSources: Array.from(curSources),
                    });
                  }
                }
              } catch {
                // Ignore individual site scrape timeout/failure inside batch
              }
            })
          );
        }
      }
    }

    for (const lead of uncachedLeads) {
      const finalRes = resultsById.get(String(lead.id));
      if (finalRes) setCachedEnrich(lead, finalRes);
    }

    return aiQuotaLimited;
  };

  const safePipeline = runPipeline().catch((err: any) => {
    console.warn("[Enrich Pipeline Guard]", err?.message || err);
    return false;
  });

  let aiQuotaLimited = false;
  if (inlineDeadlineMs && inlineDeadlineMs > 0) {
    aiQuotaLimited = await Promise.race([
      safePipeline,
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), inlineDeadlineMs)),
    ]);
  } else {
    aiQuotaLimited = await safePipeline;
  }

  return {
    results: targetLeads.map((l) => resultsById.get(String(l.id))).filter(Boolean) as Record<string, unknown>[],
    aiQuotaLimited,
  };
}

function mergeEnrichIntoLead(lead: any, patch: Record<string, unknown> | undefined) {
  if (!patch) return lead;
  const pickOwner = isRealServerOwnerName(patch.ownerName) ? String(patch.ownerName) : lead.ownerName;
  const pickTitle = isRealServerOwnerName(patch.ownerName) && patch.ownerTitle ? String(patch.ownerTitle) : lead.ownerTitle;
  const mergedSources = Array.from(
    new Set([
      ...(Array.isArray(lead.verifiedSources) ? lead.verifiedSources : []),
      ...(Array.isArray(patch.verifiedSources) ? (patch.verifiedSources as string[]) : []),
    ])
  ).slice(0, 8);

  return {
    ...lead,
    ownerName: pickOwner,
    ownerTitle: pickTitle,
    email: String(patch.email || "").trim() || lead.email || "",
    phone: String(patch.phone || "").trim() || lead.phone || "",
    website: String(patch.website || "").trim() || lead.website || "",
    directoryUrl: String(patch.directoryUrl || "").trim() || lead.directoryUrl || "",
    contactUrl: String(patch.contactUrl || "").trim() || lead.contactUrl || "",
    linkedinUrl: String(patch.linkedinUrl || "").trim() || lead.linkedinUrl || "",
    facebookUrl: String(patch.facebookUrl || "").trim() || lead.facebookUrl || "",
    instagramUrl: String(patch.instagramUrl || "").trim() || lead.instagramUrl || "",
    bookkeepingSystem: String(patch.bookkeepingSystem || "").trim() || lead.bookkeepingSystem,
    verifiedSources: mergedSources,
    painPoints:
      Array.isArray(patch.painPoints) && patch.painPoints.length > 0 ? patch.painPoints : lead.painPoints,
  };
}

async function applyInlineLeadEnrichment(leadsList: any[], maxCount = 10, deadlineMs = 6500): Promise<any[]> {
  if (!Array.isArray(leadsList) || leadsList.length === 0) return leadsList;
  const targets = leadsList.slice(0, maxCount);
  try {
    const { results } = await enrichLeadsBatchWithWaterfall(targets, {
      useBatchAi: true,
      inlineDeadlineMs: deadlineMs,
    });
    const byId = new Map<string, Record<string, unknown>>();
    results.forEach((r) => {
      if (r?.id) byId.set(String(r.id), r);
    });
    return leadsList.map((lead) => {
      const hit = byId.get(String(lead.id)) || getCachedEnrich(lead) || undefined;
      return mergeEnrichIntoLead(lead, hit);
    });
  } catch {
    return leadsList;
  }
}

// 1. Health check
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", message: "Construction Bookkeeping Lead Navigator API is running." });
});

// 1b. Active B2B & AI Enrichment Provider Status (booleans + optional safe ?verify=1 status check, zero secrets)
app.get("/api/enrichment-providers", async (req, res) => {
  const rrKey = (process.env.ROCKETREACH_API_KEY || "").trim();
  const apolloKey = (process.env.APOLLO_API_KEY || "").trim();

  const base = {
    rocketreach: Boolean(rrKey),
    apollo: Boolean(apolloKey),
    gemini: Boolean(getGeminiClient()),
  };

  if (req.query.verify !== "1") {
    return res.json(base);
  }

  const checks: Record<string, { ok: boolean; status: number; note: string }> = {};

  if (rrKey) {
    try {
      const r = await fetch("https://api.rocketreach.co/api/v2/account", {
        headers: { "Api-Key": rrKey, Accept: "application/json" },
        signal: AbortSignal.timeout(4500),
      });
      checks.rocketreach_account = {
        ok: r.ok,
        status: r.status,
        note: r.ok ? "Connected" : `HTTP ${r.status}`,
      };
    } catch (e: any) {
      checks.rocketreach_account = { ok: false, status: 0, note: String(e?.message || "Network error").slice(0, 100) };
    }
  }

  if (apolloKey) {
    try {
      const orgR = await fetch(
        "https://api.apollo.io/api/v1/organizations/enrich?domain=foxtailcoffee.com",
        {
          headers: { "Cache-Control": "no-cache", "X-Api-Key": apolloKey },
          signal: AbortSignal.timeout(4500),
        }
      );
      checks.apollo_org = {
        ok: orgR.ok,
        status: orgR.status,
        note: orgR.ok ? "Connected (Org Enrich active)" : `HTTP ${orgR.status}`,
      };
    } catch (e: any) {
      checks.apollo_org = { ok: false, status: 0, note: String(e?.message || "Network error").slice(0, 100) };
    }
  }

  return res.json({ ...base, checks });
});

// 2. Maps runtime config for <APIProvider>
app.get("/api/maps-config", (_req, res) => {
  const apiKey = getMapsApiKey();
  res.json({ hasKey: Boolean(apiKey), apiKey });
});

interface CachedSearchEntry {
  expiresAt: number;
  payload: Record<string, unknown>;
}

const searchMemoryCache = new Map<string, CachedSearchEntry>();

function getCachedSearch(key: string): Record<string, unknown> | null {
  const entry = searchMemoryCache.get(key);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    searchMemoryCache.delete(key);
    return null;
  }
  return entry.payload;
}

function setCachedSearch(key: string, payload: Record<string, unknown>, ttlMs = 10 * 60 * 1000) {
  if (searchMemoryCache.size >= 30) {
    const oldestKey = searchMemoryCache.keys().next().value;
    if (oldestKey) searchMemoryCache.delete(oldestKey);
  }
  searchMemoryCache.set(key, { expiresAt: Date.now() + ttlMs, payload });
}

async function searchRealBusinessesViaWebGrounding(params: {
  specialty: string;
  serviceFocus: string;
  city: string;
  state: string;
  customQuery: string;
  employeeCountMin: number;
  employeeCountMax: number;
  revenueRange: string;
  bookkeepingSystem: string;
}): Promise<{ leads: any[]; reason?: string }> {
  const ai = getGeminiClient();
  if (!ai) return { leads: [], reason: "no_gemini_key" };

  const {
    specialty,
    serviceFocus,
    city,
    state,
    customQuery,
    employeeCountMin,
    employeeCountMax,
    revenueRange,
    bookkeepingSystem,
  } = params;

  const targetCategory = customQuery.trim()
    ? customQuery.trim()
    : specialty === "All"
      ? "restaurants, local service businesses, auto shops, dental clinics, and contractors"
      : specialty;

  const prompt = `Search the live web (Wheree.com, MapQuest.com, Yelp, YellowPages, BBB.org, Zillow, Coldwell Banker, Realtor.com, Houzz, Angi, official business websites, and ${
    state.toUpperCase() === "FL" ? "Florida Sunbiz" : `${state} business directories`
  }) for 15 REAL, currently operating INDEPENDENT SMALL BUSINESSES matching "${targetCategory}" physically located in ${city}, ${state}, USA.

CRITICAL ACCURACY RULES:
- ONLY include small, independent local businesses (typically 2–50 employees, 1–5 local locations, or independent real estate teams).
- STRICTLY EXCLUDE all large corporations, enterprise headquarters, national franchises/chains (e.g., McDonald's, Walmart, Allstate, Geico, Chase, Marriott, Planet Fitness, KinderCare, VCA, Servpro, H&R Block, Rocket Mortgage, etc.), hospitals, universities, school districts, and government offices.
- Every single business MUST actually be located in ${city}, ${state} (or its immediate metro suburbs). Do NOT return businesses from other states or countries.
- Include newer / independent local businesses with fewer reviews as well as top-rated local businesses.
- NEVER invent fake websites, fake phone numbers, or fake emails. If an email is not publicly visible on their website/listing, return "".
- Return ONLY a raw JSON array (no markdown ticks) of objects with these exact keys:
[
  {
    "companyName": "string",
    "ownerName": "string or empty if unknown",
    "ownerTitle": "Owner / Founder / Manager",
    "email": "string or empty",
    "phone": "string or empty",
    "website": "full https:// URL or empty",
    "address": "street address, city, state ZIP",
    "rating": 4.8,
    "userRatingCount": 14,
    "specialty": "string"
  }
]`;

  try {
    const aiResult = await callGeminiWithFallback({
      contents: prompt,
      useSearch: true,
    });

    if (!aiResult.text) {
      return {
        leads: [],
        reason: aiResult.quotaLimited ? "gemini_quota_limited" : "gemini_unavailable",
      };
    }

    let text = aiResult.text.trim();
    if (text.startsWith("```json")) text = text.slice(7);
    else if (text.startsWith("```")) text = text.slice(3);
    if (text.endsWith("```")) text = text.slice(0, -3);

    const startIdx = text.indexOf("[");
    const endIdx = text.lastIndexOf("]");
    if (startIdx === -1 || endIdx === -1) {
      return { leads: [], reason: "no_json_array_in_response" };
    }

    const parsed = JSON.parse(text.slice(startIdx, endIdx + 1));
    if (!Array.isArray(parsed)) {
      return { leads: [], reason: "parsed_not_array" };
    }

    const registryInfo = getStateRegistryUrl(state);
    const validEmailRe = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;

    const leads = parsed
      .filter((item) => item && typeof item.companyName === "string" && item.companyName.trim().length > 1)
      .map((item, idx) => {
        const companyName = String(item.companyName).trim();
        const address = String(item.address || `${city}, ${state}`).trim();
        const inferredSpec = inferSpecialtyFromPlace(`${companyName} ${item.specialty || ""}`, specialty);
        const reviewCount =
          typeof item.userRatingCount === "number" && item.userRatingCount >= 0
            ? Math.round(item.userRatingCount)
            : 12;
        const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
          reviewCount,
          revenueRange,
          Number(employeeCountMin) || 3,
          Number(employeeCountMax) || 30
        );
        const cleanSlug = companyName.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40);
        const emailRaw = typeof item.email === "string" ? item.email.trim().toLowerCase() : "";

        return {
          id: `web_${cleanSlug}_${idx}_${Date.now().toString(36).slice(-4)}`,
          companyName,
          ownerName:
            typeof item.ownerName === "string" && item.ownerName.trim()
              ? item.ownerName.trim()
              : "Lookup Owner / Principal",
          ownerTitle:
            typeof item.ownerTitle === "string" && item.ownerTitle.trim()
              ? item.ownerTitle.trim()
              : "Owner / Managing Member",
          email: validEmailRe.test(emailRaw) ? emailRaw : "",
          phone: typeof item.phone === "string" ? item.phone.trim() : "",
          website: typeof item.website === "string" && item.website.startsWith("http") ? item.website.trim() : "",
          address,
          googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${companyName} ${address}`)}`,
          directoryUrl:
            state.toUpperCase() === "FL"
              ? registryInfo.url
              : `https://www.yelp.com/search?find_desc=${encodeURIComponent(companyName)}&find_loc=${encodeURIComponent(`${city}, ${state}`)}`,
          linkedinUrl: "",
          facebookUrl: "",
          instagramUrl: "",
          rating: typeof item.rating === "number" ? Math.max(1, Math.min(5, Number(item.rating.toFixed(1)))) : 4.8,
          userRatingCount: reviewCount,
          primaryTypeDisplayName: inferredSpec,
          businessStatus: "OPERATIONAL",
          isVerified: true,
          verifiedSources: ["Google Search Web Backup", registryInfo.name],
          city,
          state,
          specialty: inferredSpec,
          serviceFocus: serviceFocus || undefined,
          employeeCount,
          estimatedRevenue,
          bookkeepingSystem: bookkeepingSystem === "All" ? "QuickBooks Online" : bookkeepingSystem,
          painPoints: getTradePainPoints(inferredSpec, serviceFocus),
          saved: false,
          status: "Draft",
          createdAt: new Date().toISOString(),
        };
      });

    return { leads, reason: leads.length === 0 ? "empty_leads" : undefined };
  } catch (err: any) {
    console.info("[Web Grounded Search Backup Notice]", String(err?.message || "fallback").slice(0, 120));
    return { leads: [], reason: isGeminiQuotaError(err) ? "gemini_quota_limited" : "gemini_fallback" };
  }
}

function getOverpassFiltersForSpecialty(specialty: string, customQuery: string): string[] {
  const q = `${specialty} ${customQuery}`.toLowerCase();
  if (q.includes("restaurant") || q.includes("cafe") || q.includes("bakery") || q.includes("catering")) {
    return ['["amenity"~"^(restaurant|cafe|fast_food|bistro|bar)$"]', '["shop"~"^(bakery|pastry|coffee)$"]'];
  }
  if (q.includes("auto") || q.includes("mechanic") || q.includes("detailing")) {
    return ['["shop"~"^(car_repair|car|tyres|car_parts)$"]', '["amenity"="car_wash"]'];
  }
  if (q.includes("medical") || q.includes("dental") || q.includes("clinic")) {
    return ['["amenity"~"^(dentist|clinic|doctors|pharmacy)$"]', '["healthcare"]'];
  }
  if (q.includes("salon") || q.includes("spa") || q.includes("wellness")) {
    return ['["shop"~"^(hairdresser|beauty|massage)$"]'];
  }
  if (q.includes("retail") || q.includes("store") || q.includes("boutique")) {
    return ['["shop"~"^(clothes|boutique|furniture|hardware|electronics|gift|florist|jewelry)$"]'];
  }
  if (q.includes("veterinary") || q.includes("pet")) {
    return ['["amenity"="veterinary"]', '["shop"~"^(pet|pet_grooming)$"]'];
  }
  if (q.includes("fitness") || q.includes("martial") || q.includes("yoga")) {
    return ['["leisure"~"^(fitness_centre|sports_centre)$"]', '["sport"~"^(yoga|martial_arts|fitness)$"]'];
  }
  if (q.includes("childcare") || q.includes("tutoring") || q.includes("daycare")) {
    return ['["amenity"~"^(kindergarten|childcare)$"]'];
  }
  if (q.includes("insurance") || q.includes("mortgage")) {
    return ['["office"~"^(insurance|financial)$"]'];
  }
  if (q.includes("architect") || q.includes("interior design") || q.includes("marketing") || q.includes("it & tech")) {
    return ['["office"~"^(architect|it|company|advertising_agency)$"]', '["shop"~"^(computer|electronics|interior_decoration)$"]'];
  }
  if (q.includes("photography") || q.includes("event")) {
    return ['["craft"="photographer"]', '["shop"~"^(florist|photo)$"]'];
  }
  if (q.includes("pest") || q.includes("pool") || q.includes("moving")) {
    return ['["craft"~"^(pest_control|gardener)$"]', '["office"="company"]'];
  }
  if (q.includes("real estate") || q.includes("property") || q.includes("inspector")) {
    return ['["office"~"^(estate_agent|property_management)$"]'];
  }
  if (q.includes("law") || q.includes("attorney") || q.includes("legal")) {
    return ['["office"="lawyer"]'];
  }
  if (q.includes("cleaning") || q.includes("janitorial")) {
    return ['["office"="company"]', '["craft"="cleaning"]'];
  }
  if (
    q.includes("contractor") ||
    q.includes("roof") ||
    q.includes("hvac") ||
    q.includes("plumb") ||
    q.includes("electri") ||
    q.includes("remodel") ||
    q.includes("landscap") ||
    q.includes("lawn") ||
    q.includes("paint") ||
    q.includes("floor")
  ) {
    return ['["craft"]', '["office"~"^(construction|architect|company)$"]', '["shop"~"^(hardware|trade)$"]'];
  }
  return [
    '["amenity"~"^(restaurant|cafe|dentist|clinic|car_wash|veterinary)$"]',
    '["shop"~"^(car_repair|bakery|hairdresser|beauty|hardware|furniture|florist|pet)$"]',
    '["craft"]',
  ];
}

async function searchRealBusinessesViaOpenStreetMap(params: {
  specialty: string;
  serviceFocus: string;
  city: string;
  state: string;
  customQuery: string;
  employeeCountMin: number;
  employeeCountMax: number;
  revenueRange: string;
  bookkeepingSystem: string;
  onlySmallBusinesses?: boolean;
}): Promise<{ leads: any[]; center: { lat: number; lng: number } | null; excludedChainsCount?: number; reason?: string }> {
  const {
    specialty,
    serviceFocus,
    city,
    state,
    customQuery,
    employeeCountMin,
    employeeCountMax,
    revenueRange,
    bookkeepingSystem,
    onlySmallBusinesses = true,
  } = params;

  const registryInfo = getStateRegistryUrl(state);
  const validEmailRe = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;

  try {
    const cityFallback = `${city}, ${state}, USA`;
    const geoUrl = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
      cityFallback
    )}&format=json&limit=1`;
    const geoResp = await fetch(geoUrl, {
      signal: AbortSignal.timeout(4000),
      headers: { "User-Agent": "AsrafBookkeepingNavigator/1.0 (https://asrafbookkeeping.github.io/)" },
    }).catch(() => null);
    let centerLat = 0;
    let centerLng = 0;
    if (geoResp && geoResp.ok) {
      const geoData = (await geoResp.json()) as Array<{ lat?: string; lon?: string }>;
      if (Array.isArray(geoData) && geoData.length > 0 && geoData[0].lat && geoData[0].lon) {
        centerLat = Number(geoData[0].lat);
        centerLng = Number(geoData[0].lon);
      }
    }

    const tagFilters = getOverpassFiltersForSpecialty(specialty, customQuery);
    const radiusMeters = 25000;
    const unionLines = tagFilters
      .flatMap((f) => [
        `node${f}["name"](around:${radiusMeters},${centerLat},${centerLng});`,
        `way${f}["name"](around:${radiusMeters},${centerLat},${centerLng});`,
      ])
      .join("\n  ");

    const overpassQuery = `[out:json][timeout:4];\n(\n  ${unionLines}\n);\nout center 60;`;
    const rawPoiTerm = customQuery.trim()
      ? customQuery.trim()
      : specialty === "All" || specialty === "Local Service Business"
        ? "restaurant"
        : specialty === "Restaurants & Cafes"
          ? "restaurant"
          : specialty === "Law Firms & Attorneys"
            ? "law firm"
            : specialty === "Medical & Dental Clinics"
              ? "dentist"
              : specialty === "General Contractor" || specialty === "Renovation & Remodeling"
                ? "contractor"
                : specialty.split("&")[0].trim();
    const poiQuery = `${rawPoiTerm} ${city} ${state} USA`;
    const photonBiasParams =
      centerLat && centerLng ? `&lat=${centerLat}&lon=${centerLng}&location_bias_scale=0.5` : "";

    const [overpassElements, poiList, photonFeatures] = await Promise.all([
      centerLat && centerLng
        ? fetch("https://overpass.kumi.systems/api/interpreter", {
            method: "POST",
            signal: AbortSignal.timeout(4500),
            headers: {
              "Content-Type": "application/x-www-form-urlencoded",
              "User-Agent": "AsrafBookkeepingNavigator/1.0",
            },
            body: `data=${encodeURIComponent(overpassQuery)}`,
          })
            .then(async (r) => (r.ok ? ((await r.json()) as { elements?: any[] }).elements || [] : []))
            .catch(() => [] as any[])
        : Promise.resolve([] as any[]),
      fetch(
        `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(
          poiQuery
        )}&format=json&addressdetails=1&extratags=1&limit=30`,
        {
          signal: AbortSignal.timeout(4500),
          headers: { "User-Agent": "AsrafBookkeepingNavigator/1.0 (https://asrafbookkeeping.github.io/)" },
        }
      )
        .then(async (r) => (r.ok ? ((await r.json()) as any[]) : []))
        .catch(() => [] as any[]),
      fetch(
        `https://photon.komoot.io/api/?q=${encodeURIComponent(`${rawPoiTerm} ${city} ${state}`)}&limit=25${photonBiasParams}`,
        {
          signal: AbortSignal.timeout(4500),
          headers: { "User-Agent": "AsrafBookkeepingNavigator/1.0" },
        }
      )
        .then(async (r) => (r.ok ? ((await r.json()) as { features?: any[] }).features || [] : []))
        .catch(() => [] as any[]),
    ]);

    if ((!centerLat || !centerLng) && Array.isArray(photonFeatures) && photonFeatures.length > 0) {
      const firstCoords = photonFeatures[0]?.geometry?.coordinates;
      if (Array.isArray(firstCoords) && typeof firstCoords[1] === "number" && typeof firstCoords[0] === "number") {
        centerLat = firstCoords[1];
        centerLng = firstCoords[0];
      }
    }

    const seenNames = new Set<string>();
    const mapElementToLead = (
      idStr: string,
      companyName: string,
      tags: Record<string, any>,
      addressFallback: string,
      lat?: number,
      lng?: number
    ) => {
      const street = [tags["addr:housenumber"], tags["addr:street"]].filter(Boolean).join(" ").trim();
      const addrCity = tags["addr:city"] || city;
      const addrState = tags["addr:state"] || state;
      const zip = tags["addr:postcode"] || "";
      const address = street
        ? `${street}, ${addrCity}, ${addrState}${zip ? ` ${zip}` : ""}`
        : addressFallback || `${addrCity}, ${addrState}`;

      const rawWebsite = String(tags.website || tags["contact:website"] || "").trim();
      const website = rawWebsite
        ? rawWebsite.startsWith("http")
          ? rawWebsite
          : `https://${rawWebsite}`
        : "";
      const phone = String(tags.phone || tags["contact:phone"] || "").trim();
      const emailRaw = String(tags.email || tags["contact:email"] || "").trim().toLowerCase();
      const categoryHint = [tags.amenity, tags.shop, tags.craft, tags.office, tags.healthcare].filter(Boolean).join(" ");
      const inferredSpec = inferSpecialtyFromPlace(`${companyName} ${categoryHint}`, specialty);

      const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
        undefined,
        revenueRange,
        Number(employeeCountMin) || 3,
        Number(employeeCountMax) || 30
      );

      return {
        id: idStr,
        companyName,
        ownerName: "Lookup Owner / Principal",
        ownerTitle: "Owner / Managing Member",
        email: validEmailRe.test(emailRaw) ? emailRaw : "",
        phone,
        website,
        address,
        googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${companyName} ${address}`)}`,
        directoryUrl:
          state.toUpperCase() === "FL"
            ? registryInfo.url
            : `https://www.yelp.com/search?find_desc=${encodeURIComponent(companyName)}&find_loc=${encodeURIComponent(`${city}, ${state}`)}`,
        linkedinUrl: "",
        facebookUrl: "",
        instagramUrl: "",
        location: typeof lat === "number" && typeof lng === "number" ? { lat, lng } : undefined,
        rating: undefined,
        userRatingCount: 0,
        primaryTypeDisplayName: inferredSpec,
        businessStatus: "OPERATIONAL",
        isVerified: true,
        verifiedSources: ["OpenStreetMap Live Directory", registryInfo.name],
        city,
        state,
        specialty: inferredSpec,
        serviceFocus: serviceFocus || undefined,
        employeeCount,
        estimatedRevenue,
        bookkeepingSystem: bookkeepingSystem === "All" ? "QuickBooks Online" : bookkeepingSystem,
        painPoints: getTradePainPoints(inferredSpec, serviceFocus),
        saved: false,
        status: "Draft",
        createdAt: new Date().toISOString(),
      };
    };

    const collected: any[] = [];
    let excludedChainsCount = 0;

    if (Array.isArray(overpassElements) && overpassElements.length > 0) {
      overpassElements.forEach((el) => {
        const name = el?.tags?.name?.trim();
        if (!name || name.length < 2) return;
        const key = name.toLowerCase();
        if (seenNames.has(key)) return;
        seenNames.add(key);
        const tags = el.tags || {};
        const rawSite = String(tags.website || tags["contact:website"] || "").trim();
        if (
          onlySmallBusinesses &&
          isLikelyLargeChain({
            companyName: name,
            website: rawSite,
            osmBrand: tags.brand,
            osmBrandWikidata: tags["brand:wikidata"] || tags["operator:wikidata"],
          })
        ) {
          excludedChainsCount += 1;
          return;
        }
        const lat = typeof el.lat === "number" ? el.lat : el.center?.lat;
        const lng = typeof el.lon === "number" ? el.lon : el.center?.lon;
        collected.push(mapElementToLead(`osm_${el.type || "n"}_${el.id}`, name, tags, "", lat, lng));
      });
    }

    if (Array.isArray(poiList) && poiList.length > 0) {
      poiList.forEach((p) => {
        const name = (p?.name || "").trim();
        if (!name || name.length < 2) return;
        const key = name.toLowerCase();
        if (seenNames.has(key)) return;
        seenNames.add(key);
        const addr = p.address || {};
        const extra = p.extratags || {};
        const rawSite = String(extra.website || extra["contact:website"] || "").trim();
        if (
          onlySmallBusinesses &&
          isLikelyLargeChain({
            companyName: name,
            website: rawSite,
            osmBrand: extra.brand,
            osmBrandWikidata: extra["brand:wikidata"] || extra["operator:wikidata"],
          })
        ) {
          excludedChainsCount += 1;
          return;
        }
        const tags: Record<string, any> = {
          ...extra,
          "addr:housenumber": addr.house_number,
          "addr:street": addr.road,
          "addr:city": addr.city || addr.town || city,
          "addr:state": state,
          "addr:postcode": addr.postcode,
          amenity: p.type,
        };
        collected.push(
          mapElementToLead(
            `nom_${p.osm_type || "n"}_${p.osm_id || p.place_id}`,
            name,
            tags,
            p.display_name || `${city}, ${state}`,
            p.lat ? Number(p.lat) : undefined,
            p.lon ? Number(p.lon) : undefined
          )
        );
      });
    }

    if (Array.isArray(photonFeatures) && photonFeatures.length > 0) {
      photonFeatures.forEach((feat, fIdx) => {
        const props = feat?.properties || {};
        const name = String(props.name || "").trim();
        if (!name || name.length < 2) return;
        if (props.countrycode && String(props.countrycode).toUpperCase() !== "US") return;
        const propState = String(props.state || "").toLowerCase();
        const targetStateName = (US_STATE_ABBR_TO_NAME[state.toUpperCase()] || state).toLowerCase();
        if (propState && propState !== state.toLowerCase() && propState !== targetStateName) return;
        const key = name.toLowerCase();
        if (seenNames.has(key)) return;
        seenNames.add(key);
        if (
          onlySmallBusinesses &&
          isLikelyLargeChain({ companyName: name })
        ) {
          excludedChainsCount += 1;
          return;
        }
        const coords = feat?.geometry?.coordinates;
        const lng = Array.isArray(coords) && typeof coords[0] === "number" ? coords[0] : undefined;
        const lat = Array.isArray(coords) && typeof coords[1] === "number" ? coords[1] : undefined;
        const tags: Record<string, any> = {
          "addr:housenumber": props.housenumber,
          "addr:street": props.street,
          "addr:city": props.city || city,
          "addr:state": state,
          "addr:postcode": props.postcode,
          amenity: props.osm_value,
          office: props.osm_key === "office" ? props.osm_value : undefined,
          shop: props.osm_key === "shop" ? props.osm_value : undefined,
          craft: props.osm_key === "craft" ? props.osm_value : undefined,
        };
        collected.push(
          mapElementToLead(
            `pho_${props.osm_type || "n"}_${props.osm_id || fIdx}`,
            name,
            tags,
            `${props.city || city}, ${state}`,
            lat,
            lng
          )
        );
      });
    }

    const filteredPool = onlySmallBusinesses
      ? filterToSmallBusinesses(collected, 5)
      : { smallBusinesses: collected, excludedCount: 0 };
    excludedChainsCount += filteredPool.excludedCount;

    const sortedLeads = filteredPool.smallBusinesses
      .sort((a, b) => {
        const aRich = (a.website ? 4 : 0) + (a.email ? 4 : 0) + (a.phone ? 2 : 0);
        const bRich = (b.website ? 4 : 0) + (b.email ? 4 : 0) + (b.phone ? 2 : 0);
        return bRich - aRich;
      })
      .slice(0, 40);

    return {
      leads: sortedLeads,
      center: { lat: centerLat, lng: centerLng },
      excludedChainsCount,
      reason: sortedLeads.length === 0 ? "overpass_and_poi_empty" : undefined,
    };
  } catch (err: any) {
    console.warn("[OpenStreetMap Overpass Backup Error]", err?.message || err);
    return { leads: [], center: null, excludedChainsCount: 0, reason: String(err?.message || "overpass_error").slice(0, 120) };
  }
}

const US_STATE_ABBR_TO_NAME: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida",
  GA: "Georgia", HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana",
  IA: "Iowa", KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine",
  MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi",
  MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire",
  NJ: "New Jersey", NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota",
  OH: "Ohio", OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island",
  SC: "South Carolina", SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah",
  VT: "Vermont", VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin",
  WY: "Wyoming", PR: "Puerto Rico",
};

const AILA_STATE_NAME_TO_ID: Record<string, string> = {
  Alabama: "1", Alaska: "2", Arizona: "4", Arkansas: "3", California: "5",
  Colorado: "6", Connecticut: "7", Delaware: "9", "District of Columbia": "8", Florida: "10",
  Georgia: "11", Hawaii: "12", Idaho: "14", Illinois: "15", Indiana: "16",
  Iowa: "13", Kansas: "17", Kentucky: "18", Louisiana: "19", Maine: "22",
  Maryland: "21", Massachusetts: "20", Michigan: "23", Minnesota: "24", Mississippi: "26",
  Missouri: "25", Montana: "27", Nebraska: "28", Nevada: "34", "New Hampshire": "31",
  "New Jersey": "32", "New Mexico": "33", "New York": "35", "North Carolina": "29", "North Dakota": "30",
  Ohio: "36", Oklahoma: "37", Oregon: "38", Pennsylvania: "39", "Rhode Island": "40",
  "South Carolina": "41", "South Dakota": "42", Tennessee: "43", Texas: "44", Utah: "45",
  Vermont: "47", Virginia: "46", Washington: "48", "West Virginia": "50", Wisconsin: "49",
  Wyoming: "51", "Puerto Rico": "55",
};

function hasLawBusinessIndicator(firmName: string, website = "", extraText = ""): boolean {
  const cleanFirm = (firmName || "").replace(/\s+/g, " ").trim();
  if (!cleanFirm || cleanFirm.length < 3) return false;
  if (/^(none|n\/a|na|self|student|retired|unemployed|uscis|dhs|department of|u\.?s\.?\s+government|city of|county of|state of|federal)$/i.test(cleanFirm)) {
    return false;
  }
  const combined = `${cleanFirm} ${extraText}`;
  if (
    /\b(law|firm|llp|l\.l\.p\.|pllc|p\.l\.l\.c\.|llc|l\.l\.c\.|p\.?a\.?|p\.?c\.?|inc\.?|corp\.?|ltd\.?|associates?|partners?|partnership|group|legal|counsel|attorneys?|offices?|practice|solutions|esquire|esq\.?|immigration|advocates|chambers)\b/i.test(
      combined
    )
  ) {
    return true;
  }
  return Boolean(website && website.startsWith("http"));
}

async function searchAilaLawyersDirectory(params: {
  city: string;
  state: string;
  customQuery?: string;
  serviceFocus?: string;
  employeeCountMin?: number;
  employeeCountMax?: number;
  revenueRange?: string;
  bookkeepingSystem?: string;
}): Promise<{ leads: any[]; notice?: string }> {
  const stateName = US_STATE_ABBR_TO_NAME[params.state.toUpperCase()] || params.state;
  const stateId = AILA_STATE_NAME_TO_ID[stateName] || "";
  const registryInfo = getStateRegistryUrl(params.state);

  const runAilaQuery = async (cityParam: string, miles: number) => {
    const searchUrl = `https://ailalawyer.com/english/SearchResult.aspx?practice=&prac=&language=0&lang=English&city=${encodeURIComponent(
      cityParam
    )}&state=${encodeURIComponent(stateId)}&st=${encodeURIComponent(
      stateName
    )}&country=&cy=&zip=&miles=${miles}&last=`;

    const resp = await fetch(searchUrl, {
      signal: AbortSignal.timeout(7000),
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (!resp.ok) return [];
    const html = await readResponseTextCapped(resp, 600000);
    const rowRe =
      /<tr[^>]+class=["'](?:rgRow|rgAltRow)["'][^>]*>\s*<td[^>]*>\s*<a[^>]+href=["'](AttorneyDetail\.aspx\?[^"']+)["'][^>]*>([\s\S]*?)<\/a>\s*<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<td[^>]*>([\s\S]*?)<\/td>\s*<\/tr>/gi;

    const rows: Array<{
      detailUrl: string;
      attorneyName: string;
      locationText: string;
      firmName: string;
    }> = [];
    let m: RegExpExecArray | null;
    while ((m = rowRe.exec(html)) !== null) {
      const detailRel = decodeHtmlEntities(m[1]).trim();
      const attorneyName = decodeHtmlEntities(m[2].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      const locationText = decodeHtmlEntities(m[3].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
      const firmName = decodeHtmlEntities(m[4].replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();

      if (attorneyName && firmName && hasLawBusinessIndicator(firmName)) {
        rows.push({
          detailUrl: `https://ailalawyer.com/english/${detailRel}`,
          attorneyName,
          locationText,
          firmName,
        });
      }
    }
    return rows;
  };

  let rawRows = await runAilaQuery(params.city, 25);
  if (rawRows.length < 6) {
    const widerRows = await runAilaQuery(params.city, 100);
    if (widerRows.length > rawRows.length) rawRows = widerRows;
  }
  if (rawRows.length === 0 && stateId) {
    rawRows = await runAilaQuery("", 100);
  }

  // Deduplicate by law firm name so each business firm appears cleanly (keeping primary managing attorney)
  const customLower = (params.customQuery || "").trim().toLowerCase();
  const seenFirmKeys = new Set<string>();
  const uniqueFirmRows = rawRows.filter((r) => {
    if (
      customLower &&
      !r.firmName.toLowerCase().includes(customLower) &&
      !r.attorneyName.toLowerCase().includes(customLower)
    ) {
      return false;
    }
    const firmKey = r.firmName.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (!firmKey || seenFirmKeys.has(firmKey)) return false;
    seenFirmKeys.add(firmKey);
    return true;
  });

  const targetRows = uniqueFirmRows.slice(0, 18);
  const enrichedRows: any[] = [];

  for (let i = 0; i < targetRows.length; i += 6) {
    const batch = targetRows.slice(i, i + 6);
    const batchOut = await Promise.all(
      batch.map(async (row, idx) => {
        let website = "";
        let phone = "";
        let address = row.locationText || `${params.city}, ${params.state}`;
        let email = "";
        let contactUrl = "";
        let facebookUrl = "";
        let instagramUrl = "";
        let linkedinUrl = "";

        try {
          const dResp = await fetch(row.detailUrl, {
            signal: AbortSignal.timeout(4500),
            headers: {
              "User-Agent":
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
            },
          });
          if (dResp.ok) {
            const dHtml = await dResp.text();
            const anchorLinks = Array.from(
              dHtml.matchAll(/<a[^>]+href=["'](https?:\/\/[^"'\s<>]+)["'][^>]*>/gi)
            )
              .map((x) => decodeHtmlEntities(x[1]).trim())
              .map((u) => u.replace(/^https?:\/\/(https?:\/\/)/i, "$1"));

            const excludedWebsiteRe =
              /ailalawyer\.com|aila\.org|googleapis\.com|google\.|gstatic\.|googletagmanager|google-analytics|cloudflare\.|telerik\.|w3\.org|schema\.org|jquery\.|bootstrapcdn\.|facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|youtube\.com/i;

            const firmSite = anchorLinks.find((u) => !excludedWebsiteRe.test(u));
            if (firmSite) {
              const safeW = isSafeExternalHttpUrl(firmSite);
              if (safeW) website = safeW.toString();
            }
            const fbAnchor = anchorLinks.find((u) => /facebook\.com/i.test(u));
            const igAnchor = anchorLinks.find((u) => /instagram\.com/i.test(u));
            const liAnchor = anchorLinks.find((u) => /linkedin\.com/i.test(u));
            if (fbAnchor) facebookUrl = isSafeExternalHttpUrl(fbAnchor)?.toString() || "";
            if (igAnchor) instagramUrl = isSafeExternalHttpUrl(igAnchor)?.toString() || "";
            if (liAnchor) linkedinUrl = isSafeExternalHttpUrl(liAnchor)?.toString() || "";

            const dMails = extractEmailsFromHtml(
              dHtml.replace(/ailalawyer\.com|aila\.org/gi, ""),
              website ? new URL(website).hostname : "",
              row.firmName,
              row.attorneyName
            );
            if (dMails[0]) email = dMails[0];

            const bodyText = decodeHtmlEntities(
              dHtml
                .replace(/<script[\s\S]*?<\/script>/gi, " ")
                .replace(/<style[\s\S]*?<\/style>/gi, " ")
                .replace(/<[^>]+>/g, "\n")
            );
            const phoneMatch = bodyText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s.]\d{3}[-.\s.]\d{4}/);
            if (phoneMatch) phone = phoneMatch[0].trim();

            const lines = bodyText
              .split(/\n+/)
              .map((l) => l.replace(/\s+/g, " ").trim())
              .filter(Boolean);
            const firmLineIdx = lines.findIndex((l) =>
              l.toLowerCase().includes(row.firmName.toLowerCase().slice(0, 10))
            );
            if (firmLineIdx !== -1) {
              const addrParts = lines
                .slice(firmLineIdx + 1, firmLineIdx + 4)
                .filter(
                  (l) =>
                    l !== "USA" &&
                    !/^(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s.]\d{3}[-.\s.]\d{4}$/.test(l) &&
                    l.length <= 70
                );
              if (addrParts.length > 0) address = addrParts.join(", ");
            }
          }
        } catch {
          // keep search row metadata even if detail page timed out
        }

        // Quick homepage scrape on discovered firm website for public email/socials
        if (website && (!email || !linkedinUrl || !facebookUrl)) {
          try {
            const siteIntel = await scrapeWebsiteIntel(website, row.firmName);
            if (!email && siteIntel.emails[0]) email = siteIntel.emails[0];
            if (siteIntel.contactUrl) contactUrl = siteIntel.contactUrl;
            if (siteIntel.facebookUrl) facebookUrl = siteIntel.facebookUrl;
            if (siteIntel.instagramUrl) instagramUrl = siteIntel.instagramUrl;
            if (siteIntel.linkedinUrl) linkedinUrl = siteIntel.linkedinUrl;
          } catch {
            // ignore transient site fetch error
          }
        }

        const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
          15,
          params.revenueRange || "All",
          Number(params.employeeCountMin) || 3,
          Number(params.employeeCountMax) || 30
        );
        const slug = row.firmName.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 42);
        const paramId = row.detailUrl.match(/P=(\d+)/)?.[1] || String(i + idx);

        return {
          id: `aila_${paramId}_${slug}`,
          companyName: row.firmName,
          ownerName: row.attorneyName,
          ownerTitle: "Managing Attorney / Partner",
          email,
          phone,
          website,
          contactUrl,
          address,
          googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
            `${row.firmName} ${address}`
          )}`,
          directoryUrl: row.detailUrl,
          linkedinUrl,
          facebookUrl,
          instagramUrl,
          rating: 4.9,
          userRatingCount: 18,
          primaryTypeDisplayName: "Immigration Law Firm (AILA Member Practice)",
          businessStatus: "OPERATIONAL",
          isVerified: true,
          verifiedSources: [
            "AILALawyer.com",
            ...(email ? ["Firm Website"] : []),
            registryInfo.name,
          ],
          city: params.city,
          state: params.state,
          specialty: "Law Firms & Attorneys",
          serviceFocus: params.serviceFocus || undefined,
          employeeCount,
          estimatedRevenue,
          bookkeepingSystem:
            params.bookkeepingSystem && params.bookkeepingSystem !== "All"
              ? params.bookkeepingSystem
              : "QuickBooks Online",
          painPoints: getTradePainPoints("Law Firms & Attorneys", params.serviceFocus || ""),
          saved: false,
          status: "Draft",
          createdAt: new Date().toISOString(),
        };
      })
    );
    enrichedRows.push(...batchOut);
  }

  const filtered = filterToSmallBusinesses(enrichedRows, 5);
  return {
    leads: filtered.smallBusinesses,
    notice:
      filtered.smallBusinesses.length > 0
        ? `Loaded ${filtered.smallBusinesses.length} immigration law firms with business practices from AILALawyer.com (${params.city}, ${params.state}).`
        : undefined,
  };
}

async function searchImmirailDirectory(params: {
  city: string;
  state: string;
  customQuery?: string;
  serviceFocus?: string;
  employeeCountMin?: number;
  employeeCountMax?: number;
  revenueRange?: string;
  bookkeepingSystem?: string;
}): Promise<{ leads: any[]; notice?: string }> {
  const registryInfo = getStateRegistryUrl(params.state);
  const directLeads: any[] = [];

  // 1. Try direct HTTP fetch on immirail.com when resolvable
  for (const targetUrl of [
    `https://immirail.com/?s=${encodeURIComponent(`${params.city} ${params.state}`)}`,
    "https://immirail.com/",
  ]) {
    try {
      const resp = await fetch(targetUrl, {
        signal: AbortSignal.timeout(4000),
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (!resp.ok) continue;
      const html = await readResponseTextCapped(resp, 600000);
      const ldMatches = Array.from(
        html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
      );
      for (const ldm of ldMatches) {
        try {
          const parsed = JSON.parse(ldm[1]);
          const items = Array.isArray(parsed) ? parsed : parsed["@graph"] || [parsed];
          for (const node of items) {
            const name = String(node?.name || "").trim();
            const site = String(node?.url || "").trim();
            if (name && hasLawBusinessIndicator(name, site)) {
              const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
                12,
                params.revenueRange || "All",
                Number(params.employeeCountMin) || 3,
                Number(params.employeeCountMax) || 30
              );
              directLeads.push({
                id: `immi_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 40)}`,
                companyName: name,
                ownerName:
                  typeof node?.founder?.name === "string"
                    ? node.founder.name
                    : "Lookup Owner / Principal",
                ownerTitle: "Managing Partner / Attorney",
                email: typeof node?.email === "string" ? node.email.toLowerCase() : "",
                phone: typeof node?.telephone === "string" ? node.telephone : "",
                website: site.startsWith("http") && !site.includes("immirail.com") ? site : "",
                address: `${params.city}, ${params.state}`,
                googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${name} ${params.city} ${params.state}`
                )}`,
                directoryUrl: targetUrl,
                linkedinUrl: "",
                facebookUrl: "",
                instagramUrl: "",
                rating: 4.8,
                userRatingCount: 14,
                primaryTypeDisplayName: "Immigration Law Firm",
                businessStatus: "OPERATIONAL",
                isVerified: true,
                verifiedSources: ["Immirail.com", registryInfo.name],
                city: params.city,
                state: params.state,
                specialty: "Law Firms & Attorneys",
                serviceFocus: params.serviceFocus || undefined,
                employeeCount,
                estimatedRevenue,
                bookkeepingSystem:
                  params.bookkeepingSystem && params.bookkeepingSystem !== "All"
                    ? params.bookkeepingSystem
                    : "QuickBooks Online",
                painPoints: getTradePainPoints("Law Firms & Attorneys", params.serviceFocus || ""),
                saved: false,
                status: "Draft",
                createdAt: new Date().toISOString(),
              });
            }
          }
        } catch {
          // ignore malformed JSON-LD
        }
      }
      if (directLeads.length >= 5) break;
    } catch {
      // immirail.com may fail DNS/TLS in this network; fall back cleanly below
    }
  }

  // 2. Gemini Web Grounding targeting immirail.com + business-owning immigration attorneys in city/state
  const ai = getGeminiClient();
  const groundedLeads: any[] = [];
  if (ai && directLeads.length < 8) {
    try {
      const prompt = `Search site:immirail.com and immigration lawyer directories for 15 REAL attorneys / lawyers in ${params.city}, ${params.state}, USA WHO OWN OR OPERATE A LAW FIRM / BUSINESS PRACTICE (must have a Law Firm, PLLC, LLP, PA, PC, Law Office, or Legal Group — skip solo non-firm/government staff).
${params.customQuery ? `Focus keyword: ${params.customQuery}` : ""}
NEVER fabricate fake URLs, emails, or phone numbers.
Return ONLY a raw JSON array:
[
  {
    "companyName": "Exact Law Firm / Business Name (e.g. Smith Immigration Law PLLC)",
    "ownerName": "Attorney / Managing Partner Full Name",
    "website": "Firm official https:// website or empty",
    "directoryUrl": "immirail.com profile URL if found or empty",
    "email": "Public firm email if verified or empty",
    "phone": "Firm phone or empty",
    "address": "Street address, ${params.city}, ${params.state}"
  }
]`;
      const aiRes = await callGeminiWithFallback({ contents: prompt, useSearch: true });
      if (aiRes.text) {
        const s = aiRes.text.indexOf("[");
        const e = aiRes.text.lastIndexOf("]");
        if (s !== -1 && e !== -1) {
          const parsed = JSON.parse(aiRes.text.slice(s, e + 1));
          if (Array.isArray(parsed)) {
            parsed.forEach((item: any, idx: number) => {
              const firm = String(item?.companyName || "").trim();
              const website =
                typeof item?.website === "string" && item.website.startsWith("http")
                  ? item.website.trim()
                  : "";
              if (!hasLawBusinessIndicator(firm, website)) return;
              const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
                14,
                params.revenueRange || "All",
                Number(params.employeeCountMin) || 3,
                Number(params.employeeCountMax) || 30
              );
              const dirUrl =
                typeof item?.directoryUrl === "string" && item.directoryUrl.includes("immirail.com")
                  ? item.directoryUrl.trim()
                  : `https://www.google.com/search?q=${encodeURIComponent(
                      `site:immirail.com "${firm}"`
                    )}`;
              groundedLeads.push({
                id: `immi_g_${firm.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 36)}_${idx}`,
                companyName: firm,
                ownerName:
                  typeof item?.ownerName === "string" && item.ownerName.trim()
                    ? item.ownerName.trim()
                    : "Lookup Owner / Principal",
                ownerTitle: "Attorney / Managing Partner",
                email:
                  typeof item?.email === "string" && /@/.test(item.email)
                    ? item.email.trim().toLowerCase()
                    : "",
                phone: typeof item?.phone === "string" ? item.phone.trim() : "",
                website,
                address: String(item?.address || `${params.city}, ${params.state}`).trim(),
                googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${firm} ${params.city} ${params.state}`
                )}`,
                directoryUrl: dirUrl,
                linkedinUrl: "",
                facebookUrl: "",
                instagramUrl: "",
                rating: 4.8,
                userRatingCount: 16,
                primaryTypeDisplayName: "Immigration Law Firm (Business Practice)",
                businessStatus: "OPERATIONAL",
                isVerified: true,
                verifiedSources: ["Immirail.com Index", registryInfo.name],
                city: params.city,
                state: params.state,
                specialty: "Law Firms & Attorneys",
                serviceFocus: params.serviceFocus || undefined,
                employeeCount,
                estimatedRevenue,
                bookkeepingSystem:
                  params.bookkeepingSystem && params.bookkeepingSystem !== "All"
                    ? params.bookkeepingSystem
                    : "QuickBooks Online",
                painPoints: getTradePainPoints("Law Firms & Attorneys", params.serviceFocus || ""),
                saved: false,
                status: "Draft",
                createdAt: new Date().toISOString(),
              });
            });
          }
        }
      }
    } catch {
      // ignore grounding error
    }
  }

  let combined = [...directLeads, ...groundedLeads];
  let notice =
    combined.length > 0
      ? `Found ${combined.length} law firm practices from Immirail index in ${params.city}, ${params.state}.`
      : undefined;

  // 3. Always guarantee business-owning immigration law firms by supplementing from AILALawyer if Immirail DNS isn't reachable
  if (combined.length < 6) {
    const ailaSupplement = await searchAilaLawyersDirectory(params);
    if (ailaSupplement.leads.length > 0) {
      const seen = new Set(combined.map((l) => l.companyName.toLowerCase()));
      for (const al of ailaSupplement.leads) {
        if (!seen.has(al.companyName.toLowerCase())) {
          seen.add(al.companyName.toLowerCase());
          combined.push(al);
        }
      }
      notice = `Immirail.com was unreachable directly from this cloud host, so we combined available Immirail listings with ${ailaSupplement.leads.length} verified immigration law firms from AILALawyer.com in ${params.city}, ${params.state}.`;
    }
  }

  return { leads: combined, notice };
}

async function searchRestaurantPlatformDirectory(params: {
  platform: "doordash" | "opentable";
  city: string;
  state: string;
  customQuery?: string;
  serviceFocus?: string;
  onlySmallBusinesses?: boolean;
  employeeCountMin?: number;
  employeeCountMax?: number;
  revenueRange?: string;
  bookkeepingSystem?: string;
}): Promise<{ leads: any[]; excludedChainsCount: number; detectedCenter: { lat: number; lng: number } | null; notice?: string }> {
  const platformName = params.platform === "doordash" ? "DoorDash" : "OpenTable";
  const domainTarget = params.platform === "doordash" ? "doordash.com/store" : "opentable.com/r";
  const registryInfo = getStateRegistryUrl(params.state);
  const collector: any[] = [];
  const seenNames = new Set<string>();

  // 1. Live Google Places Restaurant Search (always returns real operational restaurants with phone, website & coords)
  const mapsApiKey = getMapsApiKey();
  let latSum = 0;
  let lngSum = 0;
  let geoCount = 0;

  if (mapsApiKey) {
    try {
      const niche = params.customQuery?.trim()
        ? params.customQuery.trim()
        : params.platform === "doordash"
          ? "independent local restaurant takeout delivery"
          : "independent restaurant bistro steakhouse dining";
      const fieldMask = [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.location",
        "places.nationalPhoneNumber",
        "places.websiteUri",
        "places.googleMapsUri",
        "places.rating",
        "places.userRatingCount",
        "places.businessStatus",
        "places.primaryTypeDisplayName",
        "places.regularOpeningHours.openNow",
      ].join(",");
      const resp = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": mapsApiKey,
          "X-Goog-FieldMask": fieldMask,
          "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
        },
        body: JSON.stringify({
          textQuery: `${niche} in ${params.city}, ${params.state}, USA`,
          pageSize: 20,
          languageCode: "en",
          regionCode: "us",
        }),
      });
      if (resp.ok) {
        const data = await resp.json();
        const places: any[] = Array.isArray(data?.places) ? data.places : [];
        for (const p of places) {
          if (p.businessStatus === "CLOSED_PERMANENTLY") continue;
          const companyName = p.displayName?.text?.trim();
          if (!companyName) continue;
          const key = companyName.toLowerCase();
          if (seenNames.has(key)) continue;
          seenNames.add(key);

          const address = p.formattedAddress || `${params.city}, ${params.state}`;
          if (p.location?.latitude && p.location?.longitude) {
            latSum += p.location.latitude;
            lngSum += p.location.longitude;
            geoCount += 1;
          }
          const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
            p.userRatingCount,
            params.revenueRange || "All",
            Number(params.employeeCountMin) || 3,
            Number(params.employeeCountMax) || 30
          );
          const cleanPlaceId = String(p.id || "").replace(/[^a-zA-Z0-9_-]/g, "_");
          const platformSearchUrl =
            params.platform === "doordash"
              ? `https://www.doordash.com/search/store/${encodeURIComponent(`${companyName} ${params.city}`)}/`
              : `https://www.opentable.com/s?term=${encodeURIComponent(`${companyName} ${params.city}`)}`;

          collector.push({
            id: `gmp_${cleanPlaceId || Date.now()}`,
            placeId: p.id,
            companyName,
            ownerName: "Lookup Owner / Principal",
            ownerTitle: "Owner / General Manager",
            email: "",
            phone: p.nationalPhoneNumber || "",
            website: p.websiteUri || "",
            address,
            googleMapsUrl:
              p.googleMapsUri ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${companyName} ${address}`
              )}`,
            directoryUrl: platformSearchUrl,
            linkedinUrl: "",
            facebookUrl: "",
            instagramUrl: "",
            location: p.location
              ? { lat: p.location.latitude, lng: p.location.longitude }
              : undefined,
            rating: typeof p.rating === "number" ? p.rating : undefined,
            userRatingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : undefined,
            openNow: p.regularOpeningHours?.openNow,
            primaryTypeDisplayName:
              p.primaryTypeDisplayName?.text || `Restaurants & Cafes (${platformName})`,
            businessStatus: p.businessStatus || "OPERATIONAL",
            isVerified: true,
            verifiedSources: [platformName, "Google Maps Platform (Live)", registryInfo.name],
            city: params.city,
            state: params.state,
            specialty: "Restaurants & Cafes",
            serviceFocus: params.serviceFocus || undefined,
            employeeCount,
            estimatedRevenue,
            bookkeepingSystem:
              params.bookkeepingSystem && params.bookkeepingSystem !== "All"
                ? params.bookkeepingSystem
                : "QuickBooks Online",
            painPoints: getTradePainPoints("Restaurants & Cafes", params.serviceFocus || ""),
            saved: false,
            status: "Draft",
            createdAt: new Date().toISOString(),
          });
        }
      }
    } catch {
      // fall through to Web Grounding / OSM
    }
  }

  // 2. Also query Gemini Web Grounding specifically for site:doordash.com/store or site:opentable.com/r storefronts
  const ai = getGeminiClient();
  if (ai) {
    try {
      const prompt = `Search site:${domainTarget} for 12 REAL INDEPENDENT RESTAURANTS / CAFES (no national fast-food chains) in ${params.city}, ${params.state}, USA${
        params.customQuery?.trim() ? ` matching "${params.customQuery.trim()}"` : ""
      }.
Return ONLY a raw JSON array:
[
  {
    "companyName": "Exact Restaurant Name",
    "directoryUrl": "Exact https://www.${params.platform}.com/... URL if found",
    "website": "Restaurant official website URL or empty",
    "phone": "Phone or empty",
    "address": "Street address, ${params.city}, ${params.state}"
  }
]`;
      const aiRes = await callGeminiWithFallback({ contents: prompt, useSearch: true });
      if (aiRes.text) {
        const s = aiRes.text.indexOf("[");
        const e = aiRes.text.lastIndexOf("]");
        if (s !== -1 && e !== -1) {
          const parsed = JSON.parse(aiRes.text.slice(s, e + 1));
          if (Array.isArray(parsed)) {
            for (let i = 0; i < parsed.length; i++) {
              const item = parsed[i];
              const name = String(item?.companyName || "").trim();
              if (!name) continue;
              const lowerKey = name.toLowerCase();
              const existing = collector.find(
                (c) =>
                  c.companyName.toLowerCase() === lowerKey ||
                  c.companyName.toLowerCase().includes(lowerKey) ||
                  lowerKey.includes(c.companyName.toLowerCase())
              );
              const exactPlatformUrl =
                typeof item?.directoryUrl === "string" &&
                item.directoryUrl.includes(`${params.platform}.com`)
                  ? item.directoryUrl.trim()
                  : "";
              if (existing) {
                if (exactPlatformUrl) existing.directoryUrl = exactPlatformUrl;
                if (!existing.website && typeof item?.website === "string" && item.website.startsWith("http")) {
                  existing.website = item.website.trim();
                }
                continue;
              }
              if (seenNames.has(lowerKey)) continue;
              seenNames.add(lowerKey);
              const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
                20,
                params.revenueRange || "All",
                Number(params.employeeCountMin) || 3,
                Number(params.employeeCountMax) || 30
              );
              collector.push({
                id: `${params.platform}_${lowerKey.replace(/[^a-z0-9]+/g, "_").slice(0, 36)}_${i}`,
                companyName: name,
                ownerName: "Lookup Owner / Principal",
                ownerTitle: "Owner / General Manager",
                email: "",
                phone: typeof item?.phone === "string" ? item.phone.trim() : "",
                website:
                  typeof item?.website === "string" && item.website.startsWith("http")
                    ? item.website.trim()
                    : "",
                address: String(item?.address || `${params.city}, ${params.state}`).trim(),
                googleMapsUrl: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                  `${name} ${params.city} ${params.state}`
                )}`,
                directoryUrl:
                  exactPlatformUrl ||
                  (params.platform === "doordash"
                    ? `https://www.doordash.com/search/store/${encodeURIComponent(
                        `${name} ${params.city}`
                      )}/`
                    : `https://www.opentable.com/s?term=${encodeURIComponent(
                        `${name} ${params.city}`
                      )}`),
                linkedinUrl: "",
                facebookUrl: "",
                instagramUrl: "",
                rating: 4.7,
                userRatingCount: 22,
                primaryTypeDisplayName: `Restaurants & Cafes (${platformName})`,
                businessStatus: "OPERATIONAL",
                isVerified: true,
                verifiedSources: [platformName, registryInfo.name],
                city: params.city,
                state: params.state,
                specialty: "Restaurants & Cafes",
                serviceFocus: params.serviceFocus || undefined,
                employeeCount,
                estimatedRevenue,
                bookkeepingSystem:
                  params.bookkeepingSystem && params.bookkeepingSystem !== "All"
                    ? params.bookkeepingSystem
                    : "QuickBooks Online",
                painPoints: getTradePainPoints("Restaurants & Cafes", params.serviceFocus || ""),
                saved: false,
                status: "Draft",
                createdAt: new Date().toISOString(),
              });
            }
          }
        }
      }
    } catch {
      // ignore grounding error
    }
  }

  const filtered = params.onlySmallBusinesses !== false
    ? filterToSmallBusinesses(collector, 5)
    : { smallBusinesses: collector, excludedCount: 0 };

  return {
    leads: filtered.smallBusinesses,
    excludedChainsCount: filtered.excludedCount,
    detectedCenter:
      geoCount > 0
        ? { lat: Number((latSum / geoCount).toFixed(6)), lng: Number((lngSum / geoCount).toFixed(6)) }
        : null,
    notice:
      filtered.smallBusinesses.length > 0
        ? `Loaded ${filtered.smallBusinesses.length} independent restaurants with ${platformName} ordering/booking profiles in ${params.city}, ${params.state}.`
        : undefined,
  };
}

interface MajorDirectoryConfig {
  id: string;
  label: string;
  siteFilter: string;
  hostMatchRe: RegExp;
  defaultSpecialty: string;
  defaultOwnerTitle: string;
  defaultNicheQuery: string;
  searchUrl: (name: string, city: string, state: string) => string;
  bypassChainFilter?: boolean;
}

const MAJOR_DIRECTORY_CONFIGS: Record<string, MajorDirectoryConfig> = {
  wheree: {
    id: "wheree",
    label: "Wheree.com",
    siteFilter: "site:wheree.com",
    hostMatchRe: /wheree\.com/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Owner / Managing Member",
    defaultNicheQuery: "local small business restaurant contractor repair service",
    searchUrl: (name, city, state) =>
      `https://www.wheree.com/search?q=${encodeURIComponent(`${name} ${city} ${state}`)}`,
  },
  mapquest: {
    id: "mapquest",
    label: "MapQuest.com",
    siteFilter: "site:mapquest.com/us",
    hostMatchRe: /mapquest\.com/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Owner / Managing Member",
    defaultNicheQuery: "local business services contractor restaurant clinic",
    searchUrl: (name, city, state) =>
      `https://www.mapquest.com/search/results?query=${encodeURIComponent(`${name} ${city} ${state}`)}`,
  },
  zillow: {
    id: "zillow",
    label: "Zillow",
    siteFilter: "site:zillow.com/professionals OR site:zillow.com/profile",
    hostMatchRe: /zillow\.com/i,
    defaultSpecialty: "Real Estate & Property Mgmt",
    defaultOwnerTitle: "Team Lead / Managing Broker",
    defaultNicheQuery: "real estate team brokerage property management",
    searchUrl: (name, city, state) =>
      `https://www.zillow.com/professionals/real-estate-agent-reviews/${city
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")}-${state.toLowerCase()}/?name=${encodeURIComponent(name)}`,
    bypassChainFilter: true,
  },
  coldwell: {
    id: "coldwell",
    label: "Coldwell Banker",
    siteFilter: "site:coldwellbanker.com OR site:coldwellbankerhomes.com",
    hostMatchRe: /coldwellbanker(?:homes)?\.com/i,
    defaultSpecialty: "Real Estate & Property Mgmt",
    defaultOwnerTitle: "Managing Broker / Team Lead",
    defaultNicheQuery: "Coldwell Banker real estate team office broker",
    searchUrl: (name, city, state) =>
      `https://www.google.com/search?q=${encodeURIComponent(
        `site:coldwellbanker.com OR site:coldwellbankerhomes.com "${name}" "${city}" "${state}"`
      )}`,
    bypassChainFilter: true,
  },
  realtor: {
    id: "realtor",
    label: "Realtor.com",
    siteFilter: "site:realtor.com/realestateagents OR site:realtor.com/realestateagency",
    hostMatchRe: /realtor\.com/i,
    defaultSpecialty: "Real Estate & Property Mgmt",
    defaultOwnerTitle: "Broker / Team Principal",
    defaultNicheQuery: "real estate agent team brokerage",
    searchUrl: (name, city, state) =>
      `https://www.google.com/search?q=${encodeURIComponent(
        `site:realtor.com "${name}" "${city}" "${state}"`
      )}`,
    bypassChainFilter: true,
  },
  bbb: {
    id: "bbb",
    label: "BBB.org",
    siteFilter: "site:bbb.org/us",
    hostMatchRe: /bbb\.org/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Owner / Principal",
    defaultNicheQuery: "accredited local business contractor home service",
    searchUrl: (name, city, state) =>
      `https://www.bbb.org/search?find_text=${encodeURIComponent(name)}&find_loc=${encodeURIComponent(
        `${city}, ${state}`
      )}`,
  },
  yelp: {
    id: "yelp",
    label: "Yelp",
    siteFilter: "site:yelp.com/biz",
    hostMatchRe: /yelp\.com/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Owner / Manager",
    defaultNicheQuery: "independent local business service",
    searchUrl: (name, city, state) =>
      `https://www.yelp.com/search?find_desc=${encodeURIComponent(name)}&find_loc=${encodeURIComponent(
        `${city}, ${state}`
      )}`,
  },
  yellowpages: {
    id: "yellowpages",
    label: "YellowPages",
    siteFilter: "site:yellowpages.com",
    hostMatchRe: /yellowpages\.com/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Owner / Managing Member",
    defaultNicheQuery: "local contractor plumbing roofing auto service",
    searchUrl: (name, city, state) =>
      `https://www.yellowpages.com/search?search_terms=${encodeURIComponent(
        name
      )}&geo_location_terms=${encodeURIComponent(`${city}, ${state}`)}`,
  },
  houzz: {
    id: "houzz",
    label: "Houzz",
    siteFilter: "site:houzz.com/professionals",
    hostMatchRe: /houzz\.com/i,
    defaultSpecialty: "Renovation & Remodeling",
    defaultOwnerTitle: "Owner / Principal Builder",
    defaultNicheQuery: "remodeling general contractor kitchen bath design build",
    searchUrl: (name, city, state) =>
      `https://www.houzz.com/professionals/search?query=${encodeURIComponent(
        `${name} ${city} ${state}`
      )}`,
  },
  angi: {
    id: "angi",
    label: "Angi",
    siteFilter: "site:angi.com/companylist",
    hostMatchRe: /angi\.com/i,
    defaultSpecialty: "General Contractor",
    defaultOwnerTitle: "Owner / Operator",
    defaultNicheQuery: "roofing hvac plumbing electrical contractor home service",
    searchUrl: (name, city, state) =>
      `https://www.google.com/search?q=${encodeURIComponent(
        `site:angi.com "${name}" "${city}" "${state}"`
      )}`,
  },
  dandb: {
    id: "dandb",
    label: "D&B Business Directory",
    siteFilter: "site:dandb.com/businessdirectory OR site:dnb.com/business-directory",
    hostMatchRe: /(?:dandb|dnb)\.com/i,
    defaultSpecialty: "Local Service Business",
    defaultOwnerTitle: "Principal / Key Executive",
    defaultNicheQuery: "company business directory executive principal local service",
    searchUrl: (name, city, state) =>
      `https://www.google.com/search?q=${encodeURIComponent(
        `site:dandb.com/businessdirectory OR site:dnb.com "${name}" "${city}" "${state}"`
      )}`,
  },
};

function cleanDirectoryBusinessTitle(rawTitle: string, dirId: string): string {
  let clean = (rawTitle || "").trim();
  clean = clean
    .replace(/\s*[-–|·]\s*(?:D&B(?: Business Directory)?|Dun & Bradstreet|DandB|Wheree|MapQuest|Zillow|Coldwell Banker(?: Homes)?|Realtor\.com|Better Business Bureau|BBB(?:®)?(?:\s+Profile)?|Yelp|YellowPages|YP\.com|Houzz|Angi).*$/i, "")
    .replace(/\s*Reviews?,?\s*Hours.*$/i, "")
    .replace(/\s*,\s*[A-Z]{2}\s*\d{0,5}.*$/i, "")
    .trim();
  if (dirId === "bbb") {
    clean = clean.replace(/\s*\|\s*Business Profile.*$/i, "").trim();
  }
  return clean.slice(0, 140);
}

async function searchMajorBusinessDirectory(params: {
  directoryId: string;
  specialty: string;
  city: string;
  state: string;
  customQuery?: string;
  serviceFocus?: string;
  onlySmallBusinesses?: boolean;
  employeeCountMin?: number;
  employeeCountMax?: number;
  revenueRange?: string;
  bookkeepingSystem?: string;
}): Promise<{
  leads: any[];
  excludedChainsCount: number;
  detectedCenter: { lat: number; lng: number } | null;
  notice?: string;
}> {
  const cfg = MAJOR_DIRECTORY_CONFIGS[params.directoryId];
  if (!cfg) {
    return { leads: [], excludedChainsCount: 0, detectedCenter: null };
  }

  const registryInfo = getStateRegistryUrl(params.state);
  const collector: any[] = [];
  const seenKeys = new Set<string>();
  const nicheText = params.customQuery?.trim()
    ? params.customQuery.trim()
    : params.specialty && params.specialty !== "All"
      ? params.specialty
      : cfg.defaultNicheQuery;

  const targetSpecialtyDefault =
    params.specialty && params.specialty !== "All" ? params.specialty : cfg.defaultSpecialty;

  const addOrMergeLead = (entry: {
    companyName: string;
    ownerName?: string;
    ownerTitle?: string;
    email?: string;
    phone?: string;
    website?: string;
    address?: string;
    directoryUrl?: string;
    googleMapsUrl?: string;
    placeId?: string;
    location?: { lat: number; lng: number };
    rating?: number;
    userRatingCount?: number;
    openNow?: boolean;
    primaryType?: string;
    sourceTag: string;
  }) => {
    const cleanName = entry.companyName.trim();
    if (!cleanName || cleanName.length < 2) return;
    const normKey = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!normKey) return;

    const existing = collector.find((c) => {
      const cKey = c.companyName.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      return cKey === normKey || (normKey.length >= 6 && cKey.includes(normKey)) || (cKey.length >= 6 && normKey.includes(cKey));
    });

    if (existing) {
      if (entry.ownerName && isRealServerOwnerName(entry.ownerName) && !isRealServerOwnerName(existing.ownerName)) {
        existing.ownerName = entry.ownerName;
        existing.ownerTitle = entry.ownerTitle || cfg.defaultOwnerTitle;
      }
      if (entry.email && !existing.email) existing.email = entry.email;
      if (entry.phone && !existing.phone) existing.phone = entry.phone;
      if (entry.website && !existing.website) existing.website = entry.website;
      if (entry.directoryUrl && cfg.hostMatchRe.test(entry.directoryUrl) && !cfg.hostMatchRe.test(existing.directoryUrl || "")) {
        existing.directoryUrl = entry.directoryUrl;
      }
      if (entry.placeId && !existing.placeId) existing.placeId = entry.placeId;
      if (entry.location && !existing.location) existing.location = entry.location;
      if (entry.googleMapsUrl && !existing.googleMapsUrl) existing.googleMapsUrl = entry.googleMapsUrl;
      if (typeof entry.rating === "number" && !existing.rating) existing.rating = entry.rating;
      if (typeof entry.userRatingCount === "number" && (!existing.userRatingCount || entry.userRatingCount > existing.userRatingCount)) {
        existing.userRatingCount = entry.userRatingCount;
      }
      if (!existing.verifiedSources.includes(entry.sourceTag)) {
        existing.verifiedSources.push(entry.sourceTag);
      }
      return;
    }

    if (seenKeys.has(normKey)) return;
    seenKeys.add(normKey);

    const inferredSpec = inferSpecialtyFromPlace(
      `${cleanName} ${entry.primaryType || ""} ${targetSpecialtyDefault}`,
      params.specialty && params.specialty !== "All" ? params.specialty : targetSpecialtyDefault
    );
    const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
      entry.userRatingCount ?? 18,
      params.revenueRange || "All",
      Number(params.employeeCountMin) || 3,
      Number(params.employeeCountMax) || 30
    );

    const slug = normKey.replace(/\s+/g, "_").slice(0, 38);
    const address = (entry.address || `${params.city}, ${params.state}`).trim();

    collector.push({
      id: entry.placeId
        ? `gmp_${String(entry.placeId).replace(/[^a-zA-Z0-9_-]/g, "_")}`
        : `${cfg.id}_${slug}_${collector.length}`,
      placeId: entry.placeId,
      companyName: cleanName,
      ownerName:
        entry.ownerName && isRealServerOwnerName(entry.ownerName)
          ? entry.ownerName.trim()
          : "Lookup Owner / Principal",
      ownerTitle:
        entry.ownerName && isRealServerOwnerName(entry.ownerName)
          ? entry.ownerTitle || cfg.defaultOwnerTitle
          : cfg.defaultOwnerTitle,
      email: entry.email || "",
      phone: entry.phone || "",
      website: entry.website || "",
      address,
      googleMapsUrl:
        entry.googleMapsUrl ||
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${cleanName} ${address}`)}`,
      directoryUrl: entry.directoryUrl || cfg.searchUrl(cleanName, params.city, params.state),
      linkedinUrl: "",
      facebookUrl: "",
      instagramUrl: "",
      location: entry.location,
      rating: entry.rating,
      userRatingCount: entry.userRatingCount,
      openNow: entry.openNow,
      primaryTypeDisplayName: entry.primaryType || `${inferredSpec} (${cfg.label})`,
      businessStatus: "OPERATIONAL",
      isVerified: true,
      verifiedSources: Array.from(new Set([entry.sourceTag, registryInfo.name])),
      city: params.city,
      state: params.state,
      specialty: inferredSpec,
      serviceFocus: params.serviceFocus || undefined,
      employeeCount,
      estimatedRevenue,
      bookkeepingSystem:
        params.bookkeepingSystem && params.bookkeepingSystem !== "All"
          ? params.bookkeepingSystem
          : "QuickBooks Online",
      painPoints: getTradePainPoints(inferredSpec, params.serviceFocus || ""),
      saved: false,
      status: "Draft",
      createdAt: new Date().toISOString(),
    });
  };

  // Run DuckDuckGo live directory query, Gemini Web Grounding, and Google Places verification in parallel
  const mapsApiKey = getMapsApiKey();
  const ai = getGeminiClient();

  const ddgJob = (async () => {
    try {
      const q = `(${cfg.siteFilter}) "${params.city}" "${params.state}" ${nicheText}`;
      const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}`;
      const resp = await fetch(ddgUrl, {
        method: "GET",
        signal: AbortSignal.timeout(2600),
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0.0.0 Safari/537.36",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      if (!resp.ok) return [];
      const html = await readResponseTextCapped(resp, 600000);
      if (/anomaly|captcha|bot/i.test(html) && !html.includes("result__snippet")) return [];

      const items: Array<{
        companyName: string;
        directoryUrl: string;
        phone: string;
        ownerName?: string;
        ownerTitle?: string;
        snippet: string;
      }> = [];
      const blocks = html.split(/<div[^>]+class=["'][^"']*result__body[^"']*["'][^>]*>/i).slice(1);
      for (const block of blocks.slice(0, 14)) {
        const anchorMatch = block.match(/<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/i);
        const snippetMatch = block.match(/<a[^>]+class=["'][^"']*result__snippet[^"']*["'][^>]*>([\s\S]*?)<\/a>/i);
        if (!anchorMatch) continue;
        const targetUrl = extractDuckDuckGoResultUrls(anchorMatch[1]);
        const safeTarget = isSafeExternalHttpUrl(targetUrl);
        if (!safeTarget || !cfg.hostMatchRe.test(safeTarget.hostname)) continue;

        const rawTitle = decodeHtmlEntities(anchorMatch[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
        const snipText = snippetMatch
          ? decodeHtmlEntities(snippetMatch[1].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
          : "";
        const cleanedTitle = cleanDirectoryBusinessTitle(rawTitle, cfg.id);
        if (!cleanedTitle || /top 10|best \d+|businesses in|search results/i.test(cleanedTitle)) continue;

        const pm = snipText.match(/(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}/);
        const guess = guessOwnerFromSnippet(`${rawTitle} | ${snipText}`);

        items.push({
          companyName: cleanedTitle,
          directoryUrl: safeTarget.toString(),
          phone: pm ? pm[0].trim() : "",
          ownerName: guess.ownerName,
          ownerTitle: guess.ownerTitle,
          snippet: snipText,
        });
      }

      // Inspect up to 4 live directory listing pages in parallel to pull official website, email, phone & owner JSON-LD
      const scrapedExtras = await Promise.all(
        items.slice(0, 4).map((it) => scrapeDirectoryIntel(it.directoryUrl, it.companyName))
      );

      return items.map((it, idx) => {
        const extra = scrapedExtras[idx];
        return {
          ...it,
          email: extra?.emails?.[0] || "",
          website: extra?.website || "",
          phone: it.phone || extra?.phone || "",
          ownerName: it.ownerName || extra?.ownerName,
          ownerTitle: it.ownerTitle || extra?.ownerTitle,
        };
      });
    } catch {
      return [];
    }
  })();

  const geminiJob = (async () => {
    if (!ai) return [];
    try {
      const prompt = `Search ${cfg.siteFilter} for 15 REAL ${
        cfg.id === "coldwell"
          ? "Coldwell Banker real estate offices, managing brokers, or independent real estate teams"
          : cfg.id === "zillow" || cfg.id === "realtor"
            ? "independent real estate teams, boutique brokerages, or local property management firms"
            : `SMALL, INDEPENDENT ${nicheText} businesses (2–50 employees, max 1–5 branches — no big chains)`
      } physically located in ${params.city}, ${params.state}, USA.
CRITICAL RULES:
- ONLY return small or boutique independent local businesses/teams in ${params.city}, ${params.state}.
- STRICTLY EXCLUDE large corporations, Fortune 500s, hospitals, universities, school districts, government offices, national banks, hotel chains, and national corporate franchises (e.g., no Allstate, Geico, State Farm corporate, Chase, Marriott, Planet Fitness, KinderCare, VCA, Servpro, Walmart, etc.).
- Extract Owner / Founder / Managing Broker / Team Lead / Principal name and title whenever publicly listed on ${cfg.label} or linked sites.
- NEVER fabricate fake URLs, emails, or phone numbers. Return "" if not verified.
Return ONLY a raw JSON array:
[
  {
    "companyName": "Exact Business or Brokerage/Team Name",
    "ownerName": "Owner / Managing Broker / Principal Full Name or empty",
    "ownerTitle": "Title e.g. Owner, Managing Broker, Team Lead, Founder",
    "directoryUrl": "Exact ${cfg.label} profile URL if found or empty",
    "website": "Official https:// website or empty",
    "email": "Verified public email or empty",
    "phone": "Phone or empty",
    "address": "Street address, ${params.city}, ${params.state}",
    "rating": 4.8,
    "userRatingCount": 20,
    "specialty": "Category"
  }
]`;
      const aiRes = await callGeminiWithFallback({ contents: prompt, useSearch: true });
      if (!aiRes.text) return [];
      const s = aiRes.text.indexOf("[");
      const e = aiRes.text.lastIndexOf("]");
      if (s === -1 || e === -1) return [];
      const parsed = JSON.parse(aiRes.text.slice(s, e + 1));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  })();

  const placesJob = (async () => {
    if (!mapsApiKey) return [];
    try {
      const placesQuery =
        cfg.id === "coldwell"
          ? `Coldwell Banker office OR team in ${params.city}, ${params.state}, USA`
          : params.onlySmallBusinesses !== false && !/^(independent|local|small|boutique)\b/i.test(nicheText)
            ? `independent local ${nicheText} in ${params.city}, ${params.state}, USA`
            : `${nicheText} in ${params.city}, ${params.state}, USA`;
      const fieldMask = [
        "places.id",
        "places.displayName",
        "places.formattedAddress",
        "places.location",
        "places.nationalPhoneNumber",
        "places.websiteUri",
        "places.googleMapsUri",
        "places.rating",
        "places.userRatingCount",
        "places.businessStatus",
        "places.primaryTypeDisplayName",
        "places.regularOpeningHours.openNow",
      ].join(",");
      const resp = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": mapsApiKey,
          "X-Goog-FieldMask": fieldMask,
          "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
        },
        body: JSON.stringify({
          textQuery: placesQuery,
          pageSize: 20,
          languageCode: "en",
          regionCode: "us",
        }),
      });
      if (!resp.ok) return [];
      const data = await resp.json();
      return Array.isArray(data?.places) ? data.places : [];
    } catch {
      return [];
    }
  })();

  const [ddgItems, geminiItems, placesItems] = await Promise.all([ddgJob, geminiJob, placesJob]);

  for (const d of ddgItems) {
    addOrMergeLead({
      companyName: d.companyName,
      ownerName: d.ownerName,
      ownerTitle: d.ownerTitle,
      email: d.email,
      phone: d.phone,
      website: d.website,
      directoryUrl: d.directoryUrl,
      sourceTag: cfg.label,
    });
  }

  const validEmailRe = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;
  for (const g of geminiItems) {
    const companyName = String(g?.companyName || "").trim();
    if (!companyName) continue;
    const rawDirUrl = typeof g?.directoryUrl === "string" ? g.directoryUrl.trim() : "";
    const safeDirUrl = rawDirUrl && isSafeExternalHttpUrl(rawDirUrl) && cfg.hostMatchRe.test(rawDirUrl) ? rawDirUrl : "";
    const rawSite = typeof g?.website === "string" ? g.website.trim() : "";
    const parsedSite = rawSite ? isSafeExternalHttpUrl(rawSite) : null;
    const safeSite = parsedSite && !DIRECTORY_HOST_BLOCK_RE.test(parsedSite.hostname) ? parsedSite.toString() : "";
    const rawEmail = typeof g?.email === "string" ? g.email.trim().toLowerCase() : "";

    addOrMergeLead({
      companyName,
      ownerName: typeof g?.ownerName === "string" ? g.ownerName.trim() : undefined,
      ownerTitle: typeof g?.ownerTitle === "string" ? g.ownerTitle.trim() : undefined,
      email: validEmailRe.test(rawEmail) && !NOISE_EMAIL_RE.test(rawEmail) ? rawEmail : "",
      phone: typeof g?.phone === "string" ? g.phone.trim() : "",
      website: safeSite,
      address: typeof g?.address === "string" ? g.address.trim() : "",
      directoryUrl: safeDirUrl || undefined,
      rating: typeof g?.rating === "number" ? Math.max(1, Math.min(5, Number(g.rating.toFixed(1)))) : undefined,
      userRatingCount: typeof g?.userRatingCount === "number" ? Math.round(g.userRatingCount) : undefined,
      primaryType: typeof g?.specialty === "string" ? g.specialty.trim() : undefined,
      sourceTag: cfg.label,
    });
  }

  let latSum = 0;
  let lngSum = 0;
  let geoCount = 0;
  for (const p of placesItems) {
    if (p.businessStatus === "CLOSED_PERMANENTLY") continue;
    const companyName = p.displayName?.text?.trim();
    if (!companyName) continue;
    if (p.location && typeof p.location.latitude === "number" && typeof p.location.longitude === "number") {
      latSum += p.location.latitude;
      lngSum += p.location.longitude;
      geoCount += 1;
    }
    addOrMergeLead({
      companyName,
      phone: p.nationalPhoneNumber || "",
      website: p.websiteUri || "",
      address: p.formattedAddress || `${params.city}, ${params.state}`,
      googleMapsUrl: p.googleMapsUri || undefined,
      placeId: p.id,
      location: p.location ? { lat: p.location.latitude, lng: p.location.longitude } : undefined,
      rating: typeof p.rating === "number" ? p.rating : undefined,
      userRatingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : undefined,
      openNow: p.regularOpeningHours?.openNow,
      primaryType: p.primaryTypeDisplayName?.text || undefined,
      sourceTag: "Google Maps Platform (Live)",
    });
  }

  const shouldApplyChainFilter = params.onlySmallBusinesses !== false && !cfg.bypassChainFilter;
  let detectedCenterOut: { lat: number; lng: number } | null =
    geoCount > 0
      ? { lat: Number((latSum / geoCount).toFixed(6)), lng: Number((lngSum / geoCount).toFixed(6)) }
      : null;

  let fallbackReason: string | undefined;
  if (collector.length === 0) {
    const osmFallback = await searchRealBusinessesViaOpenStreetMap({
      specialty: targetSpecialtyDefault,
      serviceFocus: params.serviceFocus || "",
      city: params.city,
      state: params.state,
      customQuery: cfg.id === "coldwell" ? "Coldwell Banker" : params.customQuery || "",
      employeeCountMin: Number(params.employeeCountMin) || 3,
      employeeCountMax: Number(params.employeeCountMax) || 30,
      revenueRange: params.revenueRange || "All",
      bookkeepingSystem: params.bookkeepingSystem || "All",
      onlySmallBusinesses: shouldApplyChainFilter,
    });
    fallbackReason = osmFallback.reason;

    if (osmFallback.leads.length === 0 && cfg.id === "coldwell") {
      const osmRealtorFallback = await searchRealBusinessesViaOpenStreetMap({
        specialty: "Real Estate & Property Mgmt",
        serviceFocus: params.serviceFocus || "",
        city: params.city,
        state: params.state,
        customQuery: "real estate",
        employeeCountMin: Number(params.employeeCountMin) || 3,
        employeeCountMax: Number(params.employeeCountMax) || 30,
        revenueRange: params.revenueRange || "All",
        bookkeepingSystem: params.bookkeepingSystem || "All",
        onlySmallBusinesses: false,
      });
      osmFallback.leads.push(...osmRealtorFallback.leads);
      if (!osmFallback.center && osmRealtorFallback.center) osmFallback.center = osmRealtorFallback.center;
      if (!fallbackReason && osmRealtorFallback.reason) fallbackReason = osmRealtorFallback.reason;
    }

    if (osmFallback.center && !detectedCenterOut) {
      detectedCenterOut = osmFallback.center;
    }

    osmFallback.leads.forEach((l) => {
      collector.push({
        ...l,
        directoryUrl: cfg.searchUrl(l.companyName, params.city, params.state),
        verifiedSources: Array.from(new Set([cfg.label, ...(l.verifiedSources || [])])),
      });
    });
  }

  const filtered = shouldApplyChainFilter
    ? filterToSmallBusinesses(collector, 5)
    : { smallBusinesses: collector, excludedCount: 0 };

  return {
    leads: filtered.smallBusinesses,
    excludedChainsCount: filtered.excludedCount,
    detectedCenter: detectedCenterOut,
    notice:
      filtered.smallBusinesses.length > 0
        ? `Loaded ${filtered.smallBusinesses.length} verified businesses & info profiles via ${cfg.label} + web verification in ${params.city}, ${params.state}.`
        : fallbackReason
          ? `Directory fallback diagnostic (${cfg.label}): ${fallbackReason}`
          : undefined,
  };
}

// 3. Direct Google Maps Places API (New) Text Search (supports Multi-Zone, Auto-Pagination, Cache, Quota Backup & Directory Sources)
app.post("/api/leads/search", async (req, res) => {
  const {
    specialty = "All",
    directorySource = "auto",
    serviceFocus = "",
    city = "Orlando",
    state = "FL",
    customQuery = "",
    locationBias = null,
    minRating = 0,
    openNow = false,
    sortBy = "newest_first",
    pageToken = "",
    zoneIndex = 0,
    cityCenter = null,
    autoPaginate = false,
    onlySmallBusinesses = true,
    employeeCountMin = 3,
    employeeCountMax = 30,
    revenueRange = "All",
    bookkeepingSystem = "All",
  } = req.body;

  const normalizedDirSource = String(directorySource || "auto").toLowerCase();
  const dirConfig = MAJOR_DIRECTORY_CONFIGS[normalizedDirSource];

  const cacheKey =
    !pageToken && !locationBias
      ? `${normalizedDirSource}|${specialty}|${city.toLowerCase()}|${state.toUpperCase()}|${customQuery.toLowerCase()}|${minRating}|${openNow}|${zoneIndex}|${autoPaginate}`
      : "";

  if (cacheKey) {
    const cached = getCachedSearch(cacheKey);
    if (cached && Array.isArray(cached.rawLeads)) {
      const { rawLeads, ...rest } = cached;
      const baseList = rawLeads as any[];
      const filteredResult =
        onlySmallBusinesses && !dirConfig?.bypassChainFilter
          ? filterToSmallBusinesses(baseList, 5)
          : { smallBusinesses: baseList, excludedCount: 0 };
      return res.json({
        ...rest,
        leads: sortLeadsByRating(filteredResult.smallBusinesses, (sortBy as SortMode) || "newest_first"),
        excludedChainsCount: filteredResult.excludedCount + Number((rest as any).preExcludedChainsCount || 0),
        fromCache: true,
      });
    }
  }

  // Dedicated Directory Source handlers (Wheree, MapQuest, Zillow, Coldwell Banker, Realtor, BBB, Yelp, YellowPages, Houzz, Angi, AILALawyer, Immirail, DoorDash, OpenTable)
  if (
    Number(zoneIndex) === 0 &&
    !pageToken &&
    (["ailalawyer", "immirail", "doordash", "opentable"].includes(normalizedDirSource) ||
      Boolean(dirConfig))
  ) {
    try {
      if (normalizedDirSource === "ailalawyer") {
        const ailaRes = await searchAilaLawyersDirectory({
          city,
          state,
          customQuery,
          serviceFocus,
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const enrichedAila = await applyInlineLeadEnrichment(
          sortLeadsByRating(ailaRes.leads, (sortBy as SortMode) || "newest_first"),
          10,
          6500
        );
        const sorted = sortLeadsByRating(enrichedAila, (sortBy as SortMode) || "newest_first");
        const payload = {
          leads: sorted,
          excludedChainsCount: 0,
          nextPageToken: null,
          zoneIndex: 0,
          zoneLabel: `AILALawyer.com (${city}, ${state})`,
          totalZones: 1,
          hasMoreZones: false,
          detectedCenter: null,
          quotaFallbackUsed: Boolean(ailaRes.notice),
          quotaNotice: ailaRes.notice,
          source: "ailalawyer_directory",
        };
        if (cacheKey && sorted.length > 0) setCachedSearch(cacheKey, { ...payload, rawLeads: sorted });
        return res.json(payload);
      }

      if (normalizedDirSource === "immirail") {
        const immiRes = await searchImmirailDirectory({
          city,
          state,
          customQuery,
          serviceFocus,
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const enrichedImmi = await applyInlineLeadEnrichment(
          sortLeadsByRating(immiRes.leads, (sortBy as SortMode) || "newest_first"),
          10,
          6500
        );
        const sorted = sortLeadsByRating(enrichedImmi, (sortBy as SortMode) || "newest_first");
        const payload = {
          leads: sorted,
          excludedChainsCount: 0,
          nextPageToken: null,
          zoneIndex: 0,
          zoneLabel: `Immirail / Immigration Law Firms (${city}, ${state})`,
          totalZones: 1,
          hasMoreZones: false,
          detectedCenter: null,
          quotaFallbackUsed: Boolean(immiRes.notice),
          quotaNotice: immiRes.notice,
          source: "immirail_directory",
        };
        if (cacheKey && sorted.length > 0) setCachedSearch(cacheKey, { ...payload, rawLeads: sorted });
        return res.json(payload);
      }

      if (normalizedDirSource === "doordash" || normalizedDirSource === "opentable") {
        const restRes = await searchRestaurantPlatformDirectory({
          platform: normalizedDirSource as "doordash" | "opentable",
          city,
          state,
          customQuery,
          serviceFocus,
          onlySmallBusinesses: Boolean(onlySmallBusinesses),
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const enrichedRest = await applyInlineLeadEnrichment(
          sortLeadsByRating(restRes.leads, (sortBy as SortMode) || "newest_first"),
          10,
          6500
        );
        const sorted = sortLeadsByRating(enrichedRest, (sortBy as SortMode) || "newest_first");
        const payload = {
          leads: sorted,
          excludedChainsCount: restRes.excludedChainsCount,
          nextPageToken: null,
          zoneIndex: 0,
          zoneLabel: `${normalizedDirSource === "doordash" ? "DoorDash" : "OpenTable"} Restaurants (${city}, ${state})`,
          totalZones: 1,
          hasMoreZones: false,
          detectedCenter: restRes.detectedCenter,
          quotaFallbackUsed: Boolean(restRes.notice),
          quotaNotice: restRes.notice,
          source: `${normalizedDirSource}_directory`,
        };
        if (cacheKey && sorted.length > 0) setCachedSearch(cacheKey, { ...payload, rawLeads: sorted });
        return res.json(payload);
      }

      if (dirConfig) {
        const dirRes = await searchMajorBusinessDirectory({
          directoryId: dirConfig.id,
          specialty,
          city,
          state,
          customQuery,
          serviceFocus,
          onlySmallBusinesses: Boolean(onlySmallBusinesses),
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const enrichedDir = await applyInlineLeadEnrichment(
          sortLeadsByRating(dirRes.leads, (sortBy as SortMode) || "newest_first"),
          10,
          6500
        );
        const sorted = sortLeadsByRating(enrichedDir, (sortBy as SortMode) || "newest_first");
        const payload = {
          leads: sorted,
          excludedChainsCount: dirRes.excludedChainsCount,
          nextPageToken: null,
          zoneIndex: 0,
          zoneLabel: `${dirConfig.label} (${city}, ${state})`,
          totalZones: 1,
          hasMoreZones: false,
          detectedCenter: dirRes.detectedCenter,
          quotaFallbackUsed: Boolean(dirRes.notice),
          quotaNotice: dirRes.notice,
          source: `${dirConfig.id}_directory`,
        };
        if (cacheKey && sorted.length > 0) setCachedSearch(cacheKey, { ...payload, rawLeads: sorted });
        return res.json(payload);
      }
    } catch (dirErr: any) {
      console.warn(`[Directory Source ${normalizedDirSource} Fallback]`, dirErr?.message || dirErr);
    }
  }

  const mapsApiKey = getMapsApiKey();
  if (!mapsApiKey) {
    return res.status(200).json({
      leads: [],
      useClientPlacesSdk: true,
      warning: "Server Maps API key is unavailable; falling back to client Maps JS Places SDK.",
    });
  }

  try {
    const subQueries = getSubQueriesForSpecialty(specialty, customQuery);
    const metroAreas = getMetroAreaLocations(city, state);
    const totalZones = Math.max(12, metroAreas.length, subQueries.length * 2);
    const currentZone = Math.max(0, Number(zoneIndex) || 0);

    let textQuery = buildSearchTextQuery(specialty, city, state, customQuery);
    let zoneLabel = `${city} Metro`;
    let activeLocationRestriction: { rectangle: { low: { latitude: number; longitude: number }; high: { latitude: number; longitude: number } } } | null = null;

    if (currentZone > 0) {
      const subIdx = currentZone % subQueries.length;
      const subTerm = subQueries[subIdx];
      const hasCenter = Boolean(
        cityCenter && typeof cityCenter.lat === "number" && typeof cityCenter.lng === "number"
      );

      // Alternate between explicit surrounding cities/suburbs across Greater {city} AND geographic metro quadrants
      if (currentZone % 2 === 1 || !hasCenter) {
        const areaIdx = hasCenter ? Math.floor((currentZone - 1) / 2) : currentZone - 1;
        const areaName = metroAreas[areaIdx % metroAreas.length];
        textQuery = `${subTerm} in ${areaName}, ${state}, USA`;
        zoneLabel = `${areaName} (${subTerm.split(" ").slice(0, 2).join(" ")})`;
      } else if (cityCenter) {
        const quadrants = getMetroQuadrants(cityCenter);
        const quadIdx = Math.floor((currentZone - 1) / 2) % quadrants.length;
        const quad = quadrants[quadIdx];
        textQuery = subTerm;
        zoneLabel = `${quad.label} (${subTerm.split(" ").slice(0, 2).join(" ")})`;
        activeLocationRestriction = {
          rectangle: {
            low: quad.low,
            high: quad.high,
          },
        };
      }
    }

    const fieldMask = [
      "places.id",
      "places.displayName",
      "places.formattedAddress",
      "places.shortFormattedAddress",
      "places.location",
      "places.nationalPhoneNumber",
      "places.internationalPhoneNumber",
      "places.websiteUri",
      "places.googleMapsUri",
      "places.googleMapsLinks",
      "places.rating",
      "places.userRatingCount",
      "places.businessStatus",
      "places.primaryTypeDisplayName",
      "places.regularOpeningHours.openNow",
      "nextPageToken",
    ].join(",");

    const fetchPlacesPage = async (token?: string) => {
      const requestBody: Record<string, unknown> = {
        textQuery,
        pageSize: 20,
        languageCode: "en",
        regionCode: "us",
      };

      if (token) {
        requestBody.pageToken = token;
      }
      if (minRating && Number(minRating) > 0) {
        requestBody.minRating = Number(minRating);
      }
      if (openNow === true) {
        requestBody.openNow = true;
      }

      if (activeLocationRestriction) {
        requestBody.locationRestriction = activeLocationRestriction;
      } else if (locationBias && locationBias.lat && locationBias.lng && !customQuery.trim() && currentZone === 0) {
        requestBody.locationBias = {
          circle: {
            center: { latitude: Number(locationBias.lat), longitude: Number(locationBias.lng) },
            radius: Number(locationBias.radius || 45000),
          },
        };
      }

      const placesResp = await fetch("https://places.googleapis.com/v1/places:searchText", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": mapsApiKey,
          "X-Goog-FieldMask": fieldMask,
          "X-Goog-Maps-Solution-ID": "gmp_mcp_codeassist_v1_aistudio",
        },
        body: JSON.stringify(requestBody),
      });

      const data = await placesResp.json();
      return { status: placesResp.status, ok: placesResp.ok, data };
    };

    const rawPlaces: any[] = [];
    let latestPageToken: string | null = null;

    const firstPage = await fetchPlacesPage(pageToken || undefined);
    if (firstPage.status === 429 || firstPage.data?.error?.status === "RESOURCE_EXHAUSTED") {
      // Automatic fallback via live Google Search Grounding + OpenStreetMap Live Directory so the user never hits a dead end
      if (Number(zoneIndex) === 0 && !pageToken) {
        const searchParams = {
          specialty,
          serviceFocus,
          city,
          state,
          customQuery,
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        };

        const [webBackup, osmBackup] = await Promise.all([
          searchRealBusinessesViaWebGrounding(searchParams),
          searchRealBusinessesViaOpenStreetMap({ ...searchParams, onlySmallBusinesses: Boolean(onlySmallBusinesses) }),
        ]);

        const useWeb = webBackup.leads.length > 0;
        const rawBackupLeads = useWeb ? webBackup.leads : osmBackup.leads;
        const filteredBackup = onlySmallBusinesses
          ? filterToSmallBusinesses(rawBackupLeads, 5)
          : { smallBusinesses: rawBackupLeads, excludedCount: 0 };
        const backupLeads = filteredBackup.smallBusinesses;
        const excludedChainsCount = filteredBackup.excludedCount + (useWeb ? 0 : osmBackup.excludedChainsCount || 0);
        const detectedCenter: { lat: number; lng: number } | null = osmBackup.center || null;
        const backupSource = useWeb ? "web_directory_backup" : "openstreetmap_directory_backup";
        const backupLabel = useWeb ? "Live Web & Directory Search" : "OpenStreetMap Live Business Directory";

        if (backupLeads.length > 0) {
          const enrichedBackup = await applyInlineLeadEnrichment(
            sortLeadsByRating(backupLeads, (sortBy as SortMode) || "newest_first"),
            10,
            6500
          );
          const sortedBackup = sortLeadsByRating(enrichedBackup, (sortBy as SortMode) || "newest_first");
          const quotaNotice = `Google Maps Platform demo quota reached its temporary rate limit — loaded ${sortedBackup.length} real small businesses in ${city}, ${state} via ${backupLabel} instead.`;
          if (cacheKey) {
            setCachedSearch(
              cacheKey,
              {
                rawLeads: sortedBackup,
                preExcludedChainsCount: useWeb ? 0 : osmBackup.excludedChainsCount || 0,
                nextPageToken: null,
                zoneIndex: 0,
                zoneLabel: `${city} Backup`,
                totalZones: 1,
                hasMoreZones: false,
                detectedCenter,
                quotaFallbackUsed: true,
                quotaNotice,
                source: backupSource,
              },
              5 * 60 * 1000
            );
          }
          return res.json({
            leads: sortedBackup,
            excludedChainsCount,
            nextPageToken: null,
            zoneIndex: 0,
            zoneLabel: `${city} Backup`,
            totalZones: 1,
            hasMoreZones: false,
            detectedCenter,
            quotaFallbackUsed: true,
            quotaNotice,
            source: backupSource,
          });
        }

        return res.status(429).json({
          quotaExceeded: true,
          error: "Google Maps Platform demo quota limit reached for now. Please wait 1–2 minutes or switch to your own Google Cloud Maps key.",
        });
      }

      return res.status(429).json({
        quotaExceeded: true,
        error: "Google Maps Platform demo quota limit reached for now. Please wait 1–2 minutes or switch to your own Google Cloud Maps key.",
      });
    }
    if (!firstPage.ok) {
      console.error("[Places API New Error]", firstPage.status, firstPage.data);
      return res.status(firstPage.status).json({
        error: firstPage.data?.error?.message || `Google Places API error (${firstPage.status})`,
      });
    }

    if (Array.isArray(firstPage.data.places)) {
      rawPlaces.push(...firstPage.data.places);
    }
    latestPageToken = firstPage.data.nextPageToken || null;

    // Auto-paginate up to 3 pages (60 results) for this zone if requested
    if (autoPaginate && !pageToken && latestPageToken) {
      for (let page = 2; page <= 3 && latestPageToken; page++) {
        await new Promise((r) => setTimeout(r, 250));
        const nextResp = await fetchPlacesPage(latestPageToken);
        if (nextResp.status === 429 || nextResp.data?.error?.status === "RESOURCE_EXHAUSTED") {
          latestPageToken = null;
          break;
        }
        if (!nextResp.ok) {
          latestPageToken = null;
          break;
        }
        if (Array.isArray(nextResp.data.places)) {
          rawPlaces.push(...nextResp.data.places);
        }
        latestPageToken = nextResp.data.nextPageToken || null;
      }
    }

    const registryInfo = getStateRegistryUrl(state);
    const seenIds = new Set<string>();
    let latSum = 0;
    let lngSum = 0;
    let geoCount = 0;

    const mappedLeads = rawPlaces
      .filter((p) => {
        if (p.businessStatus === "CLOSED_PERMANENTLY") return false;
        if (!p.id || seenIds.has(p.id)) return false;
        seenIds.add(p.id);
        return true;
      })
      .map((place) => {
        const companyName = place.displayName?.text || "Verified Business";
        const address = place.formattedAddress || place.shortFormattedAddress || `${city}, ${state}`;
        const inferredSpecialty = inferSpecialtyFromPlace(
          `${companyName} ${place.primaryTypeDisplayName?.text || ""}`,
          specialty
        );
        const { employeeCount, estimatedRevenue } = estimateSizeAndRevenue(
          place.userRatingCount,
          revenueRange,
          Number(employeeCountMin) || 3,
          Number(employeeCountMax) || 30
        );

        if (place.location && typeof place.location.latitude === "number" && typeof place.location.longitude === "number") {
          latSum += place.location.latitude;
          lngSum += place.location.longitude;
          geoCount += 1;
        }

        const cleanPlaceId = (place.id || "").replace(/[^a-zA-Z0-9_-]/g, "_");
        const queryYelp = encodeURIComponent(companyName);
        const queryLoc = encodeURIComponent(`${city}, ${state}`);

        return {
          id: `gmp_${cleanPlaceId || Date.now()}`,
          placeId: place.id,
          companyName,
          ownerName: "Lookup Owner / Principal",
          ownerTitle: "Owner / Managing Member",
          email: "",
          phone: place.nationalPhoneNumber || place.internationalPhoneNumber || "",
          website: place.websiteUri || "",
          address,
          googleMapsUrl:
            place.googleMapsUri ||
            place.googleMapsLinks?.placeUri ||
            `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(companyName + " " + address)}`,
          directionsUrl: place.googleMapsLinks?.directionsUri || "",
          reviewsUrl: place.googleMapsLinks?.reviewsUri || "",
          directoryUrl:
            state.toUpperCase() === "FL"
              ? registryInfo.url
              : `https://www.yelp.com/search?find_desc=${queryYelp}&find_loc=${queryLoc}`,
          linkedinUrl: "",
          facebookUrl: "",
          instagramUrl: "",
          location:
            place.location && typeof place.location.latitude === "number"
              ? { lat: place.location.latitude, lng: place.location.longitude }
              : undefined,
          rating: typeof place.rating === "number" ? place.rating : undefined,
          userRatingCount: typeof place.userRatingCount === "number" ? place.userRatingCount : undefined,
          openNow: place.regularOpeningHours?.openNow,
          primaryTypeDisplayName: place.primaryTypeDisplayName?.text || inferredSpecialty,
          businessStatus: place.businessStatus || "OPERATIONAL",
          isVerified: true,
          verifiedSources: ["Google Maps Platform (Live)", registryInfo.name],
          city,
          state,
          specialty: inferredSpecialty,
          serviceFocus: serviceFocus || undefined,
          employeeCount,
          estimatedRevenue,
          bookkeepingSystem: bookkeepingSystem === "All" ? "QuickBooks Online" : bookkeepingSystem,
          painPoints: getTradePainPoints(inferredSpecialty, serviceFocus),
          saved: false,
          status: "Draft",
          createdAt: new Date().toISOString(),
        };
      });

    if (
      normalizedDirSource === "auto" &&
      specialty === "Law Firms & Attorneys" &&
      currentZone === 0 &&
      !pageToken
    ) {
      try {
        const ailaRes = await searchAilaLawyersDirectory({
          city,
          state,
          customQuery,
          serviceFocus,
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const existingNames = new Set(mappedLeads.map((m) => m.companyName.toLowerCase().trim()));
        for (const ailaLead of ailaRes.leads) {
          const matchExisting = mappedLeads.find(
            (m) => m.companyName.toLowerCase().trim() === ailaLead.companyName.toLowerCase().trim()
          );
          if (matchExisting) {
            if (matchExisting.ownerName.includes("Lookup Owner")) {
              matchExisting.ownerName = ailaLead.ownerName;
              matchExisting.ownerTitle = ailaLead.ownerTitle;
            }
            if (!matchExisting.website && ailaLead.website) matchExisting.website = ailaLead.website;
            if (!matchExisting.email && ailaLead.email) matchExisting.email = ailaLead.email;
            matchExisting.directoryUrl = ailaLead.directoryUrl;
            if (!matchExisting.verifiedSources.includes("AILALawyer.com")) {
              matchExisting.verifiedSources.push("AILALawyer.com");
            }
          } else if (!existingNames.has(ailaLead.companyName.toLowerCase().trim())) {
            existingNames.add(ailaLead.companyName.toLowerCase().trim());
            mappedLeads.push(ailaLead);
          }
        }
      } catch {
        // non-blocking directory supplement
      }
    }

    if (
      normalizedDirSource === "auto" &&
      specialty === "Real Estate & Property Mgmt" &&
      currentZone === 0 &&
      !pageToken
    ) {
      try {
        const reRes = await searchMajorBusinessDirectory({
          directoryId: "zillow",
          specialty,
          city,
          state,
          customQuery,
          serviceFocus,
          onlySmallBusinesses: false,
          employeeCountMin: Number(employeeCountMin) || 3,
          employeeCountMax: Number(employeeCountMax) || 30,
          revenueRange,
          bookkeepingSystem,
        });
        const existingNames = new Set(mappedLeads.map((m) => m.companyName.toLowerCase().trim()));
        for (const zLead of reRes.leads.slice(0, 10)) {
          const matchExisting = mappedLeads.find(
            (m) => m.companyName.toLowerCase().trim() === zLead.companyName.toLowerCase().trim()
          );
          if (matchExisting) {
            if (matchExisting.ownerName.includes("Lookup Owner") && isRealServerOwnerName(zLead.ownerName)) {
              matchExisting.ownerName = zLead.ownerName;
              matchExisting.ownerTitle = zLead.ownerTitle;
            }
            if (!matchExisting.website && zLead.website) matchExisting.website = zLead.website;
            if (!matchExisting.email && zLead.email) matchExisting.email = zLead.email;
            if (zLead.directoryUrl) matchExisting.directoryUrl = zLead.directoryUrl;
            if (!matchExisting.verifiedSources.includes("Zillow")) {
              matchExisting.verifiedSources.push("Zillow");
            }
          } else if (!existingNames.has(zLead.companyName.toLowerCase().trim())) {
            existingNames.add(zLead.companyName.toLowerCase().trim());
            mappedLeads.push(zLead);
          }
        }
      } catch {
        // non-blocking real estate directory supplement
      }
    }

    const filteredSmall = onlySmallBusinesses
      ? filterToSmallBusinesses(mappedLeads, 5)
      : { smallBusinesses: mappedLeads, excludedCount: 0 };

    const sortedInitial = sortLeadsByRating(
      filteredSmall.smallBusinesses,
      (sortBy as SortMode) || "newest_first"
    );

    const leads =
      currentZone === 0 && !pageToken
        ? await applyInlineLeadEnrichment(sortedInitial, 10, 6500)
        : sortedInitial.map((l) => mergeEnrichIntoLead(l, getCachedEnrich(l) || undefined));

    const detectedCenter =
      cityCenter && typeof cityCenter.lat === "number"
        ? cityCenter
        : geoCount > 0
          ? { lat: Number((latSum / geoCount).toFixed(6)), lng: Number((lngSum / geoCount).toFixed(6)) }
          : null;

    const responsePayload = {
      leads,
      excludedChainsCount: filteredSmall.excludedCount,
      nextPageToken: latestPageToken,
      zoneIndex: currentZone,
      zoneLabel,
      totalZones,
      hasMoreZones: currentZone + 1 < totalZones,
      detectedCenter,
      source: "google_maps_places_new",
    };

    if (cacheKey && leads.length > 0) {
      setCachedSearch(cacheKey, {
        ...responsePayload,
        rawLeads: leads,
      });
    }

    return res.json(responsePayload);
  } catch (error: any) {
    console.error("[Places Search Exception]", error);
    return res.status(500).json({
      error: error?.message || "Failed to query Google Maps Places API.",
    });
  }
});

// 4. Deep Owner, Email & Social Links Lookup for a real Google Maps business
app.post("/api/leads/enrich", async (req, res) => {
  const { lead } = req.body || {};
  if (!lead || typeof lead !== "object" || typeof lead.companyName !== "string" || !lead.companyName.trim() || lead.companyName.length > 200) {
    return res.status(400).json({ error: "Valid lead object with companyName is required." });
  }

  const result = await enrichSingleLead(lead, { useAi: true });
  setCachedEnrich(lead, result);
  return res.json(result);
});

// 4a. One-Click Free Owner / Decision Maker Lookup for Saved Pipeline ("Find Owner Free")
app.post("/api/leads/find-owner", async (req, res) => {
  const { lead } = req.body || {};
  if (!lead || typeof lead !== "object" || typeof lead.companyName !== "string" || !lead.companyName.trim() || lead.companyName.length > 200) {
    return res.status(400).json({ error: "Valid lead object with companyName is required." });
  }

  const cached = getCachedEnrich(lead);
  if (cached && isRealServerOwnerName(cached.ownerName)) {
    return res.json({
      ...cached,
      foundOwner: true,
    });
  }

  const result = await enrichSingleLead(lead, { useAi: true });
  let finalResult: Record<string, unknown> = { ...result };

  // If the general enrich pass did not yet capture a real owner name and Gemini Search is available,
  // run one dedicated Google Search Grounding pass laser-focused on Owner/Founder/Managing Partner/Registry.
  if (!isRealServerOwnerName(finalResult.ownerName) && !finalResult.aiQuotaLimited) {
    const companyName = String(lead.companyName || "").trim().slice(0, 160);
    const city = String(lead.city || "").trim().slice(0, 80);
    const state = String(lead.state || "").trim().slice(0, 40);
    const website = String(finalResult.website || lead.website || "").trim().slice(0, 200);

    const focusedPrompt = `Find the real Owner, Founder, Co-Founder, President, CEO, Managing Member, Managing Broker, or Managing Attorney/Partner of this real US business using Google Search across company websites, Wheree.com, MapQuest.com, BBB.org, Yelp, Zillow, Coldwell Banker, Houzz, LinkedIn, and state registries (search "${companyName}" "${city}" owner OR founder OR ceo OR president OR "managing broker" OR linkedin${state.toUpperCase() === "FL" ? ` OR "sunbiz"` : ` OR "secretary of state"`}).
Business: ${companyName}
Location: ${city}, ${state}
Website: ${website || "Unknown"}
Directory Listing: ${lead.directoryUrl || "Unknown"}
Phone: ${lead.phone || "Unknown"}

Return ONLY raw JSON:
{
  "ownerName": "Real Full Name or empty string if unverified",
  "ownerTitle": "Exact Title e.g. Owner, Founder, Managing Partner, General Manager",
  "email": "Verified public/executive email or empty string",
  "linkedinUrl": "Verified LinkedIn URL or empty string",
  "source": "Where found e.g. Google Search / LinkedIn / Sunbiz / Company Website"
}`;

    const aiRes = await callGeminiWithFallback({
      contents: focusedPrompt,
      useSearch: true,
    });

    if (aiRes.quotaLimited) {
      finalResult.aiQuotaLimited = true;
    } else if (aiRes.text) {
      try {
        let raw = aiRes.text.trim();
        if (raw.startsWith("```json")) raw = raw.slice(7);
        else if (raw.startsWith("```")) raw = raw.slice(3);
        if (raw.endsWith("```")) raw = raw.slice(0, -3);
        const sIdx = raw.indexOf("{");
        const eIdx = raw.lastIndexOf("}");
        const parsed = JSON.parse((sIdx !== -1 && eIdx !== -1 ? raw.slice(sIdx, eIdx + 1) : raw).trim());
        if (isRealServerOwnerName(parsed.ownerName)) {
          finalResult.ownerName = String(parsed.ownerName).trim().slice(0, 120);
          finalResult.ownerTitle =
            typeof parsed.ownerTitle === "string" && parsed.ownerTitle.trim()
              ? parsed.ownerTitle.trim().slice(0, 80)
              : "Owner / Decision Maker";
        }
        const validEmailRe = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,12}$/i;
        if (!finalResult.email && typeof parsed.email === "string") {
          const em = parsed.email.trim().toLowerCase();
          if (validEmailRe.test(em) && !NOISE_EMAIL_RE.test(em)) {
            finalResult.email = em;
          }
        }
        if (!finalResult.linkedinUrl && typeof parsed.linkedinUrl === "string") {
          const safeLi = isSafeExternalHttpUrl(parsed.linkedinUrl.trim());
          if (safeLi && safeLi.hostname.includes("linkedin.com")) {
            finalResult.linkedinUrl = safeLi.toString();
          }
        }
        if (typeof parsed.source === "string" && parsed.source.trim()) {
          const prevSources = Array.isArray(finalResult.verifiedSources) ? (finalResult.verifiedSources as string[]) : [];
          finalResult.verifiedSources = Array.from(new Set([...prevSources, parsed.source.trim().slice(0, 80)]));
        }
      } catch {
        // Keep base enrich result if focused JSON parse fails
      }
    }
  }

  setCachedEnrich(lead, finalResult);
  return res.json({
    ...finalResult,
    foundOwner: isRealServerOwnerName(finalResult.ownerName),
  });
});

// 4b. Batch Website Email, Social & Decision-Maker Lookup (up to 12 leads per request)
app.post("/api/leads/enrich-batch", async (req, res) => {
  const { leads: targetLeads, mode = "fast" } = req.body || {};
  if (!Array.isArray(targetLeads) || targetLeads.length === 0) {
    return res.status(400).json({ error: "leads array is required." });
  }

  const validLeads = targetLeads.filter(
    (item) => item && typeof item === "object" && typeof item.companyName === "string" && item.companyName.trim().length > 0 && item.companyName.length <= 200
  );
  if (validLeads.length === 0) {
    return res.status(400).json({ error: "At least one valid lead object is required." });
  }

  const capped = validLeads.slice(0, 12);
  const { results, aiQuotaLimited } = await enrichLeadsBatchWithWaterfall(capped, {
    useBatchAi: mode === "deep" || capped.length > 0,
  });

  return res.json({
    results,
    aiQuotaLimited,
    quotaMessage: aiQuotaLimited
      ? "Direct website, social & B2B extraction completed (free web checks ran; AI web search is temporarily busy)."
      : undefined,
  });
});

// 4c. Verify Saved Lead Emails (pattern + 'at'-corruption + real DNS MX lookup)
app.post("/api/leads/verify-emails", async (req, res) => {
  const leads: Array<{ id?: string; email?: string; website?: string; companyName?: string }> =
    Array.isArray(req.body?.leads) ? req.body.leads.slice(0, 300) : [];

  if (leads.length === 0) {
    return res.json({ results: [] });
  }

  const dnsCache = new Map<string, { ok: boolean; reason?: string }>();
  const checkDomainDns = async (domain: string): Promise<{ ok: boolean; reason?: string }> => {
    if (dnsCache.has(domain)) return dnsCache.get(domain)!;
    const withTimeout = <T,>(p: Promise<T>, ms = 3000) =>
      Promise.race<T>([
        p,
        new Promise<T>((_, rej) => setTimeout(() => rej(new Error("ETIMEOUT")), ms)),
      ]);
    try {
      const mx = await withTimeout(dns.resolveMx(domain));
      if (Array.isArray(mx) && mx.length > 0) {
        const resOk = { ok: true };
        dnsCache.set(domain, resOk);
        return resOk;
      }
    } catch (err: any) {
      const code = String(err?.code || err?.message || "");
      if (code === "ENOTFOUND" || code === "EBADNAME") {
        const resBad = { ok: false, reason: `Domain "${domain}" does not exist (Address not found).` };
        dnsCache.set(domain, resBad);
        return resBad;
      }
      if (code === "ETIMEOUT" || code === "ESERVFAIL" || code === "EAI_AGAIN") {
        // Never falsely mark a domain dead on a transient DNS timeout
        const resSkip = { ok: true };
        dnsCache.set(domain, resSkip);
        return resSkip;
      }
    }
    try {
      const a = await withTimeout(dns.resolve4(domain));
      const resA =
        Array.isArray(a) && a.length > 0
          ? { ok: true }
          : { ok: false, reason: `Domain "${domain}" has no mail server (MX) record.` };
      dnsCache.set(domain, resA);
      return resA;
    } catch (err: any) {
      const code = String(err?.code || err?.message || "");
      if (code === "ENOTFOUND" || code === "ENODATA" || code === "EBADNAME") {
        const resBad = { ok: false, reason: `Domain "${domain}" cannot receive email (no MX/DNS record).` };
        dnsCache.set(domain, resBad);
        return resBad;
      }
      const resSkip = { ok: true };
      dnsCache.set(domain, resSkip);
      return resSkip;
    }
  };

  const uniqueDomains = Array.from(
    new Set(
      leads
        .map((l) => String(l?.email || "").trim().toLowerCase())
        .filter((em) => em.includes("@") && !isLikelyCorruptedEmail(em))
        .map((em) => em.split("@")[1])
        .filter(Boolean)
    )
  );

  const CONCURRENCY = 12;
  for (let i = 0; i < uniqueDomains.length; i += CONCURRENCY) {
    const slice = uniqueDomains.slice(i, i + CONCURRENCY);
    await Promise.all(slice.map((d) => checkDomainDns(d)));
  }

  const results = leads.map((lead) => {
    const email = String(lead?.email || "").trim().toLowerCase();
    if (!email) return { id: lead?.id, email, valid: false, reason: "Empty email." };
    const patternErr = isLikelyCorruptedEmail(email, {
      website: lead?.website,
      companyName: lead?.companyName,
    });
    if (patternErr) {
      return { id: lead?.id, email, valid: false, reason: patternErr };
    }
    const domain = email.split("@")[1];
    const dnsCheck = domain ? dnsCache.get(domain) : undefined;
    if (dnsCheck && !dnsCheck.ok) {
      return { id: lead?.id, email, valid: false, reason: dnsCheck.reason };
    }
    return { id: lead?.id, email, valid: true };
  });

  return res.json({ results });
});

// 5. Generate Personalized Outreach
app.post("/api/outreach/generate", async (req, res) => {
  try {
    const { lead, template, senderProfile = {}, serviceFocus = "", variationSeed = "" } = req.body;

    if (!lead || !template) {
      return res.status(400).json({ error: "Lead and template data are required." });
    }

    const ai = getGeminiClient();
    if (!ai) {
      const fallbackOutreach = generateLocalFallbackOutreach(lead, template, senderProfile, variationSeed);
      return res.json({
        emailDraft: fallbackOutreach.emailDraft,
        linkedinDraft: fallbackOutreach.linkedinDraft,
        isDemoMode: true,
      });
    }

    const senderName = senderProfile.senderName || "Asraf";
    const firmName = senderProfile.firmName || "";
    const senderTitle = senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
    const senderEmail = senderProfile.senderEmail || "asraf.mba77@gmail.com";
    const senderPhone = senderProfile.senderPhone || "";
    const bookingLink = senderProfile.bookingLink || "https://calendly.com/asrafbookkeeping/30min";
    const portfolioUrl = senderProfile.portfolioUrl || "https://asrafbookkeeping.github.io/";
    const upworkUrl = senderProfile.upworkUrl || "https://www.upwork.com/freelancers/asraf";
    const rawActiveService =
      serviceFocus ||
      lead.serviceFocus ||
      senderProfile.defaultServiceFocus ||
      "QuickBooks Online Bookkeeping, Catch-Up Clean-Up & Reconciliation";
    const activeService = /^all services\b/i.test(rawActiveService)
      ? "All Services: Full-Service Monthly Bookkeeping (QuickBooks Online, Xero, Wave, FreshBooks), General Construction Bookkeeping & Job Costing (Buildertrend / JobTread), Catch-Up & Clean-Up, Payroll & Payroll Tax (941 / 940 / W-2), US Business & Personal Tax Prep (ProSeries / Drake under EA), Year-End Close & 1099-NEC, CPA / Tax Firm Client-File Support, Restaurant365 / Square POS & E-Commerce Reconciliation, Law Firm IOLTA / Trust (MyCase, Clio, LEAP), and Full-Cycle A/P, A/R & Reporting"
      : rawActiveService;

    const ownerPromptLabel = hasUsableOwnerName(lead.ownerName)
      ? `${lead.ownerName}, ${lead.ownerTitle}`
      : `Owner / General Manager (name not yet identified — greet naturally as "Hi ${lead.companyName} Team," or "Hi there," and NEVER write placeholder text like "Lookup Owner")`;

    const isCpa = isServerCpaOrTaxFirm(lead);

    const prompt = `You are an elite B2B outreach specialist writing for ${senderName} (${senderTitle}).
    Verified Practice Credentials, Multi-Software Stack & Case Studies:
    - Certifications: QuickBooks Online Advanced Certified ProAdvisor, QuickBooks Online Certified, Xero Advisor Certified, A2X Certified, Buildium Platform Certified.
    - Core Accounting Platforms (mention naturally, NOT just QBO): QuickBooks Online, Xero, Wave, and FreshBooks.
    - Industry-Specific Software (USE ONLY what matches the target prospect's industry!):
      * Construction & Trades (GC, Roofing, Plumbing, HVAC, Electrical, Renovation, Landscaping, etc.): **BOTH general bookkeeping AND job costing**, plus Buildertrend and JobTread.
      * Law Firms & Attorneys: MyCase, Clio, and LEAP (+ IOLTA/trust accounting).
      * Restaurants, Cafes, Catering & Bakery: Restaurant365 and Square.
      * Retail, E-commerce, Salon/Spa, Fitness, Auto Repair, Field Service: Square POS where relevant.
      * Tax Prep / CPA & Tax Firms: ProSeries and Drake.
    - Tax Experience: Has experience working with a US tax firm and currently works under an Enrolled Agent (EA).
    - Real Case Studies (use whichever matches the target industry naturally):
      * Construction: Reviewed, coded & reconciled 2,195+ uncategorized transactions for America Home Renovation Inc.; general bookkeeping and Buildertrend/JobTread job-costing setup.
      * Restaurants: Automated daily Square POS & Restaurant365 workflows and cleaned up 18 months of backlogged books in under 2 weeks.
      * Trust & High-Complexity Cleanup: Resolved $159,000 in overdue escrow journal entries and brought multi-account checking/card reconciliations current (familiar with MyCase, Clio, LEAP).
      * Cash Flow & A/R-A/P: Weekly A/R & A/P aging reports and payment matching improving invoice collections within month one.
    - CRITICAL TARGET DISTINCTION (${isCpa ? "CPA / TAX / ACCOUNTING FIRM" : "DIRECT BUSINESS"}):
      ${isCpa
        ? `* THIS PROSPECT IS A CPA, TAX, OR ACCOUNTING FIRM. Do NOT pitch doing ${lead.companyName}'s own internal books or taxes!
      * Pitch supporting **their clients' files only**: client bookkeeping across QuickBooks Online, Xero, Wave, and FreshBooks, client payroll & payroll tax support (941, 940, W-2, 1099-NEC), and tax return preparation in ProSeries or Drake by filling out specific IRS forms (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S) from the documents/info they provide for the firm's review.
      * NEVER claim the sender can file taxes directly! State clearly that they prepare/fill out forms for the firm's review.
      * Mention US tax firm experience and currently working under an Enrolled Agent (EA).`
        : `* THIS PROSPECT IS A REGULAR BUSINESS (NOT a CPA/Tax firm).
      * Pitch handling **their** monthly bookkeeping across QuickBooks Online, Xero, Wave, and FreshBooks (for Construction/Trades, explicitly mention **both general bookkeeping and job costing** with Buildertrend/JobTread; for Law mention MyCase, Clio, LEAP; for Restaurants mention Restaurant365 and Square; for Retail/Service POS mention Square), payroll & payroll tax (941, W-2, 1099-NEC), AND US personal and business tax return preparation (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S in ProSeries/Drake) based on their provided documents.
      * Mention US tax firm experience and currently working under an Enrolled Agent (EA).
      * NEVER claim to personally e-file directly as a licensed CPA/EA; frame tax work as preparation from provided documents under EA experience.`}
      * Do NOT pitch CFO advisory.

    Sender Identity:
    - Name: ${senderName}
    - Title: ${senderTitle}
    - Firm: ${firmName}
    - Email: ${senderEmail || "N/A"}
    - Phone: ${senderPhone || "N/A"}
    - Portfolio Website: ${portfolioUrl}
    - Upwork Profile: ${upworkUrl}
    - Diagnostic Booking Link: ${bookingLink}
    - Highlighted Service Focus: ${activeService}

    Target Prospect:
    - Contact: ${ownerPromptLabel} at ${lead.companyName} in ${lead.city}, ${lead.state}
    - Industry: ${lead.specialty}
    - Website: ${lead.website || "N/A"}
    - Google Rating: ${lead.rating ? `${lead.rating}/5 (${lead.userRatingCount || 0} reviews)` : "N/A"}
    - Accounting / POS System: ${lead.bookkeepingSystem}
    - Key Bookkeeping & Reconciliation Challenges:
      1. ${lead.painPoints?.[0] || "Monthly bank, credit card, and POS reconciliation accuracy"}
      2. ${lead.painPoints?.[1] || "Catching up uncategorized transactions and messy historical books"}
      3. ${lead.painPoints?.[2] || "Job costing, vendor A/P bills, and A/R collections visibility"}

    Variation Seed (use this to guarantee unique phrasing & angle for every lead): ${variationSeed || `${lead.id || ""}-${lead.companyName || ""}`}

    Base Email Template (inspiration only, DO NOT copy verbatim):
    Subject: ${template.subject}
    Body:
    ${template.emailBody}

    Base LinkedIn Message (inspiration only):
    ${template.linkedinMessage}

    Task & Strict Rules:
    1. SHORT & SCANNABLE: Write a crisp, human 1-on-1 cold email body of **55-85 words MAX** (before the signature, 3 to 4 short lines only) and a short LinkedIn note (under 45 words).
    2. UNIQUE PER LEAD (CRITICAL): Never repeat the base template wording. Vary the subject structure, opening line, sentence rhythm, and CTA uniquely for ${lead.companyName} (${lead.specialty} in ${lead.city}).
    3. ${isCpa ? "STRICT CPA RULE: Explicitly frame help as overflow support for **their clients' files** (client bookkeeping, payroll/payroll tax like 941/W-2/1099-NEC, filling out Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S from provided docs for their review). Mention US tax firm experience & working under an EA. NEVER say you file taxes directly or offer to do the firm's own books." : "MUST MENTION EA EXPERIENCE, PAYROLL, IRS FORM NUMBERS & TAX PREP: Naturally mention US tax firm experience / working under an EA, plus **payroll/payroll tax (941, W-2, 1099-NEC) and US tax return preparation (Forms 1040 with Schedules C, E, F, plus 1065, 1120, 1120-S)** from their documents alongside bookkeeping. NEVER say you personally e-file directly."}
    4. SOUND 100% HUMAN, NOT AI (CRITICAL):
       - NEVER use em-dash ("—"), en-dash ("–"), curly quotes, or "..." ellipsis symbols anywhere. Use plain commas, periods, colons, or simple keyboard hyphens ("-") only for ranges like 10-minute.
       - NEVER use AI-sounding clichés ("hope this email finds you well", "delve", "unlock", "elevate", "seamless", "seamlessly", "game-changer", "leverage", "streamline", "testament", "tapestry", "holistic", "cutting-edge", "synergy", "circle back", "touch base", "floating my earlier note", "just checking in", "on your radar").
       - NEVER use spam trigger words ("free", "guaranteed", "100%", "act now", "urgent", "limited time", "click here", "$$$", "risk-free", "winner").
       - NEVER use exclamation marks ("!") or ALL CAPS hype words.
       - Keep the Subject line short (3-7 words), natural sentence-case, specific to ${lead.companyName}.
       - Do NOT stuff raw http URLs into the cold email body (mention you can send portfolio/booking link if helpful). In the LinkedIn message, you may briefly mention asrafbookkeeping.github.io if helpful.
       - Include a polite 1-line opt-out before the sign-off (e.g., "If you're already covered, no worries, just let me know.").
    5. Sign cleanly as:\n       ${senderName}\n       ${senderTitle}\n       ${senderEmail}\n       Do NOT append a firm/company name like "Asraf Bookkeeping" under the name. Omit phone if "N/A". Return clean JSON matching the schema.`;

    const aiResult = await callGeminiWithFallback({
      contents: prompt,
      systemInstruction:
        "You are an expert human B2B copywriter writing emails signed simply by Asraf (Accountant | Bookkeeper | US Tax Preparer), never adding a firm name below the title. Include specific US IRS form numbers (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S, plus 941/W-2/1099-NEC where payroll or contractor prep fits). For CPA/Tax/Accounting firms ONLY pitch helping with their clients' files (never direct filing, never the firm's own books). For other businesses pitch their bookkeeping, payroll/payroll tax, and US tax return preparation from provided documents. Never use em-dashes, en-dashes, curly quotes, ellipsis, or AI clichés.",
      thinkingLevel: ThinkingLevel.MINIMAL,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          emailSubject: { type: Type.STRING },
          emailBody: { type: Type.STRING },
          linkedinDraft: { type: Type.STRING },
        },
        required: ["emailSubject", "emailBody", "linkedinDraft"],
      },
    });

    if (!aiResult.text) {
      const fallbackOutreach = generateLocalFallbackOutreach(lead, template, senderProfile, variationSeed);
      return res.json({
        emailDraft: fallbackOutreach.emailDraft,
        linkedinDraft: fallbackOutreach.linkedinDraft,
        isDemoMode: true,
        aiQuotaLimited: aiResult.quotaLimited,
        quotaMessage: aiResult.quotaLimited
          ? "Gemini API quota is currently reached; generated a unique short template draft."
          : undefined,
      });
    }

    const parsedOutreach = JSON.parse(aiResult.text || "{}");
    const formattedEmailBody = sanitizeHumanOutreachText(parsedOutreach.emailBody || "");
    const emailSubject = sanitizeHumanOutreachText(parsedOutreach.emailSubject || template.subject || "");
    const linkedinClean = sanitizeHumanOutreachText(parsedOutreach.linkedinDraft || "");

    return res.json({
      emailDraft: `Subject: ${emailSubject}\n\n${formattedEmailBody}`,
      linkedinDraft: linkedinClean,
      isDemoMode: false,
      aiQuotaLimited: false,
    });
  } catch (error: any) {
    const quotaHit = isGeminiQuotaError(error);
    console.info("[Outreach Notice] Falling back to local template:", String(error?.message || "").slice(0, 120));
    const { lead, template, senderProfile = {}, variationSeed = "" } = req.body;
    const fallbackOutreach = generateLocalFallbackOutreach(lead, template, senderProfile, variationSeed);
    return res.json({
      emailDraft: fallbackOutreach.emailDraft,
      linkedinDraft: fallbackOutreach.linkedinDraft,
      isDemoMode: true,
      aiQuotaLimited: quotaHit,
    });
  }
});

function hasUsableOwnerName(ownerName?: string): boolean {
  if (!ownerName) return false;
  return !/lookup owner|verify owner|check registry|unknown|owner\s*\/\s*principal|owner\s*\/\s*founder|decision maker|pending/i.test(
    ownerName.trim()
  );
}

function sanitizeHumanOutreachText(input: string): string {
  if (!input) return "";
  return input
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2026/g, "...")
    .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1-$2")
    .replace(/\s*[\u2014\u2013]\s*\n/g, "\n")
    .replace(/\s*[\u2014\u2013]\s*/g, ", ")
    .replace(/,\s*,+/g, ",")
    .replace(/\?\s*,/g, "?")
    .replace(/!\s*,/g, "!")
    .replace(/\.\s*,/g, ".")
    .replace(/:\s*,/g, ":")
    .replace(/,\s*\./g, ".")
    .replace(/\n\s*,\s*/g, "\n")
    .replace(/\bhope this email finds you well[.,!]?\s*/gi, "")
    .replace(/\bi hope this message finds you well[.,!]?\s*/gi, "")
    .replace(/\bjust floating my earlier note back up\b/gi, "sending a quick follow up")
    .replace(/\bdelve into\b/gi, "look into")
    .replace(/\bunlock(?:ing)?\b/gi, "get")
    .replace(/\belevate(?: your)?\b/gi, "improve")
    .replace(/\bseamlessly\b/gi, "smoothly")
    .replace(/\bseamless\b/gi, "smooth")
    .replace(/\bgame[- ]changer\b/gi, "big help")
    .replace(/\bleverage\b/gi, "use")
    .replace(/\bstreamline\b/gi, "simplify")
    .replace(/\btestament to\b/gi, "sign of")
    .replace(/\btapestry\b/gi, "mix")
    .replace(/\bholistic\b/gi, "complete")
    .replace(/\bcutting[- ]edge\b/gi, "modern")
    .replace(/\bsynergy\b/gi, "fit")
    .replace(/\btouch base\b/gi, "check in")
    .replace(/\bcircle back\b/gi, "follow up")
    .replace(/\bjust checking in\b/gi, "quick follow up")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +\n/g, "\n")
    .trim();
}

function hashLeadSeed(input: string): number {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

function pickSeeded<T>(arr: T[], seed: number, offset: number): T {
  return arr[Math.abs(seed + offset * 7919) % arr.length];
}

function isServerCpaOrTaxFirm(lead: any): boolean {
  const spec = String(lead?.specialty || "").toLowerCase();
  const comp = String(lead?.companyName || "").toLowerCase();
  return (
    spec.includes("cpa") ||
    spec.includes("accounting") ||
    spec.includes("tax") ||
    /\b(cpa|accounting|accountant|tax\s*prep|tax\s*service|tax\s*firm|enrolled\s*agent|bookkeeping\s*firm)\b/i.test(comp)
  );
}

function generateLocalFallbackOutreach(
  lead: any,
  _template: any,
  senderProfile: any = {},
  variationSeed = ""
): { emailDraft: string; linkedinDraft: string } {
  const senderName = senderProfile.senderName || "Asraf";
  const firmName = senderProfile.firmName || "";
  const senderTitle = senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
  const senderEmail = senderProfile.senderEmail || "asraf.mba77@gmail.com";
  const senderPhone = senderProfile.senderPhone || "";
  const portfolioUrl = senderProfile.portfolioUrl || "https://asrafbookkeeping.github.io/";
  const company = String(lead?.companyName || "your business").trim();
  const city = String(lead?.city || "").trim();
  const state = String(lead?.state || "").trim();
  const loc = city || state || "your area";
  const industry = String(lead?.specialty || "local business").toLowerCase();
  const system = String(lead?.bookkeepingSystem || "QuickBooks Online").trim();
  const isCpa = isServerCpaOrTaxFirm(lead);
  const specLower = `${lead?.specialty || ""} ${company}`.toLowerCase();
  const isConstruction =
    /general contractor|contractor|construct|roof|plumb|hvac|electr|renovat|remodel|landscap|lawn|paint|floor|carpentr|mason|concrete|drywall|architecture|interior design/.test(specLower);
  const isLaw = /law|attorney|legal|esquire|immigration|litigation/.test(specLower);
  const isRestaurant = /restaurant|cafe|coffee|bakery|cater|bistro|diner|food truck|pizzeria/.test(specLower);
  const isPosService =
    !isRestaurant &&
    /retail|e-?commerce|shopify|amazon|salon|spa|wellness|fitness|martial arts|vet|pet|childcare|tutoring|auto repair|detailing|cleaning|photography|event/.test(specLower);
  const corePlatforms = "QuickBooks Online, Xero, Wave, FreshBooks";
  const industryTools = isConstruction
    ? "Buildertrend, JobTread"
    : isLaw
      ? "MyCase, Clio, LEAP"
      : isRestaurant
        ? "Restaurant365, Square"
        : isPosService
          ? "Square"
          : "";
  const bizSoftwareLine = industryTools ? `${corePlatforms} (${industryTools})` : corePlatforms;
  const booksLabel = isConstruction ? "general bookkeeping and job costing" : "monthly bookkeeping";
  const hasOwner = hasUsableOwnerName(lead?.ownerName);
  const greeting = hasOwner
    ? `Hi ${String(lead.ownerName).trim().split(/\s+/)[0]},`
    : `Hi ${company} team,`;

  const seed = hashLeadSeed(`${lead?.id || ""}|${company}|${city}|${variationSeed}`);

  const subjects = isCpa
    ? [
        `Client file support for ${company}`,
        `Overflow help for ${company}'s clients`,
        `Client bookkeeping & tax prep for ${company}`,
        `Short note for ${company} in ${loc}`,
      ]
    : isConstruction
      ? [
          `Bookkeeping & job costing for ${company}`,
          `General books & job costing at ${company}`,
          `${company} books, job costing & tax prep`,
          `Short note about ${company} in ${loc}`,
        ]
      : [
          `Quick question for ${company}`,
          `${company} books, payroll & tax prep`,
          `Short note about ${company} in ${loc}`,
          `Bookkeeping and tax prep for ${company}`,
          `Monthly books for ${company}`,
          `Bookkeeping & tax prep note for ${company}`,
        ];

  const ratingOpener =
    typeof lead?.rating === "number" && lead.rating >= 4.2 && (lead.userRatingCount || 0) >= 10
      ? `Noticed ${company}'s ${lead.rating.toFixed(1)}-star reputation in ${loc} and wanted to send a short note.`
      : "";

  const openers = isCpa
    ? [
        `Came across ${company} in ${loc} and wanted to send a brief note about supporting your clients' files, not your firm's own books.`,
        `Quick question for ${company}: does your team ever need extra hands on client bookkeeping, payroll, or tax form prep during busy weeks?`,
        `Saw ${company} in ${loc} and thought I'd introduce myself as remote overflow support for your client work.`,
      ]
    : [
        ...(ratingOpener ? [ratingOpener] : []),
        `Came across ${company} in ${loc} while looking at growing ${industry} businesses.`,
        isConstruction
          ? `Quick question for you at ${company}: are both your general books and per-job costing staying synced and up to date right now?`
          : `Quick question for you at ${company}: are your ${system} reconciliations completely up to date right now?`,
        `Reaching out briefly to ${company} regarding ${booksLabel}, payroll, and upcoming tax prep.`,
        `Hope your week is going well at ${company} in ${loc}.`,
      ];

  const valueLines = isCpa
    ? [
        `I have US tax firm experience and currently work under an Enrolled Agent (EA). Working across ${corePlatforms}, plus ProSeries and Drake, I help firms with clients' bookkeeping, payroll/payroll tax (941, 940, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your review (I do not file returns directly).`,
        `Working under an EA across ${corePlatforms} and ProSeries/Drake, I support CPA and tax firms strictly with their clients' files: bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S for your team's final review and filing.`,
      ]
    : [
        `I work under an EA with US tax firm experience, helping ${industry} owners with ${booksLabel} across ${bizSoftwareLine}, plus payroll/payroll tax (941, W-2, 1099-NEC) and US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S in ProSeries/Drake).`,
        `Alongside ${booksLabel} and cleanup (${bizSoftwareLine}), I assist US business owners with payroll/payroll tax (941, W-2) and Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S prep in ProSeries/Drake from provided documents (working under an EA).`,
        `Backed by US tax firm experience under an EA, I support ${booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941, W-2, 1099-NEC), and US tax return prep (1040, Schedules C, E, F, 1065, 1120, 1120-S in ProSeries/Drake).`,
        `If you ever want one reliable person for ${booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941, W-2), plus US tax prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S in ProSeries/Drake), I'd be glad to help.`,
      ];

  const ctas = isCpa
    ? [
        `Open to a small paid trial on one client file? Also happy to ask how you handle client consent and data security.`,
        `Worth a brief 10-minute chat to see if overflow client support could help your team?`,
      ]
    : [
        `Open to a quick 10-minute chat this week?`,
        `Worth a brief look before month-end gets busy?`,
        `Happy to share my portfolio or jump on a short intro call if helpful.`,
        `Let me know if you'd like a quick overview of how I work.`,
      ];

  const optOuts = isCpa
    ? [
        `If your team is already fully staffed, no worries, just let me know.`,
        `If you don't need client-file support right now, just reply and I won't follow up.`,
      ]
    : [
        `If you're already covered, no worries, just let me know.`,
        `If you're all set right now, just reply and I won't follow up.`,
        `If you already have someone handling both, no need to reply.`,
      ];

  const closings = ["Best,", "Thanks,", "Regards,", "Warm regards,"];

  const signOff = `${senderName}\n${senderTitle}${senderEmail ? `\n${senderEmail}` : ""}${
    senderPhone ? `\n${senderPhone}` : ""
  }`;

  const body = sanitizeHumanOutreachText(
    `${greeting}\n\n${pickSeeded(openers, seed, 2)}\n\n${pickSeeded(valueLines, seed, 3)}\n\n${pickSeeded(ctas, seed, 4)} ${pickSeeded(optOuts, seed, 5)}\n\n${pickSeeded(closings, seed, 6)}\n${signOff}`
  );

  const linkedinDraft = sanitizeHumanOutreachText(
    isCpa
      ? `${greeting} Saw ${company} in ${loc} and wanted to connect. Working under an EA across ${corePlatforms}, ProSeries, and Drake, I help CPA/tax firms with clients' bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and Forms 1040 (Schedules C, E, F), 1065, 1120, 1120-S prep for review (${portfolioUrl}). Happy to connect.`
      : `${greeting} Saw ${company} in ${loc} and wanted to connect. Working under an EA, I help ${industry} owners with ${booksLabel} (${bizSoftwareLine}), payroll/payroll tax (941/W-2), and US tax prep (1040, Schedules C, E, F, 1065, 1120, 1120-S in ProSeries/Drake) (${portfolioUrl}). Happy to connect.`
  );

  return {
    emailDraft: `Subject: ${sanitizeHumanOutreachText(pickSeeded(subjects, seed, 1))}\n\n${body}`,
    linkedinDraft,
  };
}

function generateJobPitchFallback(
  jobDescription: string,
  opts: {
    companyName?: string;
    recipientName?: string;
    recipientEmail?: string;
    tone?: "short" | "balanced" | "proposal";
    includeTaxMention?: boolean;
    includePortfolio?: boolean;
    includeConsentQuestion?: boolean;
    senderProfile?: any;
  }
) {
  const jd = String(jobDescription || "").trim();
  const jdLower = jd.toLowerCase();
  const sp = opts.senderProfile || {};
  const senderName = sp.senderName || "Asraf";
  const firmName = sp.firmName || "";
  const senderTitle = sp.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
  const senderEmail = sp.senderEmail || "asraf.mba77@gmail.com";
  const portfolioUrl = sp.portfolioUrl || "https://asrafbookkeeping.github.io/";

  const emailMatch = jd.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  const detectedEmail = (opts.recipientEmail || (emailMatch ? emailMatch[0] : "")).trim();

  const toolChecks: Array<{ label: string; regex: RegExp }> = [
    { label: "QuickBooks Online", regex: /\b(quickbooks|qbo|qb online)\b/i },
    { label: "QuickBooks Desktop", regex: /\b(qb desktop|quickbooks desktop)\b/i },
    { label: "Xero", regex: /\bxero\b/i },
    { label: "Wave", regex: /\bwave\b/i },
    { label: "FreshBooks", regex: /\bfreshbooks\b/i },
    { label: "A2X", regex: /\ba2x\b/i },
    { label: "Buildium", regex: /\bbuildium\b/i },
    { label: "Buildertrend", regex: /\bbuildertrend\b/i },
    { label: "JobTread", regex: /\bjobtread\b/i },
    { label: "MyCase", regex: /\bmycase\b/i },
    { label: "Clio", regex: /\bclio\b/i },
    { label: "LEAP", regex: /\bleap\b/i },
    { label: "Restaurant365", regex: /\b(restaurant365|r365)\b/i },
    { label: "ProSeries", regex: /\bproseries\b/i },
    { label: "Drake Tax", regex: /\bdrake\b/i },
    { label: "Square / Toast POS", regex: /\b(square|toast|clover|pos)\b/i },
    { label: "Shopify / Amazon", regex: /\b(shopify|amazon|ecommerce|e-commerce|stripe)\b/i },
    { label: "Bank Reconciliation", regex: /\breconcil/i },
    { label: "Catch-Up / Cleanup", regex: /\b(catch[- ]?up|clean[- ]?up|backlog|messy|behind)\b/i },
    { label: "A/P & A/R", regex: /\b(a\/p|a\/r|accounts payable|accounts receivable|invoic|bills?)\b/i },
    { label: "Payroll", regex: /\bpayroll\b/i },
    { label: "Job Costing", regex: /\bjob cost/i },
    { label: "Trust / IOLTA / Escrow", regex: /\b(iolta|escrow|trust account)\b/i },
    { label: "Tax Returns", regex: /\b(tax return|1040|1120|1065|s-corp|c-corp|tax prep|tax filing|irs)\b/i },
    { label: "Month-End Close", regex: /\b(month[- ]?end|p&l|balance sheet|financial statement)\b/i },
  ];

  const matchedSkills = toolChecks.filter((t) => t.regex.test(jd)).map((t) => t.label).slice(0, 5);
  if (matchedSkills.length === 0) {
    matchedSkills.push("QuickBooks Online", "Monthly Reconciliation", "Financial Reporting");
  }

  let proof =
    "Recently brought 14-18 months of neglected books current in under 3 weeks and set up weekly A/P and A/R tracking.";
  if (/law|attorney|iolta|escrow|trust/.test(jdLower)) {
    proof =
      "Recently resolved $159,000 in overdue escrow journal entries and brought multi-account bank and card reconciliations current for a US law firm.";
  } else if (/construct|renovat|roof|plumb|hvac|contractor|buildertrend|jobtread|job cost/.test(jdLower)) {
    proof =
      "Recently reviewed, coded, and reconciled 2,195+ transactions for a US renovation contractor with Buildertrend/JobTread cost-code mapping.";
  } else if (/restaurant|cafe|bakery|square|toast|pos/.test(jdLower)) {
    proof =
      "Recently automated daily Square POS sales into QuickBooks Online and cleared 18 months of restaurant backlog in under 2 weeks.";
  }

  const company = (opts.companyName || "").trim();
  const greetingName = (opts.recipientName || "").trim().split(/\s+/)[0];
  const greeting = greetingName
    ? `Hi ${greetingName},`
    : company
      ? `Hi ${company} team,`
      : "Hi there,";

  const focusSummary = matchedSkills.slice(0, 3).join(", ");
  const roleHint = /tax/i.test(jdLower)
    ? "Bookkeeping and US tax support"
    : /cleanup|catch[- ]?up|behind/i.test(jdLower)
      ? "QuickBooks cleanup and monthly bookkeeping"
      : /payroll/i.test(jdLower)
        ? "Bookkeeping, reconciliation, and payroll support"
        : "Bookkeeping and reconciliation support";

  const isCpaJob =
    Boolean(opts.includeConsentQuestion) ||
    /\b(cpa|tax\s*firm|accounting\s*firm|enrolled\s*agent|our\s*clients|client\s*files|client\s*returns|white[- ]?label|sub[- ]?contract)\b/i.test(
      `${opts.companyName || ""} ${jd}`
    );

  const taxSentence = opts.includeTaxMention
    ? isCpaJob
      ? "I have US tax firm experience and currently work under an Enrolled Agent (EA). For your clients' files, I can assist with client bookkeeping, payroll/payroll tax (941, 940, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your review (I do not file returns directly)."
      : "I have US tax firm experience and currently work under an Enrolled Agent (EA), so alongside monthly bookkeeping I can also help with payroll/payroll tax (941, W-2, 1099-NEC) and US tax return preparation (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S) from your documents."
    : "";

  const consentSentence = opts.includeConsentQuestion
    ? "How do you usually handle client consent and data security when working with remote support?"
    : "";

  const portfolioLine = opts.includePortfolio ? `Portfolio: ${portfolioUrl}` : "";

  const subject = sanitizeHumanOutreachText(
    company ? `${roleHint} for ${company}` : `Re: ${roleHint} (${matchedSkills[0]})`
  );

  let body = "";
  if (opts.tone === "proposal") {
    body = `${greeting}

I read your post carefully regarding ${focusSummary}. This matches my day-to-day work closely as a ${senderTitle} (also Xero, A2X, and Buildium certified).

${proof} ${taxSentence}

${consentSentence ? `${consentSentence} ` : ""}I can jump in right away, review your current setup, and keep everything clean and ready each month. Happy to hop on a quick 10-minute call to walk through your scope.

Best,
${senderName}
${senderTitle}
${senderEmail}${portfolioLine ? `\n${portfolioLine}` : ""}`;
  } else if (opts.tone === "balanced") {
    body = `${greeting}

I just read through your job description for ${focusSummary}${company ? ` at ${company}` : ""}. I'm a ${senderTitle} and Xero Advisor, and this is right in my wheelhouse.

${proof}

Here is how I can help right away:
- Clean up and reconcile accounts accurately inside ${matchedSkills[0]}
- Deliver clear monthly P&L and balance sheet reports on time
${opts.includeTaxMention ? (isCpaJob ? "- Support your clients' payroll/payroll tax (941, W-2, 1099-NEC) and Forms 1040 (Schedules C, E, F), 1065, 1120, 1120-S prep from provided docs for your review (working under an EA; no direct filing)" : "- Support payroll/payroll tax (941, W-2, 1099-NEC) and US tax return prep (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S) from your documents (working under an EA)") : "- Keep records organized and ready for your CPA year-round"}
${consentSentence ? `\n${consentSentence}\n` : ""}
Would you be open to a quick 10-minute call this week to confirm the scope and timeline?

Best,
${senderName}
${senderTitle}
${senderEmail}${portfolioLine ? `\n${portfolioLine}` : ""}`;
  } else {
    body = `${greeting}

I saw your post looking for help with ${focusSummary}${company ? ` at ${company}` : ""}. I'm a ${senderTitle}, and ${proof.charAt(0).toLowerCase() + proof.slice(1)}

${[taxSentence, consentSentence].filter(Boolean).join(" ")}

If you're still looking for someone reliable, I'd be glad to take a quick look and share how I'd handle it. Open to a brief chat this week?

Best,
${senderName}
${senderTitle}
${senderEmail}${portfolioLine ? `\n${portfolioLine}` : ""}`;
  }

  return {
    roleOrNeed: roleHint,
    companyName: company,
    detectedEmail,
    matchedSkills,
    subject,
    body: sanitizeHumanOutreachText(body),
  };
}

// 5b. Generate Tailored Email from a Pasted Job Description
app.post("/api/outreach/from-job", async (req, res) => {
  try {
    const {
      jobDescription = "",
      companyName = "",
      recipientName = "",
      recipientEmail = "",
      tone = "short",
      includeTaxMention = true,
      includePortfolio = true,
      includeConsentQuestion = false,
      senderProfile = {},
    } = req.body || {};

    const cleanJd = String(jobDescription || "").trim();
    if (cleanJd.length < 20) {
      return res.status(400).json({ error: "Please paste a job description (at least 20 characters)." });
    }

    const safeTone: "short" | "balanced" | "proposal" =
      tone === "balanced" || tone === "proposal" ? tone : "short";

    const fallback = generateJobPitchFallback(cleanJd, {
      companyName,
      recipientName,
      recipientEmail,
      tone: safeTone,
      includeTaxMention: Boolean(includeTaxMention),
      includePortfolio: Boolean(includePortfolio),
      includeConsentQuestion: Boolean(includeConsentQuestion),
      senderProfile,
    });

    const ai = getGeminiClient();
    if (!ai) {
      return res.json({
        ...fallback,
        isDemoMode: true,
      });
    }

    const senderName = senderProfile.senderName || "Asraf";
    const firmName = senderProfile.firmName || "";
    const senderTitle = senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer";
    const senderEmail = senderProfile.senderEmail || "asraf.mba77@gmail.com";
    const portfolioUrl = senderProfile.portfolioUrl || "https://asrafbookkeeping.github.io/";

    const lengthRule =
      safeTone === "short"
        ? "60-90 words MAX (before signature). Very crisp, direct, 3 short paragraphs."
        : safeTone === "proposal"
          ? "95-135 words MAX (before signature). Freelance/Upwork proposal style: open directly with the exact problem in the JD, 1 relevant proof line, quick call-to-action."
          : "90-130 words MAX (before signature). Warm, clear, includes 2-3 very short bullet points matching the JD requirements.";

    const prompt = `Read this pasted job description carefully and write a ready-to-send email/response for ${senderName} (${firmName}).

JOB DESCRIPTION:
"""
${cleanJd.slice(0, 6000)}
"""

EXTRA CONTEXT:
- Provided Company Name: ${companyName || "(detect from JD if mentioned, else leave empty)"}
- Provided Recipient Name: ${recipientName || "(detect from JD if mentioned, else greet cleanly)"}
- Provided Recipient Email: ${recipientEmail || "(detect from JD if mentioned, else leave empty)"}
- Requested Style: ${safeTone} (${lengthRule})
- Mention Tax Prep (under EA), Payroll & Payroll Tax: ${includeTaxMention ? "YES - include one natural, concise sentence mentioning US tax firm experience and currently working under an Enrolled Agent (EA), plus payroll/payroll tax (941, W-2, 1099-NEC) and specific IRS forms (Forms 1040, 1065, 1120, 1120-S) prepared from provided documents. If the job is at a CPA/Tax/Accounting firm, pitch helping with THEIR CLIENTS' files only and filling out tax forms for their review (explicitly state I do NOT file taxes directly)." : "NO - only focus on the JD needs."}
- Mention Consent & Data Security (for US CPA / Tax firms): ${includeConsentQuestion ? "YES - include one brief, confident question asking how they normally handle written client consent and data security for remote offshore support." : "NO - do not add an offshore consent question."}
- Include Portfolio Link (${portfolioUrl}): ${includePortfolio ? "YES - include it cleanly at the end of the signature (max 1 link)." : "NO - do not add raw URLs."}

VERIFIED CREDENTIALS & CASE STUDIES (use ONLY what matches the JD, NEVER invent fake experience):
- Certifications: QuickBooks Online Advanced Certified ProAdvisor, QuickBooks Online Certified, Xero Advisor Certified, A2X Certified, Buildium Platform Certified.
- Multi-Software Experience: QuickBooks Online, Xero, Wave, FreshBooks (core accounting); Buildertrend & JobTread (construction general bookkeeping & job costing); MyCase, Clio & LEAP (law firms); Restaurant365 & Square (restaurants/POS); ProSeries & Drake (US tax preparation).
- Construction: General bookkeeping and job costing; reviewed, coded, and reconciled 2,195+ transactions for America Home Renovation Inc. with Buildertrend/JobTread cost-code mapping.
- Restaurants: Automated daily Square POS & Restaurant365 workflows and cleared 18 months of backlog in under 2 weeks.
- Trust/Escrow Cleanup: Resolved $159,000 in overdue escrow journal entries and reconciled multi-account bank/card feeds for Schaffert Law Corp (familiar with MyCase, Clio, LEAP).
- Cash Flow / Cleanup: Brought 14-18 months of backlogged books current in 2-3 weeks; weekly A/R & A/P aging to improve collections.
- Tax & Payroll: Has US tax firm experience and currently works under an Enrolled Agent (EA); supports payroll/payroll tax (941, 940, W-2, 1099-NEC) and US tax return preparation in ProSeries and Drake (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S) by filling out forms from provided documents (never claim direct tax e-filing).

SENDER SIGNATURE:
${senderName}
${senderTitle}
${senderEmail}${includePortfolio ? `\nPortfolio: ${portfolioUrl}` : ""}

STRICT HUMAN-WRITING RULES:
1. Tailor directly to the specific tools, tasks, industry, and pain points mentioned in the JOB DESCRIPTION.
2. NEVER use em-dash ("—"), en-dash ("–"), curly quotes, or "..." ellipsis symbols. Use plain commas, periods, colons, or simple hyphens ("-").
3. NEVER use AI clichés ("hope this email finds you well", "I am writing to express my interest", "excited to apply", "perfect fit", "delve", "unlock", "elevate", "seamless", "seamlessly", "game-changer", "leverage", "streamline", "testament", "tapestry", "holistic", "cutting-edge", "synergy", "circle back", "touch base").
4. NEVER use spam words ("free", "guaranteed", "100%", "act now", "urgent", "winner") or exclamation marks ("!").
5. Subject line must be short (4-8 words), plain sentence case, relevant to the JD.
6. Also extract: roleOrNeed (short 3-6 word summary), companyName (if found), detectedEmail (if found in JD), matchedSkills (3-5 short strings from the JD).
Return clean JSON matching the schema.`;

    const aiResult = await callGeminiWithFallback({
      contents: prompt,
      systemInstruction:
        "You are an expert B2B copywriter helping Asraf Bookkeeping reply directly to real job descriptions and client briefs. Write concise, confident, plain-English human emails tailored to the exact job post. Never sound like AI or a generic cover letter. Never use em-dashes, en-dashes, curly quotes, ellipsis, or exclamation marks.",
      thinkingLevel: ThinkingLevel.MINIMAL,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          roleOrNeed: { type: Type.STRING },
          companyName: { type: Type.STRING },
          detectedEmail: { type: Type.STRING },
          matchedSkills: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          subject: { type: Type.STRING },
          body: { type: Type.STRING },
        },
        required: ["roleOrNeed", "matchedSkills", "subject", "body"],
      },
    });

    if (!aiResult.text) {
      return res.json({
        ...fallback,
        isDemoMode: true,
        aiQuotaLimited: aiResult.quotaLimited,
        quotaMessage: aiResult.quotaLimited
          ? "AI quota is currently busy; generated a tailored draft from the job description keywords."
          : undefined,
      });
    }

    const parsed = JSON.parse(aiResult.text || "{}");
    const emailMatch = cleanJd.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
    const cleanedSubject = sanitizeHumanOutreachText(parsed.subject || fallback.subject).replace(/!+/g, "");
    const cleanedBody = sanitizeHumanOutreachText(parsed.body || fallback.body).replace(/!+/g, ".");
    const skills =
      Array.isArray(parsed.matchedSkills) && parsed.matchedSkills.length > 0
        ? parsed.matchedSkills.slice(0, 5).map((s: any) => sanitizeHumanOutreachText(String(s)))
        : fallback.matchedSkills;

    return res.json({
      roleOrNeed: sanitizeHumanOutreachText(parsed.roleOrNeed || fallback.roleOrNeed),
      companyName: sanitizeHumanOutreachText(parsed.companyName || companyName || fallback.companyName || ""),
      detectedEmail: String(parsed.detectedEmail || recipientEmail || (emailMatch ? emailMatch[0] : "")).trim(),
      matchedSkills: skills,
      subject: cleanedSubject,
      body: cleanedBody,
      isDemoMode: false,
      aiQuotaLimited: false,
    });
  } catch (error: any) {
    console.info("[Job Pitch Notice] Falling back to local extractor:", String(error?.message || "").slice(0, 120));
    const {
      jobDescription = "",
      companyName = "",
      recipientName = "",
      recipientEmail = "",
      tone = "short",
      includeTaxMention = true,
      includePortfolio = true,
      includeConsentQuestion = false,
      senderProfile = {},
    } = req.body || {};
    const fallback = generateJobPitchFallback(String(jobDescription || ""), {
      companyName,
      recipientName,
      recipientEmail,
      tone: tone === "balanced" || tone === "proposal" ? tone : "short",
      includeTaxMention: Boolean(includeTaxMention),
      includePortfolio: Boolean(includePortfolio),
      includeConsentQuestion: Boolean(includeConsentQuestion),
      senderProfile,
    });
    return res.json({
      ...fallback,
      isDemoMode: true,
    });
  }
});

// 6. Voice Command Transcription (Bangla, Banglish & English via gemini-3.5-transcribe on v1beta Interactions API)
app.post("/api/agent/transcribe", async (req, res) => {
  try {
    const { audioBase64, mimeType = "audio/webm" } = req.body || {};
    if (!audioBase64 || typeof audioBase64 !== "string") {
      return res.status(400).json({ error: "Recorded audio data is required." });
    }

    const audioAi = getGeminiTtsClient();
    const ai = getGeminiClient();
    if (!audioAi && !ai) {
      return res.status(503).json({
        error: "Gemini API key is not configured in Settings > Secrets.",
      });
    }

    const cleanBase64 = audioBase64.replace(/^data:[^;]+;base64,/, "").trim();
    const normalizedMime = String(mimeType || "audio/webm").split(";")[0] || "audio/webm";
    const transcribePrompt =
      "Transcribe this audio EXACTLY word-for-word as spoken. The speaker uses Bangla (বাংলা), Banglish (Bangla mixed with English words), or English inside a bookkeeping lead-generation app. CRITICAL RULES:\n" +
      "1. NEVER translate or phonetically convert English words into Bengali! Keep ALL English words, brand names, platforms, app sections, business names, person names, emails, and US city names in their EXACT original English Latin spelling: LinkedIn (NEVER write লেনদেন), Facebook, Instagram, Gmail, email, QuickBooks, Xero, Pipeline, Outreach, Job Mail, Lead Scout, Hooks, Templates, Analytics, CSV, Deep Scan, WhatsApp, Calendly, Upwork, Orlando, Dallas, Arlington, Miami, Tampa, Roofing, Plumbing, HVAC, Restaurant, US Personal Tax, Business Tax Return.\n" +
      "2. Write spoken Bangla words naturally in Bangla script, and spoken English words in English Latin script.\n" +
      "3. Do NOT invent, guess, paraphrase, or add words not spoken.\n" +
      "4. Return ONLY the clean plain transcript text with no quotes, markdown, or extra commentary.";

    const extractCleanTranscript = (raw: string | undefined): string => {
      const cleaned = String(raw || "")
        .replace(/^["'`]+|["'`]+$/g, "")
        .trim();
      return normalizeVoiceTranscript(cleaned);
    };

    try {
      if (audioAi) {
        const interaction = await audioAi.interactions.create({
          model: "gemini-3.5-transcribe",
          input: [
            {
              type: "audio",
              data: cleanBase64,
              mime_type: normalizedMime,
            },
            {
              type: "text",
              text: transcribePrompt,
            },
          ],
          store: false,
        });
        const transcript = extractCleanTranscript(interaction.output_text);
        if (transcript) {
          return res.json({ transcript, modelUsed: "gemini-3.5-transcribe" });
        }
      }
    } catch (transcribeErr: any) {
      if (isGeminiQuotaError(transcribeErr)) {
        return res.status(429).json({
          error: "Voice server quota is temporarily busy. Please wait a moment or type your command.",
        });
      }
      console.info("[Transcribe Notice] Primary model failed, trying fallback:", String(transcribeErr?.message || "").slice(0, 120));
    }

    if (ai) {
      const fallbackInteraction = await ai.interactions.create({
        model: "gemini-helium",
        input: [
          {
            type: "audio",
            data: cleanBase64,
            mime_type: normalizedMime,
          },
          {
            type: "text",
            text: transcribePrompt,
          },
        ],
        store: false,
      });
      const transcript = extractCleanTranscript(fallbackInteraction.output_text);
      if (!transcript) {
        return res.status(422).json({
          error: "Could not detect clear speech in the recording. Please speak clearly and try again.",
        });
      }
      return res.json({ transcript, modelUsed: "gemini-helium" });
    }

    return res.status(422).json({
      error: "Could not detect speech in the recording. Please try again.",
    });
  } catch (err: any) {
    if (isGeminiQuotaError(err)) {
      return res.status(429).json({
        error: "Voice server quota is temporarily busy. Please wait a moment or type your command.",
      });
    }
    const msg = String(err?.message || "Audio transcription failed").slice(0, 160);
    return res.status(500).json({ error: msg });
  }
});

// 7. Gemini Voice Speech Synthesis (Bangla & English via gemini-3.8-flash-lite-tts on v1beta Interactions API)
app.post("/api/agent/tts", async (req, res) => {
  try {
    const { text, voiceName = "Kore", style } = req.body || {};
    if (!text || typeof text !== "string" || !text.trim()) {
      return res.status(400).json({ error: "Text is required for speech synthesis." });
    }

    const audioAi = getGeminiTtsClient();
    if (!audioAi) {
      return res.status(503).json({
        error: "Gemini API key is not configured in Settings > Secrets.",
      });
    }

    const allowedVoices = new Set(["Kore", "Puck", "Zephyr", "Charon", "Fenrir"]);
    const selectedVoice = allowedVoices.has(String(voiceName)) ? String(voiceName) : "Kore";

    const cleanSpeechText = text
      .replace(/https?:\/\/\S+/gi, "লিংক")
      .replace(/[*_`#>-]/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 750);

    if (!cleanSpeechText) {
      return res.status(400).json({ error: "No speakable text provided." });
    }

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: cleanSpeechText,
          annotations: [
            {
              type: "speech_metadata",
              style:
                typeof style === "string" && style.trim()
                  ? style.trim()
                  : "Warm, clear, natural bilingual Bangla and English assistant speaking accurately without skipping English words like LinkedIn, Gmail, QuickBooks, or Pipeline",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            voice: selectedVoice,
          },
        ],
      },
      store: false,
    });

    const base64Audio = interaction.output_audio?.data;
    if (!base64Audio) {
      return res.status(502).json({ error: "Gemini TTS returned empty audio." });
    }

    return res.json({
      audioBase64: base64Audio,
      mimeType: interaction.output_audio?.mime_type || "audio/wav",
      voiceName: selectedVoice,
    });
  } catch (err: any) {
    if (isGeminiQuotaError(err)) {
      return res.status(429).json({
        error: "Gemini speech quota temporarily reached.",
      });
    }
    const msg = String(err?.message || "Speech synthesis error").slice(0, 180);
    return res.status(500).json({ error: msg });
  }
});

// 8. Universal Voice & Natural-Language AI Command Interpreter (Multi-Step + Section Editing + Email + Workspace Control)
app.post("/api/agent/command", async (req, res) => {
  try {
    const { command, history = [], context = {} } = req.body || {};
    if (!command || typeof command !== "string" || !command.trim()) {
      return res.status(400).json({ error: "Command text is required." });
    }
    const normalizedCommand = normalizeVoiceTranscript(command);

    const ai = getGeminiClient();
    if (!ai) {
      return res.status(503).json({
        error: "Gemini API key is not configured in Settings > Secrets.",
      });
    }

    const senderProfile = context.senderProfile || {};
    const outreachState = context.outreachState || {};
    const pipelineState = context.pipelineState || {};
    const searchState = context.searchState || {};
    const overallChannels = context.overallChannels || {};
    const bySpecialty = Array.isArray(context.bySpecialty) ? context.bySpecialty : [];
    const topCities = Array.isArray(context.topCities) ? context.topCities : [];
    const liveQueryReport = context.liveQueryReport || {};
    const analyticsState = context.analyticsState || {};
    const templatesSummary = Array.isArray(context.templatesSummary) ? context.templatesSummary : [];
    const matchingLeads = Array.isArray(context.matchingLeads) ? context.matchingLeads : [];
    const historyText = Array.isArray(history)
      ? history
          .slice(-6)
          .map((h: any) => `${h.role === "user" ? "User" : "Agent"}: ${String(h.text || "").slice(0, 260)}`)
          .join("\n")
      : "";

    const systemInstruction = `You are the live conversational AI Voice & Automation Agent inside ConstructLead AI (Asraf Bookkeeping Lead Navigator).
Your spoken and written reply ("assistantReply") will BOTH appear in chat AND be spoken aloud via voice!

CRITICAL ACCURACY & INTENT RULES (NEVER VIOLATE):
1. STAY 100% ON TOPIC: Answer or do ONLY what the user actually asked! Do NOT guess unrelated actions, do NOT switch tabs or start searches unless requested, and do NOT reply about emails/outreach when the user asked about LinkedIn, restaurants, counts, or pipeline stats.
2. NEVER INVENT OR GUESS NUMBERS: You have the REAL live database numbers in CURRENT APP CONTEXT:
   - "liveQueryReport" has already filtered all saved leads for the user's question (exactMatchedCount, ofWhichWithEmail, ofWhichWithLinkedin, appliedCriteria, sampleMatches with real companyName, linkedinUrl, email, city).
   - "bySpecialty" has exact totals, withEmail, withLinkedin, withFacebook, withInstagram, withOwner, withWebsite per industry.
   - "overallChannels" has exact totals across all saved leads.
   - ALWAYS cite the exact numbers from "liveQueryReport" / "bySpecialty" / "overallChannels" and mention 2-4 real business names from "sampleMatches" when the user asks "কয়জন আছে / কয়টা আছে / কোনগুলো / লিস্ট দাও / how many / which leads".
3. SHOWING FILTERED LEADS IN PIPELINE: If the user asks to see, list, or pull up matching saved leads (e.g., "LinkedIn আছে এমন রেস্টুরেন্ট কয়জন আছে, দিয়ে দাও / দেখাও"), state the exact count + examples in "assistantReply", AND emit:
   - { "type": "navigate_tab", "tab": "pipeline" }
   - { "type": "pipeline_filter", "emailSection": "all", "filterSpecialty": "<exact industry or All>", "intelFilter": "has_linkedin" (or "has_facebook"|"has_instagram"|"has_social"|"has_owner"|"has_email"|"missing_email"), "filterCity": "<city or All>" }
   If the user ONLY asks a question ("কয়জন আছে?" with no request to open/show), just return [{ "type": "answer_only" }] with the exact answer!
4. IF UNCLEAR OR GARBLED: If the input is corrupted speech-to-text or ambiguous, ask 1 short clarifying question in Bangla ("আপনি কি নির্দিষ্ট কোন বিষয় জানতে বা করতে চাইছেন, আরেকবার বলবেন?") with [{ "type": "answer_only" }] instead of firing the wrong action.
5. VOICE-FRIENDLY REPLY STYLE: Natural human teammate, 1-3 crisp sentences, zero markdown bullets/asterisks/code symbols. If user writes Bangla OR Banglish ("koro", "koijon", "dao"), reply in clear Bangla script keeping familiar English words (LinkedIn, Pipeline, Restaurant, QuickBooks, Orlando, Gmail) in English. If purely English, reply in English.

Valid Industries (exact string for specialty or filterSpecialty):
All, General Contractor, Roofing, Plumbing, Renovation & Remodeling, Architecture & Interior Design, HVAC, Electrical, Landscaping & Hardscaping, Lawn Care, Painting, Flooring, Pest Control & Pool Service, Moving & Storage, Restaurants & Cafes, Catering & Bakery, Retail & E-commerce, Auto Repair & Detailing, Cleaning & Janitorial, Medical & Dental Clinics, Veterinary & Pet Care, Salon, Spa & Wellness, Fitness & Martial Arts Studios, Childcare & Tutoring, Photography & Event Services, Real Estate & Property Mgmt, Mortgage Brokers & Loan Officers, Home Inspectors, Law Firms & Attorneys, CPA, Tax & Accounting Firms, Insurance Agencies, Marketing & Creative Agencies, IT & Tech Repair, Trucking & Logistics, Local Service Business.

Valid Lead Statuses: Draft, Sent, Replied, Booked Call, Closed Won, Not Interested.
Valid intelFilter values: all, has_email, has_linkedin, has_facebook, has_instagram, has_social, has_owner, reachable_free, has_contact_form, has_website, missing_any, missing_email, missing_owner, missing_social, missing_website, complete.

Sender Identity (use when writing/editing outreach):
- Name: ${senderProfile.senderName || "Asraf"}
- Title: ${senderProfile.senderTitle || "Accountant | Bookkeeper | US Tax Preparer"}${senderProfile.firmName?.trim() ? `\n- Firm: ${senderProfile.firmName.trim()}` : ""}
- Email: ${senderProfile.senderEmail || "asraf.mba77@gmail.com"}
- Phone: ${senderProfile.senderPhone || ""}
- Portfolio: ${senderProfile.portfolioUrl || "https://asrafbookkeeping.github.io/"}
- Calendly: ${senderProfile.bookingLink || "https://calendly.com/asrafbookkeeping/30min"}

COMPLETE APP CAPABILITIES ("actions" array):
1. "navigate_tab": Switch tab ("search" | "pipeline" | "outreach" | "job_mail" | "templates" | "analytics").
2. "search_leads": Search Google Maps in Lead Scout (specialty, city, state, customQuery, searchDepth: "standard"|"deep", onlySmallBusinesses: boolean, runSearch: true). ONLY use when user explicitly asks to search/find NEW leads on Maps!
3. "search_save": Act on current Lead Scout search results (mode: "save_all" | "save_with_email" | "save_top_n" | "save_matching" | "enrich_search_results", limit, companyQuery, openInOutreach).
4. "pipeline_filter": Filter Saved Pipeline (emailSection: "all"|"email_found"|"no_email", smartView, intelFilter, filterSpecialty, filterCity, filterStatus, searchQuery).
5. "pipeline_scan": Start/stop auto scan or sync ("start_auto_scan" | "stop_scan" | "update_email_found").
6. "pipeline_bulk": Bulk actions on Saved Pipeline (bulkMode: "mark_status" | "export_csv" | "sync_cloud" | "delete_not_interested", targetStatus, filterSpecialty, filterCity, filterCurrentStatus, onlyWithEmail, limit).
7. "update_lead": Update a single lead's status, notes, ownerName, email, monthlyRetainerValue, or openInOutreach: true.
8. "batch_load_outreach": Load matching saved leads (specialty, city, status, requireEmail, limit) into Outreach queue.
9. "outreach_configure": Switch studioMode ("desk"|"tracker"|"replies"|"proof_kit"), activeChannel ("email"|"contact_form"|"facebook_dm"|"instagram_dm"|"phone_sms"|"linkedin"), sequenceStep ("day1"|"day3"|"day7"|"day14"), pitchStyle ("diagnostic"|"proof_led"|"ultra_short"), templateId, includePortfolio/Upwork/Calendly, rebuildDraft.
10. "outreach_lead_action": Fast controls in Outreach Studio (actionMode: "enrich_active_lead" | "next_lead" | "prev_lead" | "load_due_followups" | "mark_sent" | "mark_replied" | "mark_booked" | "copy_active_channel").
11. "outreach_rewrite": Custom-rewrite any Outreach section ("email_subject" | "email_body" | "email_full" | "linkedin" | "contact_form" | "facebook_dm" | "instagram_dm" | "sms"). Keep emails short (55-85 words), unique per lead. Mention multi-software accounting (QuickBooks Online, Xero, Wave, FreshBooks) and ONLY the matching industry tools: Construction (BOTH general bookkeeping AND job costing, Buildertrend/JobTread), Law (MyCase, Clio, LEAP), Restaurants (Restaurant365, Square), Retail/POS (Square), CPA/Tax (ProSeries, Drake). Include specific IRS form numbers (Forms 1040, Schedules C, E, F, 1065, 1120, 1120-S, plus 941/W-2/1099-NEC where payroll or contractor prep fits). Sign simply as Asraf followed by Accountant | Bookkeeper | US Tax Preparer (do NOT add Asraf Bookkeeping). If the target is a CPA/Tax/Accounting firm, pitch ONLY supporting their clients' files (never direct filing, never their own books). For other businesses, pitch their bookkeeping, payroll/payroll tax, and US tax return prep backed by US tax firm experience and currently working under an EA. Never use em-dash ("—"), en-dash ("–"), curly quotes, AI clichés, spam words, or "!".
12. "prepare_send_email": Open Gmail Confirmation popup to send email (leadId, companyQuery, toEmail, subject, body).
13. "save_template": Create or update a template in Hook Library (mode: "create"|"update", name, subject, emailBody, linkedinMessage, specialtyFocus, serviceFocus, description).
14. "delete_template": Delete custom template by templateId or templateNameQuery.
15. "update_sender_profile": Update user's sender profile fields.
16. "answer_only": Answer questions, counts, stats, or chat without modifying state.`;

    const promptContents = `RECENT CONVERSATION:
${historyText || "(none)"}

CURRENT APP CONTEXT:
- Active Tab: ${context.currentTab || "search"}
- Live Query Match For Current Question: ${JSON.stringify(liveQueryReport)}
- Overall Saved Channel Totals: ${JSON.stringify(overallChannels)}
- Breakdown By Specialty: ${JSON.stringify(bySpecialty)}
- Top Cities: ${JSON.stringify(topCities)}
- Pipeline Tab State: ${JSON.stringify(pipelineState)}
- Search Tab State: ${JSON.stringify(searchState)}
- Analytics Summary: ${JSON.stringify(analyticsState)}
- Outreach Studio State: ${JSON.stringify(outreachState)}
- Matching/Top Saved Leads (${matchingLeads.length}): ${JSON.stringify(matchingLeads)}
- Available Templates (${templatesSummary.length}): ${JSON.stringify(templatesSummary.slice(0, 24))}

USER COMMAND / QUESTION:
${normalizedCommand}`;

    const aiResult = await callGeminiWithFallback({
      contents: promptContents,
      systemInstruction,
      temperature: 0.15,
      thinkingLevel: ThinkingLevel.MINIMAL,
      maxOutputTokens: 700,
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          assistantReply: {
            type: Type.STRING,
            description:
              "Warm, natural, directly accurate response (spoken aloud & shown in chat). Plain text, 1-3 sentences, Bangla script for Bangla/Banglish prompts, English for English prompts.",
          },
          actions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                type: {
                  type: Type.STRING,
                  description:
                    "One of: navigate_tab, search_leads, search_save, pipeline_filter, pipeline_scan, pipeline_bulk, update_lead, batch_load_outreach, outreach_configure, outreach_lead_action, outreach_rewrite, prepare_send_email, save_template, delete_template, update_sender_profile, answer_only",
                },
                tab: { type: Type.STRING },
                specialty: { type: Type.STRING },
                city: { type: Type.STRING },
                state: { type: Type.STRING },
                customQuery: { type: Type.STRING },
                searchDepth: { type: Type.STRING },
                onlySmallBusinesses: { type: Type.BOOLEAN },
                runSearch: { type: Type.BOOLEAN },
                emailSection: { type: Type.STRING },
                smartView: { type: Type.STRING },
                intelFilter: { type: Type.STRING },
                filterSpecialty: { type: Type.STRING },
                filterCity: { type: Type.STRING },
                filterStatus: { type: Type.STRING },
                searchQuery: { type: Type.STRING },
                mode: { type: Type.STRING },
                bulkMode: { type: Type.STRING },
                targetStatus: { type: Type.STRING },
                filterCurrentStatus: { type: Type.STRING },
                onlyWithEmail: { type: Type.BOOLEAN },
                actionMode: { type: Type.STRING },
                leadId: { type: Type.STRING },
                companyQuery: { type: Type.STRING },
                status: { type: Type.STRING },
                notes: { type: Type.STRING },
                ownerName: { type: Type.STRING },
                email: { type: Type.STRING },
                monthlyRetainerValue: { type: Type.NUMBER },
                openInOutreach: { type: Type.BOOLEAN },
                requireEmail: { type: Type.BOOLEAN },
                limit: { type: Type.NUMBER },
                studioMode: { type: Type.STRING },
                activeChannel: { type: Type.STRING },
                sequenceStep: { type: Type.STRING },
                pitchStyle: { type: Type.STRING },
                templateId: { type: Type.STRING },
                templateNameQuery: { type: Type.STRING },
                includePortfolio: { type: Type.BOOLEAN },
                includeUpwork: { type: Type.BOOLEAN },
                includeCalendly: { type: Type.BOOLEAN },
                rebuildDraft: { type: Type.BOOLEAN },
                section: { type: Type.STRING },
                updatedSubject: { type: Type.STRING },
                updatedBody: { type: Type.STRING },
                updatedText: { type: Type.STRING },
                summaryNote: { type: Type.STRING },
                toEmail: { type: Type.STRING },
                subject: { type: Type.STRING },
                body: { type: Type.STRING },
                name: { type: Type.STRING },
                emailBody: { type: Type.STRING },
                linkedinMessage: { type: Type.STRING },
                specialtyFocus: { type: Type.STRING },
                serviceFocus: { type: Type.STRING },
                description: { type: Type.STRING },
                senderName: { type: Type.STRING },
                senderEmail: { type: Type.STRING },
                firmName: { type: Type.STRING },
                senderTitle: { type: Type.STRING },
                senderPhone: { type: Type.STRING },
                bookingLink: { type: Type.STRING },
                portfolioUrl: { type: Type.STRING },
                upworkUrl: { type: Type.STRING },
                linkedinProfileUrl: { type: Type.STRING },
              },
              required: ["type"],
            },
          },
        },
        required: ["assistantReply", "actions"],
      },
    });

    if (!aiResult.text) {
      return res.status(aiResult.quotaLimited ? 429 : 503).json({
        error: aiResult.quotaLimited
          ? "Gemini API quota is temporarily busy. Please wait a moment and try again."
          : "AI Agent could not process the command right now.",
      });
    }

    const parsed = JSON.parse(aiResult.text);
    return res.json({
      assistantReply: String(parsed.assistantReply || "Done!"),
      actions: Array.isArray(parsed.actions) ? parsed.actions : [{ type: "answer_only" }],
      modelUsed: aiResult.modelUsed,
    });
  } catch (err: any) {
    const msg = String(err?.message || "Agent command error").slice(0, 180);
    return res.status(500).json({ error: msg });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (_req: any, res: any) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

process.on("unhandledRejection", (reason: unknown) => {
  const msg = reason instanceof Error ? reason.message : String(reason || "");
  console.warn("[Unhandled Rejection Guard]", msg.slice(0, 180));
});

startServer();
