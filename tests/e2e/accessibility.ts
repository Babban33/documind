import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';

/** Runs the accessibility checks and describes what they found. */
export async function findProblems(window: Page): Promise<string[]> {
  // The usual mode opens a second page, which the application refuses.
  const { violations } = await new AxeBuilder({ page: window }).setLegacyMode().analyze();
  return violations.map(({ id, nodes }) => `${id}: ${nodes.map(({ html }) => html).join(' ')}`);
}
