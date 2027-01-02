/**
 * @module @dreamer/ui-view/feedback
 * @description
 * **JSR**：`import … from "@dreamer/ui-view/feedback"`。桌面端**反馈与浮层**：Toast、Message、Notification 容器与命令式 API；Alert、Drawer；Modal、Dialog、Tooltip、Popover、Popconfirm 等。
 *
 * **命令式**：`toast.*`、`message.*`、`notification.open/close/destroy` 等；需在根节点挂载对应 `*Container`。Portal 依赖 `document.body` 时见各容器实现说明。
 *
 * @see {@link ./Modal.tsx} 模态框行为说明
 * 浮层层级见 {@link ../../layer.ts}，桌面和移动端共用。
 */
export { layer, layerGap, rteDialogZ, rteFullscreenZ } from "../../layer.ts";
export type { LayerName } from "../../layer.ts";
export { defaultToastMessages, ToastContainer } from "./Toast.tsx";
export { toast } from "./toast-store.ts";
export type { ToastItem, ToastPlacement, ToastType } from "./toast-store.ts";
export { clearToasts, removeToast } from "./toast-store.ts";

export { defaultMessageMessages, MessageContainer } from "./Message.tsx";
export { message } from "./message-store.ts";
export type {
  MessageItem,
  MessagePlacement,
  MessageType,
} from "./message-store.ts";
export { clearMessages, removeMessage } from "./message-store.ts";

export {
  defaultNotificationMessages,
  NotificationContainer,
} from "./Notification.tsx";
export type { NotificationMessages } from "./Notification.tsx";
export { notification } from "./notification-store.ts";
export type {
  NotificationItem,
  NotificationPlacement,
  NotificationType,
  OpenOptions,
} from "./notification-store.ts";
export {
  closeNotification,
  destroyNotifications,
  openNotification,
} from "./notification-store.ts";

export {
  Alert,
  clearAlertCloseCookie,
  isAlertClosed,
  writeAlertCloseCookie,
} from "./Alert.tsx";
export type { AlertProps, AlertType } from "./Alert.tsx";

export { Drawer } from "./Drawer.tsx";
export type {
  DrawerOpenInput,
  DrawerPlacement,
  DrawerProps,
  DrawerTitleAlign,
  DrawerTitleInput,
} from "./Drawer.tsx";

export { Progress } from "./Progress.tsx";
export type {
  ProgressPercentInput,
  ProgressProps,
  ProgressStatus,
  ProgressType,
} from "./Progress.tsx";

export { defaultResultMessages, Result } from "./Result.tsx";
export type { ResultProps, ResultStatus } from "./Result.tsx";

export {
  clampModalTranslateToViewport,
  DEFAULT_MODAL_IFRAME_SANDBOX,
  Modal,
  MODAL_SLOT_HEIGHT_PRESETS,
  modalShellSizeStyle,
  normalizeModalMaxHeight,
  resolveModalSlotHeight,
  resolveModalWidthCss,
} from "./Modal.tsx";
export type {
  ModalHeightInput,
  ModalHeightPrimitive,
  ModalMaxHeightInput,
  ModalMaxHeightPrimitive,
  ModalOpenInput,
  ModalPlacement,
  ModalProps,
  ModalSlotHeightInput,
  ModalSlotHeightPrimitive,
  ModalSrcInput,
  ModalTitleAlign,
  ModalTitleInput,
  ModalWidthInput,
  ModalWidthPrimitive,
} from "./Modal.tsx";
export { Dialog } from "./Dialog.tsx";
export type {
  DialogMobileLayout,
  DialogProps,
  DialogVariant,
} from "./Dialog.tsx";
export { defaultTooltipMessages, Tooltip } from "./Tooltip.tsx";
export type {
  TooltipMessages,
  TooltipPlacement,
  TooltipProps,
} from "./Tooltip.tsx";
export { Popover } from "./Popover.tsx";
export type { PopoverPlacement, PopoverProps } from "./Popover.tsx";
export { Popconfirm } from "./Popconfirm.tsx";
export type {
  PopconfirmOpenInput,
  PopconfirmPlacement,
  PopconfirmProps,
} from "./Popconfirm.tsx";

export { defaultOverlayMessages, Overlay } from "./Overlay.tsx";
export type { OverlayProps } from "./Overlay.tsx";
export { NoticeBar } from "./NoticeBar.tsx";
export type {
  NoticeBarDirection,
  NoticeBarMessages,
  NoticeBarProps,
  NoticeBarRounded,
  NoticeBarSpeed,
  NoticeBarTone,
} from "./NoticeBar.tsx";
export { defaultNoticeBarMessages } from "./NoticeBar.tsx";
export { Tour } from "./Tour.tsx";
export type { TourMessages, TourProps, TourStep } from "./Tour.tsx";
export { defaultTourMessages } from "./Tour.tsx";
export { ContextMenu, defaultContextMenuMessages } from "./ContextMenu.tsx";
export type {
  ContextMenuItem,
  ContextMenuMessages,
  ContextMenuProps,
} from "./ContextMenu.tsx";
export type { MessageContainerProps } from "./Message.tsx";
export type { ToastContainerProps } from "./Toast.tsx";
