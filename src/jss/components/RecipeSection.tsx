// @ts-nocheck
/**
 * Recipe section — meal search (Track S4, G70).
 *
 *   GET /api/v1/recipes/search?q=          -> { meals: [{ id, name, thumbnail }] }
 *   GET /api/v1/recipes/by-ingredient?i=   -> { meals: [{ id, name, thumbnail }] }
 *
 * Source is TheMealDB, shown with the date the server reports. No
 * recipe is invented here — an empty result is shown as unavailable.
 */
import { ReadPanel, type SectionProps } from './_shared/SectionKit';
import { getApiBaseUrl } from '../modules/config';


export interface RecipeSectionProps extends SectionProps {}

export function RecipeSection({ userEmail, baseUrl = getApiBaseUrl(), csrfToken, fetchFn, skipInitialLoad = false }: RecipeSectionProps) {
  return (
    <section aria-label="Recipes" data-testid="recipe-section">
      <h2>Recipes</h2>
      <p>Meals from TheMealDB.</p>
      <ReadPanel
        userEmail={userEmail} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="Search recipes" description="Source: TheMealDB."
        testId="recipes-search" url="/recipes/search" listKey="meals"
        searchParam="q" searchLabel="Dish or keyword" searchPlaceholder="Biryani, chicken, …"
        emptyText="No recipes found — try another search, or the recipe service is unavailable."
        renderItem={(r: any) => `${r.name ?? r.title} — ${r.source ?? 'TheMealDB'}${r.date ? ` — ${r.date}` : ''}`}
      />
      <ReadPanel
        userEmail={userEmail} baseUrl={baseUrl} csrfToken={csrfToken} fetchFn={fetchFn} skipInitialLoad={skipInitialLoad}
        title="By ingredient" testId="recipes-by-ingredient" url="/recipes/by-ingredient" listKey="meals"
        searchParam="i" searchLabel="Ingredient" searchPlaceholder="Chicken, rice, …"
        emptyText="No recipes found for that ingredient."
        renderItem={(r: any) => `${r.name ?? r.title} — ${r.source ?? 'TheMealDB'}`}
      />
    </section>
  );
}

export default RecipeSection;
