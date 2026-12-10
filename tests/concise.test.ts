import { EXPORT_FORMATS, Roll, Roller } from "@dice-roller/rpg-dice-roller";
import type { ConciseRollData } from "@dice-roller/rpg-dice-roller";
import { DiceRoll, DiceRoller } from "rpg-dice-roller-v5";
import {
  convert,
  fromLegacy,
  InvalidInputError,
  UnsupportedFormatError,
} from "../src/index.js";

describe("concise output", () => {
  it("uses numbers for ordinary dice and only necessary overrides for modified dice", () => {
    const original = Roll.import({
      notation: "3d6kh2",
      rolls: [
        [
          6,
          { value: 5, initialValue: 2, flags: ["re-roll"] },
          { value: 1, useInTotal: false, flags: ["drop"] },
        ],
      ],
    });
    const concise = convert(original.export(), 1, { format: "concise" });
    expect(concise).toEqual({
      notation: "3d6kh2",
      rolls: [
        [
          6,
          { value: 5, initialValue: 2, flags: ["re-roll"] },
          { value: 1, useInTotal: false, flags: ["drop"] },
        ],
      ],
    });
    expect(Roll.import(concise).result).toEqual(original.result);
  });

  it("round-trips matching dice and their scores in every concise encoding", () => {
    const faces = [2, 7, 10, 10];
    const original = new Roll("4d10>=6=10:2#2", {
      drawDie: {
        drawMode: "sync",
        callback: () => {
          const face = faces.shift();
          if (face === undefined) {
            throw new Error("Unexpected extra die draw");
          }
          return face;
        },
      },
    });
    const full = original.export();
    const concise = convert(full, 1, { format: "concise" });
    const matched = {
      value: 10,
      calculationValue: 2,
      flags: ["target-success"],
      matchingSets: [
        { modifierIndex: 0, ruleIndex: 1, setIndex: 0, value: 10 },
      ],
    };

    expect(original.total).toBe(5);
    expect(concise.rolls).toEqual([
      [
        { value: 2, calculationValue: 0 },
        { value: 7, calculationValue: 1, flags: ["target-success"] },
        matched,
        matched,
      ],
    ]);
    expect(convert(concise, 1)).toEqual(full);

    for (const encoding of ["json", "base64"] as const) {
      const encoded = convert(full, 1, { format: "concise", encoding });
      expect(convert(encoded, 1)).toEqual(full);
    }
  });

  it("round-trips matching critical flags alongside target memberships", () => {
    const notation = "8d10>=6=10:2#2cs=10#2cf<=7#2sd";
    const faces = [10, 7, 10, 2, 10, 7, 10, 3];
    const roller = new Roller({
      drawDie: {
        drawMode: "sync",
        callback: () => {
          const face = faces.shift();
          if (face === undefined) {
            throw new Error("Unexpected extra die draw");
          }
          return face;
        },
      },
    });
    const original = roller.roll(notation);
    const full = original.export();
    const history = roller.export();

    const criticalSuccess = (setIndex: number) => ({
      value: 10,
      calculationValue: 2,
      flags: ["target-success", "critical-success"],
      matchingSets: [
        { modifierIndex: 0, ruleIndex: 1, setIndex, value: 10 },
        { modifierIndex: 1, setIndex, value: 10 },
      ],
    });
    const criticalFailure = {
      value: 7,
      calculationValue: 1,
      flags: ["target-success", "critical-failure"],
      matchingSets: [{ modifierIndex: 2, setIndex: 0, value: 7 }],
    };

    expect(original.total).toBe(10);
    expect(convert(full, 1, { format: "concise" })).toEqual({
      notation,
      rolls: [
        [
          criticalSuccess(0),
          criticalSuccess(0),
          criticalSuccess(1),
          criticalSuccess(1),
          criticalFailure,
          criticalFailure,
          { value: 3, calculationValue: 0 },
          { value: 2, calculationValue: 0 },
        ],
      ],
    });

    for (const format of EXPORT_FORMATS) {
      expect(convert(roller.export(format), 1)).toEqual(history);
      const concise = convert(original.export(format), 1, {
        format: "concise",
        encoding: format,
      });
      expect(convert(concise, 1)).toEqual(full);
    }
  });

  it.each(["cs", "cf"])("validates imported %s matching set sizes", (token) => {
    const full = new Roll(`2d{6}${token}#2`).export();
    if (full.result.node.type !== "pool") {
      throw new Error("Expected a pool");
    }
    const [modifier] = full.result.node.modifiers;
    if (!modifier) throw new Error("Expected a critical modifier");
    Object.assign(modifier, { matchSize: 1 });

    expect(() => convert(full, 1)).toThrow(InvalidInputError);
    expect(() =>
      convert({ notation: `2d{6}${token}#1`, rolls: [[6, 6]] }, 1),
    ).toThrow(InvalidInputError);
  });

  it("records matching memberships by source index for sorted group members", () => {
    const original = new Roll("{10, 7, 5+5, 2}>=6=10:2#2sa");
    const full = original.export();
    const concise = convert(full, 1, { format: "concise" });
    const matched = {
      calculationValue: 2,
      flags: ["target-success"],
      matchingSets: [
        { modifierIndex: 0, ruleIndex: 1, setIndex: 0, value: 10 },
      ],
    };

    expect(concise.groups).toEqual({
      0: {
        order: [3, 1, 0, 2],
        members: {
          0: matched,
          1: { calculationValue: 1, flags: ["target-success"] },
          2: matched,
          3: { calculationValue: 0 },
        },
      },
    });
    expect(convert(concise, 1)).toEqual(full);
  });

  it("retains multiple memberships even without other die or group score overrides", () => {
    const matchingSets = [
      { modifierIndex: 1, setIndex: 2, ruleIndex: 0, value: 8 },
      { modifierIndex: 0, setIndex: 3, value: 6 },
    ];
    const concise: ConciseRollData = {
      notation: "{d6min2=6#2, 1}kh2>=1#2",
      rolls: [[{ value: 6, matchingSets }]],
      groups: { 0: { members: { 0: { matchingSets } } } },
    };

    const full = convert(concise, 1);

    expect(convert(full, 1, { format: "concise" })).toEqual(concise);
  });

  it("preserves non-finite matching values in full format and rejects concise output", () => {
    const full = new Roll("{1/0, 1/0}>=1#2").export();

    expect(full.result).toMatchObject({
      members: [
        { matchingSets: [{ value: { $number: "Infinity" } }] },
        { matchingSets: [{ value: { $number: "Infinity" } }] },
      ],
    });
    expect(convert(full, 1)).toEqual(full);
    expect(() => convert(full, 1, { format: "concise" })).toThrow(
      new UnsupportedFormatError(
        "Concise output requires finite matching set values",
      ),
    );
  });

  it.each<ConciseRollData>([
    { notation: "2d6+max(d8,d10)", rolls: [[2, 4], [5], [8]] },
    { notation: "d(d6)", rolls: [[3], [6]] },
    { notation: "(d2)d6", rolls: [[2, 5], [2]] },
    { notation: "4d6kh(d2)", rolls: [[1, 2, 3, 4], [2]] },
    { notation: "(d6>=4)?(d8):(d10)", rolls: [[5], [8]] },
    { notation: "(d6>=4)?(d8):(d10)", rolls: [[2], [9]] },
    { notation: "(d6)?:(d8)", rolls: [[4]] },
    {
      notation: "{d6,d8}kh1sd",
      rolls: [[3], [7]],
      groups: {
        0: {
          order: [1, 0],
          members: { 0: { useInTotal: false, flags: ["drop"] } },
        },
      },
    },
    {
      notation: "{d6,{d8,d10}sa}sd",
      rolls: [[3], [7], [4]],
      groups: { 0: { order: [1, 0] }, 1: { order: [1, 0] } },
    },
    {
      notation: "{d6,d6}sa",
      rolls: [[5], [2]],
      groups: { 0: { order: [1, 0] } },
    },
    {
      notation: "{d6,d8}>=4",
      rolls: [[3], [7]],
      groups: {
        0: {
          members: {
            0: { calculationValue: 0 },
            1: { calculationValue: 1, flags: ["target-success"] },
          },
        },
      },
    },
    { notation: "1/0", rolls: [] },
  ])("round-trips $notation", (fixture) => {
    const original = Roll.import(fixture);
    const output = convert(original.export(), "latest", { format: "concise" });
    expect(Roll.import(output).result).toEqual(original.result);
    expect(Roll.import(output).total).toBe(original.total);
  });

  it.each([
    "4d6map($$value * 2)",
    "4d6map($$value)",
    "4d6map($$value + d8)",
    "4d6map($$value + 2d8map($$value + $$index))",
    "4d6map(($$value >= 4) ? ($$value + d8) : ($$value))kh2sd",
    "4d6!2map($$value + $$index)kh2",
    "{4d6}map($$value * 2)kh2",
    "{2d6,3d8}map($$value + d10)kh1sd",
    "{d6,d8}map($$value + {d4,d4}kh1)",
  ])("preserves mapped expression trees in %s", (notation) => {
    const original = new Roll(notation);
    const full = original.export();
    const concise = convert(full, 1, { format: "concise" });

    expect(Roll.import(concise).result).toEqual(original.result);
    expect(convert(concise, 1)).toEqual(full);

    for (const encoding of ["json", "base64"] as const) {
      const encoded = convert(full, 1, { format: "concise", encoding });
      expect(Roll.import(encoded).result).toEqual(original.result);
      expect(convert(encoded, 1)).toEqual(full);
    }
  });

  it("retains map results without adding their nested pools to rolls", () => {
    const original = new Roll("2d6map($$value + d8)");
    const concise = convert(original.export(), 1, { format: "concise" });

    expect(concise.rolls).toHaveLength(1);
    expect(concise.rolls[0]).toHaveLength(2);
    expect(concise.rolls[0]?.[0]).toHaveProperty("mapResult");
  });

  it("retains a map expression even if the mapped value is unchanged", () => {
    const original = new Roll("d6map($$value)");
    const concise = convert(original.export(), 1, { format: "concise" });

    expect(concise.rolls[0]?.[0]).toHaveProperty("mapResult");
    expect(Roll.import(concise).result).toEqual(original.result);
  });

  it("converts genuine legacy exports directly to concise output in every encoding", () => {
    const json = new DiceRoll("{4d6+2d8}kh3").export() as string;
    const full = fromLegacy(json, 1);
    if (full.type !== "roll") throw new Error("Expected roll");
    const concise = fromLegacy(json, 1, { format: "concise" });
    expect(Roll.import(concise).result).toEqual(Roll.import(full).result);
    expect(
      JSON.parse(fromLegacy(json, 1, { format: "concise", encoding: "json" })),
    ).toEqual(concise);
    expect(
      Roll.import(
        fromLegacy(json, 1, { format: "concise", encoding: "base64" }),
      ).result,
    ).toEqual(Roll.import(full).result);
  });

  it("rejects history output rather than returning an undocumented array", () => {
    const v5 = new DiceRoller();
    v5.roll("d6", "d8");
    const v6 = new Roller();
    v6.import({ notation: "d6", rolls: [[3]] });
    expect(() =>
      fromLegacy(v5.export() as string, 1, { format: "concise" }),
    ).toThrow(UnsupportedFormatError);
    expect(() => convert(v6.export(), 1, { format: "concise" })).toThrow(
      UnsupportedFormatError,
    );
  });

  it("rejects a stored total which cannot survive concise reconstruction", () => {
    const full = Roll.import({ notation: "d6", rolls: [[3]] }).export();
    expect(() =>
      convert({ ...full, total: 999 }, 1, { format: "concise" }),
    ).toThrow(/stored result or total/);
  });

  it("rejects caller-data-dependent expressions which cannot be restored without data", () => {
    const full = new Roll("$data.bonus + d6", {
      data: { data: { bonus: 4 } },
    }).export();
    expect(() => convert(full, 1, { format: "concise" })).toThrow(
      UnsupportedFormatError,
    );
  });

  it("round-trips variable-dependent rolls using the original bindings", () => {
    const data = { bonus: 3 };
    const original = new Roll("d20+$bonus", { data });
    const full = original.export();
    const concise = convert(full, 1, { format: "concise", data });

    expect(concise).not.toHaveProperty("data");
    expect(Roll.import(concise, { data }).result).toEqual(original.result);
    expect(convert(concise, 1, { data })).toEqual(full);
    expect(convert(concise, 1, { format: "concise", data })).toEqual(concise);
    expect(() =>
      convert(full, 1, { format: "concise", data: { bonus: 4 } }),
    ).toThrow(/stored result or total/);
  });

  it("does not require historical statistics to survive concise output", () => {
    const source = new DiceRoll("d6^2").export() as string;
    const full = fromLegacy(source, 1);
    const concise = fromLegacy(source, 1, { format: "concise" });
    expect(Roll.import(concise).total).toBe(full.total);
    if (full.type !== "roll") throw new Error("Expected roll");
    expect(full.averageTotal).toBe(18.5);
  });
});
