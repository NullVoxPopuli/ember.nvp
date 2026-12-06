import { existsSync, lstatSync, readFileSync } from "node:fs";
import { readFile, glob, mkdir, writeFile } from "node:fs/promises";
import { join, dirname } from "node:path";
import { parse as parsePath } from "node:path";
import { removeTypes } from "./remove-types.js";
import { rewriteImportsToMatchFiles } from "./rewrite-imports.js";

/**
 * `**\/*` alone skips dotfiles, which bases legitimately provide
 * (`.env.development`, `.github/`, ...).
 *
 * The extra patterns match:
 * - dotfiles at any depth
 * - files inside dot-directories (`.github/...`)
 */
const EVERY_FILE = ["**/*", "**/.*", "**/.*/**/*"];

/**
 * Project detection reads files that can be missing or broken,
 * and a guess must not stop the CLI.
 *
 * @param {string} path
 * @returns {any} undefined when the file is missing or is not JSON
 */
export function readJSON(path) {
  if (!existsSync(path)) return;

  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch {
    return;
  }
}

/**
 * npm leaves every `.gitignore` out of a published package,
 * so the source folders name it `gitignore`.
 *
 *   files/gitignore → <project>/.gitignore
 *
 * @param {string} entry
 */
function dotfileName(entry) {
  let { dir, base } = parsePath(entry);

  return base === "gitignore" ? join(dir, ".gitignore") : entry;
}

/**
 * Modified version of applyFolder from ember-apply.
 *
 * Here, the caller decides the final output path and contents.
 * The version from ember-apply only allows the same file paths
 * in source and destination.
 *
 * We need that freedom because we intake ts and output js.
 *
 * @param {string} from
 * @param {{to: import('#utils/project.js').Project, exclude?: string[], process: (data: { entry: string, contents: string }) => string | Promise<void>}} options sub folder within the target project to copy the contents to
 */
export async function applyFolder(from, options) {
  for await (const entry of glob(EVERY_FILE, {
    exclude: ["**/node_modules", "**/dist"].concat(options.exclude ?? []),
    cwd: from,
  })) {
    let sourcePath = join(from, entry);
    let targetPath = join(options.to.directory, dotfileName(entry));
    let directory = dirname(targetPath);

    if (directory) {
      await mkdir(directory, { recursive: true });
    }

    let stat = lstatSync(sourcePath);

    if (stat.isDirectory()) {
      continue;
    }

    let buffer = await readFile(sourcePath);
    let contents = buffer.toString();

    await options.process({ entry: targetPath, contents });
  }
}

/**
 * @param {string} from
 * @param {import('#utils/project.js').Project} project
 * @param {{ exclude?: string[] }} [options] globs, relative to `from`, to leave out
 */
export async function applyFolderTo(from, project, options = {}) {
  /**
   * Files we wrote, to be import-rewritten in a second pass.
   *
   * Rewriting has to wait until every file is on disk.
   * It checks which file a specifier actually resolves to,
   * so rewriting a half-applied folder depends on iteration order.
   *
   * For example: `index.js` pointing at `./utils/math.ts` before `math.js` exists
   * would be left alone, emitting a broken import.
   *
   * @type {string[]}
   */
  let written = [];

  await applyFolder(from, {
    to: project,
    exclude: options.exclude,
    async process({ entry, contents }) {
      /**
       * TODO: handle conflicts if files already exists
       *
       *       (I believe we can do interactive here)
       */
      let pathInfo = parsePath(entry);
      let ext = pathInfo.ext;
      if (ext === ".gts" || ext === ".ts") {
        let wantsTS = await project.hasOrWantsLayer("typescript");
        let jsPath = entry.replace(/\.gts$/, ".gjs").replace(/\.ts$/, ".js");

        /**
         * A migrated app keeps its own JavaScript files, such as app/router.js.
         * A second router.ts next to it would also match `import.meta.glob("./router.*")`.
         */
        if (wantsTS && existsSync(jsPath)) {
          return;
        }

        if (!wantsTS) {
          let filePath = entry.replace(/\.gts$/, ".gjs").replace(/\.ts$/, ".js");

          if (existsSync(filePath)) {
            /**
             * Skipping due to already existing
             * TODO: need a flag to force overwrite?
             */
            return;
          }

          await writeFile(filePath, await removeTypes(ext, contents));
          written.push(filePath);
          return;
        }
      }

      if (existsSync(entry)) {
        /**
         * Skipping due to already existing
         * TODO: need a flag to force overwrite?
         */
        return;
      }

      await writeFile(entry, contents);
      written.push(entry);
    },
  });

  /**
   * Imports must always match the emitted files, and carry their extension.
   *
   * The util decides which files it applies to.
   * It is a no-op for everything else.
   *
   * Files that already existed are the user's.
   * We leave them alone.
   */
  for (let filePath of written) {
    let contents = await readFile(filePath, "utf-8");
    let rewritten = rewriteImportsToMatchFiles(contents, filePath);

    if (rewritten !== contents) {
      await writeFile(filePath, rewritten);
    }
  }
}

/**
 * Writes the file only when `change` changes it, so a re-run leaves the file alone.
 *
 * @param {import('#utils/project.js').Project} project
 * @param {string} file
 * @param {(contents: string) => string} change
 */
export async function editFile(project, file, change) {
  if (!project.hasFile(file)) return;

  let contents = (await project.read(file)) ?? "";
  let changed = change(contents);

  if (changed !== contents) {
    await writeFile(project.path(file), changed);
  }
}
