import { Roller } from "@dice-roller/rpg-dice-roller";

export function rollerWithFaces(faces: readonly number[]): Roller {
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
