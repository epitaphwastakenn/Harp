import { describe, expect, it } from "vite-plus/test";

import {
  buildPrContentPrompt,
  buildPromptSuggestionPrompt,
  PROMPT_SUGGESTION_ASSISTANT_MESSAGE_CHARS,
  PROMPT_SUGGESTION_USER_MESSAGE_CHARS,
  buildThreadTitlePrompt,
} from "./textGenerationPrompts.ts";
import { normalizeCliError } from "./textGenerationUtils.ts";

describe("normalizeCliError", () => {
  it("does not expose CLI failure details in the public error message", () => {
    const result = normalizeCliError(
      "codex",
      "generateCommitMessage",
      new Error("request failed with access_token=secret-token"),
      "Failed to generate a commit message",
    );

    expect(result.detail).toBe("Failed to generate a commit message");
    expect(result.message).not.toContain("secret-token");
  });
});

describe("buildPrContentPrompt", () => {
  const change = {
    baseBranch: "main",
    headBranch: "feature/subtract",
    commitSummary: "Add subtract helper",
    diffSummary: "math.ts | 4 ++++",
    diffPatch: "+export function subtract(a: number, b: number) {",
  };
  const requiredHeadings =
    "body must be markdown and include headings '## Summary' and '## Testing'";

  it("lets custom instructions replace the default body format", () => {
    const { prompt } = buildPrContentPrompt({
      ...change,
      policy: {
        kind: "custom",
        inferRepositoryConventions: false,
        changeRequestInstructions:
          "Always leave the PR/MR description completely empty. Do not include headings, summaries, testing notes, or attribution.",
      },
    });
    expect(prompt).toContain("Always leave the PR/MR description completely empty.");
    expect(prompt).not.toContain(requiredHeadings);
  });
});

describe("buildPromptSuggestionPrompt", () => {
  it("keeps the start of a long user message and the end of a long reply", () => {
    const { prompt } = buildPromptSuggestionPrompt({
      userMessage: `START${"u".repeat(10_000)}`,
      assistantMessage: `${"a".repeat(10_000)}FINISH`,
    });

    expect(prompt).toContain("START");
    expect(prompt).toContain("FINISH");
    expect(prompt).toContain("[truncated]");
    expect(prompt).toContain("[Earlier content truncated]");
    expect(prompt.length).toBeLessThan(
      PROMPT_SUGGESTION_USER_MESSAGE_CHARS + PROMPT_SUGGESTION_ASSISTANT_MESSAGE_CHARS + 1_500,
    );
  });

  it("passes short messages through whole", () => {
    const { prompt } = buildPromptSuggestionPrompt({
      userMessage: "Add a jump button.",
      assistantMessage: "Added it to the HUD.",
    });

    expect(prompt).toContain("Add a jump button.");
    expect(prompt).toContain("Added it to the HUD.");
    expect(prompt).not.toContain("truncated");
  });
});

describe("buildThreadTitlePrompt", () => {
  it("names the project to leave out of initial and regenerated titles", () => {
    for (const previousTitle of [undefined, "Hyperdrive Config Crash"]) {
      const { prompt } = buildThreadTitlePrompt({
        message: "hyperdrive init crashes without a config",
        previousTitle,
        projectTitle: "Hyperdrive",
      });
      expect(prompt).toContain('Never include the project name ("Hyperdrive")');
    }
  });
});
