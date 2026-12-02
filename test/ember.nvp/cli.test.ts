import { test, expect as hardExpect } from "vitest";
import { cli, mktemp } from "#test-helpers";
import { packageJson } from "ember-apply";
import { existsSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";

const expect = hardExpect.soft;

test.skip("cli works", async () => {
  let { execaPromise, output, input } = cli();

  await execaPromise;

  expect(execaPromise.exitCode).toBe(0);
});

const BASIC_HELP_OUTPUT = `
    " ember.nvp 

    Usage: npx ember.nvp [options]

    Core Options:
      -h, --help <boolean>
          Show CLI help and option details

          --name <string>
          Name of the project

          --path <string>
          Target directory path for the project

          --type <string>
          Type of project to generate [choices: "app", "addon", "library", "extension", "custom-element", "widget"]

          --confirm <string>
          Bypass target confirmation step [choices: "yes", "no"]

          --layers <string> [--layers <string> ...]
          Layers to apply to the project, in addition to the default layers [choices: "agents-md", "are-the-types-wrong", "css", "eslint-bundled", "expect-type", "git", "github-actions", "icons", "inspector-support", "prettier", "publint", "qunit", "readme", "renovate", "route-folders", "ssr", "typescript", "vitest"]

          --skip-layers <string> [--skip-layers <string> ...]
          Default layers to leave out [choices: "agents-md", "are-the-types-wrong", "css", "eslint-bundled", "expect-type", "git", "github-actions", "icons", "inspector-support", "prettier", "publint", "qunit", "readme", "renovate", "route-folders", "ssr", "typescript", "vitest"]

          --packageManager <string>
          Package manager to configure for the project [choices: "npm", "pnpm"]

          --replaceOrUpdate <string>
          Strategy to use if target directory exists [choices: "replace", "update"]

          --write <string>
          Confirm writing changes to disk [choices: "yes", "no"]

    Default Layers:
      agents-md
      git (outside a git repo)
      readme
      typescript (for libraries, custom elements, and widgets)

      For a new project, --layers adds to these. --skip-layers leaves one out.

    Layer Options:
      Without a TTY, an option without a flag gets its default.

      Layer: css
          --css.tools <string> [--css.tools <string> ...]
          Which CSS tools? [choices: "tailwind", "scoped-css"] [default: ["tailwind","scoped-css"]]

      Layer: eslint-bundled
          --eslint-bundled.preset <string>
          Which ESLint config? [choices: "ember", "nvp"] [default: "ember"]

      Layer: icons
          --icons.tool <string>
          Which icon tool? [choices: "svg-jar", "unplugin-icons"] [default: "svg-jar"]

      Layer: prettier
          --prettier.preset <string>
          Which Prettier config? [choices: "nvp", "default", "ember"] [default: "nvp"]

      Layer: ssr
          --ssr.mode <string>
          When do pages render? [choices: "server", "static"] [default: "server"]

      Layer: typescript
          --typescript.version <string>
          Which TypeScript version? [choices: "7", "6"] [default: "7"]
    "
  `;

test("cli --help outputs usage and core options", async () => {
  let { execaPromise } = cli(["--help"]);

  const res = await execaPromise;

  expect(res.exitCode).toBe(0);
  const outStr = stripVTControlCharacters(res.stdout);
  expect(outStr).toMatchInlineSnapshot(BASIC_HELP_OUTPUT);
});

test("cli -h alias works", async () => {
  let { execaPromise } = cli(["-h"]);

  const res = await execaPromise;

  expect(res.exitCode).toBe(0);
  const outStr = stripVTControlCharacters(res.stdout);
  expect(outStr).toMatchInlineSnapshot(BASIC_HELP_OUTPUT);
});

test("cli prints a message, not a stack trace, for an unknown flag", async () => {
  let { execaPromise } = cli(["--bogus"]);

  const res = await execaPromise.catch((error) => error);

  expect(res.exitCode).toBe(1);
  const outStr = stripVTControlCharacters(`${res.stdout}\n${res.stderr}`);
  expect(outStr).toContain("Unknown option '--bogus'");
  expect(outStr).not.toContain("TypeError");
});

/**
 * Every question has a flag, so nothing prompts.
 * The path does not exist yet, so there is no replace-or-update question either.
 */
async function eslintProjectArgs(preset: string) {
  let parent = await mktemp("cli-layer-options");
  let path = join(parent, "my-app");

  return {
    parent,
    path,
    args: [
      "--name",
      "my-app",
      "--path",
      path,
      "--type",
      "app",
      "--layers",
      "eslint-bundled",
      "--packageManager",
      "pnpm",
      "--confirm",
      "yes",
      "--eslint-bundled.preset",
      preset,
    ],
  };
}

test("cli applies a layer option flag", async () => {
  let { parent, path, args } = await eslintProjectArgs("nvp");

  try {
    let res = await cli(args).execaPromise;

    expect(res.exitCode).toBe(0);

    let manifest = await packageJson.read(path);

    expect(manifest.devDependencies).toHaveProperty("@nullvoxpopuli/eslint-configs");
    expect(manifest.devDependencies).not.toHaveProperty("ember-eslint");
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("cli exits on an invalid layer option flag, before writing anything", async () => {
  let { parent, path, args } = await eslintProjectArgs("bogus");

  try {
    const res = await cli(args).execaPromise.catch((error) => error);

    expect(res.exitCode).toBe(1);
    expect(stripVTControlCharacters(res.stdout)).toContain(
      "Invalid CLI argument '--eslint-bundled.preset': Invalid option 'bogus'. Must be one of: ember, nvp",
    );
    expect(existsSync(path)).toBe(false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("without a TTY, a question without a flag gets its default", async () => {
  let parent = await mktemp("cli-no-tty");
  let path = join(parent, "my-app");

  try {
    // No --layers: in a coding agent's shell, stdin is not a TTY, so the layers prompt cannot run
    let res = await cli([
      "--name",
      "my-app",
      "--path",
      path,
      "--type",
      "app",
      "--packageManager",
      "pnpm",
      "--confirm",
      "yes",
      "--write",
      "yes",
    ]).execaPromise;

    expect(res.exitCode).toBe(0);
    expect(stripVTControlCharacters(res.stdout)).toMatch(/using layers: .+ \(default\)/);
    expect(existsSync(join(path, "package.json"))).toBe(true);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

/**
 * A new app in a temp dir: no replace-or-update question, and no prompt without a TTY.
 */
async function newAppArgs(label: string, ...extra: string[]) {
  let parent = await mktemp(label);
  let path = join(parent, "my-app");

  return {
    parent,
    path,
    args: [
      "--name",
      "my-app",
      "--path",
      path,
      "--type",
      "app",
      "--packageManager",
      "pnpm",
      "--write",
      "yes",
      ...extra,
    ],
  };
}

test("--layers adds to the default layers", async () => {
  let { parent, path, args } = await newAppArgs(
    "cli-layers-add",
    "--layers",
    "prettier",
    "--confirm",
    "yes",
  );

  try {
    let res = await cli(args).execaPromise;

    expect(res.exitCode).toBe(0);
    expect(stripVTControlCharacters(res.stdout)).toMatch(
      /using layers: prettier \+ defaults: agents-md, .*readme/,
    );
    expect(existsSync(join(path, "AGENTS.md"))).toBe(true);
    expect((await packageJson.read(path)).devDependencies).toHaveProperty("prettier");
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("--skip-layers leaves a default layer out", async () => {
  let { parent, path, args } = await newAppArgs(
    "cli-skip-layers",
    "--layers",
    "prettier",
    "--skip-layers",
    "agents-md",
    "--confirm",
    "yes",
  );

  try {
    let res = await cli(args).execaPromise;
    let stdout = stripVTControlCharacters(res.stdout);

    expect(res.exitCode).toBe(0);
    expect(stdout).toMatch(/using layers: prettier \+ defaults: .*readme/);
    expect(stdout).not.toMatch(/using layers: .*agents-md/);
    expect(existsSync(join(path, "AGENTS.md"))).toBe(false);
    expect(existsSync(join(path, "README.md"))).toBe(true);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("a layer in both --layers and --skip-layers exits before writing anything", async () => {
  let { parent, path, args } = await newAppArgs(
    "cli-skip-layers-conflict",
    "--layers",
    "readme",
    "--skip-layers",
    "readme",
    "--confirm",
    "yes",
  );

  try {
    let res = await cli(args).execaPromise.catch((error) => error);

    expect(res.exitCode).toBe(1);
    expect(stripVTControlCharacters(res.stdout)).toContain(
      "Invalid value 'readme' for --skip-layers. It is also in --layers.",
    );
    expect(existsSync(path)).toBe(false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("with a TTY, --layers and the defaults are shown before the confirmation", async () => {
  let { parent, path, args } = await newAppArgs(
    "cli-layers-confirm",
    "--layers",
    "prettier",
    "--prettier.preset",
    "nvp",
  );
  let confirmation = "Do all the selections above look ok?";

  try {
    let { execaPromise } = cli(args, { tty: true });
    let output = "";
    let answered = false;

    execaPromise.stdout?.on("data", (chunk) => {
      output += chunk;

      // Enter chooses "yes, generate the project"
      if (!answered && stripVTControlCharacters(output).includes(confirmation)) {
        answered = true;
        execaPromise.stdin?.write("\r");
      }
    });

    let res = await execaPromise;
    let text = stripVTControlCharacters(output);

    expect(res.exitCode).toBe(0);
    expect(text).not.toContain("Select additional features:");
    expect(text.indexOf("prettier + defaults: agents-md")).toBeGreaterThan(-1);
    expect(text.indexOf("prettier + defaults: agents-md")).toBeLessThan(text.indexOf(confirmation));
    expect(existsSync(join(path, "AGENTS.md"))).toBe(true);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("without a TTY, an invalid flag exits before writing anything", async () => {
  let parent = await mktemp("cli-no-tty-invalid");

  try {
    let res = await cli(["--name", "my-app", "--path", "my-app", "--type", "app"], {
      cwd: parent,
    }).execaPromise.catch((error) => error);

    expect(res.exitCode).toBe(1);
    expect(stripVTControlCharacters(res.stdout)).toContain(
      "Invalid value 'my-app' for --path. It must start with '.' or '/'.",
    );
    expect(existsSync(join(parent, "my-app"))).toBe(false);
  } finally {
    await rm(parent, { recursive: true, force: true });
  }
});

test("in a project directory, asks to update first and defaults to the project's name and type", async () => {
  let dir = await mktemp("cli-update-here");
  await writeFile(
    join(dir, "package.json"),
    JSON.stringify({ name: "@scope/my-lib", "ember-addon": { version: 2, type: "addon" } }),
  );

  // No --name, --path, or --type, so the CLI asks about the project in this directory
  let args = [
    "--layers",
    "prettier",
    "--prettier.preset",
    "nvp",
    "--packageManager",
    "pnpm",
    "--confirm",
    "yes",
    "--write",
    "yes",
  ];
  let prompts = [
    "This directory has a package.json",
    "What is your project name?",
    "Which type of project?",
  ];

  try {
    let { execaPromise } = cli(args, { cwd: dir, tty: true });
    let output = "";

    execaPromise.stdout?.on("data", (chunk) => {
      output += chunk;

      // Enter keeps the answer each prompt starts with: "update", the name, then the type
      if (prompts[0] && stripVTControlCharacters(output).includes(prompts[0])) {
        prompts.shift();
        execaPromise.stdin?.write("\r");
      }
    });

    let res = await execaPromise;
    let text = stripVTControlCharacters(output).replaceAll("\r\n", "\n");

    expect(res.exitCode).toBe(0);
    expect(text.indexOf("This directory has a package.json")).toBeLessThan(
      text.indexOf("What is your project name?"),
    );
    expect(text).not.toContain("Where would you like to place your project?");
    expect(text).toMatch(/Which type of project\?\n│  library\n/);
    expect(existsSync(join(dir, "tsdown.config.js")), "the library base ran").toBe(true);
    expect(text).not.toContain("cd ");

    let manifest = JSON.parse(await readFile(join(dir, "package.json"), "utf-8"));

    expect(manifest.name).toBe("@scope/my-lib");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
