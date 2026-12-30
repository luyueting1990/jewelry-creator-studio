import { describe, expect, it } from "vitest";
import { cleanName, freeName, mentions, nameFromFile, plainText, pointAtPhotos, renameMentions, unknownMentions } from "../lib/help-photos";

describe("help photo names", () => {
  it("turns what the user types into one word", () => {
    expect(cleanName(" @Living Room! ")).toBe("living-room");
    expect(cleanName("玫瑰")).toBe("玫瑰");
  });
  it("uses a real file name, not a camera number", () => {
    expect(nameFromFile("Rose.jpg", [])).toBe("rose");
    expect(nameFromFile("IMG_3933.jpg", [])).toBe("photo1");
    expect(nameFromFile("Screenshot 2026-12-30.png", ["photo1"])).toBe("photo2");
  });
  it("never gives two photos the same name", () => {
    expect(freeName("rose", ["rose"])).toBe("rose2");
    expect(freeName("", [])).toBe("photo1");
  });
});

describe("mentions", () => {
  it("finds @rose and 'rose photo', in any case", () => {
    expect(mentions("A hand holds @Rose, close to the camera.", "rose")).toBe(true);
    expect(mentions("Use the rose photo for the flower", "rose")).toBe(true);
  });
  it("does not use a photo just because the word appears", () => {
    expect(mentions("She turns to show the rose earring", "rose")).toBe(false);
    expect(mentions("two @roses on a table", "rose")).toBe(false);
    expect(mentions("the primrose photo", "rose")).toBe(false);
  });
  it("reports names that no photo has", () => {
    expect(unknownMentions("@rose on @beach, @rose again", ["rose"])).toEqual(["beach"]);
  });
  it("points the picture AI at the photo and hides the @ elsewhere", () => {
    expect(pointAtPhotos("a hand holds @rose on @beach", ["rose"])).toBe('a hand holds rose (exactly as in HELP PHOTO "rose") on beach');
    expect(plainText("a hand holds @rose")).toBe("a hand holds rose");
  });
  it("follows a photo when it is renamed", () => {
    expect(renameMentions("@photo1 and @photo12", "photo1", "rose")).toBe("@rose and @photo12");
  });
});
