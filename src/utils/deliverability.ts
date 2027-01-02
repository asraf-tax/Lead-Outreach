import { SenderProfile } from "../types";

export interface DeliverabilityIssue {
  severity: "high" | "medium" | "tip";
  message: string;
  fixHint: string;
}

export interface DeliverabilityReport {
  score: number;
  grade: "Inbox Ready" | "Needs Tweaks" | "High Spam Risk";
  wordCount: number;
  linkCount: number;
  flaggedWords: string[];
  issues: DeliverabilityIssue[];
  isFreeEmailProvider: boolean;
}

const SPAM_TRIGGER_PHRASES = [
  "act now",
  "limited time",
  "urgent",
  "guaranteed",
  "100% free",
  "free trial",
  "free consultation",
  "free diagnostic",
  "free review",
  "click here",
  "make money",
  "no risk",
  "risk-free",
  "cash bonus",
  "winner",
  "congratulations",
  "offer expires",
  "buy now",
  "earn extra",
  "dear friend",
  "million dollars",
  "credit card",
  "order now",
  "triple your",
  "double your",
];

const SPAM_SINGLE_WORDS = ["free", "guarantee", "urgent", "100%", "winner", "miracle"];

const ALLOWED_UPPERCASE_ACRONYMS = new Set([
  "IRS",
  "USA",
  "US",
  "CPA",
  "LLC",
  "CORP",
  "INC",
  "POS",
  "HVAC",
  "WIP",
  "AIA",
  "B2B",
  "ROI",
  "COGS",
  "FICA",
  "FUTA",
  "SUTA",
  "FL",
  "TX",
  "CA",
  "NY",
  "GA",
  "NC",
  "P&L",
  "FOH",
  "BOH",
  "EIN",
  "TIN",
  "PDF",
  "URL",
  "API",
  "CEO",
  "CFO",
  "QBO",
  "XERO",
  "MBA",
]);

const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "yahoo.com",
  "hotmail.com",
  "outlook.com",
  "aol.com",
  "icloud.com",
  "proton.me",
  "protonmail.com",
]);

export function parseSubjectAndBody(emailDraft: string): { subject: string; body: string } {
  const lines = (emailDraft || "").split("\n");
  if (lines[0]?.toLowerCase().startsWith("subject:")) {
    const subject = lines[0].slice(8).trim();
    const rest = lines.slice(1);
    while (rest.length > 0 && rest[0].trim() === "") {
      rest.shift();
    }
    return { subject, body: rest.join("\n").trim() };
  }
  return { subject: "", body: (emailDraft || "").trim() };
}

export function formatSubjectAndBody(subject: string, body: string): string {
  return subject ? `Subject: ${subject.trim()}\n\n${body.trim()}` : body.trim();
}

export function stripAiDashesAndTone(input: string): string {
  if (!input) return "";
  return input
    // Replace smart quotes and ellipsis with plain keyboard punctuation
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/\u2026/g, "...")
    // Replace numeric ranges like 2–3 or 14–18 with plain hyphen
    .replace(/(\d)\s*[\u2013\u2014]\s*(\d)/g, "$1-$2")
    // Replace word-to-word em/en dashes with comma or period cleanly
    .replace(/\s*[\u2014\u2013]\s*\n/g, "\n")
    .replace(/\s*[\u2014\u2013]\s*/g, ", ")
    // Clean any awkward punctuation collisions created by dash removal
    .replace(/,\s*,+/g, ",")
    .replace(/\?\s*,/g, "?")
    .replace(/!\s*,/g, "!")
    .replace(/\.\s*,/g, ".")
    .replace(/:\s*,/g, ":")
    .replace(/,\s*\./g, ".")
    .replace(/\n\s*,\s*/g, "\n")
    // Soften common robotic AI phrases into plain everyday English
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

export function analyzeEmailDeliverability(
  emailDraft: string,
  recipientEmail?: string,
  senderProfile?: SenderProfile
): DeliverabilityReport {
  const { subject, body } = parseSubjectAndBody(emailDraft);
  const fullText = `${subject}\n${body}`;
  const lowerFull = fullText.toLowerCase();

  let score = 100;
  const issues: DeliverabilityIssue[] = [];
  const flaggedWordsSet = new Set<string>();

  // 1. Check unreplaced template placeholders
  const unreplacedTokens = fullText.match(/\{[a-zA-Z0-9_]+\}|\[Your [^\]]+\]/g);
  if (unreplacedTokens && unreplacedTokens.length > 0) {
    score -= 30;
    issues.push({
      severity: "high",
      message: `Unreplaced placeholder found (${unreplacedTokens.slice(0, 2).join(", ")})`,
      fixHint: "Replace all bracketed placeholders or save your Sender Profile before sending.",
    });
  }

  // 2. Check spam trigger phrases & words
  for (const phrase of SPAM_TRIGGER_PHRASES) {
    if (lowerFull.includes(phrase)) {
      flaggedWordsSet.add(phrase);
    }
  }
  for (const word of SPAM_SINGLE_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`\\b${escaped}\\b`, "i");
    if (regex.test(fullText)) {
      flaggedWordsSet.add(word);
    }
  }

  const flaggedWords = Array.from(flaggedWordsSet);
  if (flaggedWords.length > 0) {
    const penalty = Math.min(28, flaggedWords.length * 9);
    score -= penalty;
    issues.push({
      severity: flaggedWords.length >= 2 ? "high" : "medium",
      message: `Promotional spam trigger words detected: "${flaggedWords.join('", "')}"`,
      fixHint: 'Swap promotional terms (e.g. "free", "guaranteed", "urgent") for calm B2B phrasing like "complimentary" or "brief".',
    });
  }

  // 3. Check subject line formatting
  if (subject) {
    if (subject.includes("!") || subject.includes("$") || subject.includes("?")) {
      if (subject.includes("!") || /\${2,}|\$\d/.test(subject)) {
        score -= 10;
        issues.push({
          severity: "medium",
          message: "Subject line uses exclamation marks or dollar signs.",
          fixHint: "Keep cold subject lines plain and conversational without ! or $.",
        });
      }
    }
    if (subject.length > 68) {
      score -= 5;
      issues.push({
        severity: "tip",
        message: `Subject line is ${subject.length} characters (gets cut off on mobile).`,
        fixHint: "Aim for 30-55 characters for higher open rates.",
      });
    }
  }

  // 3b. Check AI-style dashes (em-dash / en-dash) and smart punctuation
  const aiDashMatches = fullText.match(/[\u2014\u2013]/g);
  if (aiDashMatches && aiDashMatches.length > 0) {
    score -= Math.min(16, aiDashMatches.length * 6);
    issues.push({
      severity: "medium",
      message: `Contains ${aiDashMatches.length} long dash symbol(s) that look AI-written.`,
      fixHint: "Click Auto-Fix to replace long dashes with natural commas or plain hyphens.",
    });
  }

  // 4. Exclamation marks & ALL CAPS shouting
  const exclamationCount = (fullText.match(/!/g) || []).length;
  if (exclamationCount > 1) {
    score -= Math.min(12, exclamationCount * 4);
    issues.push({
      severity: "medium",
      message: `${exclamationCount} exclamation marks found in email.`,
      fixHint: "Use at most 1 exclamation mark (or 0) so filters see natural 1-on-1 correspondence.",
    });
  }

  const capsMatches = (fullText.match(/\b[A-Z]{4,}\b/g) || []).filter(
    (w) => !ALLOWED_UPPERCASE_ACRONYMS.has(w)
  );
  if (capsMatches.length > 0) {
    score -= Math.min(12, capsMatches.length * 6);
    issues.push({
      severity: "medium",
      message: `All-caps words detected (${capsMatches.slice(0, 3).join(", ")}).`,
      fixHint: "Convert shouting ALL-CAPS words to normal sentence case.",
    });
  }

  // 5. Link density & shorteners
  const urls = fullText.match(/https?:\/\/[^\s)>\]]+/gi) || [];
  const linkCount = urls.length;
  const hasShortener = urls.some((u) =>
    /(bit\.ly|tinyurl\.com|t\.co|goo\.gl|ow\.ly|rb\.gy)/i.test(u)
  );
  if (hasShortener) {
    score -= 25;
    issues.push({
      severity: "high",
      message: "URL shortener link detected (major spam trigger).",
      fixHint: "Remove shortened links completely; use your plain domain only if needed.",
    });
  } else if (linkCount > 1) {
    score -= 12;
    issues.push({
      severity: "medium",
      message: `${linkCount} links in first cold email.`,
      fixHint: "Keep first cold emails to 0 or 1 link max; ask permission before sharing booking links.",
    });
  }

  // 6. Word count check
  const words = body.split(/\s+/).filter(Boolean);
  const wordCount = words.length;
  if (wordCount > 210) {
    score -= 8;
    issues.push({
      severity: "tip",
      message: `Email is ${wordCount} words long.`,
      fixHint: "Shorten to 55-85 words; long cold emails look like bulk marketing newsletters.",
    });
  } else if (wordCount > 0 && wordCount < 35) {
    score -= 6;
    issues.push({
      severity: "tip",
      message: "Email is very short; add brief local context.",
      fixHint: "Include why you reached out to their specific city and business.",
    });
  }

  // 7. Polite opt-out check (reduces user "Report Spam" clicks)
  const hasOptOut = /(let me know|no worries|won't follow up|not interested|already handled|already set|opt out|stop reaching out)/i.test(
    body
  );
  if (wordCount > 20 && !hasOptOut) {
    score -= 6;
    issues.push({
      severity: "tip",
      message: "No polite opt-out line detected.",
      fixHint: 'Add a brief line like "If you already have this handled, just let me know and I won\'t follow up." to avoid spam clicks.',
    });
  }

  // 8. Recipient email presence check
  if (recipientEmail !== undefined && !recipientEmail.trim()) {
    issues.push({
      severity: "tip",
      message: "No public email saved for this lead yet.",
      fixHint: 'Run "Lookup Owner & Audit" in Lead Scout or check their website Contact page before sending.',
    });
  }

  // 9. Sender domain check
  const senderEmail = (senderProfile?.senderEmail || "").trim().toLowerCase();
  const domain = senderEmail.includes("@") ? senderEmail.split("@")[1] : "";
  const isFreeEmailProvider = Boolean(domain && FREE_EMAIL_DOMAINS.has(domain));
  if (isFreeEmailProvider) {
    issues.push({
      severity: "tip",
      message: `Sending from free domain (@${domain}).`,
      fixHint: "Safe for up to 15-20 personalized 1-on-1 emails/day. For higher volume, use a custom Google Workspace domain with SPF, DKIM & DMARC.",
    });
  }

  const clampedScore = Math.max(0, Math.min(100, score));
  const grade: DeliverabilityReport["grade"] =
    clampedScore >= 85 ? "Inbox Ready" : clampedScore >= 65 ? "Needs Tweaks" : "High Spam Risk";

  return {
    score: clampedScore,
    grade,
    wordCount,
    linkCount,
    flaggedWords,
    issues,
    isFreeEmailProvider,
  };
}

export function optimizeDraftForInbox(emailDraft: string): string {
  const { subject, body } = parseSubjectAndBody(emailDraft);

  const cleanText = (input: string) =>
    stripAiDashesAndTone(input)
      .replace(/\b100%\s+free\b/gi, "no-obligation")
      .replace(/\bfree\s+(diagnostic|review|consultation|audit|call|chat)\b/gi, "brief $1")
      .replace(/\bfree\b/gi, "complimentary")
      .replace(/\bguaranteed\b/gi, "dependable")
      .replace(/\bguarantee\b/gi, "ensure")
      .replace(/\bact now\b/gi, "feel free to reply")
      .replace(/\blimited time\b/gi, "upcoming")
      .replace(/\burgent\b/gi, "timely")
      .replace(/\bno risk\b/gi, "no obligation")
      .replace(/\brisk-free\b/gi, "no-obligation")
      .replace(/\bclick here\b/gi, "reply here")
      .replace(/\btired of\b/gi, "navigating");

  const cleanSubject = cleanText(subject)
    .replace(/!+/g, "")
    .replace(/\${2,}/g, "")
    .trim();

  let cleanBody = cleanText(body).replace(/!{2,}/g, ".").replace(/!/g, ".");

  // Keep at most 1 URL in first-touch cold email (remove secondary booking URLs if >1 link)
  const urls = cleanBody.match(/https?:\/\/[^\s)>\]]+/gi) || [];
  if (urls.length > 1) {
    let seen = 0;
    cleanBody = cleanBody.replace(/https?:\/\/[^\s)>\]]+/gi, (match) => {
      seen += 1;
      return seen === 1 ? match : "";
    });
  }

  const hasOptOut = /(let me know|no worries|won't follow up|not interested|already handled|already set|opt out|no need to reply|don't need help)/i.test(
    cleanBody
  );

  if (!hasOptOut && cleanBody.length > 40) {
    const signoffMatch = cleanBody.match(/\n\s*(Best regards|Warm regards|Best|Warmly|Regards|Sincerely|Thanks),/i);
    const optOutSentence =
      "If you already have this handled, no worries, just let me know and I won't follow up.";
    if (signoffMatch && typeof signoffMatch.index === "number") {
      cleanBody =
        cleanBody.slice(0, signoffMatch.index).trimEnd() +
        "\n\n" +
        optOutSentence +
        "\n" +
        cleanBody.slice(signoffMatch.index);
    } else {
      cleanBody = `${cleanBody.trimEnd()}\n\n${optOutSentence}`;
    }
  }

  cleanBody = stripAiDashesAndTone(cleanBody).replace(/\n{3,}/g, "\n\n").trim();
  return formatSubjectAndBody(stripAiDashesAndTone(cleanSubject), cleanBody);
}

const CORRUPTED_EMAIL_HOST_RE =
  /(?:wixst(?:atic|at|a)?|wixpress|parastorage|sentry|googleapis|gstatic|googleusercontent|fbcdn|cdninstagram|cloudfront|amazonaws|jsdelivr|unpkg|bootstrapcdn|doubleclick|googlesyndication|schema\.org|w3\.org)/i;

const CORRUPTED_EMAIL_PREFIX_RE =
  /^(?:www\d*\.|https?[:.]|ftp\.|static\.|cdn\.|assets\.|images?\.|img\.|media\.|files?\.)/i;

const CORRUPTED_EMAIL_EXT_RE =
  /\.(?:png|jpe?g|gif|svg|webp|ico|css|js|woff2?|ttf|eot|json|xml|pdf|php|html?|aspx?|map|mp4|mp3|zip|wixst|wixsta|wixstat|wixstati|cloudfr|googleu|squaresp|shopifyc|wordpre)$/i;

export function isLikelyCorruptedEmail(
  email: string,
  context?: { website?: string; companyName?: string }
): string | null {
  const clean = (email || "").trim().toLowerCase();
  if (!clean) return "Recipient email address is empty.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) {
    return "Please enter a valid recipient email address.";
  }
  if (CORRUPTED_EMAIL_PREFIX_RE.test(clean)) {
    return `Looks like a website URL scraped as an email (${clean}), not a real mailbox.`;
  }
  const [localPart, domainPart] = clean.split("@");
  if (!localPart || !domainPart || CORRUPTED_EMAIL_HOST_RE.test(domainPart)) {
    return `Looks like a broken website asset/platform address (${clean}), not a real mailbox.`;
  }
  if (CORRUPTED_EMAIL_EXT_RE.test(clean)) {
    return `Looks like a broken file or truncated domain (${clean}), not a real email address.`;
  }

  // Catch 'at'-split words from websites/company names (e.g. ultim@eroofingcontractors.com -> ultimateroofingcontractors.com)
  const rebuilt = `${localPart}at${domainPart}`.replace(/[^a-z0-9]/g, "");
  if (rebuilt.length >= 10) {
    let hostAlpha = "";
    if (context?.website) {
      try {
        const rawWeb = /^https?:\/\//i.test(context.website)
          ? context.website
          : `https://${context.website}`;
        hostAlpha = new URL(rawWeb).hostname.toLowerCase().replace(/^www\./, "").replace(/[^a-z0-9]/g, "");
      } catch {
        hostAlpha = context.website.toLowerCase().replace(/[^a-z0-9]/g, "");
      }
    }
    const compAlpha = (context?.companyName || "").toLowerCase().replace(/[^a-z0-9]/g, "");
    const rebuiltNoTld = `${localPart}at${domainPart.split(".")[0] || ""}`.replace(/[^a-z0-9]/g, "");

    if (
      (hostAlpha.length >= 8 && (hostAlpha.includes(rebuilt) || (rebuiltNoTld.length >= 10 && hostAlpha.includes(rebuiltNoTld)))) ||
      (compAlpha.length >= 10 && rebuiltNoTld.length >= 10 && compAlpha.includes(rebuiltNoTld))
    ) {
      return `Corrupted address (${clean}): looks like "at" inside the website/business name was turned into "@".`;
    }
  }

  return null;
}


