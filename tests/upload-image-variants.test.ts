/**
 * Image variant filenames come from the uploaded object key's hashed stem.
 * `{dir}{stem}.{ext}` and `{dir}{stem}_{width}_{height}.{ext}`.
 * These tests use a fake encoder and never call ImageMagick.
 */
import { describe, expect, it } from "@dreamer/test";
import {
  applyUploadImageVariants,
  normalizeUploadImagePlan,
  type UiViewUploadImageEncoder,
  type UiViewUploadImageFormat,
  type UiViewUploadStorage,
  uploadImageObjectKey,
  wrapUploadCompletePipeline,
} from "../upload.ts";
import { uploadPreviewFromCompleteBody } from "../src/shared/form/upload-http.ts";

const ALL_FORMATS: UiViewUploadImageFormat[] = [
  "jpeg",
  "png",
  "webp",
  "gif",
  "bmp",
  "tiff",
  "avif",
];

describe("uploadImageObjectKey", () => {
  it("uses the hashed stem and keeps the directory", () => {
    expect(uploadImageObjectKey("files/c0ffee.png", "avif")).toBe(
      "files/c0ffee.avif",
    );
    expect(uploadImageObjectKey("files/c0ffee.png", "webp")).toBe(
      "files/c0ffee.webp",
    );
    expect(uploadImageObjectKey("files/c0ffee.png", "jpeg")).toBe(
      "files/c0ffee.jpg",
    );
  });

  it("appends width and height, and leaves fit out of the name", () => {
    expect(
      uploadImageObjectKey("files/c0ffee.png", "avif", {
        width: 100,
        height: 100,
      }),
    ).toBe("files/c0ffee_100_100.avif");
    expect(
      uploadImageObjectKey("files/c0ffee.png", "webp", {
        width: 500,
        height: 320,
      }),
    ).toBe("files/c0ffee_500_320.webp");
    expect(uploadImageObjectKey("c0ffee.png", "jpeg")).toBe("c0ffee.jpg");
  });

  it("strips only the last extension", () => {
    expect(uploadImageObjectKey("files/my.hash.png", "avif")).toBe(
      "files/my.hash.avif",
    );
  });
});

describe("normalizeUploadImagePlan", () => {
  it("returns undefined when compression is missing or empty", () => {
    expect(normalizeUploadImagePlan(undefined)).toBeUndefined();
    expect(normalizeUploadImagePlan({
      crops: [{ width: 100, height: 100 }],
    })).toBeUndefined();
    expect(normalizeUploadImagePlan({
      compression: [],
    })).toBeUndefined();
    expect(normalizeUploadImagePlan({
      compression: "avif" as never,
    })).toBeUndefined();
  });

  it("keeps the first quality and the first size, and drops bad crops", () => {
    const plan = normalizeUploadImagePlan({
      compression: [
        { format: "avif", quality: 10 },
        { format: "avif", quality: 90 },
        { format: "webp", quality: 70 },
        { format: "nope" as "png" },
      ],
      crops: [
        { width: 100, height: 100, fit: "cover" },
        { width: 100, height: 100, fit: "contain" },
        { width: 100.5, height: 100 },
        { width: 0, height: 100 },
        { width: 40, height: 20, fit: "inside" as "cover" },
        { width: 500, height: 500 },
      ],
    });
    expect(plan?.compression).toEqual([
      { format: "avif", quality: 10 },
      { format: "webp", quality: 70 },
    ]);
    expect(plan?.crops).toEqual([
      { width: 100, height: 100, fit: "cover" },
      { width: 500, height: 500, fit: "cover" },
    ]);
  });

  it("clamps quality and caps formats and crops", () => {
    const plan = normalizeUploadImagePlan({
      compression: [
        { format: "jpeg" },
        { format: "png", quality: 0 },
        { format: "webp", quality: 999 },
        ...ALL_FORMATS.slice(3).map((format) => ({ format })),
      ],
      crops: Array.from({ length: 13 }, (_, i) => ({
        width: i + 1,
        height: 10,
      })),
    });
    expect(plan?.compression.map((item) => item.format)).toEqual(
      ALL_FORMATS.slice(0, 6),
    );
    expect(plan?.compression[0]?.quality).toBe(80);
    expect(plan?.compression[1]?.quality).toBe(1);
    expect(plan?.compression[2]?.quality).toBe(100);
    expect(plan?.crops).toHaveLength(12);
    expect(plan?.crops[11]).toEqual({ width: 12, height: 10, fit: "cover" });
  });
});

describe("applyUploadImageVariants", () => {
  it("resizes once per size, writes every format, and points url at the full primary", async () => {
    const original = new Uint8Array([7, 8, 9]);
    const resizes: string[] = [];
    const compressHeads: number[] = [];
    const uploads: Array<{ key: string; contentType?: string }> = [];
    const deletes: string[] = [];
    const encoder: UiViewUploadImageEncoder = {
      resize: (image, options) => {
        expect(image[0]).toBe(7);
        resizes.push(`${options.width}x${options.height}/${options.fit}`);
        return Promise.resolve(new Uint8Array([3, options.width ?? 0]));
      },
      compress: (image, options) => {
        compressHeads.push(image[0] ?? -1);
        expect(options.quality).toBeGreaterThan(0);
        return Promise.resolve(
          new Uint8Array([options.format === "avif" ? 1 : 2]),
        );
      },
    };
    const storage: UiViewUploadStorage = {
      download: () => Promise.resolve(original),
      upload: (key, _content, options) => {
        uploads.push({ key, contentType: options?.contentType });
        return Promise.resolve();
      },
      delete: (key) => {
        deletes.push(key);
        return Promise.resolve();
      },
      getPresignedUrl: (key) => Promise.resolve(`http://example.test/${key}`),
    };
    const plan = normalizeUploadImagePlan({
      compression: [
        { format: "avif", quality: 80 },
        { format: "webp", quality: 75 },
      ],
      crops: [
        { width: 500, height: 500, fit: "cover" },
        { width: 100, height: 100, fit: "contain" },
      ],
    })!;

    const applied = await applyUploadImageVariants({
      key: "files/c0ffee.png",
      bytes: original,
      storage,
      plan,
      processor: encoder,
    });

    expect(resizes).toEqual(["500x500/cover", "100x100/contain"]);
    expect(compressHeads.filter((head) => head === 7)).toHaveLength(2);
    expect(compressHeads.filter((head) => head === 3)).toHaveLength(4);
    expect(uploads.map((file) => file.key)).toEqual([
      "files/c0ffee.avif",
      "files/c0ffee.webp",
      "files/c0ffee_500_500.avif",
      "files/c0ffee_500_500.webp",
      "files/c0ffee_100_100.avif",
      "files/c0ffee_100_100.webp",
    ]);
    expect(uploads.map((file) => file.contentType)).toEqual([
      "image/avif",
      "image/webp",
      "image/avif",
      "image/webp",
      "image/avif",
      "image/webp",
    ]);
    expect(deletes).toEqual(["files/c0ffee.png"]);
    expect(applied.url).toBe("http://example.test/files/c0ffee.avif");
    expect(applied.fileId).toBe("files/c0ffee.avif");
    expect(applied.thumbUrl).toBe(
      "http://example.test/files/c0ffee_100_100.avif",
    );
    expect(applied.thumbKey).toBe("files/c0ffee_100_100.avif");
    expect(applied.mimeType).toBe("image/avif");
    expect(applied.images.original.webp?.key).toBe("files/c0ffee.webp");
    expect(applied.images.crops.map((crop) => crop.width)).toEqual([500, 100]);
    expect(applied.images.crops[1]?.webp).toEqual({
      key: "files/c0ffee_100_100.webp",
      url: "http://example.test/files/c0ffee_100_100.webp",
    });
  });

  it("does not delete the original when that key is one of the outputs", async () => {
    const deletes: string[] = [];
    const encoder: UiViewUploadImageEncoder = {
      resize: () => Promise.resolve(new Uint8Array([1])),
      compress: () => Promise.resolve(new Uint8Array([1])),
    };
    const storage: UiViewUploadStorage = {
      download: () => Promise.resolve(new Uint8Array([1])),
      upload: () => Promise.resolve(),
      delete: (key) => {
        deletes.push(key);
        return Promise.resolve();
      },
      getPresignedUrl: (key) => Promise.resolve(`http://example.test/${key}`),
    };
    const plan = normalizeUploadImagePlan({
      compression: [{ format: "avif", quality: 80 }],
    })!;
    const applied = await applyUploadImageVariants({
      key: "files/c0ffee.avif",
      bytes: new Uint8Array([1]),
      storage,
      plan,
      processor: encoder,
    });
    expect(deletes).toEqual([]);
    expect(applied.thumbUrl).toBeUndefined();
    expect(applied.url).toBe("http://example.test/files/c0ffee.avif");
  });
});

describe("uploadPreviewFromCompleteBody", () => {
  it("uses the smallest crop, primary then the next format", () => {
    const preview = uploadPreviewFromCompleteBody({
      url: "http://example.test/files/c0ffee.avif",
      data: {
        images: {
          original: {
            avif: {
              key: "files/c0ffee.avif",
              url: "http://example.test/files/c0ffee.avif",
            },
            webp: {
              key: "files/c0ffee.webp",
              url: "http://example.test/files/c0ffee.webp",
            },
          },
          crops: [
            {
              width: 500,
              height: 500,
              fit: "cover",
              avif: {
                key: "files/c0ffee_500_500.avif",
                url: "http://example.test/files/c0ffee_500_500.avif",
              },
              webp: {
                key: "files/c0ffee_500_500.webp",
                url: "http://example.test/files/c0ffee_500_500.webp",
              },
            },
            {
              width: 100,
              height: 100,
              fit: "cover",
              avif: {
                key: "files/c0ffee_100_100.avif",
                url: "http://example.test/files/c0ffee_100_100.avif",
              },
              webp: {
                key: "files/c0ffee_100_100.webp",
                url: "http://example.test/files/c0ffee_100_100.webp",
              },
            },
          ],
        },
      },
    });
    expect(preview).toEqual({
      previewSrc: "http://example.test/files/c0ffee_100_100.avif",
      previewCompatSrc: "http://example.test/files/c0ffee_100_100.webp",
    });
  });

  it("returns an empty object when images are absent", () => {
    expect(uploadPreviewFromCompleteBody({ url: "http://x/a" })).toEqual({});
    expect(uploadPreviewFromCompleteBody(null)).toEqual({});
  });
});

describe("wrapUploadCompletePipeline image plan", () => {
  it("does not download a non-image when compression is configured", async () => {
    const downloads: string[] = [];
    const storage: UiViewUploadStorage = {
      download: (key) => {
        downloads.push(key);
        return Promise.resolve(new Uint8Array([1]));
      },
      upload: () => Promise.resolve(),
      delete: () => Promise.resolve(),
      getPresignedUrl: () => Promise.resolve("http://example.test/file"),
    };
    const handler: {
      handle: (
        request: Request,
        basePath?: string,
      ) => Promise<Response | null> | Response | null;
    } = {
      handle: () =>
        new Response(JSON.stringify({ fileId: "files/notes.txt" }), {
          status: 200,
        }),
    };
    wrapUploadCompletePipeline(handler, {
      storage,
      basePath: "/ui-view-upload",
      image: {
        compression: [{ format: "avif", quality: 80 }],
        crops: [{ width: 100, height: 100, fit: "cover" }],
      },
    });
    await handler.handle(
      new Request("http://x/ui-view-upload/complete", { method: "POST" }),
    );
    expect(downloads).toEqual([]);
  });
});
