import { maybeBabel } from "@nullvoxpopuli/ember-build-tooling-utils";
import { interpreter, type TopLevelFilterExpression } from "@rolldown/pluginutils";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build, createServer, type InlineConfig, type Plugin } from "vite";
import { afterEach, describe, expect, it } from "vitest";

import { ember } from "./ember.ts";
import { standardDecorators } from "./standard-decorators.ts";

const PACKAGE_ROOT = fileURLToPath(new URL("..", import.meta.url));

let cleanup: (() => void) | undefined;

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
});

function usesBabel(source: string, id = "/app/a.ts") {
  const { transform } = maybeBabel() as {
    transform: { filter: TopLevelFilterExpression[] };
  };

  return interpreter(transform.filter, source, id);
}

describe("which files babel compiles", () => {
  const accessor = `class A { @tracked accessor count = 0; }`;
  const field = `class A { @tracked count = 0; }`;

  it("not the ones that only have decorators", () => {
    expect(usesBabel(accessor)).toBe(false);
    expect(usesBabel(field)).toBe(false);
  });

  it("templates and macros still do", () => {
    expect(usesBabel(accessor, "/app/a.gts")).toBe(true);
    expect(usesBabel(`import { isDevelopingApp } from "@embroider/macros";`)).toBe(true);
  });
});

describe("a decorator on a declared field", () => {
  const declared = `class A { @service declare store: Store; }`;

  function check(code: string) {
    const { transform } = standardDecorators() as {
      transform: { handler(code: string, id: string): Promise<unknown> };
    };

    return transform.handler.call(
      {
        error: (e: string) => {
          throw new Error(e);
        },
      },
      code,
      "/a.ts",
    );
  }

  /**
   * Oxc removes such a field together with its decorator, with no error.
   */
  it("is an error", async () => {
    await expect(check(declared)).rejects.toThrow(/`@service declare store` .* accessor/);
    await expect(check(`class A { @service("a") declare store: Store; }`)).rejects.toThrow(
      /declare store/,
    );
  });

  it("does not match in a comment", async () => {
    await expect(check(`// @service declare store\nclass A {}`)).resolves.toBeDefined();
  });
});

describe("the rolldown version of vite", () => {
  async function configure(version: string) {
    const [plugin] = ember() as Plugin[];

    // @ts-expect-error the first entry is the config plugin
    await plugin.config.call({ meta: { rolldownVersion: version } }, {}, { mode: "production" });
  }

  it("must compile standard decorators", async () => {
    await expect(configure("1.5.1")).rejects.toThrow(/need rolldown 1\.6\.0 or newer/);
    await expect(configure("1.6.0")).resolves.toBeUndefined();
  });
});

describe("compiles with oxc", () => {
  const BODY = [
    `  @counted accessor count = 1;`,
    `  @counted field = "field";`,
    `  accessor plain = "plain";`,
  ].join("\n");

  const source = (rest = "") =>
    [
      `import { counted } from "./counted.js";`,
      `export class Example {`,
      BODY,
      rest,
      `}`,
      `const example = new Example();`,
      `export const result = [example.count, example.count, example.field, example.plain];`,
    ].join("\n");

  const FILES = {
    "package.json": JSON.stringify({ name: "fixture", type: "module" }),
    // What the ember tsconfig presets set
    "tsconfig.json": JSON.stringify({ compilerOptions: { experimentalDecorators: true } }),
    "src/counted.js": [
      `export function counted(value, context) {`,
      `  if (context.kind !== "accessor") return;`,
      `  return {`,
      `    get() {`,
      `      const current = value.get.call(this);`,
      `      value.set.call(this, current + 1);`,
      `      return current;`,
      `    },`,
      `  };`,
      `}`,
    ].join("\n"),
    "src/in-js.js": source(),
    "src/in-ts.ts": source(),
    "src/in-gjs.gjs": source(`  <template>{{this.count}}</template>`),
    "src/in-gts.gts": source(`  <template>{{this.count}}</template>`),
    "src/index.js": [
      `export { result as js } from "./in-js.js";`,
      `export { result as ts } from "./in-ts.ts";`,
      `export { result as gjs } from "./in-gjs.gjs";`,
      `export { result as gts } from "./in-gts.gts";`,
    ].join("\n"),
  };

  const RESULT = [1, 2, "field", "plain"];

  function project() {
    // Inside this package, so babel resolves its plugins from here.
    // Not in node_modules, whose decorators stay as they are.
    const directory = mkdtempSync(join(PACKAGE_ROOT, ".decorators-"));

    for (const [name, content] of Object.entries(FILES)) {
      mkdirSync(dirname(join(directory, name)), { recursive: true });
      writeFileSync(join(directory, name), content);
    }

    const previousCwd = process.cwd();
    process.chdir(directory);

    cleanup = () => {
      process.chdir(previousCwd);
      rmSync(directory, { recursive: true, force: true });
    };

    return directory;
  }

  /**
   * ember-source is not installed here, and is not part of this test.
   */
  function emberStub(): Plugin {
    return {
      name: "ember-stub",
      enforce: "pre",
      resolveId: (id) => (/^@ember\//.test(id) ? `\0stub` : undefined),
      load: (id) =>
        id === "\0stub"
          ? `const stub = () => {}; export default stub;` +
            `export { stub as setComponentTemplate, stub as createTemplateFactory };`
          : undefined,
    };
  }

  function config(directory: string): InlineConfig {
    return {
      root: directory,
      mode: "development",
      configFile: false,
      logLevel: "silent",
      // The resolver of embroider needs ember-source
      plugins: ember()
        .filter((plugin) => plugin.name !== "embroider-resolver")
        .concat(emberStub()),
    };
  }

  it("in a build", async () => {
    const directory = project();

    await build({
      ...config(directory),
      build: {
        rolldownOptions: {
          input: { index: join(directory, "src/index.js") },
          preserveEntrySignatures: "strict",
          output: { entryFileNames: "[name].js" },
        },
      },
    });

    const output = await import(
      /* @vite-ignore */ pathToFileURL(join(directory, "dist/index.js")).href
    );

    expect({ ...output }).toEqual({ js: RESULT, ts: RESULT, gjs: RESULT, gts: RESULT });
  });

  it("in the dev server", async () => {
    const directory = project();
    const server = await createServer({
      ...config(directory),
      server: { middlewareMode: true, ws: false, watch: null },
      optimizeDeps: { noDiscovery: true },
    });

    try {
      for (const file of ["in-js.js", "in-ts.ts", "in-gjs.gjs", "in-gts.gts"]) {
        const result = await server.transformRequest(`/src/${file}`);

        expect(result?.code, file).not.toMatch(/@counted|accessor count/);
        expect(result?.code, file).toContain("decorateElement");
      }
    } finally {
      await server.close();
    }
  });
});
