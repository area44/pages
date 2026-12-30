import type { FrameworkMatch, ProjectContext } from "@/src/types/index.js";
import { angularAdapter } from "@/src/adapters/angular.js";
import { astroAdapter } from "@/src/adapters/astro.js";
import { nextAdapter } from "@/src/adapters/next.js";
import { nuxtAdapter } from "@/src/adapters/nuxt.js";
import { staticAdapter } from "@/src/adapters/static.js";
import { sveltekitAdapter } from "@/src/adapters/sveltekit.js";
import { viteAdapter } from "@/src/adapters/vite.js";
import type { FrameworkAdapter } from "@/src/adapters/types.js";

// Meta-frameworks come before Vite because SvelteKit/Astro/Nuxt projects often also depend on Vite.
const ORDERED_ADAPTERS: ReadonlyArray<FrameworkAdapter> = [
  sveltekitAdapter,
  astroAdapter,
  angularAdapter,
  nuxtAdapter,
  nextAdapter,
  viteAdapter,
  staticAdapter,
];

const CONFIDENCE_RANK: Record<FrameworkMatch["confidence"], number> = {
  high: 3,
  medium: 2,
  low: 1,
};

export function detectFrameworks(context: ProjectContext): FrameworkMatch[] {
  const matches: FrameworkMatch[] = [];
  for (const adapter of ORDERED_ADAPTERS) {
    const result = adapter.detect(context);
    if (result) {
      matches.push(result);
    }
  }
  return matches;
}

export function detectPrimaryFramework(context: ProjectContext): FrameworkMatch | null {
  const matches = detectFrameworks(context);
  if (matches.length === 0) {
    return null;
  }

  // Prefer the highest-confidence match; preserve adapter specificity order on ties.
  let best = matches[0]!;
  for (let i = 1; i < matches.length; i++) {
    const candidate = matches[i]!;
    if (CONFIDENCE_RANK[candidate.confidence] > CONFIDENCE_RANK[best.confidence]) {
      best = candidate;
    }
  }
  return best;
}
