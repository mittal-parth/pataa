/** Checks place-specific artwork and stable covers for unrecognised addresses. */
import { expect, it } from "vitest";
import { placeCover } from "./place-covers";

const place = { id: "00000002-0000-4000-8000-000000000000", name: "Home", deliveryNotes: "Next to the clinic." };

it("favours the name, using notes only when the name offers no clue", () => {
  expect(placeCover(place)).toBe("/place-covers/bungalow.webp");
  expect(placeCover({ ...place, name: "18 Cross Road" })).toBe("/place-covers/clinic.webp");
  expect(placeCover({ ...place, name: "My Office" })).toBe("/place-covers/office.webp");
});

it("gives an unclassified address the same scene each time", () => {
  const address = { ...place, name: "18 Cross Road", deliveryNotes: "" };
  expect(placeCover(address)).toBe("/place-covers/garden.webp");
  expect(placeCover({ ...address, name: "18 Cross Rd" })).toBe(placeCover(address));
});
