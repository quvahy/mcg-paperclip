import { Readable } from "node:stream";
import type { Db } from "@paperclipai/db";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { markitdownAttachmentArguments } from "./markitdown-attachments.js";
import type { ToolGatewaySession } from "./tool-gateway.js";

const { decide, readAsset, getObject } = vi.hoisted(() => ({
  decide: vi.fn(),
  readAsset: vi.fn(),
  getObject: vi.fn(),
}));
vi.mock("./authorization.js", () => ({ authorizationService: () => ({ decide }) }));
vi.mock("./asset-content-access.js", () => ({ canActorReadAssetContent: readAsset }));
vi.mock("../storage/index.js", () => ({ getStorageService: () => ({ getObject }) }));

const endpoint = "http://maxcr.online/mcp/markitdown";
const assetId = "6601bca5-3efa-44d0-b329-34c7c54c28c7";
const session = { companyId: "company", agentId: "agent", runId: "run", issueId: "child" } as ToolGatewaySession;
const asset = { companyId: "company", objectKey: "key", contentType: "application/pdf", byteSize: 4 };

function database(issueId = "parent", data = asset) {
  const select = vi.fn()
    .mockReturnValueOnce({ from: () => ({
      innerJoin: () => ({ where: () => ({ limit: async () => [{ run: { responsibleUserId: "user" }, parentId: "parent" }] }) }),
    }) })
    .mockReturnValueOnce({ from: () => ({
      innerJoin: () => ({ where: async () => [{ asset: data, issueId }] }),
    }) });
  return { select } as unknown as Db;
}

describe("MarkItDown Paperclip attachments", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    decide.mockResolvedValue({ allowed: true });
    readAsset.mockResolvedValue(true);
    getObject.mockImplementation(async () => ({ stream: Readable.from([Buffer.from("%PDF")]) }));
  });

  it.each([
    `http://127.0.0.1:3100/api/attachments/${assetId}/content`,
    `/api/assets/${assetId}/content`,
    `https://maxcr.online/api/attachments/${assetId}/content?download=1`,
  ])("passes only authorized bytes for %s", async (uri) => {
    expect(await markitdownAttachmentArguments(database(), session, endpoint, "convert_to_markdown", { uri }))
      .toEqual({ uri: "data:application/pdf;base64,JVBERg==" });
    expect(decide).toHaveBeenCalledWith(expect.objectContaining({
      actor: expect.objectContaining({ agentId: "agent", authorizingUserId: "user" }),
      resource: { type: "issue", companyId: "company", issueId: "parent" },
    }));
    expect(getObject).toHaveBeenCalledWith("company", "key");
  });

  it("leaves Seafile paths and other connectors alone", async () => {
    const db = database();
    for (const [target, uri] of [
      [endpoint, "file:///shared/clients/test.pdf"],
      [endpoint, `https://other.test/api/attachments/${assetId}/content`],
      ["https://other.test/mcp", `/api/attachments/${assetId}/content`],
    ] as const) {
      const input = { uri };
      expect(await markitdownAttachmentArguments(db, session, target, "convert_to_markdown", input)).toBe(input);
    }
    expect(db.select).not.toHaveBeenCalled();
  });

  it("does not open unrelated, denied, or image attachments", async () => {
    const input = { uri: `/api/attachments/${assetId}/content` };
    await expect(markitdownAttachmentArguments(database("unrelated"), session, endpoint, "convert_to_markdown", input)).rejects.toMatchObject({ status: 404 });
    decide.mockResolvedValueOnce({ allowed: false });
    await expect(markitdownAttachmentArguments(database(), session, endpoint, "convert_to_markdown", input)).rejects.toMatchObject({ status: 404 });
    readAsset.mockResolvedValueOnce(false);
    await expect(markitdownAttachmentArguments(database(), session, endpoint, "convert_to_markdown", input)).rejects.toMatchObject({ status: 404 });
    await expect(markitdownAttachmentArguments(database("child", { ...asset, contentType: "image/png" }), session, endpoint, "convert_to_markdown", input)).rejects.toMatchObject({ status: 400 });
    expect(getObject).not.toHaveBeenCalled();
  });
});
