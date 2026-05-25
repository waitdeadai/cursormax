import { describe, expect, it } from "vitest";

import { classify, createRouter, route } from "../src/index.js";

describe("default router maps roles per blueprint §4b", () => {
  it("maps the five canonical roles to the right model id", () => {
    expect(route("planner")).toBe("claude-opus-4.7");
    expect(route("verifier")).toBe("claude-opus-4.7");
    expect(route("exec")).toBe("composer-2.5");
    expect(route("terminal")).toBe("gpt-5.5");
    expect(route("novel-security")).toBe("claude-opus-4.7");
  });

  it("createRouter exposes the same defaults and is overridable", () => {
    const router = createRouter();
    expect(router.route("planner")).toBe("claude-opus-4.7");
    expect(router.route("exec")).toBe("composer-2.5");
    expect(router.route("terminal")).toBe("gpt-5.5");

    const overridden = createRouter({ exec: "composer-2-fast" });
    expect(overridden.route("exec")).toBe("composer-2-fast");
    expect(overridden.route("planner")).toBe("claude-opus-4.7");
  });
});

describe("classify maps terminal-heavy leaf to terminal and novel/security leaf to novel-security", () => {
  it("buckets representative leaves into exec | terminal | novel-security", () => {
    expect(
      classify({
        id: "leaf-1",
        title: "Implement user profile React component",
        description: "Add a new TSX component with form fields and unit tests.",
      }),
    ).toBe("exec");

    expect(
      classify({
        id: "leaf-2",
        title: "Set up CI shell pipeline and migration scripts",
        description:
          "Write bash scripts that run terminal migrations and provision the database via shell.",
      }),
    ).toBe("terminal");

    expect(
      classify({
        id: "leaf-3",
        title: "Design new auth/credential token handling",
        description:
          "Novel security work: rotate signing keys, harden the auth middleware, audit credential leakage paths.",
      }),
    ).toBe("novel-security");
  });

  it("routes a classified leaf to the role's model via route()", () => {
    const terminalLeaf = {
      id: "leaf-shell",
      title: "Rewrite shell migration runner",
      description:
        "Heavy bash scripting in CI; orchestrates terminal commands and migrations.",
    };
    const bucket = classify(terminalLeaf);
    expect(bucket).toBe("terminal");
    expect(route(bucket)).toBe("gpt-5.5");
  });
});
