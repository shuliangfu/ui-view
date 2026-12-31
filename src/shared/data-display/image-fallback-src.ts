/**
 * 图片加载失败时的内置占位（SVG data URI，无网络请求）：山水剪影 + 纵向撕裂缝。
 * 单独成文件，轮播失败回退不必把 {@link Image} 整组件打进首包。
 */
export const IMAGE_BUILTIN_FALLBACK_SRC: string = "data:image/svg+xml," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80">' +
      '<rect x="7" y="9" width="66" height="62" rx="8" fill="rgba(203,213,225,0.28)" stroke="#cbd5e1" stroke-width="2.2"/>' +
      '<rect x="11" y="13" width="58" height="26" rx="3" fill="#e7eef5"/>' +
      '<circle cx="56" cy="26" r="6.5" fill="#ffffff" opacity="0.95"/>' +
      '<path d="M11 48 L26 30 L38 38 L54 22 L69 40 V57 H11 Z" fill="#c5d0dc"/>' +
      '<path d="M11 52 L24 34 L40 44 L58 26 L69 44 V57 H11 Z" fill="#b3c0ce"/>' +
      '<path d="M36 14 L39 22 L34 31 L40 39 L35 48 L39 56 L36 64 L39 72" fill="none" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>' +
      '<path d="M35 14 L37 22 L33 31 L38 39 L34 48 L37 56 L35 64 L37 72" fill="none" stroke="#f8fafc" stroke-width="1.1" stroke-linecap="round" opacity="0.8"/>' +
      "</svg>",
  );
