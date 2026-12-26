import {
  findDecoratedDeclare,
  oxcStandardDecorators,
} from "@nullvoxpopuli/ember-build-tooling-utils";
import { transformWithOxc, type Plugin } from "vite";

const SOURCE = /\.g?[cm]?[jt]s(\?.*)?$/;
const NODE_MODULES = /\/node_modules\//;

/**
 * Only decides which modules oxc parses here, so a false match costs time and nothing else.
 */
const DECORATOR_OR_ACCESSOR = /@[\w(]|\baccessor\b/;

/**
 * Compiles the standard decorators of the project's own code with oxc.
 *
 * The oxc options of vite do not cover this,
 * because vite gives oxc no `.js`, `.gjs` or `.gts` modules.
 *
 * It must come after babel, which leaves the decorators of template-tag files in its output.
 */
export function standardDecorators(): Plugin {
  return {
    name: "ember:standard-decorators",
    enforce: "pre",

    transform: {
      filter: {
        id: { include: SOURCE, exclude: NODE_MODULES },
        code: DECORATOR_OR_ACCESSOR,
      },
      async handler(code, id) {
        const problem = findDecoratedDeclare(code);

        if (problem) this.error(problem);

        const { code: compiled, map } = await transformWithOxc(code, id, {
          lang: "ts",
          decorator: oxcStandardDecorators,
        });

        return { code: compiled, map, moduleType: "js" };
      },
    },
  };
}
