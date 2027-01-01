import React, { useState, useMemo, useRef, useEffect, useCallback } from "react";
import { useMapsLibrary } from "@vis.gl/react-google-maps";
import {
  Lead,
  ConstructionSpecialty,
  ServiceOffering,
  INDUSTRY_GROUPS,
  LeadStatus,
} from "../types";
import { US_STATES, getStateLocation, generateVerificationLinks } from "../data/usLocations";
import { getNewBusinessRating, sortLeadsByMode, LeadSortOption } from "../utils/leadRanking";
import { filterToSmallBusinesses } from "../utils/chainFilter";
import {
  isRealOwnerName,
  hasLeadEmail,
  hasLeadSocial,
  isLeadMissingAnyIntel,
} from "../utils/leadIntel";
import {
  BatchUpdateResult,
  persistDiscoveredEmailLeads,
} from "../contexts/FirebaseContext";
import { getDirectoryLabel } from "../utils/outreachChannels";
import { AgentController } from "../utils/agentTypes";
import LeadMapPanel from "./LeadMapPanel";
import {
  Search,
  MapPin,
  Loader2,
  Sparkles,
  Star,
  Check,
  AlertCircle,
  Phone,
  Mail,
  Globe,
  ExternalLink,
  ChevronDown,
  Copy,
  Navigation,
  UserSearch,
  Map as MapIcon,
  List,
  Building2,
  RefreshCw,
} from "lucide-react";

interface LeadSearchProps {
  onSaveLead: (lead: Lead) => void;
  onSaveLeadsBatch: (leads: Lead[]) => Promise<number>;
  onSyncEnrichedSavedLead?: (lead: Lead) => Promise<void>;
  onBatchSyncEnrichedSavedLeads?: (leads: Lead[]) => Promise<BatchUpdateResult>;
  onCollectedLeadsUpdate?: (emailLeads: Lead[]) => void;
  savedLeadIds: Set<string>;
  emailedLeadIds?: Set<string>;
  onStartCampaign: (lead: Lead) => void;
  onStartBulkCampaign: (leads: Lead[]) => void;
  mapsApiReady: boolean;
  defaultServiceFocus?: string;
  agentControllerRef?: React.MutableRefObject<AgentController>;
}

const STATE_CENTERS: Record<string, { lat: number; lng: number }> = {
  TX: { lat: 30.2672, lng: -97.7431 },
  FL: { lat: 28.5383, lng: -81.3792 },
  CA: { lat: 34.0522, lng: -118.2437 },
  NY: { lat: 40.7128, lng: -74.006 },
  IL: { lat: 41.8781, lng: -87.6298 },
  GA: { lat: 33.749, lng: -84.388 },
  NC: { lat: 35.2271, lng: -80.8431 },
  WA: { lat: 47.6062, lng: -122.3321 },
  AZ: { lat: 33.4484, lng: -112.074 },
  CO: { lat: 39.7392, lng: -104.9903 },
};

function buildClientMapsQuery(specialty: string, city: string, state: string, customQuery: string): string {
  if (customQuery.trim()) return customQuery.trim();
  const loc = `${city}, ${state}, USA`;
  switch (specialty) {
    case "All":
      return `small business restaurant cafe auto repair cleaning contractor in ${loc}`;
    case "Restaurants & Cafes":
      return `restaurants cafes diners in ${loc}`;
    case "Catering & Bakery":
      return `catering bakery pastry shop in ${loc}`;
    case "Retail & E-commerce":
      return `retail store boutique shop in ${loc}`;
    case "Auto Repair & Detailing":
      return `auto repair mechanic car detailing in ${loc}`;
    case "Cleaning & Janitorial":
      return `commercial cleaning janitorial maid service in ${loc}`;
    case "Medical & Dental Clinics":
      return `dental office medical clinic chiropractor in ${loc}`;
    case "Salon, Spa & Wellness":
      return `hair salon med spa wellness clinic in ${loc}`;
    case "Real Estate & Property Mgmt":
      return `independent property management real estate brokerage in ${loc}`;
    case "Mortgage Brokers & Loan Officers":
      return `independent mortgage broker home loan officer in ${loc}`;
    case "Home Inspectors":
      return `independent home inspector property inspection in ${loc}`;
    case "Law Firms & Attorneys":
      return `small law firm attorney legal office in ${loc}`;
    case "CPA, Tax & Accounting Firms":
      return `independent CPA firm tax preparer accounting office in ${loc}`;
    case "Insurance Agencies":
      return `independent insurance agency local broker in ${loc}`;
    case "Marketing & Creative Agencies":
      return `boutique digital marketing creative print agency in ${loc}`;
    case "IT & Tech Repair":
      return `small IT support MSP computer repair shop in ${loc}`;
    case "Veterinary & Pet Care":
      return `independent veterinary clinic pet grooming boarding in ${loc}`;
    case "Fitness & Martial Arts Studios":
      return `independent fitness yoga pilates martial arts studio in ${loc}`;
    case "Childcare & Tutoring":
      return `independent preschool daycare tutoring center in ${loc}`;
    case "Photography & Event Services":
      return `local wedding photographer event planner florist in ${loc}`;
    case "Architecture & Interior Design":
      return `boutique architecture firm interior design studio in ${loc}`;
    case "Pest Control & Pool Service":
      return `local pest control pool cleaning service in ${loc}`;
    case "Moving & Storage":
      return `local moving company movers in ${loc}`;
    case "Trucking & Logistics":
      return `small trucking freight logistics company in ${loc}`;
    case "Local Service Business":
      return `local independent service business repair maintenance in ${loc}`;
    default:
      return `${specialty} contractor in ${loc}`;
  }
}

type DirectorySourceType =
  | "auto"
  | "maps"
  | "dandb"
  | "wheree"
  | "mapquest"
  | "bbb"
  | "yelp"
  | "yellowpages"
  | "zillow"
  | "coldwell"
  | "realtor"
  | "houzz"
  | "angi"
  | "doordash"
  | "opentable"
  | "immirail"
  | "ailalawyer";

function LeadSearch({
  onSaveLead,
  onSaveLeadsBatch,
  onSyncEnrichedSavedLead,
  onBatchSyncEnrichedSavedLeads,
  onCollectedLeadsUpdate,
  savedLeadIds,
  emailedLeadIds,
  onStartCampaign,
  onStartBulkCampaign,
  mapsApiReady,
  defaultServiceFocus,
  agentControllerRef,
}: LeadSearchProps) {
  const placesLib = useMapsLibrary("places");

  const [specialty, setSpecialty] = useState<string>("All");
  const [directorySource, setDirectorySource] = useState<DirectorySourceType>("auto");
  const [serviceFocus, setServiceFocus] = useState<string>(
    defaultServiceFocus || ServiceOffering.FULL_SUITE
  );
  const [state, setState] = useState<string>("FL");
  const [city, setCity] = useState<string>("Orlando");
  const [customQuery, setCustomQuery] = useState<string>("");
  const [minRating, setMinRating] = useState<number>(0);
  const [openNow, setOpenNow] = useState<boolean>(false);

  const [isCityDropdownOpen, setIsCityDropdownOpen] = useState<boolean>(false);
  const [citySearchFilter, setCitySearchFilter] = useState<string>("");
  const [isCustomCityInput, setIsCustomCityInput] = useState<boolean>(false);

  const [employeeCountMin, setEmployeeCountMin] = useState<number>(3);
  const [employeeCountMax, setEmployeeCountMax] = useState<number>(30);
  const [revenueRange, setRevenueRange] = useState<string>("All");
  const [bookkeepingSystem, setBookkeepingSystem] = useState<string>("All");

  const [searchDepth, setSearchDepth] = useState<"standard" | "deep">("standard");
  const [sortBy, setSortBy] = useState<LeadSortOption>("newest_first");
  const [autoEnrichTop, setAutoEnrichTop] = useState<boolean>(true);
  const [onlySmallBusinesses, setOnlySmallBusinesses] = useState<boolean>(true);
  const [hideAlreadySaved, setHideAlreadySaved] = useState<boolean>(true);
  const [excludedChainsCount, setExcludedChainsCount] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [loadingZone, setLoadingZone] = useState<boolean>(false);
  const [scanProgress, setScanProgress] = useState<string | null>(null);
  const [enrichingIds, setEnrichingIds] = useState<Record<string, boolean>>({});
  const [batchEnriching, setBatchEnriching] = useState<boolean>(false);
  const [autoScanRunning, setAutoScanRunning] = useState<boolean>(false);
  const [autoEnrichStatus, setAutoEnrichStatus] = useState<{
    running: boolean;
    done: number;
    total: number;
    ownersFound: number;
    emailsFound: number;
    socialsFound: number;
    stopped?: boolean;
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
  const [leads, setLeads] = useState<Lead[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | null>(null);
  const [currentZoneIndex, setCurrentZoneIndex] = useState<number>(0);
  const [hasMoreZones, setHasMoreZones] = useState<boolean>(true);
  const [cityCenter, setCityCenter] = useState<{ lat: number; lng: number } | null>(null);
  const [checkedLeadIds, setCheckedLeadIds] = useState<Set<string>>(new Set());
  const [sessionRevealedIds, setSessionRevealedIds] = useState<Set<string>>(new Set());
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [savingBatch, setSavingBatch] = useState<boolean>(false);

  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [quotaFallbackNotice, setQuotaFallbackNotice] = useState<string | null>(null);
  const [resultFilter, setResultFilter] = useState<
    | "all"
    | "new_only"
    | "has_website"
    | "has_email"
    | "has_phone"
    | "missing_any"
    | "missing_email"
    | "missing_owner"
    | "missing_social"
  >("all");
  const [hasSearched, setHasSearched] = useState<boolean>(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [providerStatus, setProviderStatus] = useState<{
    rocketreach: boolean;
    apollo: boolean;
    gemini: boolean;
  } | null>(null);

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [hoveredLeadId, setHoveredLeadId] = useState<string | null>(null);
  const [mobileView, setMobileView] = useState<"list" | "map">("list");
  const [visibleResultCount, setVisibleResultCount] = useState<number>(50);

  const cityDropdownRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const cancelScanRef = useRef<boolean>(false);
  const cancelAutoEnrichRef = useRef<boolean>(false);
  const searchGenerationRef = useRef<number>(0);
  const [agentSearchNonce, setAgentSearchNonce] = useState<number>(0);

  useEffect(() => {
    return () => {
      cancelScanRef.current = true;
      cancelAutoEnrichRef.current = true;
      searchGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    setVisibleResultCount(50);
  }, [resultFilter, sortBy, hideAlreadySaved]);

  useEffect(() => {
    const emailLeads = leads.filter((l) => hasLeadEmail(l));
    if (emailLeads.length > 0) {
      persistDiscoveredEmailLeads(emailLeads);
    }
    onCollectedLeadsUpdate?.(emailLeads);
  }, [leads, onCollectedLeadsUpdate]);

  useEffect(() => {
    fetch("/api/enrichment-providers")
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => d && setProviderStatus(d))
      .catch(() => {});
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (cityDropdownRef.current && !cityDropdownRef.current.contains(event.target as Node)) {
        setIsCityDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const currentStateObj = useMemo(() => getStateLocation(state), [state]);

  const filteredCities = useMemo(() => {
    if (!citySearchFilter.trim()) return currentStateObj.cities;
    return currentStateObj.cities.filter((c) =>
      c.toLowerCase().includes(citySearchFilter.toLowerCase())
    );
  }, [currentStateObj, citySearchFilter]);

  const defaultCenter = useMemo(
    () => STATE_CENTERS[state] || { lat: 39.8283, lng: -98.5795 },
    [state]
  );

  const sortedLeads = useMemo(
    () => sortLeadsByMode(leads, sortBy),
    [leads, sortBy]
  );

  const smallFilteredLeads = useMemo(() => {
    if (
      !onlySmallBusinesses ||
      directorySource === "coldwell" ||
      directorySource === "zillow" ||
      directorySource === "realtor"
    ) {
      return sortedLeads;
    }
    return filterToSmallBusinesses(sortedLeads, 5).smallBusinesses;
  }, [sortedLeads, onlySmallBusinesses, directorySource]);

  const isLeadAlreadySaved = useCallback(
    (lead: Lead): boolean => {
      if (savedLeadIds.has(lead.id)) return true;
      if (lead.placeId) {
        const gmpId = `gmp_${lead.placeId.replace(/[^a-zA-Z0-9_-]/g, "_")}`;
        if (savedLeadIds.has(gmpId)) return true;
      }
      return false;
    },
    [savedLeadIds]
  );

  const totalFoundCount = smallFilteredLeads.length;

  const alreadySavedCount = useMemo(
    () => smallFilteredLeads.filter((l) => isLeadAlreadySaved(l)).length,
    [smallFilteredLeads, isLeadAlreadySaved]
  );

  const unsavedCount = Math.max(0, totalFoundCount - alreadySavedCount);

  const activeSearchLeads = useMemo(
    () =>
      hideAlreadySaved
        ? smallFilteredLeads.filter((l) => !isLeadAlreadySaved(l) || sessionRevealedIds.has(l.id))
        : smallFilteredLeads,
    [smallFilteredLeads, hideAlreadySaved, isLeadAlreadySaved, sessionRevealedIds]
  );

  const filterCounts = useMemo(() => {
    let newOnly = 0;
    let hasWebsite = 0;
    let hasEmail = 0;
    let hasPhone = 0;
    let missingAny = 0;
    let missingEmail = 0;
    let missingOwner = 0;
    let missingSocial = 0;
    activeSearchLeads.forEach((l) => {
      if ((l.userRatingCount ?? 0) <= 35) newOnly += 1;
      if (Boolean(l.website)) hasWebsite += 1;
      if (hasLeadEmail(l)) hasEmail += 1;
      else missingEmail += 1;
      if (!isRealOwnerName(l.ownerName)) missingOwner += 1;
      if (!hasLeadSocial(l)) missingSocial += 1;
      if (isLeadMissingAnyIntel(l)) missingAny += 1;
      if (Boolean(l.phone)) hasPhone += 1;
    });
    return {
      all: activeSearchLeads.length,
      newOnly,
      hasWebsite,
      hasEmail,
      hasPhone,
      missingAny,
      missingEmail,
      missingOwner,
      missingSocial,
    };
  }, [activeSearchLeads]);

  const displayedLeads = useMemo(() => {
    if (resultFilter === "new_only") {
      return activeSearchLeads.filter((l) => (l.userRatingCount ?? 0) <= 35);
    }
    if (resultFilter === "has_website") {
      return activeSearchLeads.filter((l) => Boolean(l.website));
    }
    if (resultFilter === "has_email") {
      return activeSearchLeads.filter((l) => hasLeadEmail(l));
    }
    if (resultFilter === "has_phone") {
      return activeSearchLeads.filter((l) => Boolean(l.phone));
    }
    if (resultFilter === "missing_any") {
      return activeSearchLeads.filter((l) => isLeadMissingAnyIntel(l));
    }
    if (resultFilter === "missing_email") {
      return activeSearchLeads.filter((l) => !hasLeadEmail(l));
    }
    if (resultFilter === "missing_owner") {
      return activeSearchLeads.filter((l) => !isRealOwnerName(l.ownerName));
    }
    if (resultFilter === "missing_social") {
      return activeSearchLeads.filter((l) => !hasLeadSocial(l));
    }
    return activeSearchLeads;
  }, [activeSearchLeads, resultFilter]);

  const enrichPool = useMemo(() => {
    if (checkedLeadIds.size > 0) {
      return displayedLeads.filter((l) => checkedLeadIds.has(l.id));
    }
    return displayedLeads;
  }, [displayedLeads, checkedLeadIds]);

  const pendingEnrichPool = useMemo(
    () => enrichPool.filter((l) => !processedEnrichIds.has(l.id)),
    [enrichPool, processedEnrichIds]
  );

  const nextEnrichBatchTargets = useMemo(
    () => (pendingEnrichPool.length > 0 ? pendingEnrichPool : enrichPool).slice(0, 10),
    [pendingEnrichPool, enrichPool]
  );

  const handleStateChange = (newStateCode: string) => {
    setState(newStateCode);
    const newSt = getStateLocation(newStateCode);
    if (newSt.cities && newSt.cities.length > 0) {
      setCity(newSt.cities[0]);
    }
    setCitySearchFilter("");
    setIsCustomCityInput(false);
  };

  const handleDirectorySourceChange = (nextSource: DirectorySourceType) => {
    setDirectorySource(nextSource);
    if (nextSource === "doordash" || nextSource === "opentable") {
      if (
        specialty !== ConstructionSpecialty.RESTAURANTS &&
        specialty !== ConstructionSpecialty.CATERING_BAKERY
      ) {
        setSpecialty(ConstructionSpecialty.RESTAURANTS);
      }
      setServiceFocus(ServiceOffering.POS_ECOM_SYNC);
    } else if (nextSource === "immirail" || nextSource === "ailalawyer") {
      setSpecialty(ConstructionSpecialty.LAW_FIRM);
      setServiceFocus(ServiceOffering.TRUST_IOLTA_ESCROW);
    } else if (nextSource === "zillow" || nextSource === "coldwell" || nextSource === "realtor") {
      if (
        specialty !== ConstructionSpecialty.REAL_ESTATE &&
        specialty !== ConstructionSpecialty.MORTGAGE_BROKERS &&
        specialty !== ConstructionSpecialty.HOME_INSPECTORS
      ) {
        setSpecialty(ConstructionSpecialty.REAL_ESTATE);
      }
      setServiceFocus(ServiceOffering.TRUST_IOLTA_ESCROW);
    } else if (nextSource === "houzz" || nextSource === "angi") {
      if (
        specialty === "All" ||
        specialty === ConstructionSpecialty.RESTAURANTS ||
        specialty === ConstructionSpecialty.LAW_FIRM ||
        specialty === ConstructionSpecialty.REAL_ESTATE ||
        specialty === ConstructionSpecialty.INSURANCE_AGENCIES
      ) {
        setSpecialty(nextSource === "houzz" ? ConstructionSpecialty.ARCHITECTURE_DESIGN : ConstructionSpecialty.RENOVATION);
      }
      setServiceFocus(ServiceOffering.CONSTRUCTION_JOB_COSTING);
    }
  };

  // Client-side Places JS SDK fallback if server has no key env var
  const searchViaClientPlacesSdk = async (
    queryText: string,
    centerBias?: { lat: number; lng: number }
  ): Promise<Lead[]> => {
    if (!placesLib?.Place) {
      throw new Error("Google Maps Places library is still loading. Please try again in a moment.");
    }

    const request: google.maps.places.SearchByTextRequest = {
      textQuery: queryText,
      fields: [
        "id",
        "displayName",
        "formattedAddress",
        "location",
        "nationalPhoneNumber",
        "websiteURI",
        "googleMapsURI",
        "rating",
        "userRatingCount",
        "businessStatus",
        "primaryTypeDisplayName",
      ],
      language: "en",
      region: "us",
      maxResultCount: 20,
      ...(minRating > 0 ? { minRating } : {}),
      ...(openNow ? { isOpenNow: true } : {}),
      ...(centerBias
        ? {
            locationBias: {
              center: centerBias,
              radius: 45000,
            },
          }
        : {}),
    };

    const { places } = await placesLib.Place.searchByText(request);
    if (!places || places.length === 0) return [];

    const inferClientSpecialty = (rawLabel: string): ConstructionSpecialty => {
      if (specialty !== "All") return specialty as ConstructionSpecialty;
      const text = rawLabel.toLowerCase();
      if (/architect|interior design|design studio|staging/.test(text))
        return ConstructionSpecialty.ARCHITECTURE_DESIGN;
      if (/pest|termite|exterminat|pool service|pool clean|tree service/.test(text))
        return ConstructionSpecialty.PEST_POOL_SERVICE;
      if (/moving|mover|relocation|storage/.test(text))
        return ConstructionSpecialty.MOVING_STORAGE;
      if (/mortgage|loan officer|home loan|lending/.test(text))
        return ConstructionSpecialty.MORTGAGE_BROKERS;
      if (/home inspect|property inspect/.test(text))
        return ConstructionSpecialty.HOME_INSPECTORS;
      if (/insurance|underwrit/.test(text))
        return ConstructionSpecialty.INSURANCE_AGENCIES;
      if (/marketing|advertising|creative|seo|branding|pr agency|print shop/.test(text))
        return ConstructionSpecialty.MARKETING_CREATIVE;
      if (/it service|msp|tech repair|computer repair|phone repair|managed it/.test(text))
        return ConstructionSpecialty.IT_TECH_REPAIR;
      if (/vet|veterinar|pet|groom|kennel|dog/.test(text))
        return ConstructionSpecialty.VETERINARY_PET;
      if (/fitness|gym|yoga|pilates|martial arts|crossfit|boxing/.test(text))
        return ConstructionSpecialty.FITNESS_STUDIOS;
      if (/childcare|daycare|preschool|tutor|learning center|montessori/.test(text))
        return ConstructionSpecialty.CHILDCARE_TUTORING;
      if (/photo|videograph|wedding|event plan|florist/.test(text))
        return ConstructionSpecialty.EVENT_PHOTOGRAPHY;
      if (/roof/.test(text)) return ConstructionSpecialty.ROOFING;
      if (/hvac|air conditioning|heating/.test(text)) return ConstructionSpecialty.HVAC;
      if (/plumb/.test(text)) return ConstructionSpecialty.PLUMBING;
      if (/electri/.test(text)) return ConstructionSpecialty.ELECTRICAL;
      if (/remodel|renovat|kitchen|bath/.test(text)) return ConstructionSpecialty.RENOVATION;
      if (/landscap|hardscap/.test(text)) return ConstructionSpecialty.LANDSCAPING;
      if (/lawn|turf|mowing/.test(text)) return ConstructionSpecialty.LAWN_CARE;
      if (/paint|coating/.test(text)) return ConstructionSpecialty.PAINTING;
      if (/floor|carpet|tile|hardwood/.test(text)) return ConstructionSpecialty.FLOORING;
      if (/clean|janitor|maid/.test(text)) return ConstructionSpecialty.CLEANING_JANITORIAL;
      if (/contractor|construct|builder/.test(text)) return ConstructionSpecialty.GENERAL_CONTRACTOR;
      if (/restaurant|cafe|coffee|bistro|pizza|grill|taco|sushi|diner|bar/.test(text))
        return ConstructionSpecialty.RESTAURANTS;
      if (/bakery|cater|pastry/.test(text)) return ConstructionSpecialty.CATERING_BAKERY;
      if (/auto|mechanic|car repair|detailing|tire|body shop/.test(text))
        return ConstructionSpecialty.AUTO_REPAIR;
      if (/dental|dentist|clinic|medical|chiro|health|therapy|doctor/.test(text))
        return ConstructionSpecialty.MEDICAL_DENTAL;
      if (/law|attorney|legal|esquire/.test(text)) return ConstructionSpecialty.LAW_FIRM;
      if (/real estate|property|realty/.test(text)) return ConstructionSpecialty.REAL_ESTATE;
      if (/salon|spa|barber|beauty|wellness/.test(text)) return ConstructionSpecialty.SALON_SPA;
      if (/truck|freight|logistics|hauling/.test(text)) return ConstructionSpecialty.TRUCKING_LOGISTICS;
      if (/store|shop|retail|boutique|market/.test(text)) return ConstructionSpecialty.RETAIL_ECOM;
      return ConstructionSpecialty.LOCAL_SERVICE;
    };

    const getClientPainPoints = (spec: ConstructionSpecialty): string[] => {
      if (spec === ConstructionSpecialty.RESTAURANTS || spec === ConstructionSpecialty.CATERING_BAKERY) {
        return [
          "Daily Toast/Square/Clover POS deposits & delivery app payouts not reconciling in QuickBooks",
          "Separating merchant fees, discounts, and tips cleanly from gross sales",
          "Tracking weekly food & beverage COGS and clean month-end P&L statements",
        ];
      }
      if (spec === ConstructionSpecialty.LAW_FIRM) {
        return [
          "Reconciling IOLTA client trust / escrow accounts cleanly inside QuickBooks Online",
          "Separating client retainer advances from earned legal fees across bank & card feeds",
          "Clean monthly A/P vendor tracking and A/R client billing aging reports",
        ];
      }
      if (
        spec === ConstructionSpecialty.INSURANCE_AGENCIES ||
        spec === ConstructionSpecialty.MORTGAGE_BROKERS
      ) {
        return [
          "Reconciling carrier commission statements, broker splits & trust/escrow accounts in QBO",
          "Tracking producer payouts, licensing renewals & monthly recurring revenue cleanly",
          "Delivering clean month-end P&L and cash flow statements without owner late-night work",
        ];
      }
      if (
        spec === ConstructionSpecialty.ARCHITECTURE_DESIGN ||
        spec === ConstructionSpecialty.MARKETING_CREATIVE
      ) {
        return [
          "Tracking client retainers, project billable hours & pass-through vendor/material costs in QBO",
          "Separating client deposits from earned project revenue for accurate monthly margins",
          "Weekly A/R invoice follow-ups and A/P contractor payout tracking",
        ];
      }
      if (
        spec === ConstructionSpecialty.FITNESS_STUDIOS ||
        spec === ConstructionSpecialty.VETERINARY_PET ||
        spec === ConstructionSpecialty.CHILDCARE_TUTORING ||
        spec === ConstructionSpecialty.EVENT_PHOTOGRAPHY
      ) {
        return [
          "Reconciling Mindbody/Square/Stripe recurring memberships, class packs & tuition deposits in QBO",
          "Tracking payroll, instructor/staff splits, and supply expenses cleanly each month",
          "Catching up uncategorized card charges and keeping monthly P&L reports crystal clear",
        ];
      }
      if (
        spec === ConstructionSpecialty.GENERAL_CONTRACTOR ||
        spec === ConstructionSpecialty.ROOFING ||
        spec === ConstructionSpecialty.HVAC ||
        spec === ConstructionSpecialty.PLUMBING ||
        spec === ConstructionSpecialty.ELECTRICAL ||
        spec === ConstructionSpecialty.RENOVATION ||
        spec === ConstructionSpecialty.PAINTING ||
        spec === ConstructionSpecialty.FLOORING ||
        spec === ConstructionSpecialty.PEST_POOL_SERVICE ||
        spec === ConstructionSpecialty.MOVING_STORAGE
      ) {
        return [
          "Tracking direct labor, materials, and subcontractor payouts per job in QuickBooks Online",
          "Cleaning up uncategorized bank/credit card transactions and messy cost codes",
          "Weekly A/P vendor bills, progress billing, and A/R open invoice tracking",
        ];
      }
      return [
        "Reconciling monthly bank, credit card & POS feeds cleanly inside QuickBooks Online",
        "Catching up uncategorized transactions, messy chart of accounts, and clearing balances",
        "Organizing weekly A/P vendor bills and A/R customer collections for cash flow clarity",
      ];
    };

    return places
      .filter((p) => p.businessStatus !== "CLOSED_PERMANENTLY")
      .map((p) => {
        const companyName = p.displayName || "Verified Business";
        const address = p.formattedAddress || `${city}, ${state}`;
        const placeId = p.id || "";
        const cleanId = `gmp_${placeId.replace(/[^a-zA-Z0-9_-]/g, "_") || Date.now()}`;
        const vLinks = generateVerificationLinks(companyName, city, state);
        const inferredSpec = inferClientSpecialty(
          `${companyName} ${p.primaryTypeDisplayName || ""}`
        );

        return {
          id: cleanId,
          placeId,
          companyName,
          ownerName: "Lookup Owner / Principal",
          ownerTitle: "Owner / Managing Member",
          email: "",
          phone: p.nationalPhoneNumber || "",
          website: p.websiteURI || "",
          address,
          googleMapsUrl: p.googleMapsURI || vLinks.googleMaps,
          directoryUrl: state === "FL" ? currentStateObj.registryUrl : vLinks.yelp,
          location: p.location
            ? { lat: p.location.lat(), lng: p.location.lng() }
            : undefined,
          rating: typeof p.rating === "number" ? p.rating : undefined,
          userRatingCount: typeof p.userRatingCount === "number" ? p.userRatingCount : undefined,
          primaryTypeDisplayName: p.primaryTypeDisplayName || inferredSpec,
          isVerified: true,
          verifiedSources: ["Google Maps Platform (Live)", currentStateObj.registryName],
          city,
          state,
          specialty: inferredSpec,
          serviceFocus,
          employeeCount: employeeCountMin,
          estimatedRevenue: revenueRange === "All" ? "$500k - $1.5M" : revenueRange,
          bookkeepingSystem:
            bookkeepingSystem === "All" ? "QuickBooks Online" : bookkeepingSystem,
          painPoints: getClientPainPoints(inferredSpec),
          saved: false,
          status: LeadStatus.DRAFT,
          createdAt: new Date().toISOString(),
        };
      });
  };

  const isStaticHost = () =>
    typeof window !== "undefined" &&
    window.location.hostname.toLowerCase().endsWith("github.io");

  const readJsonResponse = async <T = any>(
    response: Response,
    featureName: string
  ): Promise<T> => {
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    const rawText = await response.text();
    const trimmed = rawText.trim();
    const looksLikeHtml =
      contentType.includes("text/html") ||
      trimmed.startsWith("<!DOCTYPE") ||
      trimmed.startsWith("<!doctype") ||
      trimmed.startsWith("<html");

    if (looksLikeHtml || !trimmed) {
      if (isStaticHost()) {
        throw new Error(
          `${featureName} needs the backend server, which is not available on GitHub Pages. Open the main app link to search or enrich leads; once saved, they sync here automatically.`
        );
      }
      throw new Error(
        `${featureName} server returned an unexpected page (HTTP ${response.status}). Please wait a few seconds and try again.`
      );
    }

    try {
      return JSON.parse(trimmed) as T;
    } catch {
      throw new Error(
        `${featureName} received an invalid response (HTTP ${response.status}). Please try again in a moment.`
      );
    }
  };

  const fetchSearchZone = async (params: {
    pageToken?: string;
    locationBias?: { lat: number; lng: number };
    zoneIndex?: number;
    centerOverride?: { lat: number; lng: number } | null;
    autoPaginate?: boolean;
  }) => {
    const response = await fetch("/api/leads/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        specialty,
        directorySource,
        serviceFocus,
        city,
        state,
        customQuery,
        locationBias: params.locationBias || null,
        minRating,
        openNow,
        sortBy,
        pageToken: params.pageToken || "",
        zoneIndex: params.zoneIndex ?? 0,
        cityCenter: params.centerOverride ?? null,
        autoPaginate: Boolean(params.autoPaginate),
        onlySmallBusinesses,
        employeeCountMin,
        employeeCountMax,
        revenueRange,
        bookkeepingSystem,
      }),
    });
    const data = await readJsonResponse(response, "Live Maps Search");
    return { response, data };
  };

  const runBatchWebsiteAndOwnerEnrich = async (
    targetLeads: Lead[],
    mode: "fast" | "deep",
    totalQueueRemainingBeforeBatch?: number,
    shouldStop?: () => boolean
  ): Promise<{
    batchSize: number;
    emailsFound: number;
    newEmailsFound: number;
    ownersFound: number;
    socialsFound: number;
    aiQuotaLimited: boolean;
  }> => {
    const emptyStats = {
      batchSize: 0,
      emailsFound: 0,
      newEmailsFound: 0,
      ownersFound: 0,
      socialsFound: 0,
      aiQuotaLimited: false,
    };
    if (!targetLeads || targetLeads.length === 0) return emptyStats;

    const chunks: Lead[][] = [];
    for (let i = 0; i < targetLeads.length; i += 10) {
      chunks.push(targetLeads.slice(i, i + 10));
    }

    let totalEmailsFound = 0;
    let totalNewEmailsFound = 0;
    let totalOwnersFound = 0;
    let totalSocialsFound = 0;
    let anyQuotaLimited = false;

    for (const chunk of chunks) {
      if (shouldStop?.()) break;
      chunk.forEach((l) => setEnrichingIds((prev) => ({ ...prev, [l.id]: true })));
      try {
        const resp = await fetch("/api/leads/enrich-batch", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ leads: chunk, mode }),
        });
        if (resp.ok) {
          const data = await readJsonResponse(resp, "Lead Enrichment");
          if (data.aiQuotaLimited) {
            anyQuotaLimited = true;
            if (data.quotaMessage) setQuotaFallbackNotice(data.quotaMessage);
          }

          const resultMap = new Map<string, any>();
          (data.results || []).forEach((r: any) => {
            if (r?.id) resultMap.set(r.id, r);
          });

          // Compute exact batch statistics deterministically outside setLeads updater
          chunk.forEach((orig) => {
            const patch = resultMap.get(orig.id);
            const finalEmail = (patch?.email || orig.email || "").trim();
            const hadEmailBefore = Boolean(orig.email && orig.email.trim());
            const finalOwner = patch?.ownerName || orig.ownerName;
            const finalLinkedin = patch?.linkedinUrl || orig.linkedinUrl;
            const finalFacebook = patch?.facebookUrl || orig.facebookUrl;
            const finalInstagram = patch?.instagramUrl || orig.instagramUrl;

            if (finalEmail) {
              totalEmailsFound += 1;
              if (!hadEmailBefore) totalNewEmailsFound += 1;
            }
            if (isRealOwnerName(finalOwner)) {
              totalOwnersFound += 1;
            }
            if (finalLinkedin || finalFacebook || finalInstagram) {
              totalSocialsFound += 1;
            }
          });

          // Mark processed so subsequent clicks advance to the next leads
          setProcessedEnrichIds((prev) => {
            const next = new Set(prev);
            chunk.forEach((l) => next.add(l.id));
            return next;
          });

          const updatedBatchToSync: Lead[] = [];
          const autoSaveEmailLeads: Lead[] = [];
          const revealedIdsToAdd: string[] = [];

          chunk.forEach((item) => {
            const patch = resultMap.get(item.id);
            const updated: Lead = patch
              ? {
                  ...item,
                  ownerName: patch.ownerName || item.ownerName,
                  ownerTitle: patch.ownerTitle || item.ownerTitle,
                  email: patch.email || item.email,
                  phone: patch.phone || item.phone,
                  website: patch.website || item.website,
                  directoryUrl: patch.directoryUrl || item.directoryUrl,
                  contactUrl: patch.contactUrl || item.contactUrl,
                  linkedinUrl: patch.linkedinUrl || item.linkedinUrl,
                  facebookUrl: patch.facebookUrl || item.facebookUrl,
                  instagramUrl: patch.instagramUrl || item.instagramUrl,
                  bookkeepingSystem: patch.bookkeepingSystem || item.bookkeepingSystem,
                  verifiedSources: patch.verifiedSources || item.verifiedSources,
                  painPoints: patch.painPoints || item.painPoints,
                }
              : item;

            if (hasLeadEmail(updated)) {
              autoSaveEmailLeads.push(updated);
              revealedIdsToAdd.push(updated.id);
            } else if (patch && isLeadAlreadySaved(item)) {
              updatedBatchToSync.push(updated);
            }
          });

          if (revealedIdsToAdd.length > 0) {
            setSessionRevealedIds((prev) => {
              const next = new Set(prev);
              revealedIdsToAdd.forEach((id) => next.add(id));
              return next;
            });
          }

          setLeads((prev) =>
            prev.map((item) => {
              const patch = resultMap.get(item.id);
              if (!patch) return item;
              return {
                ...item,
                ownerName: patch.ownerName || item.ownerName,
                ownerTitle: patch.ownerTitle || item.ownerTitle,
                email: patch.email || item.email,
                phone: patch.phone || item.phone,
                website: patch.website || item.website,
                directoryUrl: patch.directoryUrl || item.directoryUrl,
                contactUrl: patch.contactUrl || item.contactUrl,
                linkedinUrl: patch.linkedinUrl || item.linkedinUrl,
                facebookUrl: patch.facebookUrl || item.facebookUrl,
                instagramUrl: patch.instagramUrl || item.instagramUrl,
                bookkeepingSystem: patch.bookkeepingSystem || item.bookkeepingSystem,
                verifiedSources: patch.verifiedSources || item.verifiedSources,
                painPoints: patch.painPoints || item.painPoints,
              };
            })
          );

          if (autoSaveEmailLeads.length > 0) {
            persistDiscoveredEmailLeads(autoSaveEmailLeads);
            try {
              await onSaveLeadsBatch(autoSaveEmailLeads);
            } catch (autoSaveErr) {
              console.warn("Skipped auto-save for newly found email leads:", autoSaveErr);
            }
          }

          if (updatedBatchToSync.length > 0) {
            if (onBatchSyncEnrichedSavedLeads) {
              try {
                await onBatchSyncEnrichedSavedLeads(updatedBatchToSync);
              } catch (syncErr) {
                console.warn("Skipped batch cloud sync for leads:", syncErr);
              }
            } else if (onSyncEnrichedSavedLead) {
              for (const updatedLead of updatedBatchToSync) {
                try {
                  await onSyncEnrichedSavedLead(updatedLead);
                } catch (syncErr) {
                  console.warn("Skipped cloud sync for lead:", updatedLead.id, syncErr);
                }
              }
            }
          }
        }
      } catch {
        // Ignore transient batch enrich interruption; individual cards stay usable
      } finally {
        chunk.forEach((l) => setEnrichingIds((prev) => ({ ...prev, [l.id]: false })));
      }
    }

    const summary = {
      batchSize: targetLeads.length,
      emailsFound: totalEmailsFound,
      newEmailsFound: totalNewEmailsFound,
      ownersFound: totalOwnersFound,
      socialsFound: totalSocialsFound,
      aiQuotaLimited: anyQuotaLimited,
    };

    if (mode === "deep") {
      const remainingAfter =
        typeof totalQueueRemainingBeforeBatch === "number"
          ? Math.max(0, totalQueueRemainingBeforeBatch - targetLeads.length)
          : 0;
      setLastBatchReport({
        ...summary,
        remainingInQueue: remainingAfter,
      });
    }

    return summary;
  };

  const runAutoSearchEnrichmentSweep = async (
    candidateLeads: Lead[],
    generationId: number,
    sortMode: LeadSortOption,
    alreadyProcessed: Set<string> = new Set()
  ) => {
    if (!autoEnrichTop || candidateLeads.length === 0) return;

    const visibleCandidates = sortLeadsByMode(candidateLeads, sortMode).filter(
      (l) => !hideAlreadySaved || !isLeadAlreadySaved(l)
    );

    // Immediately auto-save any leads that ALREADY came back with an email (e.g. directory listings)
    const preExistingEmailLeads = candidateLeads.filter((l) => hasLeadEmail(l));
    if (preExistingEmailLeads.length > 0) {
      persistDiscoveredEmailLeads(preExistingEmailLeads);
      setSessionRevealedIds((prev) => {
        const next = new Set(prev);
        preExistingEmailLeads.forEach((l) => next.add(l.id));
        return next;
      });
      try {
        await onSaveLeadsBatch(preExistingEmailLeads);
      } catch (preErr) {
        console.warn("Skipped auto-save for pre-existing email leads:", preErr);
      }
    }

    const baselineOwners = visibleCandidates.filter((l) => isRealOwnerName(l.ownerName)).length;
    const baselineEmails = visibleCandidates.filter((l) => hasLeadEmail(l)).length;
    const baselineSocials = visibleCandidates.filter((l) => hasLeadSocial(l)).length;

    const queued = visibleCandidates.filter(
      (l) =>
        !alreadyProcessed.has(l.id) &&
        (!isRealOwnerName(l.ownerName) || !hasLeadEmail(l) || !l.website)
    );

    if (queued.length === 0) {
      if (visibleCandidates.length > 0 && searchGenerationRef.current === generationId) {
        setAutoEnrichStatus({
          running: false,
          done: visibleCandidates.length,
          total: visibleCandidates.length,
          ownersFound: baselineOwners,
          emailsFound: baselineEmails,
          socialsFound: baselineSocials,
        });
      }
      return;
    }

    cancelAutoEnrichRef.current = false;
    setAutoScanRunning(true);
    setBatchEnriching(true);

    let processedCount = 0;
    let addedOwners = 0;
    let addedEmails = 0;
    let addedSocials = 0;

    setAutoEnrichStatus({
      running: true,
      done: 0,
      total: queued.length,
      ownersFound: baselineOwners,
      emailsFound: baselineEmails,
      socialsFound: baselineSocials,
    });

    try {
      for (let i = 0; i < queued.length; i += 10) {
        if (cancelAutoEnrichRef.current || searchGenerationRef.current !== generationId) {
          break;
        }
        const chunk = queued.slice(i, i + 10);
        const preOwners = chunk.filter((l) => isRealOwnerName(l.ownerName)).length;
        const preSocials = chunk.filter((l) => hasLeadSocial(l)).length;

        const stats = await runBatchWebsiteAndOwnerEnrich(
          chunk,
          "deep",
          queued.length - i,
          () => cancelAutoEnrichRef.current || searchGenerationRef.current !== generationId
        );

        if (searchGenerationRef.current !== generationId) break;

        processedCount += chunk.length;
        addedOwners += Math.max(0, stats.ownersFound - preOwners);
        addedEmails += stats.newEmailsFound;
        addedSocials += Math.max(0, stats.socialsFound - preSocials);

        const stoppedEarly = cancelAutoEnrichRef.current;
        const hasMoreChunks = i + 10 < queued.length;
        setAutoEnrichStatus({
          running: !stoppedEarly && hasMoreChunks,
          done: processedCount,
          total: queued.length,
          ownersFound: baselineOwners + addedOwners,
          emailsFound: baselineEmails + addedEmails,
          socialsFound: baselineSocials + addedSocials,
          stopped: stoppedEarly,
        });
      }
    } finally {
      if (searchGenerationRef.current === generationId) {
        setBatchEnriching(false);
        setAutoScanRunning(false);
      }
    }
  };

  const mergeUniqueLeads = (existing: Lead[], incoming: Lead[]): Lead[] => {
    const seen = new Set(existing.map((l) => l.placeId || l.id));
    const additions = incoming.filter((l) => {
      const key = l.placeId || l.id;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    return [...existing, ...additions];
  };

  const executeSearch = async (options?: {
    pageToken?: string;
    locationBias?: { lat: number; lng: number };
    nextZone?: boolean;
  }) => {
    const isLoadMore = Boolean(options?.pageToken);
    const isNextZone = Boolean(options?.nextZone);

    cancelScanRef.current = false;

    let activeGenId = searchGenerationRef.current;
    if (isLoadMore) {
      setLoadingMore(true);
    } else if (isNextZone) {
      setLoadingZone(true);
    } else {
      searchGenerationRef.current += 1;
      activeGenId = searchGenerationRef.current;
      setLoading(true);
      setHasSearched(true);
      setLeads([]);
      setExcludedChainsCount(0);
      setNextPageToken(null);
      setCurrentZoneIndex(0);
      setHasMoreZones(true);
      setCityCenter(options?.locationBias || null);
      setSelectedLeadId(null);
      setCheckedLeadIds(new Set());
      setSessionRevealedIds(new Set());
      setProcessedEnrichIds(new Set());
      setLastBatchReport(null);
      setAutoEnrichStatus(null);
      cancelAutoEnrichRef.current = true;
      setBulkNotice(null);
      setScanProgress(null);
      setQuotaFallbackNotice(null);
      setResultFilter("all");
    }
    setErrorMsg(null);

    const queryText = buildClientMapsQuery(specialty, city, state, customQuery);

    try {
      // Case 1: Scan the next geographic zone / sub-niche past the 60-result single-query cap
      if (isNextZone) {
        const targetZone = currentZoneIndex + 1;
        setScanProgress(`Scanning Zone ${targetZone + 1} in ${city}...`);
        const { response, data } = await fetchSearchZone({
          zoneIndex: targetZone,
          centerOverride: cityCenter,
          autoPaginate: true,
        });

        if (response.status === 429 || data?.quotaExceeded) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
          setErrorMsg("Google Maps Platform quota limit reached. All businesses loaded so far are preserved.");
          return;
        }
        if (!response.ok) {
          throw new Error(data.error || "Failed to scan next zone.");
        }

        const incomingLeads: Lead[] = Array.isArray(data.leads) ? data.leads : [];
        if (typeof data.excludedChainsCount === "number" && data.excludedChainsCount > 0) {
          setExcludedChainsCount((prev) => prev + data.excludedChainsCount);
        }
        setLeads((prev) => mergeUniqueLeads(prev, incomingLeads));
        setCurrentZoneIndex(targetZone);
        setHasMoreZones(Boolean(data.hasMoreZones));
        setNextPageToken(data.nextPageToken || null);
        if (data.detectedCenter && !cityCenter) setCityCenter(data.detectedCenter);
        setScanProgress(`Added ${incomingLeads.length} results from ${data.zoneLabel || `Zone ${targetZone + 1}`}.`);
        if (autoEnrichTop && incomingLeads.length > 0) {
          searchGenerationRef.current += 1;
          void runAutoSearchEnrichmentSweep(
            incomingLeads,
            searchGenerationRef.current,
            sortBy,
            processedEnrichIds
          );
        }
        return;
      }

      // Case 2: Load next 20 inside the current zone
      if (isLoadMore) {
        const { response, data } = await fetchSearchZone({
          pageToken: options?.pageToken,
          zoneIndex: currentZoneIndex,
          centerOverride: cityCenter,
        });

        if (response.status === 429 || data?.quotaExceeded) {
          window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
          setErrorMsg("Google Maps Platform quota limit reached for now.");
          return;
        }
        if (!response.ok) {
          throw new Error(data.error || "Failed to load more businesses.");
        }

        const incomingLeads: Lead[] = Array.isArray(data.leads) ? data.leads : [];
        if (typeof data.excludedChainsCount === "number" && data.excludedChainsCount > 0) {
          setExcludedChainsCount((prev) => prev + data.excludedChainsCount);
        }
        setLeads((prev) => mergeUniqueLeads(prev, incomingLeads));
        setNextPageToken(data.nextPageToken || null);
        if (autoEnrichTop && incomingLeads.length > 0) {
          searchGenerationRef.current += 1;
          void runAutoSearchEnrichmentSweep(
            incomingLeads,
            searchGenerationRef.current,
            sortBy,
            processedEnrichIds
          );
        }
        return;
      }

      // Case 3: Fresh Search (Standard or Deep City Scan)
      const isDeep = searchDepth === "deep" && !options?.locationBias;
      if (isDeep) {
        setScanProgress(`Scanning Zone 1 of 4 in ${city}, ${state}...`);
      }

      const { response, data } = await fetchSearchZone({
        zoneIndex: 0,
        locationBias: options?.locationBias,
        autoPaginate: isDeep,
      });

      if (response.status === 429 || data?.quotaExceeded) {
        window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
        setErrorMsg("Google Maps Platform quota limit reached for now. Please try again later.");
        return;
      }

      if (data.useClientPlacesSdk) {
        const rawSdk = await searchViaClientPlacesSdk(queryText, options?.locationBias);
        const filteredSdk = onlySmallBusinesses
          ? filterToSmallBusinesses(rawSdk, 5)
          : { smallBusinesses: rawSdk, excludedCount: 0 };
        setExcludedChainsCount(filteredSdk.excludedCount);
        const sdkLeads = sortLeadsByMode(filteredSdk.smallBusinesses, sortBy);
        setLeads(sdkLeads);
        if (sdkLeads[0]) setSelectedLeadId(sdkLeads[0].id);
        if (autoEnrichTop && sdkLeads.length > 0) {
          void runAutoSearchEnrichmentSweep(sdkLeads, activeGenId, sortBy);
        }
        return;
      }

      if (!response.ok) {
        throw new Error(data.error || "Failed to fetch businesses from Google Maps.");
      }

      if (data.quotaFallbackUsed && data.quotaNotice) {
        setQuotaFallbackNotice(data.quotaNotice);
      }

      if (typeof data.excludedChainsCount === "number") {
        setExcludedChainsCount(data.excludedChainsCount);
      }

      let accumulatedLeads: Lead[] = Array.isArray(data.leads) ? data.leads : [];
      let detected = data.detectedCenter || options?.locationBias || null;
      const topInitial = sortLeadsByMode(accumulatedLeads, sortBy);
      setLeads(accumulatedLeads);
      if (topInitial[0]) setSelectedLeadId(topInitial[0].id);
      if (detected) setCityCenter(detected);
      setNextPageToken(data.nextPageToken || null);
      setHasMoreZones(Boolean(data.hasMoreZones));

      // Continue Deep Full-Metro Scan across zones 1..7 (up to 8 full-metro areas & surrounding cities)
      if (isDeep && data.hasMoreZones) {
        setLoading(false);
        setLoadingZone(true);
        const maxAutoZones = 7; // zones 1..7 (total 8 metro zones & surrounding cities)
        let consecutiveEmptyZones = 0;
        for (let z = 1; z <= maxAutoZones; z++) {
          if (cancelScanRef.current) break;
          setScanProgress(
            `Deep Full-Metro Scan: Area ${z + 1} of ${maxAutoZones + 1} across ${city} & nearby cities (${accumulatedLeads.length} unique found)...`
          );
          const zoneRes = await fetchSearchZone({
            zoneIndex: z,
            centerOverride: detected,
            autoPaginate: true,
          });
          if (zoneRes.response.status === 429 || zoneRes.data?.quotaExceeded) {
            window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
            setScanProgress(`Paused at Area ${z + 1} (quota limit) — kept ${accumulatedLeads.length} businesses.`);
            break;
          }
          if (!zoneRes.response.ok) break;
          const zoneLeads: Lead[] = Array.isArray(zoneRes.data.leads) ? zoneRes.data.leads : [];
          if (typeof zoneRes.data.excludedChainsCount === "number" && zoneRes.data.excludedChainsCount > 0) {
            setExcludedChainsCount((prev) => prev + zoneRes.data.excludedChainsCount);
          }
          const prevCount = accumulatedLeads.length;
          accumulatedLeads = mergeUniqueLeads(accumulatedLeads, zoneLeads);
          const addedInZone = accumulatedLeads.length - prevCount;
          if (addedInZone === 0) {
            consecutiveEmptyZones += 1;
          } else {
            consecutiveEmptyZones = 0;
          }
          setLeads(accumulatedLeads);
          setCurrentZoneIndex(z);
          setHasMoreZones(Boolean(zoneRes.data.hasMoreZones));
          setNextPageToken(zoneRes.data.nextPageToken || null);
          if (!detected && zoneRes.data.detectedCenter) {
            detected = zoneRes.data.detectedCenter;
            setCityCenter(detected);
          }
          if (!zoneRes.data.hasMoreZones || consecutiveEmptyZones >= 2) break;
        }
        if (!cancelScanRef.current) {
          setScanProgress(
            `Deep Full-Metro Scan complete: ${accumulatedLeads.length} unique businesses found across ${city} & surrounding cities${
              onlySmallBusinesses ? " (filtered to 1–5 branches max)" : ""
            }.`
          );
        }
      }

      if (autoEnrichTop && accumulatedLeads.length > 0) {
        void runAutoSearchEnrichmentSweep(accumulatedLeads, activeGenId, sortBy);
      }
    } catch (err: any) {
      console.warn("Google Maps search fallback triggered:", err);
      const errMessage = err?.message || "Unable to fetch Google Maps businesses.";
      if (
        errMessage.includes("RESOURCE_EXHAUSTED") ||
        errMessage.includes("OVER_QUERY_LIMIT") ||
        errMessage.includes("Quota")
      ) {
        window.dispatchEvent(new CustomEvent("gmp-quota-exceeded"));
      }
      // Try client Places SDK as secondary route if server failed
      if (placesLib?.Place && !isLoadMore && !isNextZone) {
        try {
          const sdkLeads = await searchViaClientPlacesSdk(queryText, options?.locationBias);
          setLeads(sdkLeads);
          if (sdkLeads[0]) setSelectedLeadId(sdkLeads[0].id);
          if (autoEnrichTop && sdkLeads.length > 0) {
            void runAutoSearchEnrichmentSweep(sdkLeads, activeGenId, sortBy);
          }
          return;
        } catch (sdkErr: any) {
          setErrorMsg(isStaticHost() ? errMessage : (sdkErr?.message || errMessage));
          return;
        }
      }
      setErrorMsg(errMessage);
    } finally {
      setLoading(false);
      setLoadingMore(false);
      setLoadingZone(false);
    }
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    executeSearch();
  };

  useEffect(() => {
    if (agentSearchNonce === 0) return;
    void executeSearch();
  }, [agentSearchNonce]);

  useEffect(() => {
    if (!agentControllerRef) return;
    agentControllerRef.current.getSearchSnapshot = () => ({
      specialty,
      city,
      state,
      searchDepth,
      onlySmallBusinesses,
      resultsCount: smallFilteredLeads.length,
      resultsWithEmailCount: smallFilteredLeads.filter((l) => hasLeadEmail(l)).length,
      sampleResults: smallFilteredLeads.slice(0, 8).map((l) => ({
        companyName: l.companyName,
        city: l.city,
        specialty: l.specialty,
        hasEmail: hasLeadEmail(l),
      })),
    });
    agentControllerRef.current.runSearchAction = (action) => {
      if (action.specialty) {
        const matchedSpec =
          action.specialty === "All"
            ? "All"
            : Object.values(ConstructionSpecialty).find(
                (v) => v.toLowerCase() === action.specialty!.toLowerCase()
              ) || specialty;
        setSpecialty(matchedSpec);
      }
      if (action.state && action.state.trim()) {
        const upperState = action.state.trim().toUpperCase().slice(0, 2);
        const stateInfo = getStateLocation(upperState);
        setState(upperState);
        if (!action.city && stateInfo.cities[0]) {
          setCity(stateInfo.cities[0]);
          setIsCustomCityInput(false);
        }
      }
      if (action.city && action.city.trim()) {
        const nextCity = action.city.trim();
        setCity(nextCity);
        setIsCustomCityInput(true);
      }
      if (action.customQuery !== undefined) {
        setCustomQuery(action.customQuery);
      }
      if (action.searchDepth === "standard" || action.searchDepth === "deep") {
        setSearchDepth(action.searchDepth);
      }
      if (typeof action.onlySmallBusinesses === "boolean") {
        setOnlySmallBusinesses(action.onlySmallBusinesses);
      }
      if (action.runSearch !== false) {
        setAgentSearchNonce((n) => n + 1);
      }
      return `Searching ${action.specialty || specialty} in ${action.city || city}, ${action.state || state}`;
    };
    agentControllerRef.current.runSearchSaveAction = async (action) => {
      if (smallFilteredLeads.length === 0) {
        return "No search results available yet to save or scan.";
      }
      if (action.mode === "enrich_search_results") {
        if (batchEnriching) return "Search email scan is already running.";
        void handleBatchEnrichSelected(true);
        return `Started scanning emails & owners for ${smallFilteredLeads.length} search results.`;
      }
      if (action.mode === "save_with_email") {
        const withEmail = smallFilteredLeads.filter((l) => hasLeadEmail(l));
        if (withEmail.length === 0) {
          return "None of the current search results have an email address yet.";
        }
        await handleSyncAllEmailsToPipeline();
        return `Saved ${withEmail.length} email-verified leads to Pipeline.`;
      }
      if (action.mode === "save_matching" && action.companyQuery) {
        const q = action.companyQuery.trim().toLowerCase();
        const found = smallFilteredLeads.find(
          (l) =>
            l.companyName.toLowerCase().includes(q) ||
            l.city.toLowerCase().includes(q)
        );
        if (!found) {
          return `No search result matched "${action.companyQuery}".`;
        }
        await onSaveLead(found);
        if (action.openInOutreach) {
          onStartCampaign(found);
          return `Saved ${found.companyName} and opened in Outreach.`;
        }
        return `Saved ${found.companyName} to Pipeline.`;
      }
      const targets =
        action.mode === "save_top_n"
          ? displayedLeads.slice(0, Math.min(Math.max(action.limit || 10, 1), 100))
          : smallFilteredLeads;
      if (targets.length === 0) {
        return "No visible search results to save.";
      }
      setSessionRevealedIds((prev) => {
        const next = new Set(prev);
        targets.forEach((l) => next.add(l.id));
        return next;
      });
      const addedCount = await onSaveLeadsBatch(targets);
      return `Saved ${addedCount > 0 ? addedCount : targets.length} businesses into Saved Pipeline.`;
    };
  }, [
    agentControllerRef,
    specialty,
    city,
    state,
    searchDepth,
    onlySmallBusinesses,
    smallFilteredLeads,
    displayedLeads,
    batchEnriching,
    onSaveLead,
    onSaveLeadsBatch,
    onStartCampaign,
  ]);

  const toggleLeadSelection = (id: string) => {
    setCheckedLeadIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const allChecked = displayedLeads.length > 0 && displayedLeads.every((l) => checkedLeadIds.has(l.id));

  const handleToggleSelectAll = () => {
    if (allChecked) {
      setCheckedLeadIds(new Set());
    } else {
      setCheckedLeadIds(new Set(displayedLeads.map((l) => l.id)));
    }
  };

  const handleSelectUnsaved = () => {
    const unsaved = displayedLeads.filter((l) => !isLeadAlreadySaved(l)).map((l) => l.id);
    setCheckedLeadIds(new Set(unsaved));
  };

  const handleSelectMissingIntel = () => {
    const missing = displayedLeads.filter((l) => isLeadMissingAnyIntel(l)).map((l) => l.id);
    setCheckedLeadIds(new Set(missing));
  };

  const handleBatchEnrichSelected = async (autoScanAll = false) => {
    if (enrichPool.length === 0) return;
    cancelAutoEnrichRef.current = false;

    if (autoScanAll) {
      setAutoScanRunning(true);
    }
    setBatchEnriching(true);

    try {
      let workingQueue =
        pendingEnrichPool.length > 0 ? [...pendingEnrichPool] : [...enrichPool];

      // If all leads in enrichPool were already scanned and user clicked Re-scan, reset processed flags for this pool
      if (pendingEnrichPool.length === 0) {
        setProcessedEnrichIds((prev) => {
          const next = new Set(prev);
          enrichPool.forEach((l) => next.delete(l.id));
          return next;
        });
      }

      let cumulativeBatches = 0;
      while (workingQueue.length > 0) {
        if (cancelAutoEnrichRef.current) break;
        const batch = workingQueue.slice(0, 10);
        const remainingBefore = workingQueue.length;
        cumulativeBatches += 1;

        setBulkNotice(
          autoScanAll
            ? `Auto-Scan Batch ${cumulativeBatches}: Extracting owners, emails & social contacts for ${batch.length} leads (${remainingBefore} remaining)...`
            : `Deep-scanning Google Search, websites, PDFs & social links for ${batch.length} businesses...`
        );

        const stats = await runBatchWebsiteAndOwnerEnrich(
          batch,
          "deep",
          remainingBefore,
          () => cancelAutoEnrichRef.current
        );
        workingQueue = workingQueue.slice(batch.length);

        setBulkNotice(
          `Found ${stats.emailsFound} email${stats.emailsFound === 1 ? "" : "s"}, ${stats.ownersFound} decision maker${stats.ownersFound === 1 ? "" : "s"}, and ${stats.socialsFound} social link${stats.socialsFound === 1 ? "" : "s"} out of ${stats.batchSize} checked${
            workingQueue.length > 0 ? ` · ${workingQueue.length} more ready for next click` : ""
          }.`
        );

        if (!autoScanAll) break;
      }
    } finally {
      setBatchEnriching(false);
      setAutoScanRunning(false);
    }
  };

  const handleBatchSaveSelected = async () => {
    const selected = displayedLeads.filter((l) => checkedLeadIds.has(l.id));
    if (selected.length === 0) return;
    setSavingBatch(true);
    try {
      setSessionRevealedIds((prev) => {
        const next = new Set(prev);
        selected.forEach((l) => next.add(l.id));
        return next;
      });
      const addedCount = await onSaveLeadsBatch(selected);
      setBulkNotice(
        addedCount > 0
          ? `Saved/updated ${addedCount} ${addedCount === 1 ? "business" : "businesses"} in your Cloud Pipeline.`
          : "All selected businesses are already up to date in your pipeline."
      );
      setTimeout(() => setBulkNotice(null), 4000);
    } finally {
      setSavingBatch(false);
    }
  };

  const handleSyncAllEmailsToPipeline = async () => {
    const allEmailLeads = smallFilteredLeads.filter((l) => hasLeadEmail(l));
    if (allEmailLeads.length === 0) return;
    setSavingBatch(true);
    try {
      persistDiscoveredEmailLeads(allEmailLeads);
      setSessionRevealedIds((prev) => {
        const next = new Set(prev);
        allEmailLeads.forEach((l) => next.add(l.id));
        return next;
      });
      const syncedCount = await onSaveLeadsBatch(allEmailLeads);
      setBulkNotice(
        syncedCount > 0
          ? `Updated Pipeline "Email Found Only": +${syncedCount} newly discovered email lead${syncedCount === 1 ? "" : "s"} synced (${allEmailLeads.length} total checked).`
          : `All ${allEmailLeads.length} Email Found leads are already synced in Pipeline "Email Found Only".`
      );
      setTimeout(() => setBulkNotice(null), 5000);
    } finally {
      setSavingBatch(false);
    }
  };

  const handleBatchOutreachSelected = () => {
    const selected = displayedLeads.filter((l) => checkedLeadIds.has(l.id));
    if (selected.length === 0) return;
    onStartBulkCampaign(selected);
  };

  const handleEnrichLead = async (lead: Lead) => {
    setEnrichingIds((prev) => ({ ...prev, [lead.id]: true }));
    try {
      const resp = await fetch("/api/leads/enrich", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lead }),
      });
      const data = await readJsonResponse(resp, "Lead Enrichment");
      if (resp.ok) {
        const enrichedLead: Lead = {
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
        setLeads((prev) =>
          prev.map((item) => (item.id === lead.id ? enrichedLead : item))
        );
        setProcessedEnrichIds((prev) => {
          const next = new Set(prev);
          next.add(lead.id);
          return next;
        });
        if (isLeadAlreadySaved(lead) && onSyncEnrichedSavedLead) {
          try {
            await onSyncEnrichedSavedLead(enrichedLead);
          } catch (syncErr) {
            console.warn("Skipped cloud sync for lead:", enrichedLead.id, syncErr);
          }
        } else if (hasLeadEmail(enrichedLead)) {
          setSessionRevealedIds((prev) => {
            const next = new Set(prev);
            next.add(lead.id);
            return next;
          });
          try {
            await onSaveLeadsBatch([enrichedLead]);
            setBulkNotice(
              `Found ${enrichedLead.email} & auto-saved ${lead.companyName} to your Pipeline.`
            );
            setTimeout(() => setBulkNotice(null), 5000);
          } catch (autoSaveErr) {
            console.warn("Skipped auto-save for enriched lead:", enrichedLead.id, autoSaveErr);
          }
        }
        if (data.aiQuotaLimited) {
          setQuotaFallbackNotice(
            "Direct website, social & B2B extraction completed (free web checks ran; AI web search is temporarily busy)."
          );
        } else if (!enrichedLead.email && !isRealOwnerName(enrichedLead.ownerName)) {
          setBulkNotice(
            `Scanned ${lead.companyName}: updated available social links, though no public email or owner name was indexed without a login wall.`
          );
          setTimeout(() => setBulkNotice(null), 5000);
        }
      }
    } catch (err: any) {
      setBulkNotice(
        err?.message && err.message.includes("GitHub Pages")
          ? err.message
          : "Could not reach enrichment service right now. Please try again."
      );
      setTimeout(() => setBulkNotice(null), 6000);
    } finally {
      setEnrichingIds((prev) => ({ ...prev, [lead.id]: false }));
    }
  };

  const handleCopyInfo = async (text: string, id: string) => {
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
        return;
      }
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  const handleSelectLeadFromMap = (lead: Lead) => {
    setSelectedLeadId(lead.id);
    const el = cardRefs.current[lead.id];
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  return (
    <div className="space-y-6" id="lead-search-view">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            Live Maps &amp; Directory Lead Scout
          </h1>
          <p className="text-sm text-slate-600 mt-1.5 max-w-2xl">
            Scout verified businesses across Google Maps, Wheree, MapQuest, Zillow, Coldwell Banker, Realtor.com, BBB, Yelp, YellowPages, Houzz, Angi, DoorDash, OpenTable &amp; Law Directories with owners, emails, phones &amp; websites.
          </p>
        </div>

        {/* Mobile/Tablet View Switch */}
        {hasSearched && leads.length > 0 && (
          <div className="flex lg:hidden items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
            <button
              type="button"
              onClick={() => setMobileView("list")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                mobileView === "list"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              List ({leads.length})
            </button>
            <button
              type="button"
              onClick={() => setMobileView("map")}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                mobileView === "map"
                  ? "bg-white text-slate-900 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <MapIcon className="w-3.5 h-3.5" />
              Live Map
            </button>
          </div>
        )}
      </div>

      {/* Filter Bar */}
      <form
        onSubmit={handleSearch}
        className="bg-white border border-slate-200 rounded-xl p-4 sm:p-6 space-y-5"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Specialty / Industry */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Business Industry
            </label>
            <select
              value={specialty}
              onChange={(e) => {
                const next = e.target.value;
                setSpecialty(next);
                if (next === ConstructionSpecialty.CPA_ACCOUNTING) {
                  setServiceFocus(ServiceOffering.CPA_CLIENT_SUPPORT);
                } else if (
                  next === ConstructionSpecialty.LAW_FIRM ||
                  next === ConstructionSpecialty.REAL_ESTATE
                ) {
                  setServiceFocus(ServiceOffering.TRUST_IOLTA_ESCROW);
                } else if (
                  next === ConstructionSpecialty.RESTAURANTS ||
                  next === ConstructionSpecialty.CATERING_BAKERY ||
                  next === ConstructionSpecialty.RETAIL_ECOM
                ) {
                  setServiceFocus(ServiceOffering.POS_ECOM_SYNC);
                } else if (
                  next === ConstructionSpecialty.GENERAL_CONTRACTOR ||
                  next === ConstructionSpecialty.RENOVATION ||
                  next === ConstructionSpecialty.ROOFING ||
                  next === ConstructionSpecialty.PLUMBING ||
                  next === ConstructionSpecialty.ELECTRICAL
                ) {
                  setServiceFocus(ServiceOffering.CONSTRUCTION_JOB_COSTING);
                }
              }}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white cursor-pointer"
            >
              <option value="All">All Local Businesses</option>
              {INDUSTRY_GROUPS.map((group) => (
                <optgroup key={group.label} label={group.label}>
                  {group.items.map((spec) => (
                    <option key={spec} value={spec}>
                      {spec}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>

          {/* State */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Target State (USA)
            </label>
            <select
              value={state}
              onChange={(e) => handleStateChange(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white cursor-pointer"
            >
              {US_STATES.map((st) => (
                <option key={st.code} value={st.code}>
                  {st.name} ({st.code})
                </option>
              ))}
            </select>
          </div>

          {/* City Dropdown */}
          <div className="space-y-1.5 relative" ref={cityDropdownRef}>
            <label className="text-xs font-semibold text-slate-700 flex items-center justify-between">
              <span>Target City ({currentStateObj.cities.length})</span>
              {isCustomCityInput && (
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomCityInput(false);
                    setCity(currentStateObj.cities[0] || "Austin");
                  }}
                  className="text-[11px] font-medium text-indigo-600 hover:underline cursor-pointer"
                >
                  Use List
                </button>
              )}
            </label>

            {isCustomCityInput ? (
              <input
                type="text"
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder={`Enter city in ${state}`}
                className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
                required
              />
            ) : (
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsCityDropdownOpen(!isCityDropdownOpen)}
                  className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm text-slate-900 text-left flex items-center justify-between focus:outline-none focus:ring-2 focus:ring-indigo-500 hover:bg-white transition cursor-pointer"
                >
                  <span className="truncate font-medium">{city}</span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${
                      isCityDropdownOpen ? "rotate-180" : ""
                    }`}
                  />
                </button>

                {isCityDropdownOpen && (
                  <div className="absolute z-40 mt-1.5 w-full bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                    <div className="p-2 border-b border-slate-100 bg-slate-50">
                      <input
                        type="text"
                        value={citySearchFilter}
                        onChange={(e) => setCitySearchFilter(e.target.value)}
                        placeholder={`Filter cities in ${currentStateObj.name}...`}
                        className="w-full bg-white border border-slate-200 rounded-lg py-1.5 px-2.5 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                        autoFocus
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-50">
                      {filteredCities.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            setCity(c);
                            setIsCityDropdownOpen(false);
                            setCitySearchFilter("");
                          }}
                          className={`w-full text-left px-3 py-2 text-sm flex items-center justify-between hover:bg-indigo-50 transition cursor-pointer ${
                            city === c
                              ? "bg-indigo-50 font-semibold text-indigo-700"
                              : "text-slate-700"
                          }`}
                        >
                          <span>{c}</span>
                          {city === c && <Check className="w-3.5 h-3.5 text-indigo-600" />}
                        </button>
                      ))}
                      {filteredCities.length === 0 && (
                        <div className="p-3 text-center text-xs text-slate-500">
                          No listed match in {currentStateObj.name}.
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setIsCustomCityInput(true);
                          setIsCityDropdownOpen(false);
                          setCity("");
                        }}
                        className="w-full text-left px-3 py-2.5 text-xs font-semibold text-indigo-600 bg-slate-50 hover:bg-indigo-50 border-t border-slate-100 cursor-pointer"
                      >
                        + Enter custom city / ZIP
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Custom Search Query Override */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Keyword / Niche (Optional)
            </label>
            <input
              type="text"
              value={customQuery}
              onChange={(e) => setCustomQuery(e.target.value)}
              placeholder="e.g. pizza restaurant, auto shop, med spa"
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2.5 px-3 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:bg-white"
            />
          </div>
        </div>

        {/* Secondary Google Maps, Directory Source & Bookkeeping Criteria */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 pt-3 border-t border-slate-100 items-end">
          <div className="space-y-1.5 col-span-2 sm:col-span-1">
            <label className="text-xs font-semibold text-slate-700 block">
              Lead Source / Directory
            </label>
            <select
              value={directorySource}
              onChange={(e) => handleDirectorySourceChange(e.target.value as DirectorySourceType)}
              className="w-full bg-indigo-50/60 border border-indigo-200 rounded-lg py-2 px-3 text-xs font-semibold text-indigo-950 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <optgroup label="General & Local Directories">
                <option value="auto">All Sources (Maps + Top Directories)</option>
                <option value="maps">Google Maps Only</option>
                <option value="dandb">D&amp;B Business Directory (dandb.com)</option>
                <option value="wheree">Wheree.com (Local Businesses)</option>
                <option value="mapquest">MapQuest.com (US Local Listings)</option>
                <option value="bbb">BBB.org (Accredited Businesses)</option>
                <option value="yelp">Yelp (Local Services &amp; Dining)</option>
                <option value="yellowpages">YellowPages.com (US Directory)</option>
              </optgroup>
              <optgroup label="Real Estate & Brokerages">
                <option value="zillow">Zillow (Real Estate &amp; Teams)</option>
                <option value="coldwell">Coldwell Banker (Agents &amp; Offices)</option>
                <option value="realtor">Realtor.com (Brokers &amp; Teams)</option>
              </optgroup>
              <optgroup label="Construction & Home Trades">
                <option value="houzz">Houzz (Remodelers &amp; Builders)</option>
                <option value="angi">Angi (Home Contractors &amp; Trades)</option>
              </optgroup>
              <optgroup label="Restaurants & Law Firms">
                <option value="doordash">DoorDash (Restaurants)</option>
                <option value="opentable">OpenTable (Restaurants)</option>
                <option value="ailalawyer">AILALawyer.com (Law Firms)</option>
                <option value="immirail">Immirail.com (Law Firms)</option>
              </optgroup>
            </select>
          </div>

          <div className="space-y-1.5 col-span-2 sm:col-span-2 lg:col-span-1">
            <label className="text-xs font-semibold text-slate-700 block">
              Service Pitch Focus
            </label>
            <select
              value={serviceFocus}
              onChange={(e) => setServiceFocus(e.target.value)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              {Object.values(ServiceOffering).map((srv) => (
                <option key={srv} value={srv}>
                  {srv}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Min Google Rating
            </label>
            <select
              value={minRating}
              onChange={(e) => setMinRating(Number(e.target.value))}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value={0}>Any Rating</option>
              <option value={3.5}>3.5+ Stars</option>
              <option value={4.0}>4.0+ Stars</option>
              <option value={4.5}>4.5+ Stars</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Ranking Priority
            </label>
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as LeadSortOption)}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="newest_first">Newest First (Newer = Higher ★)</option>
              <option value="top_rated">Google Rating (5.0★ → Newer)</option>
              <option value="most_reviewed">Most Reviewed (Older)</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-slate-700 block">
              Search Depth
            </label>
            <select
              value={searchDepth}
              onChange={(e) => setSearchDepth(e.target.value as "standard" | "deep")}
              className="w-full bg-slate-50 border border-slate-200 rounded-lg py-2 px-3 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
            >
              <option value="standard">Standard (Whole Metro · 60/zone)</option>
              <option value="deep">Deep Full-Metro Scan (All Areas &amp; Nearby Cities)</option>
            </select>
          </div>

          <div className="col-span-2 sm:col-span-4 lg:col-span-5 flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={openNow}
                  onChange={(e) => setOpenNow(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 accent-indigo-600"
                />
                Open Now
              </label>

              <label
                className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer select-none"
                title="Automatically researches owner/decision-maker names, verified emails, websites, and social profiles for every business returned during search"
              >
                <input
                  type="checkbox"
                  checked={autoEnrichTop}
                  onChange={(e) => setAutoEnrichTop(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 accent-indigo-600"
                />
                Auto-grab Owner / Decision Maker, Email &amp; Socials during Search
              </label>

              <label
                className="inline-flex items-center gap-2 text-xs font-semibold text-indigo-900 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg cursor-pointer select-none"
                title="Searches all areas & nearby cities across the metro, keeping ONLY small independent businesses with at most 1–5 branches (excludes Starbucks, McDonald's, national chains, franchises & >50-employee firms)"
              >
                <input
                  type="checkbox"
                  checked={onlySmallBusinesses}
                  onChange={(e) => setOnlySmallBusinesses(e.target.checked)}
                  className="w-4 h-4 rounded border-indigo-300 text-indigo-600 focus:ring-indigo-500 accent-indigo-600"
                />
                Small Businesses Only (1–5 Branches Max)
              </label>

              <label
                className="inline-flex items-center gap-2 text-xs font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg cursor-pointer select-none"
                title="Automatically hides businesses already saved in your Pipeline so re-searching the same city returns only fresh, unique leads"
              >
                <input
                  type="checkbox"
                  checked={hideAlreadySaved}
                  onChange={(e) => setHideAlreadySaved(e.target.checked)}
                  className="w-4 h-4 rounded border-emerald-300 text-emerald-600 focus:ring-emerald-500 accent-emerald-600"
                />
                Unique Unsaved Only (Skip Already Saved)
              </label>
            </div>

            <button
              type="submit"
              disabled={loading || loadingZone}
              className="w-full sm:w-auto bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white font-semibold py-2.5 px-5 rounded-lg transition flex items-center justify-center gap-2 text-sm cursor-pointer whitespace-nowrap"
            >
              {loading ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Searching...
                </>
              ) : (
                <>
                  <Search className="w-4 h-4" />
                  {directorySource === "dandb"
                    ? "Search D&B Directory"
                    : directorySource === "wheree"
                      ? "Search Wheree"
                      : directorySource === "mapquest"
                        ? "Search MapQuest"
                      : directorySource === "zillow"
                        ? "Search Zillow"
                        : directorySource === "coldwell"
                          ? "Search Coldwell Banker"
                          : directorySource === "realtor"
                            ? "Search Realtor.com"
                            : directorySource === "bbb"
                              ? "Search BBB.org"
                              : directorySource === "yelp"
                                ? "Search Yelp"
                                : directorySource === "yellowpages"
                                  ? "Search YellowPages"
                                  : directorySource === "houzz"
                                    ? "Search Houzz"
                                    : directorySource === "angi"
                                      ? "Search Angi"
                                      : directorySource === "doordash"
                                        ? "Search DoorDash"
                                        : directorySource === "opentable"
                                          ? "Search OpenTable"
                                          : directorySource === "ailalawyer"
                                            ? "Search AILALawyer"
                                            : directorySource === "immirail"
                                              ? "Search Immirail"
                                              : searchDepth === "deep"
                                                ? "Deep Scan Maps"
                                                : "Search Maps"}
                </>
              )}
            </button>
          </div>
        </div>
      </form>

      {/* Error State */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 rounded-xl p-4 flex items-start gap-3 text-sm text-rose-800">
          <AlertCircle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Google Maps Search Issue</p>
            <p className="text-xs text-rose-700 mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {/* Directory or Backup Search Notice */}
      {quotaFallbackNotice && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-sm text-amber-900">
          <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              {directorySource === "auto" || directorySource === "maps"
                ? "Live Web & Directory Results Loaded"
                : "Live Directory Results Loaded"}
            </p>
            <p className="text-xs text-amber-800 mt-0.5">{quotaFallbackNotice}</p>
          </div>
        </div>
      )}

      {/* Initial Empty / Prompt State with Live Map Preview */}
      {!hasSearched && !loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 sm:p-8 flex flex-col justify-center space-y-4">
            <div className="w-10 h-10 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center">
              <MapPin className="w-5 h-5" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              Maps + Directory Prospecting
            </h2>
            <p className="text-sm text-slate-600 leading-relaxed">
              Pick <strong className="text-slate-900">Wheree</strong>, <strong className="text-slate-900">MapQuest</strong>, <strong className="text-slate-900">BBB</strong>, <strong className="text-slate-900">Yelp</strong>, or <strong className="text-slate-900">YellowPages</strong> for local US businesses, <strong className="text-slate-900">Zillow / Coldwell Banker / Realtor.com</strong> for real estate teams, <strong className="text-slate-900">Houzz / Angi</strong> for trades, or <strong className="text-slate-900">DoorDash / AILALawyer</strong>.
            </p>
            <div className="pt-2 space-y-2 text-xs text-slate-500">
              <p>· Real law firm &amp; restaurant names, attorneys/owners, phones &amp; websites</p>
              <p>· Pitch QuickBooks Online / Xero Bookkeeping, Catch-Up Clean-Up, Escrow &amp; POS Sync</p>
              <p>· One-click Save to Cloud Pipeline synced live across all your devices</p>
            </div>
          </div>

          <div className="lg:col-span-7">
            {mapsApiReady ? (
              <LeadMapPanel
                leads={[]}
                selectedLeadId={null}
                hoveredLeadId={null}
                savedLeadIds={savedLeadIds}
                defaultCenter={defaultCenter}
                onSelectLead={() => {}}
                onHoverLead={() => {}}
                onSaveLead={onSaveLead}
                onSearchMapArea={(center) => executeSearch({ locationBias: center })}
                isSearching={loading}
              />
            ) : (
              <div className="h-[420px] bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center text-sm text-slate-500">
                Initializing Google Maps Platform...
              </div>
            )}
          </div>
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {[1, 2, 3, 4].map((idx) => (
              <div
                key={idx}
                className="bg-white border border-slate-200 rounded-xl p-5 animate-pulse space-y-3"
              >
                <div className="h-5 w-2/3 bg-slate-200 rounded" />
                <div className="h-3.5 w-1/2 bg-slate-100 rounded" />
                <div className="h-3.5 w-3/4 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
          <div className="lg:col-span-5 h-[420px] bg-slate-100 border border-slate-200 rounded-xl animate-pulse" />
        </div>
      )}

      {/* Results Split View: List + Interactive Google Map */}
      {hasSearched && !loading && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold text-slate-800 tabular-nums">
                Total {totalFoundCount} found
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {unsavedCount} unsaved (unique)
              </span>
              {alreadySavedCount > 0 && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-600 tabular-nums">
                    {alreadySavedCount} already saved {hideAlreadySaved ? "(hidden)" : "(shown)"}
                  </span>
                  <button
                    type="button"
                    onClick={() => setHideAlreadySaved((v) => !v)}
                    className="text-indigo-700 hover:text-indigo-900 font-semibold underline cursor-pointer"
                  >
                    {hideAlreadySaved ? `Show Saved (${alreadySavedCount})` : "Show Unique Only"}
                  </button>
                </>
              )}
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className="text-slate-500">
                {onlySmallBusinesses
                  ? "Small businesses only (1–5 branches max, no big chains)"
                  : "All businesses"}{" "}
                across all {city}, {state} areas
              </span>
              {onlySmallBusinesses && excludedChainsCount > 0 && (
                <span className="bg-slate-100 border border-slate-200 text-slate-700 px-2 py-0.5 rounded font-medium tabular-nums">
                  {excludedChainsCount} big chain{excludedChainsCount === 1 ? "" : "s"}/franchise{excludedChainsCount === 1 ? "" : "s"} auto-excluded
                </span>
              )}
            </div>
            <span>
              Select multiple leads below to batch save or launch Bulk Outreach · Green pins are saved
            </span>
          </div>

          {/* Deep Scan Progress, Live Auto-Enrich Sweep Banner, or Bulk Save Notice */}
          {(scanProgress || loadingZone) && (
            <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-indigo-900">
              <div className="flex items-center gap-2">
                {loadingZone && <Loader2 className="w-3.5 h-3.5 text-indigo-600 animate-spin shrink-0" />}
                <span className="font-medium">{scanProgress || `Scanning additional areas in ${city}...`}</span>
              </div>
              {loadingZone && (
                <button
                  type="button"
                  onClick={() => {
                    cancelScanRef.current = true;
                  }}
                  className="text-xs font-semibold text-indigo-700 hover:text-indigo-950 underline cursor-pointer shrink-0"
                >
                  Stop Scan
                </button>
              )}
            </div>
          )}

          {autoEnrichStatus && (
            <div
              className={`rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs border ${
                autoEnrichStatus.running
                  ? "bg-indigo-50/80 border-indigo-200 text-indigo-950"
                  : "bg-emerald-50/70 border-emerald-200 text-emerald-900"
              }`}
            >
              <div className="flex items-center gap-2.5 flex-wrap">
                {autoEnrichStatus.running ? (
                  <Loader2 className="w-3.5 h-3.5 text-indigo-600 animate-spin shrink-0" />
                ) : (
                  <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                )}
                <span className="font-semibold tabular-nums">
                  {autoEnrichStatus.running
                    ? `Finding Owners, Emails & Socials automatically (${autoEnrichStatus.done}/${autoEnrichStatus.total} businesses)...`
                    : autoEnrichStatus.stopped
                      ? `Auto-Lookup paused at ${autoEnrichStatus.done}/${autoEnrichStatus.total} businesses`
                      : `All-in-One Search & Owner Lookup Complete (${autoEnrichStatus.done}/${autoEnrichStatus.total} checked)`}
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-semibold text-indigo-700 tabular-nums">
                  {autoEnrichStatus.ownersFound} Owners/Decision Makers
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-semibold text-emerald-700 tabular-nums">
                  {autoEnrichStatus.emailsFound} Emails
                </span>
                <span className="text-slate-400" aria-hidden="true">·</span>
                <span className="font-semibold text-blue-700 tabular-nums">
                  {autoEnrichStatus.socialsFound} Social Profiles
                </span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {autoEnrichStatus.emailsFound > 0 && (
                  <button
                    type="button"
                    disabled={savingBatch}
                    onClick={handleSyncAllEmailsToPipeline}
                    className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold py-1 px-2.5 rounded-lg text-[11px] flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
                  >
                    <RefreshCw className={`w-3 h-3 ${savingBatch ? "animate-spin" : ""}`} />
                    Update Email Found ({autoEnrichStatus.emailsFound})
                  </button>
                )}
                {autoEnrichStatus.running && (
                  <button
                    type="button"
                    onClick={() => {
                      cancelAutoEnrichRef.current = true;
                    }}
                    className="text-xs font-semibold text-rose-700 hover:text-rose-900 underline cursor-pointer shrink-0"
                  >
                    Pause Auto-Lookup
                  </button>
                )}
              </div>
            </div>
          )}

          {bulkNotice && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-2.5 text-xs font-medium flex items-center gap-2">
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
              {bulkNotice}
            </div>
          )}

          {/* Quick Result Filter Tabs */}
          {sortedLeads.length > 0 && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                {(
                  [
                    { id: "all", label: `All Businesses (${filterCounts.all})` },
                    { id: "new_only", label: `New & Brand New ≤35 Rev (${filterCounts.newOnly})` },
                    { id: "has_website", label: `Has Website (${filterCounts.hasWebsite})` },
                    { id: "has_email", label: `Email Found (${filterCounts.hasEmail})` },
                    { id: "has_phone", label: `Has Phone (${filterCounts.hasPhone})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setResultFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-lg font-semibold transition cursor-pointer tabular-nums ${
                      resultFilter === tab.id
                        ? "bg-slate-900 text-white"
                        : "bg-white border border-slate-200 text-slate-600 hover:border-slate-300 hover:text-slate-900"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-[11px] font-semibold text-slate-500 mr-0.5">
                  Not Found / Re-Scan Filters:
                </span>
                {(
                  [
                    { id: "missing_any", label: `Missing Any Info (${filterCounts.missingAny})` },
                    { id: "missing_email", label: `No Email (${filterCounts.missingEmail})` },
                    { id: "missing_owner", label: `No Decision Maker (${filterCounts.missingOwner})` },
                    { id: "missing_social", label: `No Social Media (${filterCounts.missingSocial})` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setResultFilter(tab.id)}
                    className={`px-2.5 py-1 rounded-lg font-semibold transition cursor-pointer tabular-nums ${
                      resultFilter === tab.id
                        ? "bg-amber-700 text-white"
                        : "bg-amber-50/70 border border-amber-200 text-amber-900 hover:bg-amber-100"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Multi-Select & Bulk Action Bar */}
          {sortedLeads.length > 0 && (
            <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={allChecked}
                    onChange={handleToggleSelectAll}
                    className="w-4 h-4 rounded border-slate-300 accent-indigo-600 cursor-pointer"
                  />
                  Select All ({displayedLeads.length})
                </label>

                <button
                  type="button"
                  onClick={handleSelectUnsaved}
                  className="text-slate-600 hover:text-indigo-700 font-medium underline cursor-pointer"
                >
                  Select Unsaved
                </button>

                <button
                  type="button"
                  onClick={handleSelectMissingIntel}
                  className="text-amber-800 hover:text-amber-950 font-medium underline cursor-pointer"
                >
                  Select Missing Info
                </button>

                {checkedLeadIds.size > 0 && (
                  <>
                    <span className="text-slate-300">|</span>
                    <span className="font-semibold text-indigo-700 tabular-nums">
                      {checkedLeadIds.size} selected
                    </span>
                    <button
                      type="button"
                      onClick={() => setCheckedLeadIds(new Set())}
                      className="text-slate-500 hover:text-slate-800 cursor-pointer"
                    >
                      Clear
                    </button>
                  </>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {autoScanRunning ? (
                  <button
                    type="button"
                    onClick={() => {
                      cancelAutoEnrichRef.current = true;
                    }}
                    className="bg-rose-50 border border-rose-300 hover:bg-rose-100 text-rose-700 font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Stop Auto-Find
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={batchEnriching || displayedLeads.length === 0}
                      onClick={() => handleBatchEnrichSelected(false)}
                      className="bg-white border border-slate-300 hover:border-indigo-400 hover:text-indigo-700 disabled:opacity-50 text-slate-800 font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                    >
                      {batchEnriching ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-indigo-600" />
                      ) : (
                        <UserSearch className="w-3.5 h-3.5 text-indigo-600" />
                      )}
                      {batchEnriching
                        ? `Scanning ${nextEnrichBatchTargets.length}...`
                        : pendingEnrichPool.length === 0 && enrichPool.length > 0
                          ? `Re-scan Owners & Emails (${Math.min(enrichPool.length, 10)})`
                          : pendingEnrichPool.length < enrichPool.length
                            ? `Find Next ${nextEnrichBatchTargets.length} (${pendingEnrichPool.length} left)`
                            : `Find Owners & Emails (${nextEnrichBatchTargets.length})`}
                    </button>

                    {pendingEnrichPool.length > 10 && (
                      <button
                        type="button"
                        disabled={batchEnriching}
                        onClick={() => handleBatchEnrichSelected(true)}
                        className="bg-indigo-50 border border-indigo-200 hover:bg-indigo-100 text-indigo-700 font-semibold py-1.5 px-3 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        Auto-Find All ({pendingEnrichPool.length})
                      </button>
                    )}
                  </>
                )}

                {filterCounts.hasEmail > 0 && (
                  <button
                    type="button"
                    disabled={savingBatch}
                    onClick={handleSyncAllEmailsToPipeline}
                    className="bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
                  >
                    {savingBatch ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    Update Email Found ({filterCounts.hasEmail})
                  </button>
                )}

                <button
                  type="button"
                  disabled={checkedLeadIds.size === 0 || savingBatch}
                  onClick={handleBatchSaveSelected}
                  className="bg-slate-900 hover:bg-slate-800 disabled:bg-slate-200 disabled:text-slate-400 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  {savingBatch ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Star className="w-3.5 h-3.5" />
                  )}
                  Save Selected ({checkedLeadIds.size})
                </button>

                <button
                  type="button"
                  disabled={checkedLeadIds.size === 0}
                  onClick={handleBatchOutreachSelected}
                  className="bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-200 disabled:text-white/80 text-white font-semibold py-1.5 px-3.5 rounded-lg text-xs flex items-center gap-1.5 transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Bulk Outreach ({checkedLeadIds.size})
                </button>
              </div>
            </div>
          )}

          {/* Persistent Last-Batch Findings Breakdown Card */}
          {lastBatchReport && (
            <div className="bg-white border border-indigo-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-1">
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
                <p className="text-[11px] text-slate-500">
                  {lastBatchReport.remainingInQueue > 0
                    ? `${lastBatchReport.remainingInQueue} more lead(s) queued — click "Find Next ${Math.min(10, lastBatchReport.remainingInQueue)}" to advance automatically.`
                    : "All leads in this selection have been deep-scanned."}
                  {lastBatchReport.aiQuotaLimited
                    ? " (Gemini AI search quota hit; Website/PDF/RSS ran.)"
                    : ""}
                  {providerStatus && (
                    <>
                      {" "}
                      Active Waterfall: Website/PDF/Press
                      {providerStatus.rocketreach ? " · RocketReach" : ""}
                      {providerStatus.apollo ? " · Apollo.io" : ""}
                    </>
                  )}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {filterCounts.missingAny > 0 && resultFilter !== "missing_any" && (
                  <button
                    type="button"
                    onClick={() => setResultFilter("missing_any")}
                    className="bg-amber-50 border border-amber-200 hover:bg-amber-100 text-amber-900 font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer whitespace-nowrap"
                  >
                    Filter Missing ({filterCounts.missingAny})
                  </button>
                )}
                {filterCounts.hasEmail > 0 && resultFilter !== "has_email" && (
                  <button
                    type="button"
                    onClick={() => setResultFilter("has_email")}
                    className="bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 text-emerald-800 font-semibold py-1.5 px-3 rounded-lg transition cursor-pointer whitespace-nowrap"
                  >
                    View Email Found ({filterCounts.hasEmail})
                  </button>
                )}
              </div>
            </div>
          )}

          {displayedLeads.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-4">
              <Building2 className="w-8 h-8 text-slate-400 mx-auto" />
              {hideAlreadySaved && totalFoundCount > 0 && unsavedCount === 0 ? (
                <>
                  <h3 className="text-base font-semibold text-slate-900">
                    All {totalFoundCount} businesses found here are already in your Saved Pipeline
                  </h3>
                  <p className="text-sm text-slate-500 max-w-lg mx-auto">
                    Total {totalFoundCount} found · 0 unsaved remaining in this view. Scan another zone in {city} for fresh leads, or reveal your already-saved matches.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                    <button
                      type="button"
                      onClick={() => setHideAlreadySaved(false)}
                      className="bg-white border border-slate-300 hover:border-indigo-400 text-slate-800 text-xs font-semibold py-2 px-4 rounded-lg transition cursor-pointer"
                    >
                      Show Already Saved ({alreadySavedCount})
                    </button>
                    {nextPageToken && (
                      <button
                        type="button"
                        disabled={loadingMore || loadingZone}
                        onClick={() => executeSearch({ pageToken: nextPageToken })}
                        className="bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold py-2 px-4 rounded-lg transition cursor-pointer disabled:opacity-60"
                      >
                        {loadingMore ? "Loading next 20..." : "Load Next 20 Businesses"}
                      </button>
                    )}
                    {hasMoreZones && (
                      <button
                        type="button"
                        disabled={loadingZone || loadingMore}
                        onClick={() => executeSearch({ nextZone: true })}
                        className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold py-2 px-4 rounded-lg transition cursor-pointer disabled:opacity-60"
                      >
                        {loadingZone ? `Scanning Next ${city} Zone...` : `Scan Next Zone in ${city} (+Up to 60 More)`}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <h3 className="text-base font-semibold text-slate-900">
                    No matching businesses found in this view
                  </h3>
                  <p className="text-sm text-slate-500 max-w-md mx-auto">
                    {resultFilter !== "all"
                      ? "Switch back to All Businesses or run Find Owners & Emails to uncover emails."
                      : "Try clearing the optional keyword filter, lowering the minimum rating, or choosing a nearby major city."}
                  </p>
                </>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Left 7 cols: Lead List */}
              <div
                className={`lg:col-span-7 space-y-3 ${
                  mobileView === "map" ? "hidden lg:block" : "block"
                }`}
              >
                {displayedLeads.slice(0, visibleResultCount).map((lead) => {
                  const isSaved = isLeadAlreadySaved(lead);
                  const isEmailed = Boolean(emailedLeadIds?.has(lead.id));
                  const isSelected = selectedLeadId === lead.id;
                  const isChecked = checkedLeadIds.has(lead.id);
                  const isEnriching = Boolean(enrichingIds[lead.id]);
                  const vLinks = generateVerificationLinks(lead.companyName, lead.city, lead.state);
                  const newness = getNewBusinessRating(lead.userRatingCount, lead.rating);

                  return (
                    <div
                      key={lead.id}
                      ref={(el) => {
                        cardRefs.current[lead.id] = el;
                      }}
                      onClick={() => setSelectedLeadId(lead.id)}
                      onMouseEnter={() => setHoveredLeadId(lead.id)}
                      onMouseLeave={() => setHoveredLeadId(null)}
                      className={`bg-white rounded-xl p-5 transition cursor-pointer border ${
                        isChecked
                          ? "border-indigo-500 bg-indigo-50/20"
                          : isSelected
                            ? "border-indigo-500 ring-1 ring-indigo-500/30"
                            : "border-slate-200 hover:border-slate-300"
                      }`}
                    >
                      {/* Top Row: Checkbox + Company Name + Rating + Save Button */}
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className="pt-0.5 shrink-0"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={() => toggleLeadSelection(lead.id)}
                              aria-label={`Select ${lead.companyName}`}
                              className="w-4 h-4 rounded border-slate-300 accent-indigo-600 cursor-pointer"
                            />
                          </div>

                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h3 className="text-base font-bold text-slate-900 leading-snug">
                                {lead.companyName}
                              </h3>
                            </div>

                          {/* Clean Zero-Pill Metadata Line */}
                          <div className="flex items-center flex-wrap gap-x-2 gap-y-1 text-xs text-slate-500 tabular-nums">
                            <span className="font-medium text-slate-700">
                              {lead.primaryTypeDisplayName || lead.specialty}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`font-semibold ${
                                newness.newnessRating >= 4.2
                                  ? "text-emerald-700"
                                  : newness.newnessRating >= 3.2
                                    ? "text-indigo-700"
                                    : "text-slate-500"
                              }`}
                            >
                              Newness Rating: {newness.newnessRating.toFixed(1)}/5 ({newness.stageLabel})
                            </span>
                            {typeof lead.rating === "number" && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                                  <Star className="w-3.5 h-3.5 fill-amber-500 text-amber-500" />
                                  {lead.rating.toFixed(1)} ({lead.userRatingCount || 0} reviews)
                                </span>
                              </>
                            )}
                          {typeof lead.openNow === "boolean" && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span
                                  className={
                                    lead.openNow ? "text-emerald-700 font-medium" : "text-slate-500"
                                  }
                                >
                                  {lead.openNow ? "Open Now" : "Closed"}
                                </span>
                              </>
                            )}
                          {isEmailed && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="font-semibold text-indigo-700 inline-flex items-center gap-1">
                                  <Check className="w-3 h-3" />
                                  Emailed
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                        </div>

                        <div
                          className="flex items-center gap-2 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              if (!isSaved) {
                                setSessionRevealedIds((prev) => {
                                  const next = new Set(prev);
                                  next.add(lead.id);
                                  return next;
                                });
                              }
                              onSaveLead(lead);
                            }}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                              isSaved
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 hover:bg-emerald-100"
                                : "bg-slate-900 text-white hover:bg-slate-800"
                            }`}
                          >
                            {isSaved ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Saved
                              </>
                            ) : (
                              <>
                                <Star className="w-3.5 h-3.5" />
                                Save Lead
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            onClick={() => onStartCampaign(lead)}
                            className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                              isEmailed
                                ? "bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100"
                                : "bg-indigo-600 hover:bg-indigo-700 text-white"
                            }`}
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            {isEmailed ? "Follow Up" : "Outreach"}
                          </button>
                        </div>
                      </div>

                      {/* Address & Contact Details */}
                      <div className="mt-3 pt-3 border-t border-slate-100 space-y-2 text-xs text-slate-600">
                        {lead.address && (
                          <div className="flex items-start gap-2">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
                            <span>{lead.address}</span>
                          </div>
                        )}

                        <div
                          className="flex flex-wrap items-center gap-x-4 gap-y-1.5"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {lead.phone ? (
                            <div className="inline-flex items-center gap-1.5 font-mono text-slate-800 tabular-nums">
                              <Phone className="w-3.5 h-3.5 text-slate-400" />
                              <a href={`tel:${lead.phone}`} className="hover:text-indigo-600">
                                {lead.phone}
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopyInfo(lead.phone, `ph_${lead.id}`)}
                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="Copy phone"
                              >
                                {copiedId === `ph_${lead.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          ) : (
                            <span className="text-slate-400">No phone listed on Maps</span>
                          )}

                          {lead.email ? (
                            <div className="inline-flex items-center gap-1.5 font-mono text-indigo-700 font-medium">
                              <Mail className="w-3.5 h-3.5 text-indigo-500" />
                              <a href={`mailto:${lead.email}`} className="hover:underline">
                                {lead.email}
                              </a>
                              <button
                                type="button"
                                onClick={() => handleCopyInfo(lead.email, `em_${lead.id}`)}
                                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="Copy email"
                              >
                                {copiedId === `em_${lead.id}` ? (
                                  <Check className="w-3 h-3 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                              </button>
                            </div>
                          ) : isEnriching ? (
                            <span className="inline-flex items-center gap-1 text-indigo-600 font-medium">
                              <Loader2 className="w-3 h-3 animate-spin" />
                              Finding email...
                            </span>
                          ) : processedEnrichIds.has(lead.id) ? (
                            <span className="text-slate-400 italic">No public email listed</span>
                          ) : null}

                          <span className="text-slate-500">
                            Decision Maker:{" "}
                            {isEnriching && !isRealOwnerName(lead.ownerName) ? (
                              <span className="inline-flex items-center gap-1 text-indigo-600 font-medium">
                                Researching owner...
                              </span>
                            ) : (
                              <>
                                <strong className="text-slate-800">{lead.ownerName}</strong>
                                {lead.ownerTitle && !lead.ownerName.includes("Lookup Owner") && (
                                  <span className="text-slate-500"> ({lead.ownerTitle})</span>
                                )}
                              </>
                            )}
                          </span>
                        </div>
                      </div>

                      {/* Verification Action Links + Social Media + Owner Lookup */}
                      <div
                        className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          {lead.website && (
                            <a
                              href={lead.website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:border-indigo-300 hover:text-indigo-700 font-medium transition whitespace-nowrap"
                            >
                              <Globe className="w-3 h-3" />
                              Website
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          {lead.linkedinUrl && (
                            <a
                              href={lead.linkedinUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-indigo-700 hover:border-indigo-300 font-medium transition whitespace-nowrap"
                            >
                              LinkedIn
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          {lead.facebookUrl && (
                            <a
                              href={lead.facebookUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-blue-700 hover:border-blue-300 font-medium transition whitespace-nowrap"
                            >
                              Facebook
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          {lead.instagramUrl && (
                            <a
                              href={lead.instagramUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-pink-700 hover:border-pink-300 font-medium transition whitespace-nowrap"
                            >
                              Instagram
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          <a
                            href={lead.googleMapsUrl || vLinks.googleMaps}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:border-emerald-300 hover:text-emerald-700 font-medium transition whitespace-nowrap"
                          >
                            <Navigation className="w-3 h-3" />
                            Maps
                            <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                          </a>

                          <a
                            href={lead.directoryUrl || vLinks.yelp}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 hover:border-slate-300 font-medium transition whitespace-nowrap"
                          >
                            {lead.directoryUrl
                              ? getDirectoryLabel(lead.directoryUrl, state)
                              : state === "FL"
                                ? "Sunbiz"
                                : `${currentStateObj.name} / Yelp`}
                            <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                          </a>

                          {!(lead.directoryUrl || "").toLowerCase().includes("wheree.com") && (
                            <a
                              href={vLinks.wheree}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition whitespace-nowrap"
                            >
                              Wheree
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          {!(lead.directoryUrl || "").toLowerCase().includes("mapquest.com") && (
                            <a
                              href={vLinks.mapquest}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition whitespace-nowrap"
                            >
                              MapQuest
                              <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                            </a>
                          )}

                          {!(lead.directoryUrl || "").toLowerCase().includes("dandb.com") &&
                            !(lead.directoryUrl || "").toLowerCase().includes("dnb.com") && (
                              <a
                                href={vLinks.dandb}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 text-slate-600 hover:border-indigo-300 hover:text-indigo-700 font-medium transition whitespace-nowrap"
                              >
                                D&amp;B
                                <ExternalLink className="w-2.5 h-2.5 opacity-60" />
                              </a>
                            )}
                        </div>

                        <button
                          type="button"
                          disabled={isEnriching}
                          onClick={() => handleEnrichLead(lead)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 text-xs font-semibold transition cursor-pointer whitespace-nowrap disabled:opacity-60"
                        >
                          {isEnriching ? (
                            <Loader2 className="w-3 h-3 animate-spin" />
                          ) : (
                            <UserSearch className="w-3 h-3" />
                          )}
                          {isEnriching ? "Finding Contacts..." : "Lookup Owner & Email"}
                        </button>
                      </div>

                      {/* Diagnostic Pain Point Preview */}
                      {lead.painPoints && lead.painPoints.length > 0 && (
                        <div className="mt-3 pt-2.5 border-t border-slate-100 text-xs text-slate-500">
                          <span className="font-semibold text-slate-700">Bookkeeping Angle: </span>
                          {lead.painPoints[0]}
                        </div>
                      )}
                    </div>
                  );
                })}

                {displayedLeads.length > visibleResultCount && (
                  <button
                    type="button"
                    onClick={() => setVisibleResultCount((c) => c + 50)}
                    className="w-full py-2.5 bg-slate-50 border border-slate-200 hover:border-indigo-300 text-indigo-700 text-xs font-semibold rounded-xl transition cursor-pointer"
                  >
                    Show +50 More Found Businesses ({displayedLeads.length - visibleResultCount} remaining in list)
                  </button>
                )}

                {/* Zone Expansion & Pagination Controls */}
                <div className="pt-2 space-y-2.5">
                  {nextPageToken && (
                    <button
                      type="button"
                      disabled={loadingMore || loadingZone}
                      onClick={() => executeSearch({ pageToken: nextPageToken })}
                      className="w-full py-3 bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-sm font-semibold rounded-xl transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {loadingMore ? (
                        <>
                          <Loader2 className="w-4 h-4 animate-spin" />
                          Loading next 20 businesses...
                        </>
                      ) : (
                        "Load Next 20 Businesses (Current Zone)"
                      )}
                    </button>
                  )}

                  {hasMoreZones && (
                    <div className="bg-slate-100 border border-slate-200 rounded-xl p-4 space-y-2.5">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Google Maps caps each individual query at 60 places. Sweep another corridor, suburb, or nearby city across Greater <strong>{city}, {state}</strong> to keep pulling 60–300+ unique businesses.
                      </p>
                      <button
                        type="button"
                        disabled={loadingZone || loadingMore}
                        onClick={() => executeSearch({ nextZone: true })}
                        className="w-full py-2.5 px-4 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        {loadingZone ? (
                          <>
                            <Loader2 className="w-4 h-4 animate-spin" />
                            Scanning Next {city} Metro Area...
                          </>
                        ) : (
                          <>
                            <MapPin className="w-4 h-4 text-indigo-400" />
                            Scan More {city} Metro Areas &amp; Nearby Cities (+Up to 60 More)
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Right 5 cols: Sticky Live Google Map */}
              <div
                className={`lg:col-span-5 lg:sticky lg:top-4 ${
                  mobileView === "list" ? "hidden lg:block" : "block"
                }`}
              >
                {mapsApiReady ? (
                  <LeadMapPanel
                    leads={displayedLeads}
                    selectedLeadId={selectedLeadId}
                    hoveredLeadId={hoveredLeadId}
                    savedLeadIds={savedLeadIds}
                    defaultCenter={defaultCenter}
                    onSelectLead={handleSelectLeadFromMap}
                    onHoverLead={setHoveredLeadId}
                    onSaveLead={onSaveLead}
                    onSearchMapArea={(center) => executeSearch({ locationBias: center })}
                    isSearching={loading}
                  />
                ) : (
                  <div className="h-[460px] bg-slate-100 border border-slate-200 rounded-xl flex items-center justify-center text-sm text-slate-500">
                    Loading Google Maps...
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default React.memo(LeadSearch);
