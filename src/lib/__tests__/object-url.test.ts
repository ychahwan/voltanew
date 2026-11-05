import { describe, expect, it, vi } from "vitest";
import { revokeObjectUrl } from "../object-url";

describe("revokeObjectUrl", () => {
  it("releases local blob previews", () => {
    const revoke = vi.fn();

    revokeObjectUrl("blob:https://volta.test/preview-1", revoke);

    expect(revoke).toHaveBeenCalledExactlyOnceWith(
      "blob:https://volta.test/preview-1",
    );
  });

  it("does not revoke remote or empty preview URLs", () => {
    const revoke = vi.fn();

    revokeObjectUrl("https://storage.example/image.jpg", revoke);
    revokeObjectUrl("", revoke);

    expect(revoke).not.toHaveBeenCalled();
  });
});
