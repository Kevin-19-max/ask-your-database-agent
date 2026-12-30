import { LIMITS } from "./constants";

const meaningful = (s: string) => s.replace(/[^\p{L}\p{N}]/gu, "").length;

/** Returns null when the question can be submitted, "empty", or a message. */
export function validateQuestion(value: string): string | null {
  if (value.trim().length === 0) return "empty";
  if (meaningful(value) < LIMITS.minMeaningfulChars) return "Write at least 3 letters or numbers.";
  if (value.length > LIMITS.maxQuestionLength) {
    return `Shorten the question to ${LIMITS.maxQuestionLength.toLocaleString("en-GB")} characters or fewer.`;
  }
  return null;
}
