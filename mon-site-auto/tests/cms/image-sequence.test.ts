import { describe, expect, it } from "vitest";

import { nextPlayableIndex } from "@/lib/image-sequence";

const SOURCES = ["a", "b", "c", "d"];

describe("défilement des photos : prochaine image à afficher", () => {
  it("avance d'une image et reboucle", () => {
    expect(nextPlayableIndex(0, SOURCES, {})).toBe(1);
    expect(nextPlayableIndex(3, SOURCES, {})).toBe(0);
  });

  it("saute les images définitivement en échec, y compris au rebouclage", () => {
    expect(nextPlayableIndex(0, SOURCES, { b: "failed", c: "loaded" })).toBe(2);
    expect(nextPlayableIndex(2, SOURCES, { d: "failed", a: "failed" })).toBe(1);
  });

  it("reste en place s'il n'y a rien d'autre à montrer", () => {
    expect(nextPlayableIndex(0, SOURCES, { b: "failed", c: "failed", d: "failed" })).toBe(0);
    expect(nextPlayableIndex(0, ["a"], {})).toBe(0);
    expect(nextPlayableIndex(0, [], {})).toBe(0);
  });
});
