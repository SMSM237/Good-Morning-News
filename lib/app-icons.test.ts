import { access } from "node:fs/promises";
import { join } from "node:path";

import sharp from "sharp";
import { describe, expect, it } from "vitest";

const iconDirectory = join(process.cwd(), "public", "icons");

const icons = [
  ["app-icon-v2-192.png", 192],
  ["app-icon-v2-512.png", 512],
  ["app-icon-maskable-v2-512.png", 512],
  ["app-icon-apple-v2-180.png", 180],
] as const;

describe("PWA app icons", () => {
  it.each([["app-icon-v3-192.png",192],["app-icon-v3-512.png",512],["app-icon-maskable-v3-512.png",512],["app-icon-apple-v3-180.png",180]] as const)("new white-and-blue %s has opaque declared dimensions",async(fileName,size)=>{
    const icon=sharp(join(iconDirectory,fileName));
    const metadata=await icon.metadata();
    expect(metadata.width).toBe(size);expect(metadata.height).toBe(size);expect(metadata.hasAlpha).toBe(false);
    const {data,info}=await icon.raw().toBuffer({resolveWithObject:true});
    for(const pixel of [0,size-1,(size-1)*size,size*size-1]) expect([...data.subarray(pixel*info.channels,pixel*info.channels+3)]).toEqual([255,255,255]);
  });
  it("new maskable N is blue and stays inside the safe circle",async()=>{
    const {data,info}=await sharp(join(iconDirectory,"app-icon-maskable-v3-512.png")).raw().toBuffer({resolveWithObject:true});
    let markPixels=0,maxRadius=0;
    for(let y=0;y<info.height;y++) for(let x=0;x<info.width;x++) {
      const i=(y*info.width+x)*info.channels;
      if(data[i]===255 && data[i+1]===255 && data[i+2]===255) continue;
      markPixels++;maxRadius=Math.max(maxRadius,Math.hypot(x-info.width/2,y-info.height/2));
      expect(data[i+2]).toBeGreaterThanOrEqual(data[i]);
    }
    expect(markPixels).toBeGreaterThan(10000);expect(maxRadius).toBeLessThanOrEqual(info.width*.4);
  });
  it.each(icons)("creates %s at its declared square size", async (fileName, size) => {
    const filePath = join(iconDirectory, fileName);
    await access(filePath);
    const metadata = await sharp(filePath).metadata();
    expect(metadata.width).toBe(size);
    expect(metadata.height).toBe(size);
    expect(metadata.hasAlpha).toBe(false);
  });

  it("keeps every maskable foreground pixel inside the central 80% safe circle", async () => {
    const { data, info } = await sharp(join(iconDirectory, "app-icon-maskable-v2-512.png"))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const center = info.width / 2;
    const safeRadius = info.width * 0.4;

    for (let y = 0; y < info.height; y += 1) {
      for (let x = 0; x < info.width; x += 1) {
        const offset = (y * info.width + x) * info.channels;
        const isBackground = data[offset] === 5 && data[offset + 1] === 5 && data[offset + 2] === 5;
        if (isBackground) continue;
        expect(Math.hypot(x - center, y - center)).toBeLessThanOrEqual(safeRadius);
      }
    }
  });

  it("retains the paper-white mark and all three category signal colors", async () => {
    const { data, info } = await sharp(join(iconDirectory, "app-icon-v2-512.png"))
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const colors = new Set<string>();
    for (let offset = 0; offset < data.length; offset += info.channels) {
      colors.add(`${data[offset]},${data[offset + 1]},${data[offset + 2]}`);
    }
    expect(colors.has("245,245,242")).toBe(true);
    expect(colors.has("45,117,255")).toBe(true);
    expect(colors.has("255,217,0")).toBe(true);
    expect(colors.has("255,37,57")).toBe(true);
  });
});
