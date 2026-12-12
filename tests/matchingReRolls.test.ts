import { jest } from "@jest/globals";
import { EXPORT_FORMATS, Roll } from "@dice-roller/rpg-dice-roller";
import { convert, InvalidInputError } from "../src/index.js";
import { rollerWithFaces } from "./rollerWithFaces.js";

describe("matching re-roll conversions", () => {
  it.each(EXPORT_FORMATS)(
    "round-trips fixed and variable sets and history in %s",
    (encoding) => {
      const roller = rollerWithFaces([1, 1, 1, 1, 3, 5, 1, 1, 2, 4, 5, 6]);
      const rolls = [roller.roll("2d6r#2"), roller.roll("2d6ro:2>=1#")];
      const draw = jest.spyOn(Math, "random");
      try {
        for (const roll of rolls) {
          const input = roll.export(encoding);
          expect(convert(input, 1)).toEqual(roll.export());
          expect(
            convert(convert(input, 1, { format: "concise", encoding }), 1),
          ).toEqual(roll.export());
        }
        expect(convert(roller.export(encoding), 1)).toEqual(roller.export());
        expect(draw).not.toHaveBeenCalled();
      } finally {
        draw.mockRestore();
      }
    },
  );
  it("preserves inherited membership and individual child values", () => {
    const notation = "2d6ro:2#2";
    const roll = rollerWithFaces([1, 1, 2, 4, 5, 6]).roll(notation);
    expect(convert(roll.export(), 1, { format: "concise" })).toEqual({
      notation,
      rolls: [
        [2, 4, 5, 6].map((value) => ({
          value,
          flags: ["re-roll-once"],
          matchingSets: [{ modifierIndex: 0, setIndex: 0, value: 1 }],
        })),
      ],
    });
  });
  it("retains cross-set histories in parent order after scoring", () => {
    const notation = "6d6r>=1#>=4";
    const full = rollerWithFaces([1, 2, 1, 3, 2, 4, 5, 6, 3, 5, 2, 4])
      .roll(notation)
      .export();
    const concise = convert(full, 1, { format: "concise" });
    expect(concise).toMatchObject({
      notation,
      rolls: [
        [
          {
            value: 2,
            initialValue: 1,
            calculationValue: 0,
            flags: ["re-roll"],
            matchingSets: [
              { modifierIndex: 0, setIndex: 0, value: 1 },
              { modifierIndex: 0, setIndex: 2, value: 5 },
            ],
          },
          { value: 3, initialValue: 2 },
          { value: 6, initialValue: 1 },
          { value: 3 },
          {
            value: 4,
            initialValue: 2,
            calculationValue: 1,
            flags: ["re-roll", "target-success"],
            matchingSets: [
              { modifierIndex: 0, setIndex: 1, value: 2 },
              { modifierIndex: 0, setIndex: 2, value: 5 },
            ],
          },
          { value: 4 },
        ],
      ],
    });
    expect(convert(concise, 1)).toEqual(full);
  });
  it.each(["#1", "#2.5", "##", "#2:3"])(
    "rejects invalid concise suffix %s",
    (suffix) => {
      expect(() =>
        convert({ notation: `2d6r${suffix}`, rolls: [[1, 2]] }, 1),
      ).toThrow(InvalidInputError);
    },
  );
  it.each([1, 2.5, "2", null, Number.MAX_SAFE_INTEGER + 1])(
    "rejects invalid AST size %p",
    (matchSize) => {
      const full = Roll.import({
        notation: "2d6r#2",
        rolls: [[1, 2]],
      }).export();
      const { node } = full.result;
      if (node.type !== "pool") throw new Error("Expected a pool");
      Object.assign(node.modifiers[0]!, { matchSize });
      expect(() => convert(full, 1)).toThrow(InvalidInputError);
    },
  );
});
