export enum LeadStatus {
  DRAFT = 'Draft',
  SENT = 'Sent',
  REPLIED = 'Replied',
  BOOKED = 'Booked Call',
  WON = 'Closed Won',
  LOST = 'Not Interested',
}

export enum ConstructionSpecialty {
  // Construction & Home Trades
  GENERAL_CONTRACTOR = 'General Contractor',
  ROOFING = 'Roofing',
  PLUMBING = 'Plumbing',
  RENOVATION = 'Renovation & Remodeling',
  ARCHITECTURE_DESIGN = 'Architecture & Interior Design',
  HVAC = 'HVAC',
  ELECTRICAL = 'Electrical',
  LANDSCAPING = 'Landscaping & Hardscaping',
  LAWN_CARE = 'Lawn Care',
  PAINTING = 'Painting',
  FLOORING = 'Flooring',
  PEST_POOL_SERVICE = 'Pest Control & Pool Service',
  MOVING_STORAGE = 'Moving & Storage',
  // Restaurants, Food & Retail
  RESTAURANTS = 'Restaurants & Cafes',
  CATERING_BAKERY = 'Catering & Bakery',
  RETAIL_ECOM = 'Retail & E-commerce',
  // Small Service & Professional Businesses
  AUTO_REPAIR = 'Auto Repair & Detailing',
  CLEANING_JANITORIAL = 'Cleaning & Janitorial',
  MEDICAL_DENTAL = 'Medical & Dental Clinics',
  VETERINARY_PET = 'Veterinary & Pet Care',
  SALON_SPA = 'Salon, Spa & Wellness',
  FITNESS_STUDIOS = 'Fitness & Martial Arts Studios',
  CHILDCARE_TUTORING = 'Childcare & Tutoring',
  EVENT_PHOTOGRAPHY = 'Photography & Event Services',
  REAL_ESTATE = 'Real Estate & Property Mgmt',
  MORTGAGE_BROKERS = 'Mortgage Brokers & Loan Officers',
  HOME_INSPECTORS = 'Home Inspectors',
  LAW_FIRM = 'Law Firms & Attorneys',
  CPA_ACCOUNTING = 'CPA, Tax & Accounting Firms',
  INSURANCE_AGENCIES = 'Insurance Agencies',
  MARKETING_CREATIVE = 'Marketing & Creative Agencies',
  IT_TECH_REPAIR = 'IT & Tech Repair',
  TRUCKING_LOGISTICS = 'Trucking & Logistics',
  LOCAL_SERVICE = 'Local Service Business',
}

export enum ServiceOffering {
  ALL_SERVICES = 'All Services (Bookkeeping, Cleanup, Payroll, Tax Prep & More)',
  BOOKKEEPING = 'Full-Service Monthly Bookkeeping (QBO / Xero)',
  CATCHUP_CLEANUP = 'Catch-Up & Clean-Up Bookkeeping (Backlog)',
  PAYROLL_TAX = 'Payroll & Payroll Tax Support (941 / W-2)',
  US_TAX_PREP = 'US Business & Personal Tax Prep (Under EA)',
  TAX_YEAR_END_1099 = 'Year-End Close, 1099-NEC & Tax-Ready Books',
  CPA_CLIENT_SUPPORT = 'CPA / Tax Firm Client-File Support (Review-Ready)',
  CONSTRUCTION_JOB_COSTING = 'Construction Job Costing (Buildertrend / JobTread)',
  POS_ECOM_SYNC = 'POS, Square, Toast, Shopify & A2X Reconciliation',
  TRUST_IOLTA_ESCROW = 'Law IOLTA & Real Estate Trust / Escrow',
  FULL_SUITE = 'Full-Cycle Bookkeeping, A/P, A/R & Reporting',
}

export const INDUSTRY_GROUPS: Array<{
  label: string;
  items: ConstructionSpecialty[];
}> = [
  {
    label: 'Restaurants, Food & Retail',
    items: [
      ConstructionSpecialty.RESTAURANTS,
      ConstructionSpecialty.CATERING_BAKERY,
      ConstructionSpecialty.RETAIL_ECOM,
    ],
  },
  {
    label: 'Small Professional & B2B Firms',
    items: [
      ConstructionSpecialty.CPA_ACCOUNTING,
      ConstructionSpecialty.LAW_FIRM,
      ConstructionSpecialty.REAL_ESTATE,
      ConstructionSpecialty.MORTGAGE_BROKERS,
      ConstructionSpecialty.HOME_INSPECTORS,
      ConstructionSpecialty.INSURANCE_AGENCIES,
      ConstructionSpecialty.MARKETING_CREATIVE,
      ConstructionSpecialty.IT_TECH_REPAIR,
      ConstructionSpecialty.MEDICAL_DENTAL,
    ],
  },
  {
    label: 'Local Consumer & Care Services',
    items: [
      ConstructionSpecialty.AUTO_REPAIR,
      ConstructionSpecialty.CLEANING_JANITORIAL,
      ConstructionSpecialty.SALON_SPA,
      ConstructionSpecialty.VETERINARY_PET,
      ConstructionSpecialty.FITNESS_STUDIOS,
      ConstructionSpecialty.CHILDCARE_TUTORING,
      ConstructionSpecialty.EVENT_PHOTOGRAPHY,
      ConstructionSpecialty.TRUCKING_LOGISTICS,
      ConstructionSpecialty.LOCAL_SERVICE,
    ],
  },
  {
    label: 'Construction, Design & Home Trades',
    items: [
      ConstructionSpecialty.GENERAL_CONTRACTOR,
      ConstructionSpecialty.ARCHITECTURE_DESIGN,
      ConstructionSpecialty.ROOFING,
      ConstructionSpecialty.RENOVATION,
      ConstructionSpecialty.HVAC,
      ConstructionSpecialty.PLUMBING,
      ConstructionSpecialty.ELECTRICAL,
      ConstructionSpecialty.LANDSCAPING,
      ConstructionSpecialty.LAWN_CARE,
      ConstructionSpecialty.PAINTING,
      ConstructionSpecialty.FLOORING,
      ConstructionSpecialty.PEST_POOL_SERVICE,
      ConstructionSpecialty.MOVING_STORAGE,
    ],
  },
];

export interface SenderProfile {
  senderName: string;
  senderEmail: string;
  firmName: string;
  senderTitle: string;
  senderPhone: string;
  bookingLink: string;
  portfolioUrl?: string;
  upworkUrl?: string;
  linkedinProfileUrl?: string;
  defaultServiceFocus: string;
}

export interface LeadLocation {
  lat: number;
  lng: number;
}

export interface Lead {
  id: string;
  placeId?: string;
  companyName: string;
  ownerName: string;
  ownerTitle: string;
  email: string;
  phone: string;
  website?: string;
  contactUrl?: string;
  address?: string;
  googleMapsUrl?: string;
  directionsUrl?: string;
  reviewsUrl?: string;
  directoryUrl?: string;
  linkedinUrl?: string;
  facebookUrl?: string;
  instagramUrl?: string;
  /** Ephemeral coordinates from live Google Maps session (not persisted long-term to Firestore) */
  location?: LeadLocation;
  rating?: number;
  userRatingCount?: number;
  openNow?: boolean;
  primaryTypeDisplayName?: string;
  businessStatus?: string;
  isVerified?: boolean;
  verifiedSources?: string[];
  city: string;
  state: string;
  specialty: ConstructionSpecialty;
  serviceFocus?: string;
  employeeCount: number;
  estimatedRevenue: string;
  bookkeepingSystem: string;
  painPoints: string[];
  monthlyRetainerValue?: number;
  saved: boolean;
  notes?: string;
  status: LeadStatus;
  createdAt: string;
  updatedAt?: string;
}

export interface Template {
  id: string;
  name: string;
  subject: string;
  emailBody: string;
  linkedinMessage: string;
  specialtyFocus?: ConstructionSpecialty;
  serviceFocus?: string;
  isDefault: boolean;
  description: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SearchFilters {
  specialty: string;
  city: string;
  state: string;
  employeeCountMin: number;
  employeeCountMax: number;
  revenueRange: string;
  bookkeepingSystem: string;
}

export interface OutreachActivity {
  id: string;
  leadId: string;
  companyName: string;
  templateId: string;
  emailDraft: string;
  linkedinDraft: string;
  createdAt?: string;
  updatedAt: string;
}

export interface DashboardStats {
  totalLeadsSearched: number;
  totalSavedLeads: number;
  totalContactedLeads: number;
  bookedCalls: number;
  closedWon: number;
  wonValue: number;
}
