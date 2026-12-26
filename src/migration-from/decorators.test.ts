import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { decoratorTodos } from "./decorators.js";

function project(source: string) {
  const root = mkdtempSync(join(tmpdir(), "decorator-todos-"));

  mkdirSync(join(root, "app"));
  writeFileSync(join(root, "app/a.ts"), source);

  return root;
}

function titles(source: string, emberSource?: string) {
  const manifest = emberSource && { peerDependencies: { "ember-source": emberSource } };

  return decoratorTodos(project(source), ["app"], manifest || undefined).map(({ title }) => title);
}

describe("decoratorTodos", () => {
  it("lists files that decorate a declare field", () => {
    expect(titles(`class A { @service declare store: Store; }`)).toEqual([
      "Decorators on declare fields",
    ]);
    expect(titles(`class A { @service("a")\n  declare store: Store; }`)).toHaveLength(1);
  });

  it("has nothing to say about accessors, or a declare field without a decorator", () => {
    expect(
      titles(`class A { @service accessor store!: Store; declare args: Args; }`, ">= 7.5.0"),
    ).toEqual([]);
  });

  it("names a library's range of ember-source that is too wide", () => {
    expect(titles("", ">= 4.0.0")).toEqual(["Apps that use an ember-source older than 7.5"]);
  });
});
