/**
 * Normalizes mixed Bangla / Banglish / English speech transcripts so
 * familiar platform, business, and app terms always stay in their real
 * English spelling instead of getting mangled into unrelated Bangla words
 * (for example, browser bn-BD speech recognition turning "LinkedIn" into "লেনদেন").
 */
export function normalizeVoiceTranscript(raw: string): string {
  if (!raw) return "";
  let text = raw.trim();

  // Fix unmistakable phonetic manglings of "LinkedIn"
  text = text.replace(
    /(?:লিংকডইন|লিঙ্কডইন|লিঙ্কড\s*ইন|লিংকড\s*ইন|লিংডিন|লিংকিন|লিংক\s*ইন|লিংক\s*দিন|লিংকড\s*ইং|লিঙ্ক\s*ইন|লিঙ্ক\s*দিন|link\s*din|link\s*den|link\s*in|linked\s+in|linkdin|linkin|linkeden)/gi,
    "LinkedIn"
  );

  // Browser bn-BD SpeechRecognition frequently hears English "LinkedIn" as "লেনদেন" (transaction).
  // Keep genuine banking/financial phrases untouched ("ব্যাংক লেনদেন", "টাকার লেনদেন", etc.).
  const isGenuineFinancialTransaction =
    /(ব্যাংক|ব্যাঙ্ক|টাকা|টাকার|আর্থিক|হিসাব|হিসাবের|পেমেন্ট|ক্যাশ|নগদ|bank|cash|money|payment|financial)\s*(?:এর\s*)?লেন\s*দেন/i.test(
      text
    );
  if (!isGenuineFinancialTransaction) {
    text = text.replace(/লেন\s*দেন/gi, "LinkedIn");
  }

  // Keep core platforms, tools, and app sections in original English
  const replacements: Array<[RegExp, string]> = [
    [/(?:কুইকবুকস|কুইক\s*বুকস|কুইকবুক|কুইক\s*বুক|quick\s*book(?:s)?)/gi, "QuickBooks"],
    [/(?:জিরো\s*বুক|xero)/gi, "Xero"],
    [/(?:পাইপলাইন|পাইপ\s*লাইন|pipe\s*line)/gi, "Pipeline"],
    [/(?:আউটরিচ|আউট\s*রিচ|out\s*reach)/gi, "Outreach"],
    [/(?:জব\s*মেইল|জব\s*ইমেইল|job\s*mail)/gi, "Job Mail"],
    [/(?:লিড\s*স্কাউট|lead\s*scout)/gi, "Lead Scout"],
    [/(?:জিমেইল|জি\s*মেইল|g\s*mail)/gi, "Gmail"],
    [/(?:ই-?মেইল|ই\s*মেইল|e-?\s*mail)/gi, "email"],
    [/(?:ফেসবুক|ফেস\s*বুক|face\s*book)/gi, "Facebook"],
    [/(?:ইনস্টাগ্রাম|ইন্সটাগ্রাম|ইনস্টা|ইন্সটা|insta\s*gram)/gi, "Instagram"],
    [/(?:হোয়াটসঅ্যাপ|হোয়াটসঅ্যাপ|whats\s*app)/gi, "WhatsApp"],
    [/(?:ক্যালেন্ডলি|calendly)/gi, "Calendly"],
    [/(?:আপওয়ার্ক|আপওয়ার্ক|up\s*work)/gi, "Upwork"],
    [/(?:ওয়েবসাইট|ওয়েবসাইট|web\s*site)/gi, "website"],
    [/(?:অ্যানালিটিক্স|এনালাইটিক্স|analytics)/gi, "Analytics"],
    [/(?:সি\s*এস\s*ভি|সিএসভি)/gi, "CSV"],
    [/(?:টেমপ্লেট|টেম\s*প্লেট)/gi, "template"],
    [/(?:রেস্টুরেন্ট|রেস্তোরাঁ|রেস্টুর‍্যান্ট)/gi, "restaurant"],
    [/(?:অরল্যান্ডো|ওরল্যান্ডো)/gi, "Orlando"],
    [/(?:ডালাস)/gi, "Dallas"],
    [/(?:আর্লিংটন)/gi, "Arlington"],
    [/(?:মায়ামি|মায়ামি)/gi, "Miami"],
    [/(?:ট্যাম্পা)/gi, "Tampa"],
    [/(?:জ্যাকসনভিল)/gi, "Jacksonville"],
    [/(?:কিসিমি)/gi, "Kissimmee"],
    [/(?:স্যানফোর্ড)/gi, "Sanford"],
  ];

  for (const [pattern, replacement] of replacements) {
    text = text.replace(pattern, replacement);
  }

  return text.replace(/\s+/g, " ").trim();
}
