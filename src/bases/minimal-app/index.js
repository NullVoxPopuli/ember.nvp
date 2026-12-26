import { packageJson, js } from "ember-apply";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { getLatest } from "#utils/npm.js";
import { applyFolderTo, readJSON } from "#utils/fs.js";
import { removeConfiguredPlugin, removeDecoratorPlugins } from "#utils/babel.js";

/**
 * @param {boolean} nvpLayout
 */
const layout = (nvpLayout) => `## Project layout

- \`app/app\` registers the modules in \`app/router\`, ${nvpLayout ? "the route folders in \`app/routes/\`," : "\`app/routes/\`, \`app/templates/\`,"} and \`app/services/\`.
  Everything else (components, helpers, modifiers, utils) is imported where it is used.
- Services from libraries are not registered automatically.
  Re-export each one in \`app/services/\`, for example \`app/services/page-title.js\`:

  \`\`\`js
  export { default } from "ember-page-title/services/page-title";
  \`\`\``;

/**
 * `vite preview` serves the build as static files,
 * so a value that the browser needs must go into the build.
 *
 * @param {string} run
 */
function productionBuild(run) {
  return `## Production build

\`${run} build\`, then \`${run} preview\`, serves the build on \`$PORT\`.
\`vite preview\` answers \`index.html\` for a URL with no file, so the router handles deep URLs.
This app needs no server of its own: to serve the build, for example from \`start\`, use \`vite preview\`.

\`vite preview\` does not build, and the code in the browser cannot read environment variables.
Vite writes them into the code when it builds:

- \`VITE_\` variables are on \`import.meta.env\`, for example \`import.meta.env.VITE_API_URL\`.
- For a variable without the prefix, add it with \`define\` in \`vite.config.mjs\`, then build again:

  \`\`\`js
  define: {
    "import.meta.env.API_URL": JSON.stringify(process.env.API_URL ?? ""),
  },
  \`\`\``;
}

/**
 * Minimal App Base
 *
 * Provides the absolute bare minimum for an Ember app:
 * - type: "module" in package.json
 * - No @embroider/compat (no-compat mode)
 * - No testing framework
 * - No linting or formatting
 * - No ember-welcome-page
 * - No warp-drive (opt-in if needed)
 *
 * @type {import('#types').Base}
 */
export default {
  label: "Minimal App Base",
  description: "Bare minimum Ember app structure",

  /**
   * @param {import('#utils/project.js').Project} project
   */
  async agents(project) {
    let manifest = await packageJson.read(project.directory);
    let sections = [layout(await project.hasOrWantsLayer("nvp-layout"))];

    if (manifest.scripts?.preview === "vite preview") {
      sections.push(productionBuild(project.runPrefix));
    }

    return sections.join("\n\n");
  },

  /**
   * @param {string} directory
   */
  detect(directory) {
    return (
      readJSON(join(directory, "package.json"))?.["ember-addon"]?.type === "app" ||
      existsSync(join(directory, "app"))
    );
  },

  /**
   * 1. Apply files
   *   a. Remove TS if needed
   * 2. Update name(s)
   * 3. Remove TS deps/files if needed
   * 4. Upgrade in-range dependencies
   * 5. Update an existing babel config, if any
   *
   * @param {import('#utils/project.js').Project} project
   */
  async run(project) {
    await applyFiles(project);
    await updateName(project);
    await makeJavaScript(project);
    await upgradeDependencies(project);
    await updateBabelConfig(project);
  },
};

/**
 * A JavaScript project's babel config must not reference the TS plugin.
 *
 * @param {import('#utils/project.js').Project} project
 */
async function updateBabelConfig(project) {
  await removeDecoratorPlugins(project);

  if (await project.hasOrWantsLayer("typescript")) return;

  await removeConfiguredPlugin(project, "@babel/plugin-transform-typescript");
}

/**
 * @param {import('#utils/project.js').Project} project
 */
async function applyFiles(project) {
  let filePath = join(import.meta.dirname, "files");

  /**
   * An app on route folders keeps its templates in app/routes/<name>/.
   * A second run must not add app/templates/ back.
   */
  let routeFolders =
    project.hasFile("app/custom-layout.ts") || project.hasFile("app/custom-layout.js");

  await applyFolderTo(filePath, project, {
    exclude: routeFolders ? ["app/templates/**"] : [],
  });
}

/**
 * Operates on known files where the name matters
 *
 * @param {import('#utils/project.js').Project} project
 */
async function updateName(project) {
  await packageJson.modify((json) => {
    json.name = project.desires.name;
  }, project.directory);
}

/**
 * @param {import('#utils/project.js').Project} project
 */
async function makeJavaScript(project) {
  if (await project.hasOrWantsLayer("typescript")) return;

  /**
   * Intellisense for JS needs some of these,
   * but minimal means minimal.
   *
   * A later layer for JSDoc-based TS can add them back.
   */
  await packageJson.removeDevDependencies(
    [
      "@ember/app-tsconfig",
      "@glint/ember-tsc",
      "@glint/template",
      "@glint/tsserver-plugin",
      "typescript",
    ],
    project.directory,
  );

  await project.removeFile("tsconfig.json");

  await packageJson.modify((json) => {
    json.imports ||= {};
    json.imports["#config"] = "./app/config.js";
  }, project.directory);
}

/**
 * Bumps in-range only.
 * Majors will need to go through PR to this repo.
 *
 * @param {import('#utils/project.js').Project} project
 */
async function upgradeDependencies(project) {
  let existing = await packageJson.read(project.directory);

  await packageJson.modify(async (json) => {
    if (json.dependencies) {
      Object.assign(json.dependencies, await getLatest(existing.dependencies));
    }
    if (json.devDependencies) {
      Object.assign(json.devDependencies, await getLatest(existing.devDependencies));
    }
  }, project.directory);
}
