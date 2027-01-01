export interface ChainFilterCandidate {
  companyName?: string;
  website?: string;
  primaryTypeDisplayName?: string;
  osmBrandWikidata?: string;
  osmBrand?: string;
  employeeCount?: number;
  userRatingCount?: number;
  address?: string;
}

// Multi-word or unmistakable US national / large regional chains & franchises (10+ to 1000+ branches)
const CHAIN_PHRASES: string[] = [
  // Fast food, coffee, pizza, casual dining chains
  "mcdonald's",
  "mcdonalds",
  "burger king",
  "wendy's",
  "taco bell",
  "kentucky fried chicken",
  "popeyes",
  "chick-fil-a",
  "chick fil a",
  "jimmy john's",
  "jersey mike's",
  "firehouse subs",
  "chipotle",
  "panera bread",
  "panda express",
  "starbucks",
  "dunkin'",
  "dunkin donuts",
  "krispy kreme",
  "tim hortons",
  "baskin-robbins",
  "baskin robbins",
  "dairy queen",
  "sonic drive-in",
  "arby's",
  "hardee's",
  "carl's jr",
  "jack in the box",
  "whataburger",
  "culver's",
  "five guys",
  "shake shack",
  "in-n-out",
  "raising cane's",
  "zaxby's",
  "bojangles",
  "wingstop",
  "buffalo wild wings",
  "domino's",
  "pizza hut",
  "papa john's",
  "papa johns",
  "little caesars",
  "marco's pizza",
  "olive garden",
  "applebee's",
  "chili's",
  "tgi fridays",
  "outback steakhouse",
  "texas roadhouse",
  "longhorn steakhouse",
  "red lobster",
  "red robin",
  "cheesecake factory",
  "p.f. chang's",
  "pf changs",
  "denny's",
  "ihop",
  "waffle house",
  "cracker barrel",
  "bob evans",
  "first watch",
  "smoothie king",
  "tropical smoothie",
  "jamba juice",
  "cold stone creamery",
  "crumbl cookies",
  "insomnia cookies",
  "nothing bundt cakes",
  "einstein bros",
  "noodles & company",
  "moe's southwest",
  "qdoba",
  "pollo tropical",
  "portillo's",
  "7-eleven",
  "circle k",
  "buc-ee's",
  "golden corral",
  "jason's deli",
  "mcalister's deli",
  "sweetgreen",
  "bonefish grill",
  "carrabba's",
  "miller's ale house",
  "yard house",
  "bj's restaurant",
  "dave & buster's",
  "hooters",
  "twin peaks",
  "checkers",
  "rally's",
  "church's chicken",
  "el pollo loco",
  "del taco",
  "steak 'n shake",
  "krystal",
  "boston market",
  "ruby tuesday",
  "perkins",
  "village inn",
  "auntie anne's",
  "cinnabon",
  "caribou coffee",
  "peet's coffee",
  "dutch bros",
  "scooter's coffee",
  "playa bowls",
  "pokeworks",
  "mod pizza",
  "blaze pizza",
  "hungry howie's",
  "jet's pizza",
  "cicis pizza",
  "chuck e. cheese",
  "tijuana flats",
  "4 rivers smokehouse",
  "huey magoo's",
  "keke's breakfast",
  "another broken egg",
  "metro diner",
  "jeremiah's italian ice",
  "foxtail coffee",
  "bolay",
  "torchy's tacos",
  "velvet taco",
  "bento asian kitchen",
  "ford's garage",
  "bahama breeze",
  "seasons 52",
  "the capital grille",
  "ruth's chris",
  "cheddar's scratch",
  "benihana",
  "kobe japanese",
  "pei wei",
  "newk's eatery",
  "snooze an a.m.",
  "flanigan's",
  "california pizza kitchen",
  "brio italian",

  // Retail, grocery, pharmacy, big box, telecom
  "walmart",
  "sam's club",
  "bj's wholesale",
  "costco",
  "home depot",
  "the home depot",
  "lowe's",
  "ace hardware",
  "harbor freight",
  "tractor supply",
  "best buy",
  "cvs pharmacy",
  "walgreens",
  "rite aid",
  "publix",
  "kroger",
  "trader joe's",
  "whole foods",
  "winn-dixie",
  "sprouts farmers market",
  "dollar general",
  "dollar tree",
  "family dollar",
  "five below",
  "marshalls",
  "tj maxx",
  "t.j. maxx",
  "ross dress for less",
  "burlington",
  "kohl's",
  "macy's",
  "nordstrom",
  "old navy",
  "victoria's secret",
  "bath & body works",
  "sephora",
  "ulta beauty",
  "petsmart",
  "petco",
  "office depot",
  "officemax",
  "hobby lobby",
  "mattress firm",
  "gamestop",
  "t-mobile",
  "metro by t-mobile",
  "cricket wireless",
  "boost mobile",
  "verizon authorized",
  "at&t store",
  "sherwin-williams",
  "benjamin moore",
  "floor & decor",

  // Auto repair, parts, tires, oil, wash, rental
  "jiffy lube",
  "valvoline",
  "take 5 oil",
  "take 5 car wash",
  "midas",
  "meineke",
  "pep boys",
  "autozone",
  "advance auto parts",
  "o'reilly auto",
  "napa auto parts",
  "firestone complete",
  "goodyear auto",
  "discount tire",
  "tires plus",
  "tire kingdom",
  "caliber collision",
  "gerber collision",
  "service king",
  "safelite",
  "maaco",
  "mister car wash",
  "enterprise rent-a-car",
  "hertz",
  "avis car rental",
  "budget car rental",
  "u-haul",
  "aamco",
  "christian brothers automotive",
  "precision tune auto",
  "monro auto",
  "big o tires",

  // Medical, dental, vision, fitness, salons, wellness
  "aspen dental",
  "heartland dental",
  "pacific dental",
  "comfort dental",
  "gentle dental",
  "sage dental",
  "greenberg dental",
  "centra care",
  "minuteclinic",
  "medexpress",
  "concentra",
  "quest diagnostics",
  "labcorp",
  "lenscrafters",
  "pearle vision",
  "stanton optical",
  "great clips",
  "supercuts",
  "sport clips",
  "fantastic sams",
  "hair cuttery",
  "floyd's 99",
  "european wax center",
  "massage envy",
  "hand & stone",
  "planet fitness",
  "la fitness",
  "crunch fitness",
  "orangetheory",
  "anytime fitness",
  "pure barre",
  "club pilates",
  "f45 training",
  "stretchlab",
  "the joint chiropractic",
  "banfield pet hospital",

  // Home services, contractors, cleaning, logistics, real estate, tax chains
  "roto-rooter",
  "mr. rooter",
  "mr. handyman",
  "mr. electric",
  "aire serv",
  "one hour heating",
  "benjamin franklin plumbing",
  "mister sparky",
  "servicemaster",
  "servpro",
  "stanley steemer",
  "merry maids",
  "molly maid",
  "two men and a truck",
  "terminix",
  "orkin",
  "trugreen",
  "massey services",
  "ars/rescue rooter",
  "rescue rooter",
  "keller williams",
  "re/max",
  "coldwell banker",
  "century 21",
  "berkshire hathaway homeservices",
  "h&r block",
  "jackson hewitt",
  "liberty tax",
  "the ups store",
  "fedex office",
  "edward jones",
  "state farm",
  "window world",
  "renewal by andersen",
  "leafguard",
  "bath fitter",
  "1-800-got-junk",
  "college hunks",

  // National banks, mega insurance carriers, mortgage giants & enterprise finance
  "bank of america",
  "chase bank",
  "jpmorgan",
  "wells fargo",
  "citibank",
  "td bank",
  "truist",
  "pnc bank",
  "regions bank",
  "capital one",
  "fifth third",
  "citizens bank",
  "suntrust",
  "allstate",
  "geico",
  "progressive",
  "liberty mutual",
  "nationwide",
  "farmers insurance",
  "travelers insurance",
  "metlife",
  "prudential",
  "northwestern mutual",
  "american family insurance",
  "morgan stanley",
  "merrill lynch",
  "charles schwab",
  "fidelity investments",
  "raymond james",
  "usaa",
  "aflac",
  "new york life",
  "massmutual",
  "rocket mortgage",
  "quicken loans",
  "loandepot",
  "guild mortgage",
  "crosscountry mortgage",
  "cross country mortgage",
  "movement mortgage",
  "fairway independent",
  "freedom mortgage",
  "pennymac",

  // Hospitals, health systems, large clinics & national pet/vet chains
  "adventhealth",
  "orlando health",
  "hca healthcare",
  "kaiser permanente",
  "mayo clinic",
  "cleveland clinic",
  "mount sinai",
  "baptist health",
  "memorial health",
  "ascension health",
  "providence health",
  "commonspirit",
  "unitedhealthcare",
  "anthem blue",
  "cigna",
  "humana",
  "vca animal",
  "bluepearl",
  "thrive pet",
  "vetco",
  "medvet",
  "davita",
  "fresenius",

  // Hotel, resort, childcare, tutoring, fitness, moving, storage & pest chains
  "marriott",
  "hilton",
  "hyatt",
  "sheraton",
  "westin",
  "holiday inn",
  "hampton inn",
  "courtyard by",
  "embassy suites",
  "fairfield inn",
  "best western",
  "la quinta",
  "wyndham",
  "ramada",
  "motel 6",
  "super 8",
  "doubletree",
  "ritz-carlton",
  "four seasons",
  "homewood suites",
  "residence inn",
  "comfort inn",
  "quality inn",
  "days inn",
  "extended stay america",
  "kindercare",
  "bright horizons",
  "goddard school",
  "primrose school",
  "learning care group",
  "kumon",
  "mathnasium",
  "sylvan learning",
  "huntington learning",
  "school of rock",
  "gold's gym",
  "equinox",
  "lifetime fitness",
  "life time",
  "24 hour fitness",
  "retro fitness",
  "eos fitness",
  "snap fitness",
  "burn boot camp",
  "allied van lines",
  "mayflower transit",
  "united van lines",
  "bekins",
  "atlas van lines",
  "north american van lines",
  "public storage",
  "extra space storage",
  "cubesmart",
  "life storage",
  "rentokil",
  "ehrlich",
  "western exterminator",
  "truly nolen",
  "aptive environmental",
  "fox pest",
  "hawx pest",

  // Mega enterprise corporations, consulting firms & auto dealership groups
  "lockheed martin",
  "northrop grumman",
  "boeing",
  "raytheon",
  "general dynamics",
  "siemens",
  "honeywell",
  "general electric",
  "deloitte",
  "pricewaterhousecoopers",
  "kpmg",
  "ernst & young",
  "accenture",
  "mckinsey",
  "boston consulting",
  "bain & company",
  "paychex",
  "intuit",
  "salesforce",
  "autonation",
  "carmax",
  "carvana",
  "penske",
  "lithia motors",
  "sonic automotive",
  "asbury automotive",
  "group 1 automotive",
  "hendrick automotive",
];

// Exact brand names (only match as standalone name or with trailing store/location marker to avoid false positives)
const EXACT_CHAIN_NAMES = new Set<string>([
  "kfc",
  "subway",
  "target",
  "aldi",
  "wawa",
  "sheetz",
  "cava",
  "pdq",
  "qdoba",
  "staples",
  "michaels",
  "ikea",
  "gap",
  "verizon",
  "at&t",
  "fedex",
  "ups",
  "dhl",
  "usps",
  "ymca",
  "pods",
  "goodwill",
  "sears",
  "jcpenney",
  "dillard's",
  "nordstrom",
  "apple",
  "chevron",
  "shell",
  "exxon",
  "mobil",
  "bp",
  "citgo",
  "sunoco",
  "marathon",
  "speedway",
  "racetrac",
  "sonny's bbq",
  "chuy's",
  "culvers",
  "sonic",
  "arby's",
  "wendy's",
  "denny's",
  "chili's",
  "popeyes",
  "chipotle",
]);

const CHAIN_DOMAIN_FRAGMENTS: string[] = [
  "mcdonalds.com",
  "bk.com",
  "wendys.com",
  "tacobell.com",
  "kfc.com",
  "popeyes.com",
  "chick-fil-a.com",
  "subway.com",
  "jimmyjohns.com",
  "jerseymikes.com",
  "firehousesubs.com",
  "chipotle.com",
  "panerabread.com",
  "pandaexpress.com",
  "starbucks.com",
  "dunkindonuts.com",
  "krispykreme.com",
  "dominos.com",
  "pizzahut.com",
  "papajohns.com",
  "littlecaesars.com",
  "olivegarden.com",
  "applebees.com",
  "chilis.com",
  "outback.com",
  "texasroadhouse.com",
  "longhornsteakhouse.com",
  "redlobster.com",
  "dennys.com",
  "ihop.com",
  "wafflehouse.com",
  "crackerbarrel.com",
  "firstwatch.com",
  "smoothieking.com",
  "tropicalsmoothiecafe.com",
  "walmart.com",
  "target.com",
  "costco.com",
  "samsclub.com",
  "homedepot.com",
  "lowes.com",
  "acehardware.com",
  "harborfreight.com",
  "bestbuy.com",
  "cvs.com",
  "walgreens.com",
  "publix.com",
  "kroger.com",
  "aldi.us",
  "dollargeneral.com",
  "dollartree.com",
  "familydollar.com",
  "jiffylube.com",
  "valvoline.com",
  "midas.com",
  "meineke.com",
  "pepboys.com",
  "autozone.com",
  "advanceautoparts.com",
  "oreillyauto.com",
  "firestonecompleteautocare.com",
  "goodyear.com",
  "discounttire.com",
  "tiresplus.com",
  "tirekingdom.com",
  "caliber.com",
  "safelite.com",
  "maaco.com",
  "mistercarwash.com",
  "enterprise.com",
  "uhaul.com",
  "aspendental.com",
  "greatclips.com",
  "supercuts.com",
  "sportclips.com",
  "massageenvy.com",
  "planetfitness.com",
  "lafitness.com",
  "orangetheory.com",
  "anytimefitness.com",
  "rotorooter.com",
  "mrrooter.com",
  "servicemaster.com",
  "servpro.com",
  "stanleysteemer.com",
  "merrymaids.com",
  "mollymaid.com",
  "twomenandatruck.com",
  "terminix.com",
  "orkin.com",
  "trugreen.com",
  "hrblock.com",
  "jacksonhewitt.com",
  "libertytax.com",
  "theupsstore.com",
  "ups.com",
  "fedex.com",
  "kw.com",
  "remax.com",
  "coldwellbanker.com",
  "century21.com",
  "sherwin-williams.com",
  "7-eleven.com",
  "circlek.com",
  "wawa.com",
  "bankofamerica.com",
  "chase.com",
  "wellsfargo.com",
  "citibank.com",
  "capitalone.com",
  "truist.com",
  "pnc.com",
  "allstate.com",
  "geico.com",
  "progressive.com",
  "statefarm.com",
  "libertymutual.com",
  "nationwide.com",
  "farmers.com",
  "marriott.com",
  "hilton.com",
  "ihg.com",
  "hyatt.com",
  "wyndhamhotels.com",
  "kindercare.com",
  "goddardschool.com",
  "primroseschools.com",
  "publicstorage.com",
  "extraspace.com",
  "cubesmart.com",
  "adventhealth.com",
  "orlandohealth.com",
  "vcahospitals.com",
  "rocketmortgage.com",
  "loandepot.com",
  "deloitte.com",
  "kpmg.com",
  "ey.com",
  "pwc.com",
  "accenture.com",
  "carmax.com",
  "carvana.com",
  "autonation.com",
];

const DIRECTORY_AND_SOCIAL_HOSTS = new Set<string>([
  "facebook.com",
  "instagram.com",
  "linkedin.com",
  "twitter.com",
  "x.com",
  "tiktok.com",
  "youtube.com",
  "yelp.com",
  "google.com",
  "maps.google.com",
  "mapquest.com",
  "wheree.com",
  "dandb.com",
  "bbb.org",
  "yellowpages.com",
  "zillow.com",
  "realtor.com",
  "houzz.com",
  "angi.com",
  "doordash.com",
  "opentable.com",
  "grubhub.com",
  "ubereats.com",
  "linktr.ee",
]);

export function normalizeBusinessRootName(name: string): string {
  return (name || "")
    .toLowerCase()
    .replace(/[#]\s*\d+/g, "")
    .replace(/\b(store|unit|branch|location)\s*#?\s*\d+\b/gi, "")
    .replace(/\b(llc|inc|corp|co|ltd|pllc|pa|pc)\b\.?/gi, "")
    .replace(/[^a-z0-9\s&']/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeBrandCoreName(name: string): string {
  // Strip branch/city qualifiers like "Tijuana Flats - Winter Park", "Acme Dental | Lake Nona", "Foo (Kissimmee)"
  const stripped = (name || "")
    .replace(/\s*\([^)]{2,40}\)\s*$/g, "")
    .replace(/\s*(?:-|–|—|\||\/)\s+[A-Za-z0-9\s.'#]{2,45}$/g, "")
    .replace(/\s+\b(?:at|of|in)\s+[A-Za-z0-9\s.'#]{2,35}$/gi, "");
  const core = normalizeBusinessRootName(stripped);
  return core.length >= 3 ? core : normalizeBusinessRootName(name);
}

function extractBusinessHostKey(website?: string): string {
  const raw = (website || "").trim();
  if (!raw) return "";
  try {
    const normalized = raw.startsWith("http") ? raw : `https://${raw}`;
    const host = new URL(normalized).hostname.toLowerCase().replace(/^www\./, "");
    if (!host) return "";
    if (
      Array.from(DIRECTORY_AND_SOCIAL_HOSTS).some(
        (d) => host === d || host.endsWith(`.${d}`)
      )
    ) {
      return "";
    }
    return host;
  } catch {
    return "";
  }
}

function normalizeBranchAddressKey(candidate: ChainFilterCandidate, fallbackIdx: number): string {
  const addr = (candidate.address || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return addr.length >= 6 ? addr : `__row_${fallbackIdx}`;
}

export function getChainExclusionReason(candidate: ChainFilterCandidate): string | null {
  const rawName = (candidate.companyName || "").trim();
  const lowerName = rawName.toLowerCase();
  const normalizedName = normalizeBusinessRootName(rawName);

  if (!rawName) return null;

  // 1. Explicit OpenStreetMap Wikidata brand/operator tag (virtually always multi-branch chains)
  if (candidate.osmBrandWikidata) {
    return "OSM Verified Chain Brand";
  }

  // 1b. Large institutional / enterprise / government / mega-facility keywords
  const INSTITUTIONAL_NAME_RE =
    /\b(hospital|medical center|health system|university|community college|state college|school district|public schools|city of\s+\w+|county of\s+\w+|state of\s+\w+|department of\s+\w+|municipality|courthouse|shopping mall|outlet mall|theme park|convention center|international airport|corporate headquarters|headquarters)\b/i;
  if (INSTITUTIONAL_NAME_RE.test(rawName)) {
    return "Large Institution / Public Facility";
  }

  // 1c. Google primary type clearly indicates a large institution, retail bank, hotel, or mega-venue
  const rawType = (candidate.primaryTypeDisplayName || "").trim();
  if (
    rawType &&
    /^(hospital|university|college|shopping mall|department store|airport|government office|city hall|courthouse|police department|fire station|post office|bank|credit union|hotel|resort hotel|motel|convention center|stadium|amusement park)$/i.test(
      rawType
    )
  ) {
    return `Large Institution (${rawType})`;
  }

  // 1d. Explicit large employer (> 50 employees) or mega-scale venue (4,000+ reviews)
  if (typeof candidate.employeeCount === "number" && candidate.employeeCount > 50) {
    return `Large Company (${candidate.employeeCount}+ employees)`;
  }
  if (typeof candidate.userRatingCount === "number" && candidate.userRatingCount >= 4000) {
    return `Mega-Scale Venue (${candidate.userRatingCount.toLocaleString()}+ reviews)`;
  }

  // 2. Store / Branch number marker (#104, Store #22, Unit #8)
  if (/#\s*\d{2,}\b|\b(?:store|branch|unit)\s*#?\s*\d{1,5}\b/i.test(rawName)) {
    return "Multi-Branch Store Number";
  }

  // 3. Exact chain names or chain name + location/separator suffix (e.g. "Subway", "Target - East Orlando")
  for (const exact of EXACT_CHAIN_NAMES) {
    if (
      normalizedName === exact ||
      lowerName === exact ||
      lowerName.startsWith(`${exact} -`) ||
      lowerName.startsWith(`${exact} #`) ||
      lowerName.startsWith(`${exact} (`) ||
      lowerName.startsWith(`${exact} of `) ||
      lowerName.startsWith(`${exact} at `)
    ) {
      return `National/Regional Chain (${exact})`;
    }
  }

  // 4. Multi-word chain/franchise phrase match in business name or OSM brand
  const brandSurface = `${lowerName} ${(candidate.osmBrand || "").toLowerCase()}`;
  for (const phrase of CHAIN_PHRASES) {
    if (brandSurface.includes(phrase)) {
      return `National/Regional Chain (${phrase})`;
    }
  }

  // 5. Corporate / Franchise multi-location URL & subdomain patterns
  const rawWebsite = (candidate.website || "").trim();
  if (rawWebsite) {
    try {
      const normalizedUrl = rawWebsite.startsWith("http") ? rawWebsite : `https://${rawWebsite}`;
      const u = new URL(normalizedUrl);
      const host = u.hostname.toLowerCase().replace(/^www\./, "");
      const path = u.pathname.toLowerCase();

      if (CHAIN_DOMAIN_FRAGMENTS.some((dom) => host === dom || host.endsWith(`.${dom}`))) {
        return `Chain Corporate Domain (${host})`;
      }

      if (/^(?:locations?|stores?|branches?|franchises?|restaurants|clinics|order)\./i.test(host)) {
        return `Multi-Location Subdomain (${host})`;
      }

      // Deep state/city/store locator path like /locations/fl/orlando/... or /stores/1042
      if (
        /\/(?:locations?|stores?|branches?|store-locator|find-a-location|franchises?)\/[a-z]{2}\/[^/]+/i.test(path) ||
        /\/(?:locations?|stores?|branches?)\/[^/]+\/[^/]+\/[^/]+/i.test(path) ||
        /\/(?:store|location|branch)[-_]?\d{2,}/i.test(path)
      ) {
        return "Multi-Location Corporate Locator URL";
      }
    } catch {
      // ignore invalid URL
    }
  }

  return null;
}

export function isLikelyLargeChain(candidate: ChainFilterCandidate): boolean {
  return getChainExclusionReason(candidate) !== null;
}

export function filterToSmallBusinesses<T extends ChainFilterCandidate>(
  leads: T[],
  maxBranchesInMetro = 5
): { smallBusinesses: T[]; excludedCount: number } {
  const firstPass: T[] = [];
  let excludedCount = 0;

  for (const item of leads) {
    if (isLikelyLargeChain(item)) {
      excludedCount += 1;
    } else {
      firstPass.push(item);
    }
  }

  // Count distinct physical branch addresses across the entire metro per brand core name AND per business domain
  const brandAddressSets = new Map<string, Set<string>>();
  const hostAddressSets = new Map<string, Set<string>>();

  firstPass.forEach((item, idx) => {
    const addrKey = normalizeBranchAddressKey(item, idx);
    const core = normalizeBrandCoreName(item.companyName || "");
    if (core.length >= 3) {
      let set = brandAddressSets.get(core);
      if (!set) {
        set = new Set<string>();
        brandAddressSets.set(core, set);
      }
      set.add(addrKey);
    }

    const host = extractBusinessHostKey(item.website);
    if (host) {
      let set = hostAddressSets.get(host);
      if (!set) {
        set = new Set<string>();
        hostAddressSets.set(host, set);
      }
      set.add(addrKey);
    }
  });

  const smallBusinesses: T[] = [];
  for (const item of firstPass) {
    const core = normalizeBrandCoreName(item.companyName || "");
    const host = extractBusinessHostKey(item.website);
    const tooManyNameBranches =
      core.length >= 3 && (brandAddressSets.get(core)?.size || 0) > maxBranchesInMetro;
    const tooManyDomainBranches =
      Boolean(host) && (hostAddressSets.get(host)?.size || 0) > maxBranchesInMetro;

    if (tooManyNameBranches || tooManyDomainBranches) {
      excludedCount += 1;
    } else {
      smallBusinesses.push(item);
    }
  }

  return { smallBusinesses, excludedCount };
}
