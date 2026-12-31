/** 与 shared 共用：桌面端路径 re-export（form/Upload.tsx）。 */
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
/**
 * 传输函数从 HTTP 模块再导出，避免 `Upload` 组件模块静态连上传输实现。
 * 页面只渲染上传区时，打包器不会把传输打进首包；真正选文件上传时组件内再 `import()`。
 */
export {
  DEFAULT_UI_VIEW_UPLOAD_BASE_PATH,
  uploadFileViaUiViewBase,
} from "../../shared/form/upload-http.ts";
