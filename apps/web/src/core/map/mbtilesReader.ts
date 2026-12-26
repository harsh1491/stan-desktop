/**
 * Zero-copy read-only SQLite3 MBTiles reader backed by File.slice().
 * Never loads the full archive into RAM, so multi-GB vector and raster
 * .mbtiles files open quickly on both desktop and mobile browsers.
 */

export type MbtilesKind = "vector" | "raster";

export interface MbtilesMetadata {
  name?: string;
  format: string;
  kind: MbtilesKind;
  minzoom?: number;
  maxzoom?: number;
  bounds?: [number, number, number, number];
  center?: [number, number, number];
  raw: Record<string, string>;
}

type SqlValue = null | number | bigint | string | Uint8Array;

interface IndexColSpec {
  name: string;
  desc: boolean;
}

interface ParsedTable {
  name: string;
  rootPage: number;
  columns: string[];
  rowidAliasCol?: string;
  withoutRowid: boolean;
  primaryKeyCols: IndexColSpec[];
  /** Non-rowid-alias UNIQUE / PRIMARY KEY constraints in declaration order. */
  autoIndexes: IndexColSpec[][];
  /** Record column index for each lowercased table column name. */
  recordIndexByCol: Map<string, number>;
}

interface ParsedIndex {
  name: string;
  tableName: string;
  rootPage: number;
  cols: IndexColSpec[];
}

interface LookupStrategy {
  indexRoot: number;
  indexCols: IndexColSpec[];
  /** If true, indexRoot IS the table B-tree (WITHOUT ROWID). */
  isWithoutRowid: boolean;
  table: ParsedTable;
}

type TileLookupPlan =
  | {
      mode: "direct";
      tileLookup: LookupStrategy;
      dataCol: string;
      zCol: string;
      xCol: string;
      yCol: string;
    }
  | {
      mode: "joined";
      mapLookup: LookupStrategy;
      imagesTable: ParsedTable;
      imagesLookup?: LookupStrategy;
      imagesByRowid: boolean;
      mapIdCol: string;
      imageDataCol: string;
      zCol: string;
      xCol: string;
      yCol: string;
    };

const MAX_CACHE_BYTES = 16 * 1024 * 1024;
const SQLITE_MAGIC = "SQLite format 3\0";
const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE = BigInt(Number.MIN_SAFE_INTEGER);

function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--[^\r\n]*/g, " ");
}

function unquoteIdent(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("`") && trimmed.endsWith("`")) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith("[") && trimmed.endsWith("]"))
  ) {
    return trimmed.slice(1, -1).toLowerCase();
  }
  return trimmed.toLowerCase();
}

function splitTopLevelCommas(input: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote: string | null = null;
  let start = 0;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else if (quote === "[" && ch === "]") {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`" || ch === "[") {
      quote = ch;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth = Math.max(0, depth - 1);
    } else if (ch === "," && depth === 0) {
      parts.push(input.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = input.slice(start).trim();
  if (tail) {
    parts.push(tail);
  }
  return parts;
}

function findMatchingParen(input: string, openIdx: number): number {
  let depth = 0;
  let quote: string | null = null;
  for (let i = openIdx; i < input.length; i++) {
    const ch = input[i];
    if (quote) {
      if (ch === quote || (quote === "[" && ch === "]")) {
        quote = null;
      }
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`" || ch === "[") {
      quote = ch;
    } else if (ch === "(") {
      depth++;
    } else if (ch === ")") {
      depth--;
      if (depth === 0) {
        return i;
      }
    }
  }
  return -1;
}

function parseColSpecList(listStr: string): IndexColSpec[] {
  return splitTopLevelCommas(listStr).map((item) => {
    const desc = /\bDESC\b/i.test(item);
    const cleaned = item
      .replace(/\bCOLLATE\s+\S+/gi, "")
      .replace(/\b(ASC|DESC)\b/gi, "")
      .trim();
    const firstToken =
      cleaned.match(/^(?:"[^"]+"|`[^`]+`|\[[^\]]+\]|'[^']+'|[^\s(]+)/)?.[0] ??
      cleaned;
    return { name: unquoteIdent(firstToken), desc };
  });
}

function parseTableSchema(
  name: string,
  rootPage: number,
  rawSql: string,
): ParsedTable {
  const sql = stripSqlComments(rawSql);
  const withoutRowid = /\bWITHOUT\s+ROWID\b/i.test(sql);
  const openIdx = sql.indexOf("(");
  const closeIdx = openIdx >= 0 ? findMatchingParen(sql, openIdx) : -1;

  const columns: string[] = [];
  const autoIndexes: IndexColSpec[][] = [];
  let primaryKeyCols: IndexColSpec[] = [];
  let rowidAliasCol: string | undefined;
  let pkColCandidate: { col: string; isInt: boolean; isDesc: boolean } | null =
    null;
  let hasTablePk = false;

  if (openIdx >= 0 && closeIdx > openIdx) {
    const body = sql.slice(openIdx + 1, closeIdx);
    const defs = splitTopLevelCommas(body);

    for (const def of defs) {
      const strippedConstraint = def.replace(
        /^CONSTRAINT\s+(?:"[^"]+"|`[^`]+`|\[[^\]]+\]|\S+)\s+/i,
        "",
      );
      const tablePkMatch = strippedConstraint.match(/^PRIMARY\s+KEY\s*\(/i);
      if (tablePkMatch) {
        hasTablePk = true;
        const pOpen = strippedConstraint.indexOf("(");
        const pClose = findMatchingParen(strippedConstraint, pOpen);
        if (pOpen >= 0 && pClose > pOpen) {
          primaryKeyCols = parseColSpecList(
            strippedConstraint.slice(pOpen + 1, pClose),
          );
        }
        continue;
      }
      if (/^UNIQUE\s*\(/i.test(strippedConstraint)) {
        const uOpen = strippedConstraint.indexOf("(");
        const uClose = findMatchingParen(strippedConstraint, uOpen);
        if (uOpen >= 0 && uClose > uOpen) {
          autoIndexes.push(
            parseColSpecList(strippedConstraint.slice(uOpen + 1, uClose)),
          );
        }
        continue;
      }
      if (/^(FOREIGN\s+KEY|CHECK)\b/i.test(strippedConstraint)) {
        continue;
      }

      const nameMatch = def.match(
        /^(?:"[^"]+"|`[^`]+`|\[[^\]]+\]|'[^']+'|[^\s(]+)/,
      );
      if (!nameMatch) {
        continue;
      }
      const colName = unquoteIdent(nameMatch[0]);
      const rest = def.slice(nameMatch[0].length);
      columns.push(colName);

      if (/\bPRIMARY\s+KEY\b/i.test(rest)) {
        const isDesc = /\bPRIMARY\s+KEY\s+DESC\b/i.test(rest);
        const isExactInteger = /^\s+INTEGER\b/i.test(rest);
        primaryKeyCols = [{ name: colName, desc: isDesc }];
        pkColCandidate = { col: colName, isInt: isExactInteger, isDesc };
      } else if (/\bUNIQUE\b/i.test(rest)) {
        autoIndexes.push([{ name: colName, desc: false }]);
      }
    }
  }

  if (!withoutRowid) {
    if (pkColCandidate && pkColCandidate.isInt && !pkColCandidate.isDesc) {
      rowidAliasCol = pkColCandidate.col;
    } else if (hasTablePk && primaryKeyCols.length === 1) {
      const only = primaryKeyCols[0];
      if (
        only &&
        !only.desc &&
        new RegExp(`\\b${escapeRegExp(only.name)}\\s+INTEGER\\b`, "i").test(sql)
      ) {
        rowidAliasCol = only.name;
      }
    }
    if (primaryKeyCols.length > 0 && !rowidAliasCol) {
      autoIndexes.unshift(primaryKeyCols);
    }
  }

  const recordIndexByCol = new Map<string, number>();
  if (withoutRowid && primaryKeyCols.length > 0) {
    const pkNames = primaryKeyCols.map((c) => c.name);
    const ordered = [
      ...pkNames,
      ...columns.filter((c) => !pkNames.includes(c)),
    ];
    ordered.forEach((c, idx) => recordIndexByCol.set(c, idx));
  } else {
    columns.forEach((c, idx) => recordIndexByCol.set(c, idx));
  }

  return {
    name: name.toLowerCase(),
    rootPage,
    columns,
    rowidAliasCol,
    withoutRowid,
    primaryKeyCols,
    autoIndexes,
    recordIndexByCol,
  };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function parseIndexSchema(
  name: string,
  tableName: string,
  rootPage: number,
  rawSql: string,
): ParsedIndex | null {
  const sql = stripSqlComments(rawSql);
  const openIdx = sql.indexOf("(");
  const closeIdx = openIdx >= 0 ? findMatchingParen(sql, openIdx) : -1;
  if (openIdx < 0 || closeIdx <= openIdx) {
    return null;
  }
  const cols = parseColSpecList(sql.slice(openIdx + 1, closeIdx));
  if (cols.length === 0) {
    return null;
  }
  return {
    name: name.toLowerCase(),
    tableName: tableName.toLowerCase(),
    rootPage,
    cols,
  };
}

function readVarint(
  buf: Uint8Array,
  pos: number,
): { value: bigint; next: number } {
  let value = 0n;
  for (let i = 0; i < 8; i++) {
    const b = buf[pos + i];
    if (b === undefined) {
      throw new Error("Truncated SQLite varint.");
    }
    value = (value << 7n) | BigInt(b & 0x7f);
    if ((b & 0x80) === 0) {
      return { value, next: pos + i + 1 };
    }
  }
  const lastByte = buf[pos + 8];
  if (lastByte === undefined) {
    throw new Error("Truncated SQLite 9-byte varint.");
  }
  value = (value << 8n) | BigInt(lastByte);
  return { value, next: pos + 9 };
}

function normalizeBigInt(v: bigint): number | bigint {
  return v >= MIN_SAFE && v <= MAX_SAFE ? Number(v) : v;
}

function valueRank(v: SqlValue): number {
  if (v === null) return 0;
  if (typeof v === "number" || typeof v === "bigint") return 1;
  if (typeof v === "string") return 2;
  return 3;
}

function compareSqlValues(a: SqlValue, b: SqlValue): number {
  const ra = valueRank(a);
  const rb = valueRank(b);
  if (ra !== rb) return ra - rb;
  if (ra === 0) return 0;
  if (ra === 1) {
    if (typeof a === "number" && typeof b === "number") {
      return a < b ? -1 : a > b ? 1 : 0;
    }
    if (typeof a === "bigint" && typeof b === "bigint") {
      return a < b ? -1 : a > b ? 1 : 0;
    }
    const num = (typeof a === "number" ? a : b) as number;
    const big = (typeof a === "bigint" ? a : b) as bigint;
    const cmp = Number.isInteger(num)
      ? BigInt(num) < big
        ? -1
        : BigInt(num) > big
          ? 1
          : 0
      : num < Number(big)
        ? -1
        : num > Number(big)
          ? 1
          : 0;
    return typeof a === "number" ? cmp : -cmp;
  }
  if (ra === 2) {
    const sa = a as string;
    const sb = b as string;
    return sa < sb ? -1 : sa > sb ? 1 : 0;
  }
  const ba = a as Uint8Array;
  const bb = b as Uint8Array;
  const len = Math.min(ba.length, bb.length);
  for (let i = 0; i < len; i++) {
    const av = ba[i] ?? 0;
    const bv = bb[i] ?? 0;
    if (av !== bv) return av - bv;
  }
  return ba.length - bb.length;
}

function decodeRecord(
  payload: Uint8Array,
  textDecoder: TextDecoder,
  maxCols?: number,
): SqlValue[] {
  const view = new DataView(
    payload.buffer,
    payload.byteOffset,
    payload.byteLength,
  );
  const hdr = readVarint(payload, 0);
  const headerEnd = Number(hdr.value);
  let hPos = hdr.next;
  const serialTypes: number[] = [];

  while (hPos < headerEnd) {
    const st = readVarint(payload, hPos);
    serialTypes.push(Number(st.value));
    hPos = st.next;
    if (maxCols !== undefined && serialTypes.length >= maxCols) {
      break;
    }
  }

  let bPos = headerEnd;
  const values: SqlValue[] = [];
  for (const st of serialTypes) {
    switch (st) {
      case 0:
        values.push(null);
        break;
      case 1:
        values.push(view.getInt8(bPos));
        bPos += 1;
        break;
      case 2:
        values.push(view.getInt16(bPos, false));
        bPos += 2;
        break;
      case 3: {
        const raw =
          ((payload[bPos] ?? 0) << 16) |
          ((payload[bPos + 1] ?? 0) << 8) |
          (payload[bPos + 2] ?? 0);
        values.push(raw & 0x800000 ? raw - 0x1000000 : raw);
        bPos += 3;
        break;
      }
      case 4:
        values.push(view.getInt32(bPos, false));
        bPos += 4;
        break;
      case 5: {
        let v = 0n;
        for (let i = 0; i < 6; i++) {
          v = (v << 8n) | BigInt(payload[bPos + i] ?? 0);
        }
        values.push(normalizeBigInt(BigInt.asIntN(48, v)));
        bPos += 6;
        break;
      }
      case 6:
        values.push(normalizeBigInt(view.getBigInt64(bPos, false)));
        bPos += 8;
        break;
      case 7:
        values.push(view.getFloat64(bPos, false));
        bPos += 8;
        break;
      case 8:
        values.push(0);
        break;
      case 9:
        values.push(1);
        break;
      default: {
        if (st >= 12 && st % 2 === 0) {
          const len = (st - 12) / 2;
          values.push(payload.slice(bPos, bPos + len));
          bPos += len;
        } else if (st >= 13 && st % 2 === 1) {
          const len = (st - 13) / 2;
          values.push(textDecoder.decode(payload.subarray(bPos, bPos + len)));
          bPos += len;
        } else {
          values.push(null);
        }
      }
    }
  }
  return values;
}

function sniffImageFormat(bytes: Uint8Array): string | null {
  if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return "png";
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    return "jpg";
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "webp";
  }
  return null;
}

function parseBounds(
  raw?: string,
): [number, number, number, number] | undefined {
  if (!raw) return undefined;
  const nums = raw.split(",").map((s) => Number.parseFloat(s.trim()));
  if (nums.length !== 4 || nums.some((n) => !Number.isFinite(n))) {
    return undefined;
  }
  const [w, s, e, n] = nums;
  if (
    w === undefined ||
    s === undefined ||
    e === undefined ||
    n === undefined ||
    w < -180 ||
    e > 180 ||
    s < -90 ||
    n > 90 ||
    w >= e ||
    s >= n
  ) {
    return undefined;
  }
  return [w, s, e, n];
}

function parseCenter(raw?: string): [number, number, number] | undefined {
  if (!raw) return undefined;
  const nums = raw.split(",").map((s) => Number.parseFloat(s.trim()));
  if (nums.length < 3 || nums.slice(0, 3).some((n) => !Number.isFinite(n))) {
    return undefined;
  }
  const [lon, lat, zoom] = nums;
  if (
    lon === undefined ||
    lat === undefined ||
    zoom === undefined ||
    lon < -180 ||
    lon > 180 ||
    lat < -90 ||
    lat > 90
  ) {
    return undefined;
  }
  return [lon, lat, Math.max(0, Math.min(22, zoom))];
}

function toIntOrUndefined(raw?: string): number | undefined {
  if (!raw) return undefined;
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) ? n : undefined;
}

export class MbtilesReader {
  private readonly file: File;
  private readonly pageSize: number;
  private readonly usableSize: number;
  private readonly textDecoder: TextDecoder;
  private readonly pageCache = new Map<number, Uint8Array>();
  private readonly inFlight = new Map<number, Promise<Uint8Array>>();
  private cacheBytes = 0;
  private plan!: TileLookupPlan;
  public metadata!: MbtilesMetadata;

  private constructor(
    file: File,
    pageSize: number,
    usableSize: number,
    textDecoder: TextDecoder,
  ) {
    this.file = file;
    this.pageSize = pageSize;
    this.usableSize = usableSize;
    this.textDecoder = textDecoder;
  }

  static async open(file: File): Promise<MbtilesReader> {
    if (file.size < 100) {
      throw new Error("File is too small to be a valid .mbtiles archive.");
    }
    const headerBuf = new Uint8Array(await file.slice(0, 100).arrayBuffer());
    const magic = new TextDecoder("ascii").decode(headerBuf.subarray(0, 16));
    if (magic !== SQLITE_MAGIC) {
      throw new Error("Selected file is not a valid SQLite .mbtiles database.");
    }
    const view = new DataView(
      headerBuf.buffer,
      headerBuf.byteOffset,
      headerBuf.byteLength,
    );
    const rawPageSize = view.getUint16(16, false);
    const pageSize = rawPageSize === 1 ? 65536 : rawPageSize;
    if (
      pageSize < 512 ||
      pageSize > 65536 ||
      (pageSize & (pageSize - 1)) !== 0
    ) {
      throw new Error(`Unsupported SQLite page size: ${pageSize}`);
    }
    const reserved = view.getUint8(20);
    const usableSize = pageSize - reserved;
    const encodingCode = view.getUint32(56, false);
    const encoding =
      encodingCode === 2
        ? "utf-16le"
        : encodingCode === 3
          ? "utf-16be"
          : "utf-8";

    const reader = new MbtilesReader(
      file,
      pageSize,
      usableSize,
      new TextDecoder(encoding),
    );
    await reader.init();
    return reader;
  }

  dispose(): void {
    this.pageCache.clear();
    this.inFlight.clear();
    this.cacheBytes = 0;
  }

  private async readPage(pageNum: number): Promise<Uint8Array> {
    const cached = this.pageCache.get(pageNum);
    if (cached) {
      this.pageCache.delete(pageNum);
      this.pageCache.set(pageNum, cached);
      return cached;
    }
    const pending = this.inFlight.get(pageNum);
    if (pending) {
      return pending;
    }
    const offset = (pageNum - 1) * this.pageSize;
    if (offset < 0 || offset + this.pageSize > this.file.size) {
      throw new Error(`Unexpected end of file reading page ${pageNum}.`);
    }
    const promise = this.file
      .slice(offset, offset + this.pageSize)
      .arrayBuffer()
      .then((ab) => {
        const bytes = new Uint8Array(ab);
        this.inFlight.delete(pageNum);
        this.pageCache.set(pageNum, bytes);
        this.cacheBytes += bytes.byteLength;
        while (this.cacheBytes > MAX_CACHE_BYTES && this.pageCache.size > 8) {
          const oldestKey = this.pageCache.keys().next().value;
          if (oldestKey === undefined) break;
          const old = this.pageCache.get(oldestKey);
          this.pageCache.delete(oldestKey);
          if (old) this.cacheBytes -= old.byteLength;
        }
        return bytes;
      })
      .catch((err) => {
        this.inFlight.delete(pageNum);
        throw err;
      });
    this.inFlight.set(pageNum, promise);
    return promise;
  }

  private async readPayload(
    page: Uint8Array,
    startOffset: number,
    payloadSize: number,
    isIndex: boolean,
  ): Promise<Uint8Array> {
    const U = this.usableSize;
    const X = isIndex ? Math.floor(((U - 12) * 64) / 255) - 23 : U - 35;
    if (payloadSize <= X) {
      return page.subarray(startOffset, startOffset + payloadSize);
    }
    const M = Math.floor(((U - 12) * 32) / 255) - 23;
    const K = M + ((payloadSize - M) % (U - 4));
    const localSize = K <= X ? K : M;

    const out = new Uint8Array(payloadSize);
    out.set(page.subarray(startOffset, startOffset + localSize), 0);
    let copied = localSize;

    const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
    let nextOverflow = view.getUint32(startOffset + localSize, false);
    let guard = 0;
    while (nextOverflow !== 0 && copied < payloadSize && guard < 10000) {
      guard++;
      const ov = await this.readPage(nextOverflow);
      const ovView = new DataView(ov.buffer, ov.byteOffset, ov.byteLength);
      const take = Math.min(payloadSize - copied, U - 4);
      out.set(ov.subarray(4, 4 + take), copied);
      copied += take;
      nextOverflow = ovView.getUint32(0, false);
    }
    return out;
  }

  private async scanTableRows(
    rootPage: number,
    maxRows = 500,
  ): Promise<Array<{ rowid: bigint; values: SqlValue[] }>> {
    const results: Array<{ rowid: bigint; values: SqlValue[] }> = [];
    const stack: number[] = [rootPage];
    const visited = new Set<number>();

    while (stack.length > 0 && results.length < maxRows) {
      const pageNum = stack.pop()!;
      if (visited.has(pageNum)) continue;
      visited.add(pageNum);

      const page = await this.readPage(pageNum);
      const hdrOffset = pageNum === 1 ? 100 : 0;
      const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
      const pageType = page[hdrOffset];
      const cellCount = view.getUint16(hdrOffset + 3, false);

      if (pageType === 0x05) {
        const ptrBase = hdrOffset + 12;
        const rightMost = view.getUint32(hdrOffset + 8, false);
        stack.push(rightMost);
        for (let i = cellCount - 1; i >= 0; i--) {
          const cellOff = view.getUint16(ptrBase + i * 2, false);
          stack.push(view.getUint32(cellOff, false));
        }
      } else if (pageType === 0x0d) {
        const ptrBase = hdrOffset + 8;
        for (let i = 0; i < cellCount && results.length < maxRows; i++) {
          const cellOff = view.getUint16(ptrBase + i * 2, false);
          const pSize = readVarint(page, cellOff);
          const rId = readVarint(page, pSize.next);
          const payload = await this.readPayload(
            page,
            rId.next,
            Number(pSize.value),
            false,
          );
          results.push({
            rowid: BigInt.asIntN(64, rId.value),
            values: decodeRecord(payload, this.textDecoder),
          });
        }
      }
    }
    return results;
  }

  private async firstTableRow(
    rootPage: number,
  ): Promise<{ rowid: bigint; values: SqlValue[] } | null> {
    let pageNum = rootPage;
    for (let depth = 0; depth < 64; depth++) {
      const page = await this.readPage(pageNum);
      const hdrOffset = pageNum === 1 ? 100 : 0;
      const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
      const pageType = page[hdrOffset];
      const cellCount = view.getUint16(hdrOffset + 3, false);

      if (pageType === 0x05) {
        if (cellCount === 0) {
          pageNum = view.getUint32(hdrOffset + 8, false);
        } else {
          const cellOff = view.getUint16(hdrOffset + 12, false);
          pageNum = view.getUint32(cellOff, false);
        }
      } else if (pageType === 0x0d) {
        if (cellCount === 0) return null;
        const cellOff = view.getUint16(hdrOffset + 8, false);
        const pSize = readVarint(page, cellOff);
        const rId = readVarint(page, pSize.next);
        const payload = await this.readPayload(
          page,
          rId.next,
          Number(pSize.value),
          false,
        );
        return {
          rowid: BigInt.asIntN(64, rId.value),
          values: decodeRecord(payload, this.textDecoder),
        };
      } else if (pageType === 0x02 || pageType === 0x0a) {
        if (cellCount === 0) return null;
        const ptrBase = hdrOffset + (pageType === 0x02 ? 12 : 8);
        const cellOff = view.getUint16(ptrBase, false);
        const pStart = pageType === 0x02 ? cellOff + 4 : cellOff;
        const pSize = readVarint(page, pStart);
        const payload = await this.readPayload(
          page,
          pSize.next,
          Number(pSize.value),
          true,
        );
        return { rowid: 0n, values: decodeRecord(payload, this.textDecoder) };
      } else {
        return null;
      }
    }
    return null;
  }

  private async findTableRowByRowid(
    rootPage: number,
    targetRowid: bigint,
  ): Promise<SqlValue[] | null> {
    let pageNum = rootPage;
    for (let depth = 0; depth < 64; depth++) {
      const page = await this.readPage(pageNum);
      const hdrOffset = pageNum === 1 ? 100 : 0;
      const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
      const pageType = page[hdrOffset];
      const cellCount = view.getUint16(hdrOffset + 3, false);

      if (pageType === 0x05) {
        const ptrBase = hdrOffset + 12;
        let lo = 0;
        let hi = cellCount;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const cellOff = view.getUint16(ptrBase + mid * 2, false);
          const key = BigInt.asIntN(64, readVarint(page, cellOff + 4).value);
          if (targetRowid <= key) {
            hi = mid;
          } else {
            lo = mid + 1;
          }
        }
        if (lo < cellCount) {
          const cellOff = view.getUint16(ptrBase + lo * 2, false);
          pageNum = view.getUint32(cellOff, false);
        } else {
          pageNum = view.getUint32(hdrOffset + 8, false);
        }
      } else if (pageType === 0x0d) {
        const ptrBase = hdrOffset + 8;
        let lo = 0;
        let hi = cellCount - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const cellOff = view.getUint16(ptrBase + mid * 2, false);
          const pSize = readVarint(page, cellOff);
          const rId = readVarint(page, pSize.next);
          const key = BigInt.asIntN(64, rId.value);
          if (targetRowid === key) {
            const payload = await this.readPayload(
              page,
              rId.next,
              Number(pSize.value),
              false,
            );
            return decodeRecord(payload, this.textDecoder);
          }
          if (targetRowid < key) {
            hi = mid - 1;
          } else {
            lo = mid + 1;
          }
        }
        return null;
      } else {
        return null;
      }
    }
    return null;
  }

  private async findIndexRecord(
    rootPage: number,
    searchKey: SqlValue[],
    keyDesc: boolean[],
  ): Promise<SqlValue[] | null> {
    let pageNum = rootPage;
    for (let depth = 0; depth < 64; depth++) {
      const page = await this.readPage(pageNum);
      const hdrOffset = pageNum === 1 ? 100 : 0;
      const view = new DataView(page.buffer, page.byteOffset, page.byteLength);
      const pageType = page[hdrOffset];
      const cellCount = view.getUint16(hdrOffset + 3, false);

      if (pageType === 0x02) {
        const ptrBase = hdrOffset + 12;
        let lo = 0;
        let hi = cellCount;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          const cellOff = view.getUint16(ptrBase + mid * 2, false);
          const pSize = readVarint(page, cellOff + 4);
          const payload = await this.readPayload(
            page,
            pSize.next,
            Number(pSize.value),
            true,
          );
          const prefix = decodeRecord(
            payload,
            this.textDecoder,
            searchKey.length,
          );
          const cmp = compareKeyPrefix(prefix, searchKey, keyDesc);
          if (cmp === 0) {
            return decodeRecord(payload, this.textDecoder);
          }
          if (cmp > 0) {
            hi = mid;
          } else {
            lo = mid + 1;
          }
        }
        if (lo < cellCount) {
          const cellOff = view.getUint16(ptrBase + lo * 2, false);
          pageNum = view.getUint32(cellOff, false);
        } else {
          pageNum = view.getUint32(hdrOffset + 8, false);
        }
      } else if (pageType === 0x0a) {
        const ptrBase = hdrOffset + 8;
        let lo = 0;
        let hi = cellCount - 1;
        while (lo <= hi) {
          const mid = (lo + hi) >> 1;
          const cellOff = view.getUint16(ptrBase + mid * 2, false);
          const pSize = readVarint(page, cellOff);
          const payload = await this.readPayload(
            page,
            pSize.next,
            Number(pSize.value),
            true,
          );
          const prefix = decodeRecord(
            payload,
            this.textDecoder,
            searchKey.length,
          );
          const cmp = compareKeyPrefix(prefix, searchKey, keyDesc);
          if (cmp === 0) {
            return decodeRecord(payload, this.textDecoder);
          }
          if (cmp > 0) {
            hi = mid - 1;
          } else {
            lo = mid + 1;
          }
        }
        return null;
      } else {
        return null;
      }
    }
    return null;
  }

  private resolveStrategy(
    table: ParsedTable,
    indexes: ParsedIndex[],
    requiredCols: string[],
  ): LookupStrategy | null {
    const reqSet = requiredCols.map((c) => c.toLowerCase());
    if (table.withoutRowid) {
      const leading = table.primaryKeyCols.slice(0, reqSet.length);
      if (
        leading.length === reqSet.length &&
        reqSet.every((c) => leading.some((l) => l.name === c))
      ) {
        return {
          indexRoot: table.rootPage,
          indexCols: leading,
          isWithoutRowid: true,
          table,
        };
      }
    }
    for (const idx of indexes) {
      if (idx.tableName !== table.name) continue;
      if (idx.cols.length < reqSet.length) continue;
      const leading = idx.cols.slice(0, reqSet.length);
      if (reqSet.every((c) => leading.some((l) => l.name === c))) {
        return {
          indexRoot: idx.rootPage,
          indexCols: leading,
          isWithoutRowid: false,
          table,
        };
      }
    }
    return null;
  }

  private async lookupRow(
    strategy: LookupStrategy,
    keyByCol: Record<string, SqlValue>,
  ): Promise<SqlValue[] | null> {
    const searchKey = strategy.indexCols.map((c) => keyByCol[c.name] ?? null);
    const keyDesc = strategy.indexCols.map((c) => c.desc);
    const idxRecord = await this.findIndexRecord(
      strategy.indexRoot,
      searchKey,
      keyDesc,
    );
    if (!idxRecord) return null;
    if (strategy.isWithoutRowid) {
      return idxRecord;
    }
    const last = idxRecord[idxRecord.length - 1];
    if (typeof last !== "number" && typeof last !== "bigint") {
      return null;
    }
    return this.findTableRowByRowid(strategy.table.rootPage, BigInt(last));
  }

  private getColValue(
    table: ParsedTable,
    row: SqlValue[],
    colName: string,
  ): SqlValue {
    const idx = table.recordIndexByCol.get(colName.toLowerCase());
    if (idx === undefined) return null;
    return row[idx] ?? null;
  }

  private async init(): Promise<void> {
    const masterRows = await this.scanTableRows(1, 500);
    const tables = new Map<string, ParsedTable>();
    const indexes: ParsedIndex[] = [];

    for (const { values } of masterRows) {
      const type = String(values[0] ?? "").toLowerCase();
      const name = String(values[1] ?? "");
      const tblName = String(values[2] ?? "");
      const rootPage = Number(values[3] ?? 0);
      const sql = typeof values[4] === "string" ? values[4] : null;
      if (type === "table" && rootPage > 0 && sql) {
        tables.set(name.toLowerCase(), parseTableSchema(name, rootPage, sql));
      } else if (type === "index" && rootPage > 0 && sql) {
        const parsed = parseIndexSchema(name, tblName, rootPage, sql);
        if (parsed) indexes.push(parsed);
      }
    }

    // Resolve sqlite_autoindex_* entries whose SQL column is NULL
    for (const { values } of masterRows) {
      const type = String(values[0] ?? "").toLowerCase();
      const name = String(values[1] ?? "");
      const tblName = String(values[2] ?? "").toLowerCase();
      const rootPage = Number(values[3] ?? 0);
      const sql = values[4];
      if (type === "index" && rootPage > 0 && sql === null) {
        const table = tables.get(tblName);
        if (!table) continue;
        const m = name.match(/_(\d+)$/);
        const slotStr = m?.[1];
        const slot = slotStr ? Number.parseInt(slotStr, 10) - 1 : 0;
        const cols = table.autoIndexes[slot];
        if (cols && cols.length > 0) {
          indexes.push({
            name: name.toLowerCase(),
            tableName: tblName,
            rootPage,
            cols,
          });
        }
      }
    }

    // Build tile lookup plan
    const tilesTbl = tables.get("tiles");
    const mapTbl = tables.get("map");
    const imagesTbl = tables.get("images");
    const shallowTbl = tables.get("tiles_shallow");
    const dataTbl = tables.get("tiles_data");

    if (tilesTbl && tilesTbl.recordIndexByCol.has("tile_data")) {
      const strat = this.resolveStrategy(tilesTbl, indexes, [
        "zoom_level",
        "tile_column",
        "tile_row",
      ]);
      if (!strat) {
        throw new Error(
          "This .mbtiles file is missing a tile coordinate index on 'tiles'.",
        );
      }
      this.plan = {
        mode: "direct",
        tileLookup: strat,
        zCol: "zoom_level",
        xCol: "tile_column",
        yCol: "tile_row",
        dataCol: "tile_data",
      };
    } else if (mapTbl && imagesTbl) {
      const mapStrat = this.resolveStrategy(mapTbl, indexes, [
        "zoom_level",
        "tile_column",
        "tile_row",
      ]);
      if (!mapStrat) {
        throw new Error(
          "This .mbtiles file is missing a tile coordinate index on 'map'.",
        );
      }
      const imagesByRowid = imagesTbl.rowidAliasCol === "tile_id";
      const imgStrat = imagesByRowid
        ? undefined
        : this.resolveStrategy(imagesTbl, indexes, ["tile_id"]);
      if (!imagesByRowid && !imgStrat) {
        throw new Error(
          "This .mbtiles file is missing a 'tile_id' index on 'images'.",
        );
      }
      this.plan = {
        mode: "joined",
        mapLookup: mapStrat,
        imagesTable: imagesTbl,
        imagesLookup: imgStrat ?? undefined,
        imagesByRowid,
        mapIdCol: "tile_id",
        imageDataCol: "tile_data",
        zCol: "zoom_level",
        xCol: "tile_column",
        yCol: "tile_row",
      };
    } else if (shallowTbl && dataTbl) {
      const mapStrat = this.resolveStrategy(shallowTbl, indexes, [
        "zoom_level",
        "tile_column",
        "tile_row",
      ]);
      if (!mapStrat) {
        throw new Error(
          "This .mbtiles file is missing a tile coordinate index on 'tiles_shallow'.",
        );
      }
      const imagesByRowid = dataTbl.rowidAliasCol === "tile_data_id";
      const imgStrat = imagesByRowid
        ? undefined
        : this.resolveStrategy(dataTbl, indexes, ["tile_data_id"]);
      if (!imagesByRowid && !imgStrat) {
        throw new Error(
          "This .mbtiles file is missing a 'tile_data_id' index on 'tiles_data'.",
        );
      }
      this.plan = {
        mode: "joined",
        mapLookup: mapStrat,
        imagesTable: dataTbl,
        imagesLookup: imgStrat ?? undefined,
        imagesByRowid,
        mapIdCol: "tile_data_id",
        imageDataCol: "tile_data",
        zCol: "zoom_level",
        xCol: "tile_column",
        yCol: "tile_row",
      };
    } else {
      throw new Error(
        "Unrecognized .mbtiles schema (expected tiles, map+images, or tiles_shallow+tiles_data).",
      );
    }

    // Read metadata table
    const rawMeta: Record<string, string> = {};
    const metaTbl = tables.get("metadata");
    if (metaTbl) {
      const rows = await this.scanTableRows(metaTbl.rootPage, 500);
      for (const { values } of rows) {
        const k = values[0];
        const v = values[1];
        if (typeof k === "string" && v !== null && v !== undefined) {
          rawMeta[k.toLowerCase()] = String(v);
        }
      }
    }

    let format = (rawMeta.format ?? "").toLowerCase().trim();
    if (!format) {
      const sampleTable =
        this.plan.mode === "direct"
          ? this.plan.tileLookup.table
          : this.plan.imagesTable;
      const sampleDataCol =
        this.plan.mode === "direct"
          ? this.plan.dataCol
          : this.plan.imageDataCol;
      const sampleRow = await this.firstTableRow(sampleTable.rootPage);
      const blob = sampleRow
        ? this.getColValue(sampleTable, sampleRow.values, sampleDataCol)
        : null;
      if (blob instanceof Uint8Array) {
        format = sniffImageFormat(blob) ?? "pbf";
      } else {
        format = "pbf";
      }
    }

    const kind: MbtilesKind =
      format === "pbf" || format === "mvt" ? "vector" : "raster";

    this.metadata = {
      name: rawMeta.name,
      format,
      kind,
      minzoom: toIntOrUndefined(rawMeta.minzoom),
      maxzoom: toIntOrUndefined(rawMeta.maxzoom),
      bounds: parseBounds(rawMeta.bounds),
      center: parseCenter(rawMeta.center),
      raw: rawMeta,
    };
  }

  /** Fetch tile using XYZ coordinates (converts Y to MBTiles TMS tile_row). */
  async getTile(z: number, x: number, y: number): Promise<Uint8Array | null> {
    const tmsY = 2 ** z - 1 - y;
    if (this.plan.mode === "direct") {
      const row = await this.lookupRow(this.plan.tileLookup, {
        [this.plan.zCol]: z,
        [this.plan.xCol]: x,
        [this.plan.yCol]: tmsY,
      });
      if (!row) return null;
      const val = this.getColValue(
        this.plan.tileLookup.table,
        row,
        this.plan.dataCol,
      );
      return val instanceof Uint8Array ? val : null;
    }

    const mapRow = await this.lookupRow(this.plan.mapLookup, {
      [this.plan.zCol]: z,
      [this.plan.xCol]: x,
      [this.plan.yCol]: tmsY,
    });
    if (!mapRow) return null;
    const tileId = this.getColValue(
      this.plan.mapLookup.table,
      mapRow,
      this.plan.mapIdCol,
    );
    if (tileId === null) return null;

    let imgRow: SqlValue[] | null = null;
    if (this.plan.imagesByRowid) {
      if (typeof tileId === "number" || typeof tileId === "bigint") {
        imgRow = await this.findTableRowByRowid(
          this.plan.imagesTable.rootPage,
          BigInt(tileId),
        );
      }
    } else if (this.plan.imagesLookup) {
      const firstCol = this.plan.imagesLookup.indexCols[0];
      if (!firstCol) return null;
      imgRow = await this.lookupRow(this.plan.imagesLookup, {
        [firstCol.name]: tileId,
      });
    }
    if (!imgRow) return null;
    const val = this.getColValue(
      this.plan.imagesTable,
      imgRow,
      this.plan.imageDataCol,
    );
    return val instanceof Uint8Array ? val : null;
  }
}

function compareKeyPrefix(
  rowValues: SqlValue[],
  searchKey: SqlValue[],
  keyDesc: boolean[],
): number {
  for (let i = 0; i < searchKey.length; i++) {
    const cmp = compareSqlValues(rowValues[i] ?? null, searchKey[i] ?? null);
    if (cmp !== 0) {
      return keyDesc[i] ? -cmp : cmp;
    }
  }
  return 0;
}
