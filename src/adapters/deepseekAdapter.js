import { BrowserAdapter } from "./browserAdapter.js";

const DEEPSEEK_PROMPT_SELECTORS = [
  "textarea[placeholder*='DeepSeek']",
  "textarea[placeholder*='message' i]",
  "textarea"
];

const DEEPSEEK_OUTPUT_SELECTORS = [
  ".ds-markdown",
  ".ds-message .ds-markdown",
  "[data-testid='assistant-message']",
  "[data-testid='message-content']",
  "main"
];

export class DeepSeekAdapter extends BrowserAdapter {
  promptSelectorCandidates() {
    return this.selectorCandidates(this.platform.promptSelectors, DEEPSEEK_PROMPT_SELECTORS);
  }

  outputSelectorCandidates() {
    return this.selectorCandidates(this.platform.outputSelectors, DEEPSEEK_OUTPUT_SELECTORS);
  }
}
