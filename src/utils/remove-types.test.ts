import { describe, expect, it } from "vitest";

import { removeTypes } from "./remove-types.js";

describe("removeTypes", () => {
  it("keeps accessors", async () => {
    const code = await removeTypes(
      ".gts",
      [
        `export class Counter extends Component<Signature> {`,
        `  @tracked accessor count: number = 0;`,
        `  @service("store") accessor store!: Store;`,
        `  static accessor #total: number = 1;`,
        `  accessor = "a field with this name";`,
        ``,
        `  @tracked`,
        `  accessor own: string = "line";`,
        ``,
        `  <template>an accessor count</template>`,
        `}`,
        ``,
      ].join("\n"),
    );

    expect(code).toMatchInlineSnapshot(`
      "export class Counter extends Component {
        @tracked accessor count = 0;
        @service('store') accessor store;
        static accessor #total = 1;
        accessor = 'a field with this name';

        @tracked
        accessor own = 'line';

        <template>an accessor count</template>
      }
      "
    `);
  });
});
