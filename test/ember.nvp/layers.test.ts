import { describe, it, expect } from "vitest";
import { discoverLayers } from "#layers";

const layers = await discoverLayers();

describe("discoverLayers", () => {
  it("includes expected layer names", async () => {
    const layers = await discoverLayers();
    const layerNames = layers.map((layer) => layer.name);

    expect(layerNames).toMatchInlineSnapshot(`
      [
        "agents-md",
        "are-the-types-wrong",
        "css",
        "eslint-bundled",
        "expect-type",
        "git",
        "github-actions",
        "icons",
        "inspector-support",
        "prettier",
        "publint",
        "qunit",
        "readme",
        "renovate",
        "route-folders",
        "ssr",
        "typescript",
        "vitest",
      ]
    `);
  });

  describe("each layer has minimum API", () => {
    for (let layer of layers) {
      it(layer.name, () => {
        const keys = Object.keys(layer);
        expect(keys).toContain("name");
        expect(keys).toContain("label");
        expect(keys).toContain("run");
      });
    }
  });

  describe("default selections", () => {
    const typescript = layers.find((layer) => layer.name === "typescript")!;

    it("typescript is on by default for libraries", async () => {
      expect(await typescript.defaultValue?.("library")).toBe(true);
    });

    it("typescript is opt-in for apps", async () => {
      expect(await typescript.defaultValue?.("app")).toBeFalsy();
    });
  });
});
