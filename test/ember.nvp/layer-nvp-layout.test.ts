import { describe, it, beforeAll, afterAll, expect } from "vitest";
import { generate, reapply } from "#test-helpers";
import { layers } from "#layers";
import { execa } from "execa";
import { glob, mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { Project } from "ember.nvp";

/**
 * Generates apps with the nvp-layout layer, adds an index route in its folder,
 * then prerenders the app, so the page shows what the route folders resolved to.
 */

const nvpLayout = layers.find((layer) => layer.name === "nvp-layout")!;

describe.each([
  { layerNames: ["nvp-layout", "ssr"], ext: "js" },
  { layerNames: ["nvp-layout", "ssr", "typescript"], ext: "ts" },
])("nvp-layout layer, app with $layerNames", ({ layerNames, ext }) => {
  let project: Project;

  beforeAll(async () => {
    project = await generate({
      type: "app",
      layers: layerNames,
      options: { ssr: { mode: "static" } },
    });

    let index = join(project.directory, "app/routes/index");

    await mkdir(index, { recursive: true });
    await writeFile(
      join(index, `+route.${ext}`),
      `import Route from "@ember/routing/route";

export default class IndexRoute extends Route {
  model() {
    return { greeting: "Hello from the index route folder" };
  }
}
`,
    );
    await writeFile(
      join(index, `+template.g${ext}`),
      ext === "ts"
        ? `import type { TOC } from "@ember/component/template-only";
import Greeting from "./greeting.gts";

<template><Greeting @text={{@model.greeting}} /></template> satisfies TOC<{
  Args: { model: { greeting: string } };
}>;
`
        : `import Greeting from "./greeting.gjs";

<template><Greeting @text={{@model.greeting}} /></template>
`,
    );
    await writeFile(
      join(index, `greeting.g${ext}`),
      ext === "ts"
        ? `import type { TOC } from "@ember/component/template-only";

<template><p id="greeting">{{@text}}</p></template> satisfies TOC<{ Args: { text: string } }>;
`
        : `<template><p id="greeting">{{@text}}</p></template>\n`,
    );

    await execa("pnpm install", { cwd: project.directory, shell: true });
    await execa("pnpm build", { cwd: project.directory, shell: true });
  });

  afterAll(async () => {
    if (process.env.CI) return;

    if (project?.directory) {
      await rm(project.directory, { recursive: true, force: true });
    }
  });

  it("is setup", async () => {
    expect(await nvpLayout.isSetup(project, true)).toEqual({ isSetup: true, reasons: [] });
  });

  it("moves the application template into its route folder", () => {
    expect(project.hasFile(`app/routes/application/+template.g${ext}`)).toBe(true);
    expect(project.hasFile("app/templates")).toBe(false);
  });

  it("registers the route folders", async () => {
    let app = await project.read(`app/app.${ext}`);

    if (ext === "js") {
      expect(app).toMatchInlineSnapshot(`
        "/**
         * Looking for services that come from addons?
         *
         * App-tree merging from libraries is not supported.
         * See: https://github.com/embroider-build/embroider/issues/2659
         *
         * For services, look in to either of:
         * - https://github.com/chancancode/ember-polaris-service-
         * - https://ember-primitives.pages.dev/6-utils/createService.md
         *   - https://ember-primitives.pages.dev/6-utils/createAsyncService.md
         */
        import Application from '@ember/application';
        import { customLayout } from './custom-layout.js';

        export default class App extends Application {
          modules = {
            ...import.meta.glob('./router.*', { eager: true }),
            ...customLayout(
              import.meta.glob('./routes/**/+{route,template,controller}.{js,gjs}', {
                eager: true,
              }),
            ),
            ...import.meta.glob('./services/**/*', { eager: true }),
          };
        }
        "
      `);
    } else {
      expect(app).toMatchInlineSnapshot(`
        "/**
         * Looking for services that come from addons?
         *
         * App-tree merging from libraries is not supported.
         * See: https://github.com/embroider-build/embroider/issues/2659
         *
         * For services, look in to either of:
         * - https://github.com/chancancode/ember-polaris-service-
         * - https://ember-primitives.pages.dev/6-utils/createService.md
         *   - https://ember-primitives.pages.dev/6-utils/createAsyncService.md
         */
        import Application from "@ember/application";
        import { customLayout } from "./custom-layout.ts";

        export default class App extends Application {
          modules = {
            ...import.meta.glob("./router.*", { eager: true }),
            ...customLayout(
              import.meta.glob("./routes/**/+{route,template,controller}.{ts,gts}", {
                eager: true,
              }),
            ),
            ...import.meta.glob("./services/**/*", { eager: true }),
          };
        }
        "
      `);
    }
  });

  it("prerenders the templates from the route folders", async () => {
    let html = (await project.read("dist/index.html")) ?? "";

    expect(html).toContain("Welcome to Ember");
    expect(html).toContain("Hello from the index route folder");
  });

  it("leaves the project alone when it runs again", async () => {
    let before = await project.read(`app/app.${ext}`);

    await nvpLayout.run(project, {});

    expect(await project.read(`app/app.${ext}`)).toBe(before);
  });

  it.runIf(ext === "ts")("type checks", async () => {
    let result = await execa("pnpm lint:types", {
      cwd: project.directory,
      shell: true,
      reject: false,
    });

    expect(result.exitCode, result.stdout + result.stderr).toBe(0);
  });
});

describe("nvp-layout layer, existing classic app", () => {
  let project: Project;

  beforeAll(async () => {
    let classic = await generate({ type: "app" });
    let app = join(classic.directory, "app");

    await mkdir(join(app, "templates/about"), { recursive: true });
    await mkdir(join(app, "controllers"), { recursive: true });
    await mkdir(join(app, "routes"), { recursive: true });
    await writeFile(
      join(app, "templates/about/team.gjs"),
      `import Card from "../../components/card.gjs";

<template><Card /></template>
`,
    );
    await writeFile(
      join(app, "routes/about.js"),
      `import Route from "@ember/routing/route";
import { load } from "./-load.js";

export default class AboutRoute extends Route {
  model = load;
}
`,
    );
    await writeFile(
      join(app, "controllers/about.js"),
      `import Controller from "@ember/controller";

export default class AboutController extends Controller {}
`,
    );

    await writeFile(join(app, "routes/-load.js"), `export const load = () => ({});\n`);

    project = new Project(classic.directory, {
      ...classic.desires,
      layers: [nvpLayout],
    });

    await nvpLayout.run(project, {});
  });

  afterAll(async () => {
    if (project?.directory) {
      await rm(project.directory, { recursive: true, force: true });
    }
  });

  it("moves every route file into its folder", async () => {
    let files = [];

    for await (let file of glob("app/**/*.{js,gjs}", { cwd: project.directory })) {
      files.push(file);
    }

    expect(files.sort()).toMatchInlineSnapshot(`
      [
        "app/app.js",
        "app/config.js",
        "app/custom-layout.js",
        "app/router.js",
        "app/routes/-load.js",
        "app/routes/about/+controller.js",
        "app/routes/about/+route.js",
        "app/routes/about/team/+template.gjs",
        "app/routes/application/+template.gjs",
      ]
    `);
  });

  it("adds one ../ to relative imports", async () => {
    expect(await project.read("app/routes/about/team/+template.gjs")).toMatchInlineSnapshot(`
      "import Card from "../../../components/card.gjs";

      <template><Card /></template>
      "
    `);
    expect(await project.read("app/routes/about/+route.js")).toMatchInlineSnapshot(`
      "import Route from "@ember/routing/route";
      import { load } from "../-load.js";

      export default class AboutRoute extends Route {
        model = load;
      }
      "
    `);
  });

  it("is setup", async () => {
    expect(await nvpLayout.isSetup(project, true)).toEqual({ isSetup: true, reasons: [] });
  });
});

describe("nvp-layout layer, app with inspector-support", () => {
  let project: Project;

  beforeAll(async () => {
    let inspected = await generate({ type: "app", layers: ["inspector-support"] });

    project = new Project(inspected.directory, {
      ...inspected.desires,
      layers: [nvpLayout],
    });

    await nvpLayout.run(project, {});
  });

  afterAll(async () => {
    if (project?.directory) {
      await rm(project.directory, { recursive: true, force: true });
    }
  });

  it("registers the route folders in the one-line modules object", async () => {
    expect(await project.read("app/app.js")).toMatchInlineSnapshot(`
      "/**
       * Looking for services that come from addons?
       *
       * App-tree merging from libraries is not supported.
       * See: https://github.com/embroider-build/embroider/issues/2659
       *
       * For services, look in to either of:
       * - https://github.com/chancancode/ember-polaris-service-
       * - https://ember-primitives.pages.dev/6-utils/createService.md
       *   - https://ember-primitives.pages.dev/6-utils/createAsyncService.md
       */
      import Application from '@ember/application';
      import setupInspector from "@embroider/legacy-inspector-support/ember-source-4.12";
      import { customLayout } from './custom-layout.js';
      export default class App extends Application {
        modules = { ...import.meta.glob('./router.*', { eager: true }), ...customLayout(import.meta.glob('./routes/**/+{route,template,controller}.{js,gjs}', { eager: true })), ...import.meta.glob('./services/**/*', { eager: true }) };
        inspector = setupInspector(this);
      }"
    `);
  });

  it("is setup", async () => {
    expect(await nvpLayout.isSetup(project, true)).toEqual({ isSetup: true, reasons: [] });
  });
});

describe("nvp-layout layer, CLI run again with another layer", () => {
  let project: Project;

  beforeAll(async () => {
    project = await generate({ type: "app", layers: ["nvp-layout"] });

    await reapply(project, ["nvp-layout", "prettier"]);
  });

  afterAll(async () => {
    if (project?.directory) {
      await rm(project.directory, { recursive: true, force: true });
    }
  });

  it("does not add app/templates back", () => {
    expect(project.hasFile("app/templates")).toBe(false);
    expect(project.hasFile("app/routes/application/+template.gjs")).toBe(true);
  });

  it("is setup", async () => {
    expect(await nvpLayout.isSetup(project, true)).toEqual({ isSetup: true, reasons: [] });
  });
});

describe("nvp-layout layer, other project types", () => {
  it("does nothing for a library", async () => {
    let project = await generate({ type: "library", layers: ["nvp-layout"] });

    try {
      expect(project.hasFile("app/custom-layout.ts")).toBe(false);
      expect(await nvpLayout.isSetup(project, true)).toEqual({
        isSetup: false,
        reasons: ["only apps have routes"],
      });
    } finally {
      await rm(project.directory, { recursive: true, force: true });
    }
  });
});
