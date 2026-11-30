import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  presentPicker: vi.fn(),
  getPermissionsAsync: vi.fn(),
  requestPermissionsAsync: vi.fn(),
}));

vi.mock("react-native", () => ({
  Platform: { OS: "android" },
}));

vi.mock("expo-contacts", () => ({
  Contact: { presentPicker: mocks.presentPicker },
  getPermissionsAsync: mocks.getPermissionsAsync,
  requestPermissionsAsync: mocks.requestPermissionsAsync,
}));

import { pickWhatsAppContact } from "./whatsappContactResolver";

function makeContact(
  name: string,
  phones: Array<{ id: string; label?: string; number?: string }>
) {
  return {
    getFullName: vi.fn().mockResolvedValue(name),
    getPhones: vi.fn().mockResolvedValue(phones),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getPermissionsAsync.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
  mocks.requestPermissionsAsync.mockResolvedValue({
    granted: true,
    canAskAgain: true,
  });
});

describe("pickWhatsAppContact", () => {
  it("returns the selected contact and one phone", async () => {
    mocks.presentPicker.mockResolvedValue(
      makeContact("Rahul", [
        { id: "p1", label: "mobile", number: "+919876543210" },
      ])
    );

    const result = await pickWhatsAppContact();

    expect(result).toEqual({
      status: "selected",
      name: "Rahul",
      phones: [{ id: "p1", label: "mobile", number: "+919876543210" }],
    });
  });

  it("returns multiple phones", async () => {
    mocks.presentPicker.mockResolvedValue(
      makeContact("Rahul", [
        { id: "p1", label: "mobile", number: "+919876543210" },
        { id: "p2", label: "work", number: "+919876543211" },
      ])
    );

    const result = await pickWhatsAppContact();

    expect(result.status).toBe("selected");
    if (result.status === "selected") {
      expect(result.phones).toHaveLength(2);
    }
  });

  it("returns no_phone when the contact has no numbers", async () => {
    mocks.presentPicker.mockResolvedValue(makeContact("Rahul", []));

    const result = await pickWhatsAppContact();

    expect(result).toEqual({ status: "no_phone", name: "Rahul" });
  });

  it("returns cancelled when the picker is dismissed", async () => {
    mocks.presentPicker.mockResolvedValue(null);

    const result = await pickWhatsAppContact();

    expect(result).toEqual({ status: "cancelled" });
  });

  it("returns permission_denied when access is refused", async () => {
    mocks.getPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });
    mocks.requestPermissionsAsync.mockResolvedValue({
      granted: false,
      canAskAgain: true,
    });

    const result = await pickWhatsAppContact();

    expect(result.status).toBe("permission_denied");
  });
});
