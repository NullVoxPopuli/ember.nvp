# `@nullvoxpopuli/ember-vite`

A speed-optimized default meta-config for ember projects.

## Install

```bash
npm add @nullvoxpopuli/ember-vite
```

Requires node 24+. These packages ship TypeScript source, so type-checking
needs TypeScript 6+ with `lib` covering `es2025` (for example `esnext`).

## Usage

In your vite config:

```js
import { defineConfig } from "vite";
import { ember } from "@nullvoxpopuli/ember-vite";

export default defineConfig({
  plugins: [ember()],
});
```

Then:

1. Remove any plugins from embroider or babel.
2. Delete from your package.json: `@rollup/plugin-babel`, `@embroider/core`, `@embroider/vite`.

> [!NOTE]
> Linting still needs the babel related deps, so keep those.

## Requirements

- `type=module` in your ember app
- babel config must be named `babel.config.js`, or passed as `babel.configFile`
- `@embroider/vite` is up to date~ish

## Configuration

The `ember()` plugin takes the following options:

```ts
ember({
  production: {
    codeSplittingGroups: [
      /* https://rolldown.rs/reference/OutputOptions.codeSplitting#groups */
    ],
  },
  babel: {
    parallel: false,
    include: {
      whenImporting: ["my-babel-only-library"],
      whenMatching: [/\bmyMacro\(/],
    },
  },
});
```

Each option is documented on its type.

What this plugin sets in `build`, `build.rolldownOptions.output` and `build.rolldownOptions.optimization`
are defaults: a setting there in your own vite config wins,
for example `build.sourcemap: "hidden"` or `build.rolldownOptions.output.strictExecutionOrder: false`.

### Decorators

Your own code uses the standard (TC39) decorators, and oxc compiles them.
So a file with decorators and no template or macro does not go through babel.

```ts
class Counter {
  @tracked accessor count = 0;
}
```

`@tracked count = 0`, without `accessor`, also works.

This needs:

- vite 8.4.6 or newer
- ember-source 7.5 or newer
- no `decorator-transforms` in your babel config
- `"experimentalDecorators": false` in your tsconfig, for correct types
- decorators from other libraries to support the standard

`@service declare store: Store` becomes `@service accessor store!: Store`,
because standard decorators cannot decorate a `declare` field.

### Code splitting

Production builds copy each small shared chunk (under 10 KiB of source) into the chunks that import it.
The browser then makes fewer requests.
SSR builds do not do this.

To change the code splitting rules, set `build.rolldownOptions.output.codeSplitting` in your vite config.
Each key that you set replaces the default of that key, and the other defaults stay:

```js
export default defineConfig({
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // keep each shared chunk as its own file
          inlineChunks: { maxSize: 0 },
        },
      },
    },
  },
  plugins: [ember()],
});
```

- `groups` replaces the groups from `production.codeSplittingGroups`.
- `codeSplitting: false` turns code splitting off.

See the [rolldown `codeSplitting` docs](https://rolldown.rs/reference/OutputOptions.codeSplitting) for all keys.

If the project depends on `ember-concurrency`, `ember-intl`, `ember-qunit-nice-errors`, `ember-scoped-css` or `unplugin-icons`, babel compiles their modules with no option.
