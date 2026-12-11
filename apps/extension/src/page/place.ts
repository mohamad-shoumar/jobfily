export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export const CORNERS = ['top-right', 'top-left', 'bottom-right', 'bottom-left'] as const;
export type Corner = (typeof CORNERS)[number];

/** The corner where a box of this size lies over none of `avoid`; the first one when every corner does. */
export function freeCorner(
  size: { width: number; height: number },
  view: { width: number; height: number },
  margin: number,
  avoid: Box[],
): Corner {
  const at = (corner: Corner): Box => {
    const left = corner.endsWith('left') ? margin : view.width - margin - size.width;
    const top = corner.startsWith('top') ? margin : view.height - margin - size.height;
    return { left, top, right: left + size.width, bottom: top + size.height };
  };
  const over = (a: Box, b: Box) =>
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
  return CORNERS.find((corner) => !avoid.some((box) => over(at(corner), box))) ?? CORNERS[0];
}
