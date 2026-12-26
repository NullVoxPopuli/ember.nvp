import { readFileSync } from "node:fs";
import { join } from "node:path";
import semver from "semver";
import { filesWithExtension } from "./files.js";

/**
 * The first ember-source whose decorators support the standard (TC39) ones.
 */
const STANDARD_DECORATORS = "7.5.0";

const DECORATED_DECLARE = /@[\w.]+(?:\([^)\n]*\))?\s+declare\s+(?!accessor\b)[\w$#]+/;

/**
 * What a project has to change because its new build compiles decorators to the standard ones.
 *
 * @param {string} root the project directory
 * @param {string[]} directories relative to `root`
 * @param {{ peerDependencies?: Record<string, string> }} [manifest] of a library
 * @returns {import('#types').Finding[]}
 */
export function decoratorTodos(root, directories, manifest) {
  /** @type {import('#types').Finding[]} */
  let todo = [];

  let declared = filesWithExtension(root, directories, [".ts", ".gts"]).filter((file) =>
    DECORATED_DECLARE.test(readFileSync(join(root, file), "utf-8")),
  );

  if (declared.length > 0) {
    todo.push({
      title: "Decorators on declare fields",
      where: declared,
      action:
        "Change `@service declare store: Store` to `@service accessor store!: Store`.\n" +
        "Standard decorators cannot decorate a declare field, so the build stops at each one.",
    });
  }

  let range = manifest?.peerDependencies?.["ember-source"];
  let minimum = range && semver.validRange(range) ? semver.minVersion(range) : undefined;

  if (minimum && semver.lt(minimum, STANDARD_DECORATORS)) {
    todo.push({
      title: "Apps that use an ember-source older than 7.5",
      where: [`peerDependencies: ember-source@${range}`],
      action:
        "If the library has decorators, raise the range to >= 7.5.0, and release a new major version.\n" +
        "The build compiles them to standard decorators, which ember-source supports from 7.5 on.",
    });
  }

  return todo;
}
