// Défilement d'une pile d'images en fondu (cartes du catalogue, galerie de la
// fiche) : logique pure, sans React, testée dans tests/cms/image-sequence.test.ts.

export type ImageOutcome = "loaded" | "failed";

/**
 * Prochaine image à afficher après `current`, en boucle, en sautant celles qui
 * ont définitivement échoué. Renvoie `current` s'il n'y a rien d'autre à montrer.
 */
export function nextPlayableIndex(
  current: number,
  sources: readonly string[],
  outcomes: Readonly<Record<string, ImageOutcome>>,
): number {
  for (let step = 1; step < sources.length; step += 1) {
    const candidate = (current + step) % sources.length;
    if (outcomes[sources[candidate]] !== "failed") return candidate;
  }
  return current;
}
