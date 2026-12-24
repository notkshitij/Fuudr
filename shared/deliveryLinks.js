export function getSwiggyDishSearchUrl(restaurantUrl, dishName) {
  const name = typeof dishName === 'string' ? dishName.trim() : '';
  if (!restaurantUrl || !name) return '';
  try {
    const parsed = new URL(restaurantUrl);
    if (!['swiggy.com', 'www.swiggy.com'].includes(parsed.hostname)) return '';
    const restaurantId =
      /^\/menu\/(\d+)(?:\/|$)/.exec(parsed.pathname)?.[1] ??
      /-rest(\d+)(?:\/|$)/.exec(parsed.pathname)?.[1];
    return restaurantId
      ? `https://www.swiggy.com/menu/${restaurantId}?query=${encodeURIComponent(name)}`
      : '';
  } catch {
    return '';
  }
}
