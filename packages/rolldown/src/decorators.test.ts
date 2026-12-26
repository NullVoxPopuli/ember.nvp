import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { rolldown } from "rolldown";
import { afterEach, describe, expect, it } from "vitest";

import { emberBabel, type BabelOptions } from "./babel.ts";
import { emberDecorators } from "./decorators.ts";
import { emberTransform } from "./transform.ts";

let restoreCwd: (() => void) | undefined;

afterEach(() => {
  restoreCwd?.();
  restoreCwd = undefined;
});

/**
 * A decorator that follows the standard, and only the standard:
 * an accessor's value goes up by one on each read.
 *
 * `calls` holds what each decorated element received.
 */
const DECORATOR = [
  `export const calls: unknown[] = [];`,
  ``,
  `export function counted(value: any, context: any): any {`,
  `  calls.push([context?.kind, context?.name]);`,
  ``,
  `  if (context?.kind !== "accessor") return;`,
  ``,
  `  return {`,
  `    get(this: any) {`,
  `      const current = value.get.call(this);`,
  `      value.set.call(this, current + 1);`,
  `      return current;`,
  `    },`,
  `  };`,
  `}`,
].join("\n");

const CLASS_BODY = [
  `  @counted accessor count: number = 1;`,
  `  @counted static accessor total = 10;`,
  `  @counted field = "field";`,
  `  @counted method() { return "method"; }`,
  `  accessor plain = "plain";`,
].join("\n");

/**
 * What the ember tsconfig presets set.
 * On its own, it makes oxc compile legacy decorators.
 */
const TSCONFIG = JSON.stringify({ compilerOptions: { experimentalDecorators: true } });

async function build(
  files: Record<string, string>,
  options: BabelOptions = {},
): Promise<{ code: string; directory: string }> {
  const directory = await mkdtemp(path.join(tmpdir(), "ember-rolldown-decorators-"));

  const all: Record<string, string> = {
    "package.json": JSON.stringify({ name: "fixture", version: "0.0.0", type: "module" }),
    "tsconfig.json": TSCONFIG,
    "counted.ts": DECORATOR,
    ...files,
  };

  for (const [relative, source] of Object.entries(all)) {
    const file = path.join(directory, relative);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, source);
  }

  const previousCwd = process.cwd();
  process.chdir(directory);
  restoreCwd = () => process.chdir(previousCwd);

  const entry = Object.keys(files).find((name) => name.startsWith("index."))!;

  const bundle = await rolldown({
    input: path.join(directory, entry),
    plugins: [emberTransform(), emberBabel(options), emberDecorators()],
    external: (id) =>
      !(id.startsWith(".") || id.startsWith("@oxc-project/") || path.isAbsolute(id)),
    onwarn() {},
  });

  const { output } = await bundle.generate({ format: "es" });

  return { code: output[0].code, directory };
}

async function run({ code, directory }: { code: string; directory: string }) {
  const file = path.join(directory, "output.mjs");
  await writeFile(file, code);

  return import(/* @vite-ignore */ pathToFileURL(file).href);
}

const CALLS = [
  ["accessor", "total"],
  ["accessor", "count"],
  ["method", "method"],
  ["field", "field"],
];

describe("decorators", () => {
  it.each(["ts", "js"])("compiles decorators in a .%s module", async (extension) => {
    const body = extension === "js" ? CLASS_BODY.replace(": number", "") : CLASS_BODY;

    const { Example, calls } = await run(
      await build({
        [`index.${extension}`]: [
          `import { counted, calls } from "./counted.ts";`,
          `export { calls };`,
          `export class Example {`,
          body,
          `}`,
        ].join("\n"),
      }),
    );

    const example = new Example();

    expect([...calls].sort()).toEqual([...CALLS].sort());
    expect([example.count, example.count]).toEqual([1, 2]);
    expect([Example.total, Example.total]).toEqual([10, 11]);
    expect([example.field, example.method(), example.plain]).toEqual(["field", "method", "plain"]);
  });

  it.each(["gts", "gjs"])("compiles decorators next to a <template> in .%s", async (extension) => {
    const body = extension === "gjs" ? CLASS_BODY.replace(": number", "") : CLASS_BODY;

    const { code, directory } = await build({
      [`index.${extension}`]: [
        `import { counted, calls } from "./counted.ts";`,
        `export { calls };`,
        `export class Example {`,
        body,
        `  <template>{{this.count}}</template>`,
        `}`,
      ].join("\n"),
    });

    expect(code).toContain("precompileTemplate(");
    expect(code).not.toContain("decorator-transforms");

    // The ember imports are not part of this test
    const runnable = code.replace(
      /^import \{ (\w+) \} from "@ember\/.*;$/gm,
      "const $1 = () => {};",
    );
    const { Example, calls } = await run({ code: runnable, directory });
    const example = new Example();

    expect([...calls].sort()).toEqual([...CALLS].sort());
    expect([example.count, example.count]).toEqual([1, 2]);
  });

  it("sends a file to babel for its template, not for its decorators", async () => {
    const marker = [
      `export default {`,
      `  plugins: [`,
      `    ({ types: t }) => ({`,
      `      visitor: {`,
      `        StringLiteral(path) {`,
      `          if (path.node.value === "MARKER") path.replaceWith(t.stringLiteral("babel"));`,
      `        },`,
      `      },`,
      `    }),`,
      `  ],`,
      `};`,
    ].join("\n");

    const files = {
      "babel.config.mjs": marker,
      "with-template.gjs": `export const template = "MARKER";\nexport default <template>hi</template>;`,
      "index.js": [
        `import { counted } from "./counted.ts";`,
        `export { template } from "./with-template.gjs";`,
        `export const decorated = "MARKER";`,
        `export class Example { @counted accessor count = 1; }`,
      ].join("\n"),
    };

    const { code } = await build(files);

    expect(code).toContain(`const template = "babel"`);
    expect(code).toContain(`const decorated = "MARKER"`);
  });

  it("does not accept a babel config that also compiles decorators", async () => {
    const decoratorTransforms = import.meta.resolve("decorator-transforms");

    await expect(
      build({
        "babel.config.mjs": [
          `import decoratorTransforms from ${JSON.stringify(decoratorTransforms)};`,
          `export default { plugins: [decoratorTransforms] };`,
        ].join("\n"),
        "index.gjs": `export default <template>hi</template>;`,
      }),
    ).rejects.toThrow(/Remove decorator-transforms/);
  });

  /**
   * Oxc removes such a field together with its decorator, with no error.
   */
  it("does not accept a decorator on a declared field", async () => {
    await expect(
      build({
        "index.ts": `import { d } from "d";\nexport class Example {\n  @d declare store: string;\n}`,
      }),
    ).rejects.toThrow(/`@d declare store` does not work with standard decorators/);
  });

  it("names the rolldown version it needs", () => {
    const { options } = emberDecorators();

    expect(() =>
      // @ts-expect-error the hook reads only the version from its context
      options.call({ meta: { rolldownVersion: "1.5.1" } }, {}),
    ).toThrow(
      /need rolldown 1\.6\.0 or newer, which compiles decorators, but this build uses rolldown 1\.5\.1/,
    );
  });
});
