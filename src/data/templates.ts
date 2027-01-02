import { Template, ConstructionSpecialty, ServiceOffering } from "../types";

export const DEFAULT_TEMPLATES: Template[] = [
  {
    id: "temp_construction_jobcost_asraf",
    name: "Construction & Remodeling: General Books, Job Costing & Buildertrend/JobTread",
    subject: "General books & job costing for {companyName} in {city}",
    emailBody: `Hi {ownerName},

I noticed {companyName} in {city} and wanted to reach out directly. In construction, keeping both general bookkeeping and per-job costing accurate across QuickBooks Online, Xero, Wave, or FreshBooks alongside Buildertrend or JobTread takes steady attention. When they drift out of sync, margins turn into guesswork until a project closes.

I'm {senderName} (Accountant | Bookkeeper | US Tax Preparer). I handle both general construction bookkeeping and job costing, and recently reviewed, coded, and reconciled 2,195+ uncategorized transactions for a US renovation contractor with Buildertrend/JobTread cost-code mapping.

Would you be open to a brief 15-minute look at your general books and job costing setup? If you already have dedicated construction bookkeeping covered, no worries, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName}'s projects in {city}. I handle both general construction bookkeeping and Buildertrend/JobTread job costing across QBO, Xero, Wave, and FreshBooks (recently cleaned up 2,195+ transactions for a US contractor). Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.GENERAL_CONTRACTOR,
    serviceFocus: ServiceOffering.CONSTRUCTION_JOB_COSTING,
    isDefault: true,
    description: "Construction general bookkeeping + job costing pitch with Buildertrend/JobTread and multi-platform support (QBO, Xero, Wave, FreshBooks)."
  },
  {
    id: "temp_restaurant_square_pos",
    name: "Restaurants & Cafes: Restaurant365, Square POS & Multi-Platform Books",
    subject: "Restaurant365 & Square POS reconciliation for {companyName}",
    emailBody: `Hi {ownerName},

Running a busy restaurant or cafe in {city} means daily Square/POS batches, merchant fees, delivery app payouts, and supplier bills moving fast. When Restaurant365 or POS feeds don't reconcile cleanly with QuickBooks Online, Xero, Wave, or FreshBooks, your P&L becomes guesswork.

I help restaurant owners automate daily sales flow from Restaurant365 and Square POS into their accounting software and catch up months of miscategorized transactions in 2-3 weeks, so every account balances to the penny.

Open to a brief 15-minute call next week to see if I can take monthly reconciliation off your plate? If you're already set on bookkeeping support, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. I help restaurant owners reconcile Restaurant365 and Square POS across QuickBooks Online, Xero, Wave, and FreshBooks and clear messy backlogs in 2-3 weeks. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.RESTAURANTS,
    serviceFocus: ServiceOffering.POS_ECOM_SYNC,
    isDefault: true,
    description: "Restaurant bookkeeping with Restaurant365 & Square POS reconciliation across QBO, Xero, Wave, and FreshBooks."
  },
  {
    id: "temp_catchup_cleanup",
    name: "Catch-Up & Clean-Up: QBO, Xero, Wave & FreshBooks",
    subject: "Getting {companyName}'s books caught up & reconciled",
    emailBody: `Hi {ownerName},

Many growing {specialty} owners in {city} reach a point where bank reconciliations fall months behind, uncategorized transactions pile up, or spreadsheets outgrow {bookkeepingSystem}.

I'm {senderName}, experienced across QuickBooks Online, Xero, Wave, and FreshBooks. From cleaning up 18 months of messy books in two weeks to resolving $159,000 in overdue account entries, I reconcile every checking and credit card account to the penny and leave you with an audit-ready monthly process.

Could we schedule a brief 15-minute diagnostic chat to look at what's behind? If your books are already current and handled, no worries, just let me know and I won't follow up.

Warm regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, working across QuickBooks Online, Xero, Wave, and FreshBooks, I help {specialty} owners clean up 12-18+ months of messy books in 2-3 weeks. Open to connecting?`,
    serviceFocus: ServiceOffering.CATCHUP_CLEANUP,
    isDefault: true,
    description: "Catch-Up & Clean-Up pitch covering QuickBooks Online, Xero, Wave, and FreshBooks."
  },
  {
    id: "temp_roofing_plumbing_trades",
    name: "Roofing, Plumbing & Electrical: General Books, Job Costing & Buildertrend/JobTread",
    subject: "General books & job costing for {companyName}",
    emailBody: `Hi {ownerName},

For {specialty} companies in {city}, labor, materials, permits, and subcontractor invoices shift constantly. Without both clean general bookkeeping and per-job costing, it is hard to see which jobs actually earn money before closing them out.

I help trade contractors manage general bookkeeping and Buildertrend/JobTread job costing across QuickBooks Online, Xero, Wave, and FreshBooks, track vendor bills and A/R aging weekly, and keep every account reconciled.

Would a 15-minute review of your general books and job costing setup be helpful? If you already have dedicated bookkeeping support, just reply and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, congrats on {companyName} in {city}. I help roofing, plumbing & electrical contractors stay on top of both general bookkeeping and Buildertrend/JobTread job costing across QBO, Xero, Wave, and FreshBooks. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.ROOFING,
    serviceFocus: ServiceOffering.BOOKKEEPING,
    isDefault: true,
    description: "Trades general bookkeeping + job costing with Buildertrend/JobTread across QBO, Xero, Wave, and FreshBooks."
  },
  {
    id: "temp_ar_ap_cashflow",
    name: "Service & Local Business: Weekly A/R & A/P Aging + Cash Flow Clarity",
    subject: "A/R aging & monthly bookkeeping for {companyName}",
    emailBody: `Hi {ownerName},

When customers take 60+ days to pay and vendor bills aren't organized in one place, cash flow feels tighter than your revenue actually is.

Working across QuickBooks Online, Xero, Wave, FreshBooks, and Buildium, I partner with {specialty} businesses in {city} to run full-cycle monthly bookkeeping, weekly A/P & A/R aging reports, and payment matching to help improve collections within the first month.

Open to a quick 15-minute chat to see if monthly reconciliations and A/R tracking would save you hours each week? If this is already covered internally, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. I help {specialty} owners tighten cash flow with clean QBO monthly bookkeeping and weekly A/R & A/P aging reports. Would love to connect.`,
    specialtyFocus: ConstructionSpecialty.LOCAL_SERVICE,
    serviceFocus: ServiceOffering.FULL_SUITE,
    isDefault: true,
    description: "Matches Asraf's Business & A/P/A/R tier: monthly bank/card reconciliation, vendor bill tracking, and collections visibility."
  },
  {
    id: "temp_hvac_seasonal_trades",
    name: "HVAC, Landscaping & Seasonal Service: Year-Round Monthly Close",
    subject: "Monthly close & cash flow visibility for {companyName}",
    emailBody: `Hi {ownerName},

Seasonal swings and constant crew/material expenses make bookkeeping unpredictable for {specialty} owners in {city}.

I'm {senderName}. I maintain clean monthly reconciliations, vendor expense categorization, and month-end P&L / Balance Sheet reporting across QuickBooks Online, Xero, Wave, and FreshBooks so you can plan hiring and slow months with real numbers instead of guesswork.

Would you like to compare notes on a brief 15-minute diagnostic call? If you're already all set with your books, no worries, just let me know and I won't follow up.

Warm regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, appreciate the work at {companyName} in {city}. I keep QBO books reconciled year-round for HVAC and seasonal service owners so cash flow planning stays predictable. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.HVAC,
    serviceFocus: ServiceOffering.BOOKKEEPING,
    isDefault: true,
    description: "Built on Asraf's Seasonal Business & HVAC/Service positioning for predictable monthly reporting."
  },
  {
    id: "temp_law_firm_iolta_asraf",
    name: "Law Firms & Attorneys: MyCase, Clio, LEAP & IOLTA Trust Reconciliation",
    subject: "Trust & legal bookkeeping for {companyName}",
    emailBody: `Hi {ownerName},

Managing client retainers, IOLTA trust/escrow transfers, and operating accounts for a busy practice in {city} leaves zero margin for unreconciled entries between MyCase, Clio, or LEAP and your accounting software.

I'm {senderName}, experienced across QuickBooks Online, Xero, Wave, and FreshBooks along with MyCase, Clio, and LEAP. I work directly with US law firms, most notably resolving $159,000 in overdue escrow journal entries and bringing every checking and credit card reconciliation current for Schaffert Law Corp.

Would you be open to a brief 15-minute diagnostic look at your trust and operating reconciliations? If your books are already handled well internally, no worries, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName}'s practice in {city}. Working with MyCase, Clio, and LEAP alongside QBO, Xero, Wave, and FreshBooks (recently resolved $159,000 in overdue escrow entries for Schaffert Law Corp), I'd love to connect.`,
    specialtyFocus: ConstructionSpecialty.LAW_FIRM,
    serviceFocus: ServiceOffering.TRUST_IOLTA_ESCROW,
    isDefault: true,
    description: "Law firm bookkeeping & IOLTA trust reconciliation with MyCase, Clio, LEAP, QBO, Xero, Wave, and FreshBooks."
  },
  {
    id: "temp_insurance_mortgage_commissions",
    name: "Insurance & Mortgage Brokers: Commission & Escrow Reconciliation",
    subject: "Commission & trust reconciliation for {companyName} in {city}",
    emailBody: `Hi {ownerName},

For independent {specialty} teams in {city}, tracking carrier commission statements, broker/producer splits, and operating vs. trust accounts inside {bookkeepingSystem} quickly eats up hours every month.

I'm {senderName}. I keep small independent agencies and brokerages completely reconciled across QuickBooks Online, Xero, Wave, and FreshBooks, matching monthly commissions, producer payouts, and checking/card feeds to the penny so your P&L is always lender- and tax-ready.

Would you be open to a quick 15-minute diagnostic look at your {bookkeepingSystem} setup? If you already have bookkeeping covered internally, no worries, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. I help independent insurance agencies and mortgage brokers reconcile carrier commissions, splits, and monthly QBO books cleanly. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.INSURANCE_AGENCIES,
    serviceFocus: ServiceOffering.BOOKKEEPING,
    isDefault: true,
    description: "Tailored for small independent insurance agencies and mortgage brokers: commission splits and clean monthly QBO close."
  },
  {
    id: "temp_design_creative_retainers",
    name: "Architecture, Interior Design & Creative Studios: Project Retainers & Margin",
    subject: "Project deposits & QBO bookkeeping for {companyName}",
    emailBody: `Hi {ownerName},

Boutique {specialty} studios in {city} juggle client retainers, vendor/FF&E pass-through purchases, and contractor payouts. When {bookkeepingSystem} lumps deposits into income prematurely, project margins look misleading.

I partner with small design and creative studios to track both general bookkeeping and project/job costs, client retainers, and 1099 contractor bills cleanly across QuickBooks Online, Xero, Wave, and FreshBooks so you know true profit on every engagement.

Open to a brief 15-minute chat next week to review your current workflow? If you're already all set with a bookkeeper, just let me know and I won't follow up.

Warm regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, admire {companyName}'s work in {city}. As a QBO Advanced ProAdvisor, I help boutique architecture, design, and creative studios track client retainers and true project margins cleanly. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.ARCHITECTURE_DESIGN,
    serviceFocus: ServiceOffering.FULL_SUITE,
    isDefault: true,
    description: "Built for Houzz-style boutique architecture, interior design, and creative studios handling client retainers and vendor pass-throughs."
  },
  {
    id: "temp_fitness_pet_childcare_studios",
    name: "Fitness, Pet Care & Childcare Studios: Recurring Membership & POS Sync",
    subject: "Membership POS & monthly close for {companyName}",
    emailBody: `Hi {ownerName},

Running a busy local {specialty} business in {city} means recurring memberships, class packs, Stripe/Square/Mindbody deposits, and staff payroll hitting your bank feed every week. Manual reconciliation in {bookkeepingSystem} steals your evenings.

I'm {senderName}. I automate Square/POS and membership deposit matching across QuickBooks Online, Xero, Wave, and FreshBooks, clean up uncategorized card charges, and deliver clear monthly P&L statements so you can focus on clients and growth instead of spreadsheets.

Would a quick 15-minute diagnostic call be helpful? If your books are already handled cleanly, no worries, just reply and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. I help independent fitness, pet care, and local studios reconcile Mindbody/Square/Stripe deposits and payroll cleanly inside QuickBooks Online. Would love to connect.`,
    specialtyFocus: ConstructionSpecialty.FITNESS_STUDIOS,
    serviceFocus: ServiceOffering.POS_ECOM_SYNC,
    isDefault: true,
    description: "Tailored for independent fitness studios, vet/pet clinics, childcare centers, and event businesses using recurring billing/POS."
  },
  {
    id: "temp_pest_pool_moving_field",
    name: "Pest Control, Pool, Moving & Field Services: Route & Job Cash Flow",
    subject: "Monthly bookkeeping & A/R tracking for {companyName}",
    emailBody: `Hi {ownerName},

For independent {specialty} owners in {city}, recurring route invoices, truck fuel, chemical/supply bills, and crew payroll move fast. When {bookkeepingSystem} falls behind, cash flow feels tighter than it should.

I help local field service operators sync Jobber/Housecall Pro/Square payouts, track weekly A/P & A/R aging, and keep every bank and card feed reconciled across QuickBooks Online, Xero, Wave, and FreshBooks every month.

Open to a brief 15-minute call to see if taking monthly bookkeeping off your plate makes sense? If you already have dedicated support, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, congrats on {companyName} in {city}. I help independent pest, pool, moving, and field service owners keep QBO books, route A/R, and truck expenses 100% reconciled. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.PEST_POOL_SERVICE,
    serviceFocus: ServiceOffering.FULL_SUITE,
    isDefault: true,
    description: "Tailored for independent pest control, pool service, moving, and home inspection companies."
  },
  {
    id: "temp_medical_dental_clinics",
    name: "Medical, Dental & Chiropractic Clinics: EOB Reconciliation & Clean QBO",
    subject: "Insurance deposit reconciliation for {companyName} in {city}",
    emailBody: `Hi {ownerName},

For busy {specialty} practices in {city}, daily insurance EFTs, patient co-pays, merchant clearing deposits, and lab/supply bills hit the bank feed at different times, making it easy for {bookkeepingSystem} reports to drift out of balance.

I'm {senderName}. I keep independent clinics organized across QuickBooks Online, Xero, Wave, and FreshBooks by matching bank & card feeds monthly, reconciling merchant clearing and payer deposits cleanly, and keeping monthly P&L statements tax- and lender-ready.

Would you be open to a brief 15-minute diagnostic look at your {bookkeepingSystem} setup? If you already have dedicated clinic bookkeeping covered, no worries, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName}'s practice in {city}. As a QBO Advanced ProAdvisor, I help independent medical, dental & chiropractic clinics keep insurance deposit clearing and monthly QBO books cleanly reconciled. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.MEDICAL_DENTAL,
    serviceFocus: ServiceOffering.BOOKKEEPING,
    isDefault: true,
    description: "Built for private medical, dental, optometry, and chiropractic clinics handling insurance EFTs, patient clearing, and lab A/P."
  },
  {
    id: "temp_real_estate_buildium",
    name: "Real Estate & Property Mgmt: Buildium Trust, Escrow & Owner Statements",
    subject: "Buildium & trust accounting reconciliation for {companyName}",
    emailBody: `Hi {ownerName},

Managing tenant rents, security deposit escrow, owner distributions, and maintenance vendor bills for {companyName} in {city} leaves little room for reconciliation mismatches between property software and {bookkeepingSystem}.

I'm {senderName} (Buildium Certified, working across QuickBooks Online, Xero, Wave, and FreshBooks). Having also resolved $159,000 in overdue escrow entries in past cleanup engagements, I help independent brokerages and property managers keep trust accounts, owner statements, and operating books balanced to the penny every month.

Open to a brief 15-minute chat next week to review your current reconciliation workflow? If your trust and operating books are already handled well internally, no worries, just let me know and I won't follow up.

Warm regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. As a Buildium Platform Certified & QBO Advanced ProAdvisor, I help real estate brokerages and property managers reconcile trust escrow and owner statements cleanly. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.REAL_ESTATE,
    serviceFocus: ServiceOffering.TRUST_IOLTA_ESCROW,
    isDefault: true,
    description: "Built on Asraf's Buildium Platform Certification & $159k escrow cleanup proof for real estate teams and property managers."
  },
  {
    id: "temp_auto_repair_pos",
    name: "Auto Repair, Body Shops & Detailing: Parts A/P & POS Reconciliation",
    subject: "Shop POS & parts reconciliation for {companyName}",
    emailBody: `Hi {ownerName},

Between daily customer card batches, parts supplier statements (NAPA, AutoZone, O'Reilly), sublet labor, and bay supplies at {companyName} in {city}, keeping {bookkeepingSystem} reconciled each month gets messy fast.

I help independent auto repair and detailing shops match Square/POS merchant deposits cleanly, organize parts A/P vendor bills, and deliver straightforward monthly P&L numbers across QuickBooks Online, Xero, Wave, and FreshBooks so you know exact margin per bay.

Would a brief 15-minute diagnostic chat about your {bookkeepingSystem} books be useful? If you already have a dedicated bookkeeper covering this, just reply and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, congrats on {companyName} in {city}. I help independent auto repair and detailing shops reconcile shop POS batches, parts vendor bills, and monthly QuickBooks Online books cleanly. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.AUTO_REPAIR,
    serviceFocus: ServiceOffering.POS_ECOM_SYNC,
    isDefault: true,
    description: "Tailored for independent auto repair, collision, tire, and detailing shops reconciling POS batches and parts supplier A/P."
  },
  {
    id: "temp_retail_ecom_a2x",
    name: "Retail & E-Commerce: Shopify/Amazon A2X Settlement & Fee Clearing",
    subject: "A2X & payout reconciliation for {companyName}",
    emailBody: `Hi {ownerName},

When Shopify, Amazon, Square, or Stripe lump net deposits into the bank feed after deducting refunds, chargebacks, and processing fees, recording raw deposits in {bookkeepingSystem} distorts true gross sales and margins.

I'm {senderName} (A2X Certified, working across QuickBooks Online, Xero, Wave, FreshBooks, and Square). I help independent {specialty} operators in {city} configure automated A2X/POS clearing workflows and clean up historical payout mismatches so every month-end P&L reflects accurate revenue, COGS, and fees.

Open to a quick 15-minute diagnostic look at your payout setup? If you already have e-commerce bookkeeping covered well, no worries, just let me know and I won't follow up.

Best regards,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, saw {companyName} in {city}. As an A2X Certified & QBO Advanced ProAdvisor, I help retail and e-commerce owners reconcile Shopify, Amazon, and POS net payouts cleanly in QuickBooks Online. Let's connect.`,
    specialtyFocus: ConstructionSpecialty.RETAIL_ECOM,
    serviceFocus: ServiceOffering.POS_ECOM_SYNC,
    isDefault: true,
    description: "Leverages Asraf's A2X Certification for retail stores and e-commerce brands reconciling net payouts, refunds, and merchant fees."
  },
  {
    id: "temp_followup_breakup_short",
    name: "Universal Short 4-Line Hook: Direct Reconciliation Bump",
    subject: "Quick question for {companyName}",
    emailBody: `Hi {ownerName},

Quick question for {companyName} in {city}: are your {bookkeepingSystem} bank and credit card reconciliations completely caught up right now, or have uncategorized entries piled up over the past few months?

Working across QuickBooks Online, Xero, Wave, and FreshBooks, I step in to clean up backlogs and keep monthly books audit-ready without disrupting your team.

Worth a brief 15-minute look next week? If you're already covered well internally, just let me know and I won't follow up.

Best,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, quick note: if {companyName} ever needs an extra hand catching up bank/card reconciliations or monthly close in QuickBooks Online, happy to connect here.`,
    serviceFocus: ServiceOffering.BOOKKEEPING,
    isDefault: true,
    description: "Ultra-short universal 4-paragraph cold pitch or follow-up bump optimized for 98+ inbox score and high reply rate across any industry."
  },
  {
    id: "temp_cpa_subcontract_trial",
    name: "CPA / Tax Firms: Client File Sub-Contract (ProSeries & Drake)",
    subject: "Client file support for {companyName}",
    emailBody: `Hi {ownerName},

I'm {senderName}, experienced across QuickBooks Online, Xero, Wave, and FreshBooks, plus ProSeries and Drake for US tax prep. I have US tax firm experience and currently work under an Enrolled Agent (EA).

I'm reaching out to support your clients' files only, not your firm's own books. I can help with client bookkeeping and reconciliations, client payroll and payroll tax support (941, 940, W-2, 1099-NEC), and filling out Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S in ProSeries or Drake from the documents you provide for your firm's review (I do not file returns directly).

How do you normally handle client consent and data security for remote support? Would a small paid trial on one client file at {companyName} be useful?

Best,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, working under an EA across QBO, Xero, Wave, FreshBooks, ProSeries, and Drake, I help CPA/tax firms with clients' bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and Forms 1040 (Schedules C, E, F), 1065, 1120, 1120-S prep for review (not direct filing). Open to a small paid trial?`,
    specialtyFocus: ConstructionSpecialty.CPA_ACCOUNTING,
    serviceFocus: ServiceOffering.CPA_CLIENT_SUPPORT,
    isDefault: true,
    description: "Sub-contract pitch for CPA/tax firms' client files across QBO, Xero, Wave, FreshBooks, ProSeries, and Drake (no direct filing)."
  },
  {
    id: "temp_cpa_referral_partner",
    name: "CPA & Tax Preparers: Client Support & Referral Partner (ProSeries/Drake)",
    subject: "Overflow client bookkeeping & tax prep at {companyName}",
    emailBody: `Hi {ownerName},

Do any of your clients at {companyName} send over messy QuickBooks, Xero, Wave, or FreshBooks files, payroll questions, or incomplete documents right when tax season gets busy?

I have US tax firm experience and currently work under an Enrolled Agent (EA). I handle monthly client bookkeeping, reconciliations, payroll and payroll tax support (941, 940, W-2, 1099-NEC), and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S in ProSeries or Drake from provided documents while all final review and direct tax filing stay with your firm.

Open to a quick 10-minute chat to see if overflow support or a referral partnership makes sense this season?

Best,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, working under an EA across QBO, Xero, Wave, FreshBooks, ProSeries, and Drake, I handle clients' monthly bookkeeping, payroll/payroll tax (941/W-2/1099-NEC), and Forms 1040, 1065, 1120, 1120-S prep while final review and filing stay with your firm. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.CPA_ACCOUNTING,
    serviceFocus: ServiceOffering.CPA_CLIENT_SUPPORT,
    isDefault: true,
    description: "Referral and overflow partnership pitch where the CPA firm keeps all final review and direct tax filing while you support their clients' files."
  },
  {
    id: "temp_1099_nec_2027_hook",
    name: "1099-NEC 2026 to 2027 Hook: $2,000 Threshold & Feb 1 Deadline",
    subject: "1099-NEC client prep and $2,000 threshold for {companyName}",
    emailBody: `Hi {ownerName},

Quick reminder ahead of the February 1, 2027 filing deadline: for 2026 payments, the federal 1099-NEC reporting threshold moved from $600 to $2,000.

I have US tax firm experience and currently work under an Enrolled Agent (EA). Working across QuickBooks Online, Xero, Wave, FreshBooks, plus ProSeries and Drake, I help firms with their clients' vendor coding, client bookkeeping, payroll/payroll tax (941, W-2, 1099-NEC), and preparing Forms 1040 (Schedules C, E, F), 1065, 1120, and 1120-S from provided documents for your review (I do not file returns directly).

Would a quick check of your client vendor tracking at {companyName} be helpful before the deadline?

Best,
{senderName}
{senderTitle}
{senderEmail}`,
    linkedinMessage: `Hi {ownerName}, ahead of the Feb 1, 2027 1099-NEC deadline, the 2026 threshold moved from $600 to $2,000. Working under an EA across QBO, Xero, Wave, FreshBooks, ProSeries, and Drake, I help firms with clients' coding, payroll (941/W-2), and Forms 1040, 1065, 1120, 1120-S prep for review. Happy to connect.`,
    specialtyFocus: ConstructionSpecialty.CPA_ACCOUNTING,
    serviceFocus: ServiceOffering.TAX_YEAR_END_1099,
    isDefault: true,
    description: "Timely CPA/tax firm conversation starter referencing the 2026 US 1099-NEC threshold change ($600 to $2,000) and client-file prep support."
  }
];
