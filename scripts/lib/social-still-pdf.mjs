// Lossless one-plate-per-page PDF. Embed the PNG's decoded RGB pixels, no second
// raster pass, no Chrome paper-size rounding. One page unit = one source pixel.
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
export async function writePlatePdf(files, output, page) {
  const objects = [];
  const add = (data) => (objects.push(Buffer.isBuffer(data) ? data : Buffer.from(data)), objects.length);
  const stream = (dict, bytes) =>
    Buffer.concat([Buffer.from(`<< ${dict} /Length ${bytes.length} >>\nstream\n`), bytes, Buffer.from('\nendstream')]);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add('');
  const pages = [];
  for (const f of files) {
    const png = readFileSync(f),
      w = png.readUInt32BE(16),
      h = png.readUInt32BE(20);
    const rgb = await page.evaluate(async (b64) => {
      const im = new Image();
      im.src = 'data:image/png;base64,' + b64;
      await im.decode();
      const c = document.createElement('canvas');
      c.width = im.width;
      c.height = im.height;
      const g = c.getContext('2d');
      g.drawImage(im, 0, 0);
      const rgba = g.getImageData(0, 0, c.width, c.height).data;
      const data = new Uint8Array(c.width * c.height * 3);
      for (let a = 0, b = 0; a < rgba.length; a += 4) {
        data[b++] = rgba[a];
        data[b++] = rgba[a + 1];
        data[b++] = rgba[a + 2];
      }
      return data.toBase64();
    }, png.toString('base64'));
    const art = add(
      stream(
        `/Type /XObject /Subtype /Image /Width ${w} /Height ${h} /Interpolate false /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /FlateDecode`,
        deflateSync(Buffer.from(rgb, 'base64')),
      ),
    );
    const paint = add(stream('', Buffer.from(`q ${w} 0 0 ${h} 0 0 cm /Art Do Q`)));
    pages.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Art ${art} 0 R >> >> /Contents ${paint} 0 R >>`,
      ),
    );
  }
  objects[1] = Buffer.from(`<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((id) => `${id} 0 R`).join(' ')}] >>`);
  const bytes = [Buffer.from('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n', 'latin1')],
    offsets = [0];
  let len = bytes[0].length;
  for (const [i, obj] of objects.entries()) {
    const b = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), obj, Buffer.from('\nendobj\n')]);
    offsets.push(len);
    bytes.push(b);
    len += b.length;
  }
  bytes.push(
    Buffer.from(
      `xref\n0 ${offsets.length}\n0000000000 65535 f \n${offsets
        .slice(1)
        .map((o) => String(o).padStart(10, '0') + ' 00000 n \n')
        .join('')}trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${len}\n%%EOF\n`,
    ),
  );
  writeFileSync(output, Buffer.concat(bytes));
}
