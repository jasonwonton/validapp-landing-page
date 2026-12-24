import { expect } from "@playwright/test";

// An image can outgrow a grid row that has no height of its own: a phone
// screenshot lost its bottom, and in a short wide window a Memento showed only its
// top. Chrome and Safari get it wrong in different ways, so run these in both.
const SCREENS = [[375, 667], [390, 844], [1280, 720]];

/** Puts a phone screenshot's shape in the picture and checks that all of it is in `space`, at each screen size. */
export async function expectFitsWhole(page, image, space) {
    await image.evaluate(async (node) => {
        const canvas = Object.assign(document.createElement("canvas"), { width: 1170, height: 2532 });
        canvas.getContext("2d").fillRect(0, 0, 1170, 2532);
        node.src = URL.createObjectURL(await new Promise((resolve) => canvas.toBlob(resolve)));
        await node.decode();
    });
    for (const [width, height] of SCREENS) {
        await page.setViewportSize({ width, height });
        await expect.poll(async () => {
            const [photo, room] = [await image.boundingBox(), await space.boundingBox()];
            const inside = photo.y >= room.y - 1 && photo.y + photo.height <= room.y + room.height + 1;
            return inside && photo.height > room.height * .7 ? "whole" : `photo ${Math.round(photo.y)} to ${Math.round(photo.y + photo.height)}, space ${Math.round(room.y)} to ${Math.round(room.y + room.height)}`;
        }, { message: `${width}x${height}` }).toBe("whole");
    }
}
