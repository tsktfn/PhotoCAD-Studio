/* Minimal JPEG EXIF reader (APP1 / TIFF IFD0 + ExifIFD). Enough for the capture pre-check:
   orientation, make, model, focal length, f-number, exposure time, ISO, flash. */

export interface ExifInfo {
  orientation: number | null;
  make: string | null;
  model: string | null;
  focalLengthMm: number | null;
  fNumber: number | null;
  exposureS: number | null;
  iso: number | null;
  flashFired: boolean | null;
}

const EMPTY: ExifInfo = {
  orientation: null, make: null, model: null, focalLengthMm: null, fNumber: null, exposureS: null, iso: null, flashFired: null,
};

export function readExif(buf: ArrayBuffer): ExifInfo {
  const v = new DataView(buf);
  if (v.byteLength < 4 || v.getUint16(0) !== 0xffd8) return { ...EMPTY };
  let off = 2;
  while (off + 4 <= v.byteLength) {
    const marker = v.getUint16(off);
    const len = v.getUint16(off + 2);
    if (marker === 0xffe1 && off + 10 <= v.byteLength && v.getUint32(off + 4) === 0x45786966) {
      return parseTiff(v, off + 10);
    }
    if ((marker & 0xff00) !== 0xff00 || marker === 0xffda) break;
    off += 2 + len;
  }
  return { ...EMPTY };
}

function parseTiff(v: DataView, start: number): ExifInfo {
  const out: ExifInfo = { ...EMPTY };
  const le = v.getUint16(start) === 0x4949;
  const u16 = (o: number) => v.getUint16(start + o, le);
  const u32 = (o: number) => v.getUint32(start + o, le);
  const within = (o: number, n = 0) => start + o + n <= v.byteLength;
  if (!within(8)) return out;

  const readAscii = (o: number, n: number) => {
    let s = '';
    for (let i = 0; i < n && within(o + i, 1); i++) {
      const c = v.getUint8(start + o + i);
      if (c === 0) break;
      s += String.fromCharCode(c);
    }
    return s.trim() || null;
  };
  const readRational = (o: number) => (within(o, 8) ? u32(o) / Math.max(u32(o + 4), 1) : null);

  const walk = (ifd: number, onTag: (tag: number, type: number, count: number, valOff: number) => void) => {
    if (!within(ifd, 2)) return;
    const n = u16(ifd);
    for (let i = 0; i < n; i++) {
      const e = ifd + 2 + i * 12;
      if (!within(e, 12)) return;
      onTag(u16(e), u16(e + 2), u32(e + 4), e + 8);
    }
  };

  let exifIfd = 0;
  walk(u32(4), (tag, _type, count, vo) => {
    if (tag === 0x0112) out.orientation = u16(vo);
    else if (tag === 0x010f) out.make = count <= 4 ? readAscii(vo, count) : readAscii(u32(vo), count);
    else if (tag === 0x0110) out.model = count <= 4 ? readAscii(vo, count) : readAscii(u32(vo), count);
    else if (tag === 0x8769) exifIfd = u32(vo);
  });
  if (exifIfd) {
    walk(exifIfd, (tag, type, _count, vo) => {
      if (tag === 0x920a) out.focalLengthMm = readRational(u32(vo));
      else if (tag === 0x829d) out.fNumber = readRational(u32(vo));
      else if (tag === 0x829a) out.exposureS = readRational(u32(vo));
      else if (tag === 0x8827) out.iso = type === 3 ? u16(vo) : u32(vo);
      else if (tag === 0x9209) out.flashFired = (u16(vo) & 1) === 1;
    });
  }
  return out;
}

export function orientationText(o: number | null): string {
  switch (o) {
    case null:
    case 0:
      return '无朝向标签';
    case 1:
      return 'EXIF 1 · 正常';
    case 3:
      return 'EXIF 3 · 旋转 180°';
    case 6:
      return 'EXIF 6 · 顺时针 90°';
    case 8:
      return 'EXIF 8 · 逆时针 90°';
    default:
      return `EXIF ${o} · 含镜像`;
  }
}
