/**
 * 气泡箭头的边和内联位置。下拉收起时就要算箭头 class，不带上视口翻转。
 */

import type { FullPopStylePlacement } from "./popFixedStyle.ts";

/** 箭头方片边长（与组件里 `w-2 h-2` 一致，px） */
export const POP_ARROW_SIZE_PX = 8;

/**
 * 箭头中心距面板边缘的最小距离，避免落在 rounded-lg 圆角外。
 * 仅作夹紧下限；有空间时优先对准触发器中线，不会为了居中把箭头拉回面板中线。
 */
export const POP_ARROW_SAFE_INSET_PX = 12;

export type PopArrowSide = "top" | "bottom" | "left" | "right";

/**
 * 箭头所在的面板边：在触发器上方则贴面板底边，下方贴顶边，左侧贴右边，右侧贴左边。
 *
 * @param placement - 已解析的具体方位
 */
export function popArrowSide(placement: FullPopStylePlacement): PopArrowSide {
  if (placement.startsWith("top")) return "bottom";
  if (placement.startsWith("bottom")) return "top";
  if (placement.startsWith("left")) return "right";
  if (placement.startsWith("right")) return "left";
  return "bottom";
}

function clampArrowOffset(raw: number, extent: number, inset: number): number {
  if (!(extent > 0)) return 0;
  const min = Math.min(inset, extent / 2);
  const max = Math.max(min, extent - min);
  if (raw < min) return min;
  if (raw > max) return max;
  return raw;
}

export interface ArrowAnchorOffset {
  /** 箭头中心沿该边的偏移（相对面板左或上边缘，px） */
  offset: number;
  /** 水平边（上/下）用 left，竖直边（左/右）用 top */
  axis: "left" | "top";
  /** 箭头所在的面板边 */
  side: PopArrowSide;
}

/**
 * 计算箭头中心相对面板的偏移：对准触发器中线，必要时夹在面板内侧安全距离。
 * 上/下：对准触发器水平中线；左/右：对准触发器垂直中线。
 *
 * @param placement - 已解析的具体方位
 * @param trigger - 触发器视口矩形
 * @param panel - 面板视口矩形（须已布局）
 * @param inset - 距面板边缘的最小距离，默认 {@link POP_ARROW_SAFE_INSET_PX}
 */
export function arrowAnchorOffset(
  placement: FullPopStylePlacement,
  trigger: Pick<DOMRect, "left" | "top" | "width" | "height">,
  panel: Pick<DOMRect, "left" | "top" | "width" | "height">,
  inset: number = POP_ARROW_SAFE_INSET_PX,
): ArrowAnchorOffset {
  const side = popArrowSide(placement);
  if (side === "top" || side === "bottom") {
    const raw = trigger.left + trigger.width / 2 - panel.left;
    return {
      offset: clampArrowOffset(raw, panel.width, inset),
      axis: "left",
      side,
    };
  }
  const raw = trigger.top + trigger.height / 2 - panel.top;
  return {
    offset: clampArrowOffset(raw, panel.height, inset),
    axis: "top",
    side,
  };
}

/**
 * 箭头 `position:absolute` 的内联 style：中心对准触发器中线，并带旋转位移使尖角伸出面板边。
 * 面板尺寸为 0 时退回 50%（尚未测得几何）。
 *
 * @param placement - 已解析的具体方位
 * @param trigger - 触发器视口矩形
 * @param panel - 面板视口矩形
 * @param inset - 距边缘最小距离
 */
export function computeArrowAnchorStyle(
  placement: FullPopStylePlacement,
  trigger: Pick<DOMRect, "left" | "top" | "width" | "height">,
  panel: Pick<DOMRect, "left" | "top" | "width" | "height">,
  inset: number = POP_ARROW_SAFE_INSET_PX,
): Record<string, string> {
  const side = popArrowSide(placement);
  if (!(panel.width > 0) || !(panel.height > 0)) {
    if (side === "top" || side === "bottom") {
      return {
        left: "50%",
        right: "auto",
        top: side === "top" ? "0px" : "auto",
        bottom: side === "bottom" ? "0px" : "auto",
        transform: side === "bottom"
          ? "translate(-50%, 50%) rotate(45deg)"
          : "translate(-50%, -50%) rotate(45deg)",
      };
    }
    return {
      top: "50%",
      bottom: "auto",
      left: side === "left" ? "0px" : "auto",
      right: side === "right" ? "0px" : "auto",
      transform: side === "right"
        ? "translate(50%, -50%) rotate(45deg)"
        : "translate(-50%, -50%) rotate(45deg)",
    };
  }
  const { offset, axis } = arrowAnchorOffset(placement, trigger, panel, inset);
  if (axis === "left") {
    return {
      left: `${offset}px`,
      right: "auto",
      top: side === "top" ? "0px" : "auto",
      bottom: side === "bottom" ? "0px" : "auto",
      transform: side === "bottom"
        ? "translate(-50%, 50%) rotate(45deg)"
        : "translate(-50%, -50%) rotate(45deg)",
    };
  }
  return {
    top: `${offset}px`,
    bottom: "auto",
    left: side === "left" ? "0px" : "auto",
    right: side === "right" ? "0px" : "auto",
    transform: side === "right"
      ? "translate(50%, -50%) rotate(45deg)"
      : "translate(-50%, -50%) rotate(45deg)",
  };
}
