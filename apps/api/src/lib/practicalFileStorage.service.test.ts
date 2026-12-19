import { beforeEach, describe, expect, it, vi } from "vitest";

const order: string[] = [];

vi.mock("./uploadConfig.js", () => ({ isCloudinaryEnabled: () => true }));
vi.mock("./fileObjectStorage.js", () => ({ ensureCloudinaryConfig: () => order.push("config") }));
vi.mock("cloudinary", () => ({
  v2: {
    uploader: {
      upload: async () => {
        order.push("upload");
        return { public_id: "studyhouse/x/y" };
      },
    },
    utils: {
      private_download_url: () => {
        order.push("url");
        return "https://example.invalid/file";
      },
    },
  },
}));

describe("practical private storage (Cloudinary)", () => {
  beforeEach(() => {
    order.length = 0;
  });

  it("configures the SDK before uploading, even in a fresh process", async () => {
    const { storePrivateFile } = await import("./practicalFileStorage.js");
    const r = await storePrivateFile("practical-model-answer", "a1", Buffer.from("x"), "text/plain");
    expect(r.provider).toBe("cloudinary");
    expect(order.slice(0, 2)).toEqual(["config", "upload"]);
  });

  it("configures the SDK before building a private download URL", async () => {
    vi.stubGlobal("fetch", async () => new Response("data"));
    const { readPrivateFile } = await import("./practicalFileStorage.js");
    await readPrivateFile({ provider: "cloudinary", key: "studyhouse/x/y" }).catch(() => {});
    expect(order[0]).toBe("config");
    expect(order).toContain("url");
    vi.unstubAllGlobals();
  });
});
