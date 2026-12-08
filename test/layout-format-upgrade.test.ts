import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { compareDriftLayouts, driftDocDelta, isEmptyKicadDelta } from "../src/kicad-delta.js";
import { docToFile, fileToDoc } from "../src/kicad-doc.js";
import { applyDeltaToY, seedDocToY, upgradeLayoutFormatToY, yToDoc } from "../src/kicad-y.js";

// A KiCad 9 board: the old header, the net table, tracks that name their net by number.
const OLD = `(kicad_pcb (version 20241229) (generator "pcbnew") (generator_version "9.0")
  (general (thickness 1.6))
  (paper "A4")
  (setup (pad_to_mask_clearance 0) (tenting front back))
  (net 0 "")
  (net 1 "GND")
  (segment (start 1 1) (end 2 2) (width 0.2) (layer "F.Cu") (net 1) (uuid "seg-1")))`;

// The same board as KiCad 10 saves it: no net table, nets by name.
const NEW = `(kicad_pcb (version 20260206) (generator "pcbnew") (generator_version "10.0")
  (general (thickness 1.6))
  (paper "A4")
  (setup (pad_to_mask_clearance 0) (tenting (front yes) (back yes)))
  (segment (start 1 1) (end 2 2) (width 0.2) (layer "F.Cu") (net "GND") (uuid "seg-1"))
  (embedded_fonts no))`;

/** A room seeded from the old file. `normalized`: the seed rewrote the items in the editor's form. */
function room(normalized: boolean): Y.Doc {
  const doc = new Y.Doc();
  seedDocToY(fileToDoc(OLD), doc, "seed", "n");
  if (normalized) {
    const updated = Object.entries(fileToDoc(NEW).items).map(([uuid, item]) => ({ uuid, ...item }));
    applyDeltaToY(doc, { added: [], updated, removed: [] }, "seed");
  }
  return doc;
}

describe("upgradeLayoutFormatToY", () => {
  it("an old header over new items becomes the editor's header, and the drift is gone", () => {
    const doc = room(true);
    const editor = fileToDoc(NEW);
    expect(compareDriftLayouts(yToDoc(doc), editor)).toBe("different");

    expect(upgradeLayoutFormatToY(editor, doc, "format-upgrade")).toBe(true);

    const after = yToDoc(doc);
    // A new section lands before the items, not after them: order only, which is not drift.
    expect(compareDriftLayouts(after, editor)).not.toBe("different");
    expect(isEmptyKicadDelta(driftDocDelta(after, editor))).toBe(true);
    const text = docToFile(after);
    expect(text).toContain("(version 20260206)");
    expect(text).toContain('(generator_version "10.0")');
    expect(text).not.toMatch(/\(net 1 "GND"\)/);
    // A second pass has nothing to do.
    expect(upgradeLayoutFormatToY(editor, doc, "format-upgrade")).toBe(false);
  });

  it("keeps the net table while an item still names its net by number", () => {
    const doc = room(false);
    expect(upgradeLayoutFormatToY(fileToDoc(NEW), doc, "format-upgrade")).toBe(true);
    const text = docToFile(yToDoc(doc));
    expect(text).toContain("(version 20260206)");
    expect(text).toMatch(/\(net 1 "GND"\)/);
  });

  it("never downgrades, and leaves a doc of the same version alone", () => {
    const newer = new Y.Doc();
    seedDocToY(fileToDoc(NEW), newer, "seed", "n");
    const before = docToFile(yToDoc(newer));
    expect(upgradeLayoutFormatToY(fileToDoc(OLD), newer, "format-upgrade")).toBe(false);
    expect(upgradeLayoutFormatToY(fileToDoc(NEW), newer, "format-upgrade")).toBe(false);
    expect(docToFile(yToDoc(newer))).toBe(before);
  });

  it("does nothing for another kind of document or one without a version", () => {
    const doc = room(true);
    const sch = fileToDoc(`(kicad_sch (version 20260306) (generator "eeschema") (paper "A4"))`);
    expect(upgradeLayoutFormatToY(sch, doc, "format-upgrade")).toBe(false);
    const bare = fileToDoc(`(kicad_pcb (paper "A4"))`);
    expect(upgradeLayoutFormatToY(bare, doc, "format-upgrade")).toBe(false);
  });

  it("a schematic sheet takes the new version without gaining root-only sections", () => {
    const doc = new Y.Doc();
    seedDocToY(
      fileToDoc(`(kicad_sch (version 20250114) (generator "eeschema") (generator_version "9.0") (paper "A4")
        (symbol (lib_id "Device:R") (at 10 10 0) (uuid "sym-1")))`),
      doc,
      "seed",
      "n",
    );
    const editor = fileToDoc(`(kicad_sch (version 20260306) (generator "eeschema") (generator_version "10.0") (paper "A4")
      (symbol (lib_id "Device:R") (at 10 10 0) (uuid "sym-1")) (embedded_fonts no))`);
    expect(upgradeLayoutFormatToY(editor, doc, "format-upgrade")).toBe(true);
    const text = docToFile(yToDoc(doc));
    expect(text).toContain("(version 20260306)");
    expect(text).not.toContain("embedded_fonts");
    expect(compareDriftLayouts(yToDoc(doc), editor)).not.toBe("different");
  });
});
