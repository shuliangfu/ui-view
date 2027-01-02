/**
 * @module @dreamer/ui-view/mobile/feedback
 * @description
 * **JSR**：`import … from "@dreamer/ui-view/mobile/feedback"`。移动端**反馈**：Toast/Message/Notification 容器与命令式 API（薄 re-export）；**BottomSheet**、**ActionSheet**、**PullRefresh**、**SwipeCell** 等移动交互实现。
 *
 * @see {@link ./BottomSheet.tsx} 底部抽屉
 * @see {@link ./Dialog.tsx} 确认对话框（与桌面版同实现，re-export）
 */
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

export { layer, layerGap, rteDialogZ, rteFullscreenZ } from "../../layer.ts";
export type { LayerName } from "../../layer.ts";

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

export { BottomSheet } from "./BottomSheet.tsx";
export type {
  BottomSheetHeightMode,
  BottomSheetProps,
} from "./BottomSheet.tsx";
export { ActionSheet } from "./ActionSheet.tsx";
export type { ActionSheetAction, ActionSheetProps } from "./ActionSheet.tsx";
export { PullRefresh } from "./PullRefresh.tsx";
export type { PullRefreshProps, PullRefreshStatus } from "./PullRefresh.tsx";
export { SwipeCell } from "./SwipeCell.tsx";
export type { SwipeCellAction, SwipeCellProps } from "./SwipeCell.tsx";

export { Dialog } from "./Dialog.tsx";
export type {
  DialogMobileLayout,
  DialogProps,
  DialogVariant,
} from "./Dialog.tsx";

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
export {
  defaultFloatingPanelMessages,
  FloatingPanel,
} from "./FloatingPanel.tsx";
export type {
  FloatingPanelMessages,
  FloatingPanelProps,
} from "./FloatingPanel.tsx";
export { ShareSheet } from "./ShareSheet.tsx";
export type {
  ShareSheetMessages,
  ShareSheetOption,
  ShareSheetProps,
} from "./ShareSheet.tsx";
export { defaultShareSheetMessages } from "./ShareSheet.tsx";
export type { MessageContainerProps } from "./Message.tsx";
export type { ToastContainerProps } from "./Toast.tsx";
