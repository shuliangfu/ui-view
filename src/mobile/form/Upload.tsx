/** 与 shared 共用：移动端路径 re-export（form/Upload.tsx）。 */
export {
  defaultUploadMessages,
  formatUploadFileSize,
  Upload,
} from "../../shared/form/Upload.tsx";
export type {
  UploadCoreProps,
  UploadFile,
  UploadFileStatus,
  UploadMessages,
  UploadMultipleValueMode,
  UploadProps,
} from "../../shared/form/Upload.tsx";
export {
  DEFAULT_UI_VIEW_UPLOAD_BASE_PATH,
  uploadFileViaUiViewBase,
} from "../../shared/form/upload-http.ts";
