// A row that scrolls sideways marks the sides with more to see (data-more-before, data-more-after),
// so its CSS can fade those edges instead of cutting a chip off.
export function edgeFade(node: HTMLElement) {
  const update = () => {
    const end = node.scrollWidth - node.clientWidth;
    node.toggleAttribute('data-more-before', node.scrollLeft > 1);
    node.toggleAttribute('data-more-after', node.scrollLeft < end - 1);
  };
  update();
  node.addEventListener('scroll', update, { passive: true });
  const resized = new ResizeObserver(update);
  resized.observe(node);
  return {
    destroy() {
      node.removeEventListener('scroll', update);
      resized.disconnect();
    }
  };
}
