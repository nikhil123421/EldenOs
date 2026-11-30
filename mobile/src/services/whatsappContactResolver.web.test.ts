import { describe, expect, it } from "vitest";

import { pickWhatsAppContact } from "./whatsappContactResolver.web";

describe("web contact resolver", () => {
  it("returns unsupported without native contact access", async () => {
    await expect(pickWhatsAppContact()).resolves.toEqual({
      status: "unsupported",
    });
  });
});
