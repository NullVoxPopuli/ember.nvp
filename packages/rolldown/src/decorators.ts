import {
  assertStandardDecorators,
  findDecoratedDeclare,
  oxcStandardDecorators,
} from "@nullvoxpopuli/ember-build-tooling-utils";
import type { Plugin } from "rolldown";

/**
 * Has rolldown's own (oxc) transform compile standard decorators.
 *
 * It runs on every module after the plugins,
 * so it also compiles the decorators that babel leaves in a template-tag file.
 */
export function emberDecorators(): Plugin {
  return {
    name: "ember:decorators",

    options(options) {
      assertStandardDecorators(this.meta.rolldownVersion);

      options.transform ??= {};
      options.transform.decorator = { ...options.transform.decorator, ...oxcStandardDecorators };

      return options;
    },

    transform: {
      filter: {
        id: { include: /\.[cm]?ts$/, exclude: /\/node_modules\/|\.d\.[cm]?ts$/ },
        code: /@/,
      },
      handler(code) {
        const problem = findDecoratedDeclare(code);

        if (problem) this.error(problem);
      },
    },
  };
}
