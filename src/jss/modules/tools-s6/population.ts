// @ts-nocheck
/**
 * #99 World Population Counter — a PUBLISHED ESTIMATE, never a live
 * number. There is no free live world-population feed, and this app
 * has no paid API, so no ticking "live counter" is shown: a ticking
 * number would be invented. What the tool reports is the United
 * Nations' published estimate, with its source and as-of date, plus
 * the UN's published projection. Both are labelled as estimates in
 * the UI and in the voice reply.
 *
 * Source: United Nations, World Population Prospects 2024: Summary
 * of Results (UN DESA/POP/2024/TR/NO. 9), released 11 July 2024.
 * "The global population reached nearly 8.2 billion by mid-2024"
 * and is "expected to grow … peaking at around 10.3 billion in the
 * mid-2080s" (UN News, 11 July 2024).
 * https://news.un.org/en/story/2024/07/1151971
 * https://population.un.org/wpp/assets/Files/WPP2024_Summary-of-Results.pdf
 */
export const WORLD_POPULATION_ESTIMATE = 8_200_000_000;
export const WORLD_POPULATION_AS_OF = '2024-07-01';
export const WORLD_POPULATION_AS_OF_LABEL = 'mid-2024 (1 July 2024)';
export const WORLD_POPULATION_SOURCE = 'United Nations, World Population Prospects 2024 (UN DESA)';
export const WORLD_POPULATION_PUBLISHED = '2024-07-11';
export const WORLD_POPULATION_PEAK_PROJECTION = 'around 10.3 billion in the mid-2080s';
export const WORLD_POPULATION_SOURCE_URL = 'https://news.un.org/en/story/2024/07/1151971';

export interface WorldPopulationFigure {
  /** The published estimate — NOT a live count. */
  estimate: number;
  asOf: string;
  asOfLabel: string;
  source: string;
  published: string;
  peakProjection: string;
  sourceUrl: string;
  /** Always true: this figure is an estimate, never a live count. */
  isEstimate: true;
}

export function getWorldPopulationFigure(): WorldPopulationFigure {
  return {
    estimate: WORLD_POPULATION_ESTIMATE,
    asOf: WORLD_POPULATION_AS_OF,
    asOfLabel: WORLD_POPULATION_AS_OF_LABEL,
    source: WORLD_POPULATION_SOURCE,
    published: WORLD_POPULATION_PUBLISHED,
    peakProjection: WORLD_POPULATION_PEAK_PROJECTION,
    sourceUrl: WORLD_POPULATION_SOURCE_URL,
    isEstimate: true,
  };
}
