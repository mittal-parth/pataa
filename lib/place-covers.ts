/** Local illustrations for the Owner’s saved places. */
import type { Place } from "./types";

const scenes = [
  { terms: /\b(apartments?|condos?|flats?|residenc(?:e|y)|society)\b/i, covers: ["apartments"] },
  { terms: /\b(studio|coworking|co-working|atelier)\b/i, covers: ["studio"] },
  { terms: /\b(offices?|work|workplace|hq|headquarters|business park|tech park)\b/i, covers: ["office", "studio"] },
  { terms: /\b(homes?|houses?|villas?|bungalows?|ghar)\b/i, covers: ["bungalow", "apartments"] },
  { terms: /\b(caf[eé]|coffee|restaurant|bakery|canteen)(?!\p{L})/iu, covers: ["cafe"] },
  { terms: /\b(shops?|stores?|markets?|grocery|kirana|mall)\b/i, covers: ["shop"] },
  { terms: /\b(schools?|campus|college|university|hostel|library)\b/i, covers: ["campus"] },
  { terms: /\b(clinic|hospital|medical|dentist|health centre)\b/i, covers: ["clinic"] },
  { terms: /\b(park|gardens?|playground)\b/i, covers: ["garden"] },
];
const neighborhoodScenes = ["neighborhood", "apartments", "garden", "bungalow"];

/** Favours the Place name over delivery notes, with a repeatable choice for ambiguous addresses. */
export function placeCover({ id, name, deliveryNotes }: Pick<Place, "id" | "name" | "deliveryNotes">) {
  const match = scenes.find(({ terms }) => terms.test(name)) ?? scenes.find(({ terms }) => terms.test(deliveryNotes));
  const choices = match?.covers ?? neighborhoodScenes;
  // Place IDs are UUIDs. The same address keeps its illustration across sessions.
  const index = parseInt(id.slice(0, 8), 16) || 0;
  const scene = choices[index % choices.length];
  return scene === "neighborhood" ? "/neighborhood.webp" : `/place-covers/${scene}.webp`;
}
