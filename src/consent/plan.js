// The checks of a run that selects `consent`, before any run directory exists (R6.60, R6.61). Pure (R4.4).
import { settleRecipe } from '../config/settings.js';

// Returns the message of the first problem, or null. `targets` are the targets that the run captures.
export function consentPlanProblem(config, side, targets) {
  if (!config.artifacts.includes('consent')) return null;
  const declaration = config.sides[side];
  const remote = declaration.remote === true;
  // R6.60: third-party requests must be dropped, never fail the capture. The key enters the capture settings hash.
  if (remote ? declaration.thirdParty === 'block' : declaration.thirdParty !== 'drop')
    return `The consent artifact needs thirdParty: "drop" on side ${side} (R6.60): with ${declaration.thirdParty === undefined ? 'no thirdParty key' : `thirdParty: "${declaration.thirdParty}"`}, the first third-party request fails the capture. Set it on both sides of a pair, also on a remote side, because a pair with thirdParty on one side only is incompatible. The key enters the capture settings hash, so capture a new baseline.`;
  // R6.61: a reveal step can click the cookie bar away inside the window.
  for (const target of targets) {
    if (settleRecipe(config, side, target).reveal?.length)
      return `The consent artifact cannot capture target ${target.id}: its settle recipe has reveal steps, which can click or focus inside the window before consent (R6.61). Capture that target in another run.`;
  }
  return null;
}
