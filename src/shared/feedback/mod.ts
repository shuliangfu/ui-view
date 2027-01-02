/**
 * 消息与通知（ANALYSIS 3.3）：Toast、Message、Notification。
 * 三者在有 `document.body` 且**列表非空**时才 `createPortal` 挂到 `body`（避免空列表时残留 `view-portal` 包装节点）；
 * 纯 SSR 无 `body` 时回退为根内 getter；Portal 内 getter 读各 `*List()` 以订阅模块级列表。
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

/**
 * 反馈与浮层（ANALYSIS 3.4，C 共用）：Alert、Drawer、Progress、Result。
 * D：Modal、Dialog、Tooltip、Popover、Popconfirm → desktop/feedback；M：BottomSheet、ActionSheet、Dialog（同 desktop 实现 re-export）、PullRefresh、SwipeCell → mobile/feedback。
 */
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

export { defaultOverlayMessages, Overlay } from "./Overlay.tsx";
export type { OverlayProps } from "./Overlay.tsx";

export { layer, layerGap, rteDialogZ, rteFullscreenZ } from "../../layer.ts";
export type { LayerName } from "../../layer.ts";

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
export type { MessageContainerProps } from "./Message.tsx";
export type { ToastContainerProps } from "./Toast.tsx";
