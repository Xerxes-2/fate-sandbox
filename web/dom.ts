export function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = node("button", label);
  button.type = "button";
  button.addEventListener("click", onClick);
  return button;
}

export function node<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = "",
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tag);
  created.textContent = text;
  return created;
}

export function element<T extends HTMLElement>(id: string, type: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof type)) {
    throw new Error(`页面缺少 #${id}`);
  }
  return found;
}
