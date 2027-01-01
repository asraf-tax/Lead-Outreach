import { Lead } from "../types";

export type LeadSortOption = "newest_first" | "top_rated" | "most_reviewed";

export interface NewnessRatingResult {
  /** Monotonic 1.0–5.0 score where newer businesses (fewer reviews) score higher and older businesses score lower */
  newnessRating: number;
  /** Unrounded continuous score for strict deterministic sorting */
  rawScore: number;
  stageLabel: "Brand New" | "Newly Listed" | "New Business" | "Growing" | "Established" | "Older / Mature";
}

export function getNewBusinessRating(
  userRatingCount?: number,
  googleRating?: number
): NewnessRatingResult {
  const count = Math.max(0, userRatingCount ?? 0);

  let baseScore: number;
  if (count === 0) {
    baseScore = 4.92;
  } else {
    baseScore = 5.0 - 1.15 * Math.log10(1 + count / 4);
  }

  // Tiny quality tie-breaker (max +0.06) so among equally new leads, better Google rating edges ahead
  const qualityTie = ((googleRating ?? 4.0) / 5) * 0.06;
  const rawScore = Math.max(1.0, Math.min(5.0, baseScore + qualityTie));
  const newnessRating = Number(rawScore.toFixed(1));

  let stageLabel: NewnessRatingResult["stageLabel"] = "Older / Mature";
  if (count === 0) stageLabel = "Newly Listed";
  else if (count <= 15) stageLabel = "Brand New";
  else if (count <= 35) stageLabel = "New Business";
  else if (count <= 80) stageLabel = "Growing";
  else if (count <= 180) stageLabel = "Established";

  return {
    newnessRating,
    rawScore,
    stageLabel,
  };
}

export function sortLeadsByMode(items: Lead[], sortBy: LeadSortOption = "newest_first"): Lead[] {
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
      // Tie-break in favor of newer businesses (fewer reviews)
      return (a.userRatingCount ?? 0) - (b.userRatingCount ?? 0);
    });
  }

  // Default: "newest_first" -> Newer businesses ALWAYS get higher score/rank; older businesses lower
  return copy.sort((a, b) => {
    const aScore = getNewBusinessRating(a.userRatingCount, a.rating).rawScore;
    const bScore = getNewBusinessRating(b.userRatingCount, b.rating).rawScore;
    return bScore - aScore;
  });
}
