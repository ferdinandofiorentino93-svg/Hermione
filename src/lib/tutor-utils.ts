export interface TutorModelCandidate {
  name: string;
  size: number;
}

/**
 * Prefer a balanced 2B model when it is already installed. Otherwise keep
 * the smallest available model so Hermione remains usable on modest PCs.
 */
export function getDefaultTutorModelName(models: TutorModelCandidate[]): string {
  const generative = models.filter((model) => !model.name.startsWith("nomic-embed-text:"));
  const balanced = generative.find((model) => /^qwen3\.5:2b(?:$|[-_])/.test(model.name));
  if (balanced) return balanced.name;

  return [...generative].sort(
    (a, b) => (a.size || Number.MAX_SAFE_INTEGER) - (b.size || Number.MAX_SAFE_INTEGER)
  )[0]?.name ?? "";
}

/**
 * Short questions keep a compact generation budget; broad and explicitly
 * detailed requests receive more room without slowing every interaction.
 */
export function getTutorOutputTokenLimit(question: string): number {
  const normalized = question.toLocaleLowerCase("it");

  if (/(approfondisc|esaustiv|in profondit|nel dettaglio|molto dettagliat|analisi completa|trattazione completa)/i.test(normalized)) {
    return 896;
  }

  if (/(parlami\s+(?:di|del|della|dello|dei|degli|delle)|spiegami|descrivi|raccontami|presentami|in cosa consiste|come funziona|confronta|riassumi)/i.test(normalized)) {
    return 640;
  }

  return 448;
}
