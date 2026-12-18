const fs = require('fs');
const path = require('path');

function create24BitBMP(width, height, pixelFn) {
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buffer = Buffer.alloc(fileSize);

  // 1. BMP File Header (14 bytes)
  buffer.write('BM', 0);
  buffer.writeUInt32LE(fileSize, 2);
  buffer.writeUInt32LE(0, 6);
  buffer.writeUInt32LE(54, 10);

  // 2. DIB Header / BITMAPINFOHEADER (40 bytes)
  buffer.writeUInt32LE(40, 14);
  buffer.writeInt32LE(width, 18);
  buffer.writeInt32LE(height, 22); // positive = bottom-up
  buffer.writeUInt16LE(1, 26);
  buffer.writeUInt16LE(24, 28);
  buffer.writeUInt32LE(0, 30);
  buffer.writeUInt32LE(pixelArraySize, 34);
  buffer.writeInt32LE(2835, 38);
  buffer.writeInt32LE(2835, 42);
  buffer.writeUInt32LE(0, 46);
  buffer.writeUInt32LE(0, 50);

  // 3. Pixel data (bottom to top, BGR)
  for (let r = 0; r < height; r++) {
    const y = height - 1 - r;
    const rowStart = 54 + r * rowSize;
    for (let x = 0; x < width; x++) {
      const [red, green, blue] = pixelFn(x, y, width, height);
      const pxOffset = rowStart + x * 3;
      buffer[pxOffset] = Math.max(0, Math.min(255, Math.round(blue)));
      buffer[pxOffset + 1] = Math.max(0, Math.min(255, Math.round(green)));
      buffer[pxOffset + 2] = Math.max(0, Math.min(255, Math.round(red)));
    }
  }

  return buffer;
}

// 1. Header Bitmap (150x57)
const headerBMP = create24BitBMP(150, 57, (x, y, w, h) => {
  // Linear horizontal gradient: indigo (79, 70, 229) to dark slate (30, 27, 75)
  const t = x / w;
  let r = 79 * (1 - t) + 30 * t;
  let g = 70 * (1 - t) + 27 * t;
  let b = 229 * (1 - t) + 75 * t;

  // Center emblem at (115, 28)
  const cx = 118;
  const cy = 28;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Outer glowing ring
  if (dist >= 18 && dist <= 21) {
    return [251, 191, 36]; // gold
  }
  if (dist < 18) {
    // Shield / badge inner
    r = 255;
    g = 255;
    b = 255;

    // Inner icon bars
    if (x >= cx - 8 && x <= cx - 5 && y >= cy - 6 && y <= cy + 8) return [79, 70, 229];
    if (x >= cx - 2 && x <= cx + 1 && y >= cy - 10 && y <= cy + 8) return [67, 56, 202];
    if (x >= cx + 4 && x <= cx + 7 && y >= cy - 14 && y <= cy + 8) return [217, 119, 6];
  }

  return [r, g, b];
});

// 2. Sidebar Bitmap (164x314)
const sidebarBMP = create24BitBMP(164, 314, (x, y, w, h) => {
  // Vertical gradient: rich indigo-violet to dark obsidian navy
  const t = y / h;
  let r = 49 * (1 - t) + 15 * t;
  let g = 46 * (1 - t) + 23 * t;
  let b = 129 * (1 - t) + 42 * t;

  // Subtle grid lines for high-tech financial aesthetics
  if (x % 20 === 0 || y % 20 === 0) {
    r += 12;
    g += 12;
    b += 18;
  }

  // Central Emblem at (82, 110)
  const cx = 82;
  const cy = 110;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.sqrt(dx * dx + dy * dy);

  // Outer gold halo
  if (dist >= 42 && dist <= 46) {
    return [251, 191, 36];
  }
  if (dist < 42 && dist >= 38) {
    return [99, 102, 241];
  }
  if (dist < 38) {
    // White background of badge
    r = 245;
    g = 247;
    b = 255;

    // Chart bars inside badge
    if (x >= cx - 22 && x <= cx - 14 && y >= cy + 2 && y <= cy + 22) return [99, 102, 241];
    if (x >= cx - 10 && x <= cx - 2 && y >= cy - 8 && y <= cy + 22) return [79, 70, 229];
    if (x >= cx + 2 && x <= cx + 10 && y >= cy - 18 && y <= cy + 22) return [67, 56, 202];
    if (x >= cx + 14 && x <= cx + 22 && y >= cy - 26 && y <= cy + 22) return [245, 158, 11];
  }

  // Decorative bottom card
  if (x >= 20 && x <= 144 && y >= 200 && y <= 270) {
    // Card border
    if (x === 20 || x === 144 || y === 200 || y === 270) {
      return [99, 102, 241];
    }
    // Card body
    r = 30;
    g = 41;
    b = 59;
    // Mini trend line
    if (Math.abs(y - (245 - Math.sin((x - 20) / 18) * 12)) < 1.5) {
      return [52, 211, 153]; // emerald curve
    }
  }

  return [r, g, b];
});

const iconsDir = path.join(__dirname, 'src-tauri', 'icons');
if (!fs.existsSync(iconsDir)) fs.mkdirSync(iconsDir, { recursive: true });

const headerPath = path.join(iconsDir, 'nsis-header.bmp');
const sidebarPath = path.join(iconsDir, 'nsis-sidebar.bmp');

fs.writeFileSync(headerPath, headerBMP);
fs.writeFileSync(sidebarPath, sidebarBMP);

console.log(`✓ Created NSIS Header BMP: ${headerPath} (${headerBMP.length} bytes, 150x57)`);
console.log(`✓ Created NSIS Sidebar BMP: ${sidebarPath} (${sidebarBMP.length} bytes, 164x314)`);
