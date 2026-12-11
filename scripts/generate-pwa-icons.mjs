import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import sharp from "sharp";

const iconDirectory = resolve(process.cwd(), "public", "icons");
const regularSvg = await readFile(resolve(iconDirectory, "app-icon-v3.svg"));
const maskableSvg = await readFile(resolve(iconDirectory, "app-icon-maskable-v3.svg"));

const outputs = [
  { input: regularSvg, size: 192, name: "app-icon-v3-192.png" },
  { input: regularSvg, size: 512, name: "app-icon-v3-512.png" },
  { input: regularSvg, size: 180, name: "app-icon-apple-v3-180.png" },
  { input: maskableSvg, size: 512, name: "app-icon-maskable-v3-512.png" },
];

await Promise.all(
  outputs.map(({ input, size, name }) =>
    sharp(input)
      .resize(size, size)
      .flatten({ background: "#ffffff" })
      .png({ compressionLevel: 9, palette: false })
      .toFile(resolve(iconDirectory, name)),
  ),
);

process.stdout.write(`Generated ${outputs.length} PWA icon files.\n`);
