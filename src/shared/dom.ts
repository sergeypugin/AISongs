// DOM-запросы: fail-fast вместо тихих null там, где элемент гарантирован
// разметкой (player.njk, base.njk); отсутствие -- ошибка сборки шаблона

export function requireEl<T extends Element>(root: ParentNode, selector: string): T {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error("нет элемента " + selector);
  return el;
}

export function requireAll<T extends Element>(root: ParentNode, selector: string): T[] {
  return Array.from(root.querySelectorAll<T>(selector));
}
