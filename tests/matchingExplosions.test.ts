import { jest } from "@jest/globals";
import { EXPORT_FORMATS, Roll, Roller } from "@dice-roller/rpg-dice-roller";
import { convert, InvalidInputError } from "../src/index.js";

function rollerWithFaces(faces: readonly number[]): Roller {
  const draws = faces.values();
  return new Roller({
    drawDie: {
      drawMode: "sync",
      callback: () => {
        const next = draws.next();
        if (next.done) throw new Error("Unexpected extra die draw");
        return next.value;
      },
    },
  });
}

describe("matching explosion conversions", () => {
  it.each([
    ["!", 30],
    ["!!", 30],
    ["!p", 26],
    ["!!p", 26],
  ] as const)("round-trips both matching sizes for %s", (prefix, total) => {
    for (const [suffix, matchSize] of [
      ["#2", 2],
      ["#", "any"],
    ] as const) {
      const notation = `2d6${prefix}${suffix}`;
      const roller = rollerWithFaces([6, 6, 6, 6, 4, 2]);
      const original = roller.roll(notation);
      const full = original.export();
      const history = roller.export();
      expect(original.total).toBe(total);
      expect(full.result.node).toMatchObject({
        modifiers: [{ name: "explode", matchSize }],
      });

      for (const encoding of EXPORT_FORMATS) {
        const input = original.export(encoding);
        expect(convert(input, 1)).toEqual(full);
        const concise = convert(input, 1, { format: "concise", encoding });
        expect(convert(concise, 1)).toEqual(full);
        expect(convert(convert(history, 1, { encoding }), 1)).toEqual(history);
      }
    }
  });

  it("preserves generation memberships and result order alongside success scoring", () => {
    const notation = "6d6!>=4#>=4";
    const roller = rollerWithFaces([6, 4, 6, 3, 4, 2, 5, 1, 3, 5, 2, 4]);
    const original = roller.roll(notation);
    const full = original.export();

    const success = (value: number) => ({
      value,
      calculationValue: 1,
      flags: ["target-success"],
    });
    const exploded = (value: number, setIndex: number) => ({
      ...success(value),
      flags: ["explode", "target-success"],
      matchingSets: [{ modifierIndex: 0, setIndex, value }],
    });
    const miss = (value: number) => ({ value, calculationValue: 0 });
    const expected = {
      notation,
      rolls: [
        [
          exploded(6, 0),
          exploded(5, 2),
          miss(2),
          exploded(4, 1),
          miss(3),
          exploded(6, 0),
          miss(1),
          miss(3),
          exploded(4, 1),
          exploded(5, 2),
          success(4),
          miss(2),
        ],
      ],
    };

    expect(original.total).toBe(7);
    const draw = jest.spyOn(Math, "random");
    try {
      const concise = convert(full, 1, { format: "concise" });
      expect(concise).toEqual(expected);
      expect(convert(concise, 1)).toEqual(full);
      expect(draw).not.toHaveBeenCalled();
    } finally {
      draw.mockRestore();
    }
  });

  it("stores raw penetrating matches, compound totals and sorted scores", () => {
    const notation = "2d6!!p#2>=12sd";
    const roller = rollerWithFaces([6, 6, 6, 6, 2, 4]);
    const roll = roller.roll(notation);
    const full = roll.export();
    const matchingSets = [
      { modifierIndex: 0, setIndex: 0, value: 6 },
      { modifierIndex: 0, setIndex: 1, value: 6 },
    ];
    const compound = (value: number) => ({
      value,
      initialValue: 6,
      calculationValue: 1,
      flags: ["explode", "compound", "penetrate", "target-success"],
      matchingSets,
    });

    expect(roll.total).toBe(2);
    const concise = convert(full, 1, { format: "concise" });
    expect(concise).toEqual({
      notation,
      rolls: [[compound(14), compound(12)]],
    });
    expect(Roll.import(concise).result).toEqual(roll.result);
  });

  it.each([1, 2.5, "2", null, Number.MAX_SAFE_INTEGER + 1])(
    "rejects an invalid match size %p in a full export",
    (matchSize) => {
      const full = Roll.import({
        notation: "2d6!#2",
        rolls: [[1, 2]],
      }).export();
      const { node } = full.result;
      if (node.type !== "pool") throw new Error("Expected a pool");
      Object.assign(node.modifiers[0]!, { matchSize });
      expect(() => convert(full, 1)).toThrow(InvalidInputError);
    },
  );

  it.each(["#1", "#2.0", "#2#3"])(
    "rejects invalid matching suffix %s in concise data",
    (suffix) => {
      expect(() =>
        convert({ notation: `2d6!${suffix}`, rolls: [[1, 2]] }, 1),
      ).toThrow(InvalidInputError);
    },
  );
});
