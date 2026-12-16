export type ThinkingProfile = "standard" | "deep";

const maxConceptualLength = 160;

const conceptualPrefixes: readonly string[] = [
  "co to jest",
  "co to są",
  "co to znaczy",
  "co oznacza",
  "czym jest",
  "czym są",
  "jak działa",
  "jak działają",
  "wyjaśnij pojęcie",
  "wyjaśnij termin",
  "what is",
  "what are",
  "what does",
  "define",
  "explain the concept",
  "how does",
];

const personalTokens: ReadonlySet<string> = new Set([
  "mnie", "mi", "mną", "ja", "dziś", "dzis", "dzisiaj", "wczoraj", "jutro",
  "my", "me", "mine", "myself", "i", "i'm", "today", "yesterday", "tomorrow", "last", "recent", "recently",
]);

const personalTokenPrefixes: readonly string[] = ["mój", "moj", "moi", "moja", "moje", "ostatni", "poprzedni"];

function normalize(text: string): string {
  return text.normalize("NFC").toLowerCase().replace(/\s+/g, " ").trim();
}

function tokens(text: string): string[] {
  return text.split(/[^\p{L}\p{N}']+/u).filter((token) => token.length > 0);
}

function hasPersonalReference(text: string): boolean {
  return tokens(text).some((token) =>
    personalTokens.has(token) || personalTokenPrefixes.some((prefix) => token.startsWith(prefix)));
}

function isConceptualQuestion(text: string): boolean {
  const stripped = text.replace(/^[^\p{L}\p{N}]+/u, "");
  return conceptualPrefixes.some((prefix) =>
    stripped.startsWith(prefix) && !/[\p{L}\p{N}]/u.test(stripped.charAt(prefix.length)));
}

export function resolveThinkingProfile(messages: Array<{ role: string; content: string }>, hasFocusedActivity: boolean): ThinkingProfile {
  if (hasFocusedActivity) return "deep";
  const lastUserMessage = [...messages].reverse().find((message) => message.role === "user")?.content ?? "";
  const text = normalize(lastUserMessage);
  if (!text || text.length > maxConceptualLength) return "deep";
  if (!isConceptualQuestion(text) || hasPersonalReference(text)) return "deep";
  return "standard";
}
