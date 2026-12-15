import { describe, expect, it } from "vitest";
import { getDefaultTutorModelName, getTutorOutputTokenLimit } from "./tutor-utils";

describe("Tutor generation settings", () => {
  it("uses a balanced 2B model when it is installed", () => {
    expect(getDefaultTutorModelName([
      { name: "qwen3.5:0.8b", size: 900 },
      { name: "nomic-embed-text:latest", size: 200 },
      { name: "qwen3.5:2b", size: 1800 }
    ])).toBe("qwen3.5:2b");
  });

  it("falls back to the smallest installed conversational model", () => {
    expect(getDefaultTutorModelName([
      { name: "nomic-embed-text:latest", size: 200 },
      { name: "qwen3.5:0.8b", size: 900 },
      { name: "qwen3.5:4b", size: 4000 }
    ])).toBe("qwen3.5:0.8b");
  });

  it("gives broad explanations more generation room", () => {
    expect(getTutorOutputTokenLimit("Parlami della guerra sino-giapponese")).toBe(640);
  });

  it("gives explicitly detailed requests the largest generation budget", () => {
    expect(getTutorOutputTokenLimit("Approfondisci in modo esaustivo questo argomento")).toBe(896);
  });

  it("keeps simple questions faster with a smaller budget", () => {
    expect(getTutorOutputTokenLimit("Quando è iniziata la guerra?")).toBe(448);
  });
});
