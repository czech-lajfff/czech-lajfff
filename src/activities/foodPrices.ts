// Ceny jídel společné pro nabídku v podnicích (interiors/Interiors.ts) a samostatný život postavy (auto/autoDay.ts).
export const FOOD_PRICES = {
  'item.svickova': 245, 'item.friedCheese': 210, 'item.utopenec': 95, 'item.vetrnik': 85,
  'item.sausage': 120, 'item.cheeseBun': 140,
} as const;
export type Dish = keyof typeof FOOD_PRICES;
