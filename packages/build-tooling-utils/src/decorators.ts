const MINIMUM = [1, 6] as const;

/**
 * The first rolldown that compiles standard decorators is 1.6.0.
 * An older one leaves them in the output with no error,
 * and no browser can parse them.
 */
export function compilesStandardDecorators(rolldownVersion: string): boolean {
  const [major = 0, minor = 0] = rolldownVersion.split(".").map(Number);

  return major > MINIMUM[0] || (major === MINIMUM[0] && minor >= MINIMUM[1]);
}

export function assertStandardDecorators(rolldownVersion: string): void {
  if (compilesStandardDecorators(rolldownVersion)) return;

  throw new Error(
    `Ember builds need rolldown ${MINIMUM.join(".")}.0 or newer, which compiles decorators, ` +
      `but this build uses rolldown ${rolldownVersion}. ` +
      `Update vite to 8.4.6 or newer, or tsdown to 0.23.12 or newer.`,
  );
}

/**
 * The oxc options that compile standard decorators.
 *
 * - `legacy: false` wins over `experimentalDecorators: true` in the tsconfig,
 *   which `@ember/app-tsconfig` and `@ember/library-tsconfig` set.
 * - `lower: true` compiles them for every target.
 *   Without it, the `esnext` target keeps them.
 */
export const oxcStandardDecorators = { legacy: false, lower: true };

/**
 * Not after `//`, or on a line of a block comment that starts with `*`.
 */
const DECORATED_DECLARE =
  /^(?!\s*\*)(?:(?!\/\/).)*?(@[\w.]+(?:\([^)\n]*\))?\s+declare\s+(?!accessor\b)[\w$#]+)\s*[?!]?[:;=]/m;

/**
 * Finds `@service declare store: Store`, which only legacy decorators allow.
 *
 * Oxc removes such a field together with its decorator, with no error,
 * so the service would be `undefined` in the running app.
 */
export function findDecoratedDeclare(code: string): string | undefined {
  const found = DECORATED_DECLARE.exec(code)?.[1];

  if (!found) return;

  return (
    `\`${found}\` does not work with standard decorators, which cannot decorate a \`declare\` field. ` +
    `Use an accessor, such as \`@service accessor store!: Store\`.`
  );
}
