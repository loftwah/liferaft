import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

// Adapted from App Composer’s event-trays recipe for the Liferaft fictional fixture.
const ink = "#17181b";
const muted = "#50566e";
const destination = process.argv[2] ?? "site/public/media/recovery-copy";

function scene(kicker, title) {
  const elements = [];
  function add(type, x, y, width, height, strokeColor, backgroundColor, props = {}) {
    const sequence = elements.length + 1;
    elements.push({
      id: "recovery-" + sequence, type, x, y, width, height, angle: 0,
      strokeColor, backgroundColor, fillStyle: "solid", strokeWidth: 1,
      strokeStyle: "solid", roughness: 0, opacity: 100, groupIds: [],
      frameId: null, roundness: null, seed: sequence, version: 1,
      versionNonce: sequence, isDeleted: false, boundElements: [],
      updated: 0, link: null, locked: false, ...props,
    });
  }
  const rect = (x, y, w, h, fill, edge = fill) =>
    add("rectangle", x, y, w, h, edge, fill);
  const text = (value, x, y, fontSize, color = ink) =>
    add("text", x, y, value.length * fontSize * 0.62, fontSize * 1.25,
      color, "transparent", {
        text: value, originalText: value, fontSize, fontFamily: 5,
        textAlign: "left", verticalAlign: "top", containerId: null,
        autoResize: true, lineHeight: 1.25,
      });
  rect(0, 0, 480, 300, "#ffffff");
  text(kicker, 24, 16, 17, muted);
  text(title, 24, 40, 32);
  return {
    rect, text,
    output: () => ({
      type: "excalidraw", version: 2, source: "https://ldraw.loftwah.com",
      elements, appState: { viewBackgroundColor: "#ffffff" }, files: {},
    }),
  };
}

function sourceAndCopy() {
  const { rect, text, output } = scene("LIFERAFT", "Choose where the copy goes");
  rect(24, 106, 432, 70, "#f2f2f2", "#777d85");
  text("Original", 40, 119, 23);
  text("The MBOX stays where it was.", 155, 124, 17);
  rect(24, 191, 432, 70, "#e2f3ff", "#1f647e");
  text("New copy", 40, 204, 23);
  text("Pick a folder in the Save window.", 155, 209, 16);
  return output();
}

function recoverySteps() {
  const { rect, text, output } = scene("LIFERAFT", "From the message to a copy");
  const steps = [
    ["1", "Open the message", "Check the attachment details."],
    ["2", "Choose Recover", "The Save window opens."],
    ["3", "Choose a folder", "The copy appears there."],
  ];
  for (const [index, [number, title, description]] of steps.entries()) {
    const y = 103 + 55 * index;
    rect(24, y, 432, 48, "#f2f2f2", "#777d85");
    text(number, 35, y + 10, 20);
    text(title, 70, y + 5, 17);
    text(description, 70, y + 25, 13);
  }
  return output();
}

await mkdir(destination, { recursive: true });
for (const [name, diagram] of [["source-and-copy", sourceAndCopy()], ["recovery-steps", recoverySteps()]]) {
  await writeFile(join(destination, name + ".excalidraw"), JSON.stringify(diagram, null, 2) + "\n");
}
