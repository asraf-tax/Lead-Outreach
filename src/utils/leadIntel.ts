import { Lead } from "../types";

export function isRealOwnerName(name?: string): boolean {
  if (!name) return false;
  const trimmed = name.trim();
  if (!trimmed || trimmed.length < 2) return false;
  return !/lookup owner|verify owner|check registry|unknown|owner\s*\/\s*principal|owner\s*\/\s*founder|decision maker|pending/i.test(
    trimmed
  );
}

export function hasLeadEmail(lead: Pick<Lead, "email">): boolean {
  return Boolean(lead.email && lead.email.trim());
}

export function hasLeadSocial(
  lead: Pick<Lead, "linkedinUrl" | "facebookUrl" | "instagramUrl">
): boolean {
  return Boolean(
    lead.linkedinUrl?.trim() || lead.facebookUrl?.trim() || lead.instagramUrl?.trim()
  );
}

export function isLeadMissingAnyIntel(lead: Lead): boolean {
  return !hasLeadEmail(lead) || !isRealOwnerName(lead.ownerName) || !hasLeadSocial(lead);
}

export function isLeadCompleteIntel(lead: Lead): boolean {
  return hasLeadEmail(lead) && isRealOwnerName(lead.ownerName);
}
