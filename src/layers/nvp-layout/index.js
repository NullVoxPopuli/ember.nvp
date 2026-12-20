import { glob, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join, parse } from "node:path";
import { applyFolderTo } from "#utils/fs.js";

/**
 * Only apps register routes.
 * The extension base renders templates only.
 */
const SUPPORTED_TYPES = new Set(["app"]);

const APPLICATION_FILES = ["app/app.ts", "app/app.js"];
const LAYOUT_FILES = ["app/custom-layout.ts", "app/custom-layout.js"];

/**
 * Classic folders, and the name each file gets in its route folder.
 */
const CLASSIC = [
  { folder: "templates", file: "+template" },
  { folder: "routes", file: "+route" },
  { folder: "controllers", file: "+controller" },
];

/**
 * A line like `...import.meta.glob("./routes/**\/*", { eager: true }),`
 */
const CLASSIC_GLOB =
  /^[ \t]*\.\.\.import\.meta\.glob\(\s*["']\.\/(?:routes|templates|controllers)\/\*\*\/\*["'][^\n]*\n/gm;

/**
 * The same glob inside a one-line object.
 * The ember-estree printer of the inspector-support layer
 * puts the whole `modules` object on one line.
 */
const INLINE_CLASSIC_GLOB =
  /\.\.\.import\.meta\.glob\(\s*["']\.\/(?:routes|templates|controllers)\/\*\*\/\*["'][^)]*\)(?:,[ \t]*)?/g;

const LAST_IMPORT = /^import [^;]+;$(?![\s\S]*^import [^;]+;$)/m;

/**
 * @param {import('#utils/project.js').Project} project
 * @param {string[]} files
 */
function findFile(project, files) {
  return files.find((file) => project.hasFile(file));
}

/**
 * @param {boolean} typescript
 * @param {string} q the quote character of the file
 */
function routesGlob(typescript, q) {
  let [js, gjs] = typescript ? ["ts", "gts"] : ["js", "gjs"];

  return `    ...customLayout(
      import.meta.glob(${q}./routes/**/+{route,template,controller}.{${js},${gjs}}${q}, {
        eager: true,
      }),
    ),
`;
}

/**
 * @param {boolean} typescript
 * @param {string} q the quote character of the file
 */
function inlineRoutesGlob(typescript, q) {
  let [js, gjs] = typescript ? ["ts", "gts"] : ["js", "gjs"];

  return `...customLayout(import.meta.glob(${q}./routes/**/+{route,template,controller}.{${js},${gjs}}${q}, { eager: true })), `;
}

/**
 * Puts the replacement at the first match, and removes the other matches.
 *
 * @param {string} code
 * @param {RegExp} pattern
 * @param {string} replacement
 * @returns {string | undefined} undefined when nothing matches
 */
function replaceGlobs(code, pattern, replacement) {
  let found = false;
  let wired = code.replace(pattern, () => {
    if (found) return "";

    found = true;

    return replacement;
  });

  return found ? wired : undefined;
}

/**
 * @param {string} code
 */
function usesLayout(code) {
  return code.includes("customLayout(");
}

/**
 * Replaces the classic globs with one glob for the route folders.
 * An Application of another shape stays as it is, and isSetup reports it.
 *
 * @param {string} code
 * @param {boolean} typescript
 */
function wireApplication(code, typescript) {
  if (usesLayout(code)) return code;

  /**
   * The JavaScript base comes out of babel-remove-types with single quotes.
   */
  let q = /^import [^;]*'/m.test(code) ? "'" : '"';
  let wired =
    replaceGlobs(code, CLASSIC_GLOB, routesGlob(typescript, q)) ??
    replaceGlobs(code, INLINE_CLASSIC_GLOB, inlineRoutesGlob(typescript, q));

  if (wired === undefined) return code;

  let importLine = `import { customLayout } from ${q}./custom-layout.${typescript ? "ts" : "js"}${q};`;

  return wired.replace(LAST_IMPORT, (line) => `${line}\n${importLine}`);
}

/**
 * The file moves one folder deeper, so relative imports get one more `../`.
 *
 * @param {string} code
 */
function deepenRelativeImports(code) {
  return code.replace(
    /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(["'])(\.\.?\/)/g,
    (_m, lead, q, dots) => (dots === "./" ? `${lead}${q}../` : `${lead}${q}../${dots}`),
  );
}

/**
 * app/templates/foo/bar.gts → app/routes/foo/bar/+template.gts
 *
 * In the routes folder, a `+` file is already in its folder.
 * A `-` file is private to the module that imports it.
 *
 * @param {import('#utils/project.js').Project} project
 */
async function moveClassicFiles(project) {
  for (let { folder, file } of CLASSIC) {
    let root = project.path(`app/${folder}`);
    let entries = [];

    for await (let entry of glob("**/*.{js,ts,gjs,gts}", { cwd: root })) {
      entries.push(entry);
    }

    for (let entry of entries) {
      let { dir, name, ext, base } = parse(entry);

      if (base.startsWith("+") || base.startsWith("-")) continue;

      let source = join(root, entry);
      let target = project.path(join("app/routes", dir, name, `${file}${ext}`));
      let code = await readFile(source, "utf-8");

      await mkdir(dirname(target), { recursive: true });
      await writeFile(target, deepenRelativeImports(code));
      await rm(source);
    }

    if (folder !== "routes") {
      await rm(root, { recursive: true, force: true });
    }
  }
}

/**
 * @type {import('#types').Layer}
 */
export default {
  label: "NVP Layout",
  hint: "one folder per route: +route, +template, +controller",

  async run(project) {
    if (!SUPPORTED_TYPES.has(project.type)) return;

    let file = findFile(project, APPLICATION_FILES);

    if (!file) return;

    let code = (await project.read(file)) ?? "";

    if (usesLayout(code)) return;

    let wired = wireApplication(code, file.endsWith(".ts"));

    /**
     * Files move only when the Application can find them after.
     */
    if (wired === code) return;

    await applyFolderTo(join(import.meta.dirname, "files"), project);
    await moveClassicFiles(project);
    await writeFile(project.path(file), wired);
  },

  /**
   * @overload
   * @param {import('#utils/project.js').Project} project
   * @param {true} explain
   * @returns {Promise<{ isSetup: boolean; reasons: string[] }>}
   */
  /**
   * @overload
   * @param {import('#utils/project.js').Project} project
   * @param {boolean | undefined} [explain]
   * @returns {Promise<boolean>}
   */
  async isSetup(project, explain) {
    const reasons = [];
    let file = findFile(project, APPLICATION_FILES);

    if (!SUPPORTED_TYPES.has(project.type)) {
      reasons.push("only apps have routes");
    } else if (!file) {
      reasons.push("there is no Application (no app/app.ts or app/app.js)");
    } else {
      if (!usesLayout((await project.read(file)) ?? "")) {
        reasons.push(`${file} does not register the route folders with customLayout`);
      }

      if (!findFile(project, LAYOUT_FILES)) {
        reasons.push("app/custom-layout is missing");
      }

      for (let folder of ["templates", "controllers"]) {
        if (project.hasFile(`app/${folder}`)) {
          reasons.push(`app/${folder}/ still exists, move its files into app/routes/<name>/`);
        }
      }
    }

    if (explain) {
      return { isSetup: reasons.length === 0, reasons };
    }

    return reasons.length === 0;
  },

  /**
   * @param {import('#utils/project.js').Project} project
   */
  readme(project) {
    if (!SUPPORTED_TYPES.has(project.type)) return;

    return `### Routes

Each route has a folder in \`app/routes/\`, for example \`app/routes/about/\`:

- \`+route\`: the Route class, when the route loads data.
- \`+template\`: the template.
- \`+controller\`: the Controller, only for query params.

Components, helpers, and other files that only one route uses go in the same folder.`;
  },

  /**
   * @param {import('#utils/project.js').Project} project
   */
  agents(project) {
    if (!SUPPORTED_TYPES.has(project.type)) return;

    return `## Routes

- A route is a folder: \`app/routes/<name>/\`. A nested route is a nested folder: \`app/routes/<parent>/<child>/\`.
- In that folder, \`+route\` is the Route class, \`+template\` is the template, and \`+controller\` is the Controller.
  Make each one only when the route needs it.
- Files without a \`+\` in a route folder belong to that route alone. Import them with \`./\`.
- Put a new component, helper, or modifier in the folder of the route that uses it, for example \`app/routes/about/team-card.gts\`.
  Move it to \`app/components/\` only when a second route imports it.
  If only one route uses a file in \`app/components/\`, move it into that route folder.
- \`app/custom-layout\` maps the folders to the names that the resolver looks up. There is no \`app/templates/\` or \`app/controllers/\`.
- Add each new route to \`Router.map\` in \`app/router\`.`;
  },
};
