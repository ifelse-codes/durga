export function searchProducts(products, query) {
  const term = String(query ?? '').trim();
  if (!term) return products.slice();
  return products.filter((product) => {
    const fields = [product.name, product.category, product.description];
    return fields.some((field) => String(field).includes(term));
  });
}
