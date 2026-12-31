export const FLAG_BOLD = 0x01;
export const FLAG_DIM = 0x02;
export const FLAG_ITALIC = 0x04;
export const FLAG_UNDERLINE = 0x08;
export const FLAG_BLINK = 0x10;
export const FLAG_INVERSE = 0x20;
export const FLAG_HIDDEN = 0x40;
export const FLAG_STRIKE = 0x80;

export const DEFAULT_FG = '#d7e3f4';
export const DEFAULT_BG = '#070b12';

const BASE_PALETTE = [
  '#1b1f27', '#ff5f56', '#5af78e', '#f3f99d', '#57c7ff', '#ff6ac1', '#9aedfe', '#f1f1f0',
  '#686868', '#ff6e67', '#5ff967', '#fefd96', '#5fd7ff', '#ff77ff', '#c9c9c9', '#ffffff',
];

const colorCache = new Array(256);
for (let i = 0; i < 16; i += 1) colorCache[i] = BASE_PALETTE[i];
const CUBE_LEVELS = [0, 95, 135, 175, 215, 255];
for (let i = 16; i < 232; i += 1) {
  const n = i - 16;
  const r = CUBE_LEVELS[Math.floor(n / 36) % 6];
  const g = CUBE_LEVELS[Math.floor(n / 6) % 6];
  const b = CUBE_LEVELS[n % 6];
  colorCache[i] = `rgb(${r},${g},${b})`;
}
for (let i = 232; i < 256; i += 1) {
  const v = 8 + (i - 232) * 10;
  colorCache[i] = `rgb(${v},${v},${v})`;
}

export function paletteColor(index) {
  const n = Math.max(0, Math.min(255, Number(index) || 0));
  return colorCache[n];
}

const BLANK = Object.freeze({ ch: ' ', width: 1, fg: null, bg: null, flags: 0 });
const CONT = Object.freeze({ ch: '', width: 0, fg: null, bg: null, flags: 0, cont: true });
const DEFAULT_ATTRS = Object.freeze({ fg: null, bg: null, flags: 0 });

function isCombining(cp) {
  return (
    (cp >= 0x0300 && cp <= 0x036f) ||
    (cp >= 0x0483 && cp <= 0x0489) ||
    (cp >= 0x0591 && cp <= 0x05bd) ||
    (cp >= 0x0610 && cp <= 0x061a) ||
    (cp >= 0x064b && cp <= 0x065f) ||
    (cp >= 0x0670 && cp <= 0x0670) ||
    (cp >= 0x06d6 && cp <= 0x06ed) ||
    (cp >= 0x0711 && cp <= 0x0711) ||
    (cp >= 0x0730 && cp <= 0x074a) ||
    (cp >= 0x07a6 && cp <= 0x07b0) ||
    (cp >= 0x07eb && cp <= 0x07f3) ||
    (cp >= 0x0816 && cp <= 0x082d) ||
    (cp >= 0x0859 && cp <= 0x085b) ||
    (cp >= 0x08d3 && cp <= 0x0903) ||
    (cp >= 0x093a && cp <= 0x094f) ||
    (cp >= 0x0951 && cp <= 0x0957) ||
    (cp >= 0x0962 && cp <= 0x0963) ||
    (cp >= 0x0981 && cp <= 0x0983) ||
    (cp >= 0x09bc && cp <= 0x09cd) ||
    (cp >= 0x0a01 && cp <= 0x0a03) ||
    (cp >= 0x0a3c && cp <= 0x0a51) ||
    (cp >= 0x0b01 && cp <= 0x0b03) ||
    (cp >= 0x0b3c && cp <= 0x0b57) ||
    (cp >= 0x0c00 && cp <= 0x0c04) ||
    (cp >= 0x0c3e && cp <= 0x0c56) ||
    (cp >= 0x0d00 && cp <= 0x0d03) ||
    (cp >= 0x0d3b && cp <= 0x0d4e) ||
    (cp >= 0x0e31 && cp <= 0x0e31) ||
    (cp >= 0x0e34 && cp <= 0x0e3a) ||
    (cp >= 0x0e47 && cp <= 0x0e4e) ||
    (cp >= 0x0eb1 && cp <= 0x0eb1) ||
    (cp >= 0x0eb4 && cp <= 0x0ebc) ||
    (cp >= 0x0ec8 && cp <= 0x0ecd) ||
    (cp >= 0x0f18 && cp <= 0x0f19) ||
    (cp >= 0x0f35 && cp <= 0x0f39) ||
    (cp >= 0x0f71 && cp <= 0x0f84) ||
    (cp >= 0x0f86 && cp <= 0x0f87) ||
    (cp >= 0x0f8d && cp <= 0x0fbc) ||
    (cp >= 0x102d && cp <= 0x103e) ||
    (cp >= 0x1058 && cp <= 0x1059) ||
    (cp >= 0x135d && cp <= 0x135f) ||
    (cp >= 0x1712 && cp <= 0x1714) ||
    (cp >= 0x1732 && cp <= 0x1734) ||
    (cp >= 0x1752 && cp <= 0x1753) ||
    (cp >= 0x1772 && cp <= 0x1773) ||
    (cp >= 0x17b4 && cp <= 0x17d3) ||
    (cp >= 0x180b && cp <= 0x180d) ||
    (cp >= 0x1885 && cp <= 0x1886) ||
    (cp >= 0x18a9 && cp <= 0x18a9) ||
    (cp >= 0x1a17 && cp <= 0x1a1b) ||
    (cp >= 0x1ab0 && cp <= 0x1aff) ||
    (cp >= 0x1b00 && cp <= 0x1b04) ||
    (cp >= 0x1dc0 && cp <= 0x1dff) ||
    (cp >= 0x200b && cp <= 0x200f) ||
    (cp >= 0x202a && cp <= 0x202e) ||
    (cp >= 0x2060 && cp <= 0x206f) ||
    (cp >= 0x20d0 && cp <= 0x20ff) ||
    (cp >= 0x2cef && cp <= 0x2cf1) ||
    (cp >= 0x2d7f && cp <= 0x2d7f) ||
    (cp >= 0x2de0 && cp <= 0x2dff) ||
    (cp >= 0x302a && cp <= 0x302f) ||
    (cp >= 0x3099 && cp <= 0x309a) ||
    (cp >= 0xa66f && cp <= 0xa672) ||
    (cp >= 0xa674 && cp <= 0xa67d) ||
    (cp >= 0xa69e && cp <= 0xa69f) ||
    (cp >= 0xa6f0 && cp <= 0xa6f1) ||
    (cp >= 0xa802 && cp <= 0xa802) ||
    (cp >= 0xa806 && cp <= 0xa806) ||
    (cp >= 0xa80b && cp <= 0xa80b) ||
    (cp >= 0xa825 && cp <= 0xa826) ||
    (cp >= 0xa8c4 && cp <= 0xa8c5) ||
    (cp >= 0xa8e0 && cp <= 0xa8f1) ||
    (cp >= 0xa926 && cp <= 0xa92d) ||
    (cp >= 0xa947 && cp <= 0xa953) ||
    (cp >= 0xa980 && cp <= 0xa983) ||
    (cp >= 0xa9b3 && cp <= 0xa9c0) ||
    (cp >= 0xaa29 && cp <= 0xaa36) ||
    (cp >= 0xaa43 && cp <= 0xaa4c) ||
    (cp >= 0xaaec && cp <= 0xaaef) ||
    (cp >= 0xaaf6 && cp <= 0xaaf6) ||
    (cp >= 0xabe3 && cp <= 0xabea) ||
    (cp >= 0xabec && cp <= 0xabed) ||
    (cp >= 0xfb1e && cp <= 0xfb1e) ||
    (cp >= 0xfe00 && cp <= 0xfe0f) ||
    (cp >= 0xfe20 && cp <= 0xfe2f) ||
    (cp >= 0xfeff && cp <= 0xfeff) ||
    (cp >= 0xfff9 && cp <= 0xfffb) ||
    (cp >= 0x101fd && cp <= 0x101fd) ||
    (cp >= 0x102e0 && cp <= 0x102e0) ||
    (cp >= 0x1d167 && cp <= 0x1d1ad) ||
    (cp >= 0x1d242 && cp <= 0x1d244) ||
    (cp >= 0x1da00 && cp <= 0x1da36) ||
    (cp >= 0x1da3b && cp <= 0x1da6c) ||
    (cp >= 0x1e8d0 && cp <= 0x1e8d6) ||
    (cp >= 0xe0100 && cp <= 0xe01ef)
  );
}

function isWide(cp) {
  return (
    cp >= 0x1100 &&
    (cp <= 0x115f ||
      cp === 0x2329 ||
      cp === 0x232a ||
      (cp >= 0x2e80 && cp <= 0x303e) ||
      (cp >= 0x3040 && cp <= 0x33ff) ||
      (cp >= 0x3400 && cp <= 0x4dbf) ||
      (cp >= 0x4e00 && cp <= 0xa4cf) ||
      (cp >= 0xa960 && cp <= 0xa97f) ||
      (cp >= 0xac00 && cp <= 0xd7a3) ||
      (cp >= 0xf900 && cp <= 0xfaff) ||
      (cp >= 0xfe10 && cp <= 0xfe19) ||
      (cp >= 0xfe30 && cp <= 0xfe6f) ||
      (cp >= 0xff00 && cp <= 0xff60) ||
      (cp >= 0xffe0 && cp <= 0xffe6) ||
      (cp >= 0x1f300 && cp <= 0x1f64f) ||
      (cp >= 0x1f680 && cp <= 0x1f6ff) ||
      (cp >= 0x1f900 && cp <= 0x1f9ff) ||
      (cp >= 0x1fa70 && cp <= 0x1faff) ||
      (cp >= 0x20000 && cp <= 0x3fffd))
  );
}

function charWidth(cp) {
  if (cp === 0) return 0;
  if (cp < 32 || (cp >= 0x7f && cp < 0xa0)) return 0;
  if (cp === 0xad) return 0;
  if (isCombining(cp)) return 0;
  if (isWide(cp)) return 2;
  return 1;
}

function parseGroups(str) {
  if (!str) return [];
  const groups = [];
  for (const part of str.split(';')) {
    const sub = [];
    for (const piece of part.split(':')) {
      if (piece === '') {
        sub.push(null);
      } else {
        const value = Number.parseInt(piece, 10);
        sub.push(Number.isFinite(value) ? value : null);
      }
    }
    groups.push(sub);
  }
  return groups;
}

function sanitizeTitle(text) {
  return String(text || '')
    .replace(/[\x00-\x1f\x7f]/g, ' ')
    .trim()
    .slice(0, 200);
}

export class TerminalEmulator {
  constructor({
    cols = 80,
    rows = 24,
    scrollback = 1500,
    onResponse = null,
    onTitle = null,
    onBell = null,
    onScrollbackPush = null,
    onScrollbackClear = null,
  } = {}) {
    this.cols = Math.max(2, Math.floor(cols));
    this.rows = Math.max(1, Math.floor(rows));
    this.maxHistory = scrollback;
    this.onResponse = onResponse;
    this.onTitle = onTitle;
    this.onBell = onBell;
    this.onScrollbackPush = onScrollbackPush;
    this.onScrollbackClear = onScrollbackClear;
    this.bgBlankCache = new Map();
    this.reset();
  }

  reset() {
    this.history = [];
    this.screen = [];
    this.altBuffer = null;
    this.mainState = null;
    this.cursor = { row: 0, col: 0 };
    this.savedCursor = null;
    this.attrs = { ...DEFAULT_ATTRS };
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
    this.modes = {
      autoWrap: true,
      origin: false,
      insert: false,
      newline: false,
      cursorVisible: true,
      appCursor: false,
      appKeypad: false,
      bracketedPaste: false,
      focusReporting: false,
      mouseMode: 0,
      mouseEncoding: 0,
      reverseVideo: false,
      cursorBlink: true,
      cursorStyle: 'block',
    };
    this.wrapPending = false;
    this.lastPrinted = null;
    this.state = 'normal';
    this.csiBuffer = '';
    this.oscBuffer = '';
    this.oscOverflow = false;
    this.tabStops = new Set();
    for (let col = 8; col < this.cols; col += 8) this.tabStops.add(col);
    for (let row = 0; row < this.rows; row += 1) this.screen.push(this.createLine(this.cols));
  }

  blankFor(bg = null) {
    if (bg == null) return BLANK;
    let blank = this.bgBlankCache.get(bg);
    if (!blank) {
      blank = Object.freeze({ ch: ' ', width: 1, fg: null, bg, flags: 0 });
      this.bgBlankCache.set(bg, blank);
    }
    return blank;
  }

  createLine(cols = this.cols, bg = null) {
    return { cells: new Array(cols).fill(this.blankFor(bg)), wrapped: false };
  }

  activeLines() {
    return this.altBuffer ? this.altBuffer.lines : this.screen;
  }

  lineAt(row) {
    const lines = this.activeLines();
    return lines[row];
  }

  cursorCell() {
    const line = this.lineAt(this.cursor.row);
    if (!line) return BLANK;
    return line.cells[this.cursor.col] || BLANK;
  }

  isCursorOnContinuation(row = this.cursor.row, col = this.cursor.col) {
    const line = this.lineAt(row);
    const cell = line?.cells[col];
    return Boolean(cell && cell.width === 0 && cell.cont);
  }

  normalizeCol(row, col) {
    let next = Math.max(0, Math.min(this.cols - 1, col));
    const line = this.lineAt(row);
    if (line && col > 0) {
      const cell = line.cells[next];
      if (cell && cell.width === 0 && cell.cont) next -= 1;
    }
    return next;
  }

  sanitizeLine(line, cols = this.cols) {
    const cells = line.cells;
    for (let c = 0; c < cols; c += 1) {
      const cell = cells[c];
      if (!cell) {
        cells[c] = BLANK;
        continue;
      }
      if (cell.width === 0 && cell.cont) {
        if (c === 0 || !cells[c - 1] || cells[c - 1].width !== 2) {
          cells[c] = BLANK;
        }
      } else if (cell.width === 2) {
        if (c + 1 >= cols) {
          cells[c] = BLANK;
        } else {
          const next = cells[c + 1];
          if (!next || !(next.width === 0 && next.cont)) {
            cells[c + 1] = CONT;
          }
        }
      }
    }
    if (cells.length > cols) cells.length = cols;
    while (cells.length < cols) cells.push(BLANK);
  }

  sanitizeAll() {
    for (const line of this.history) this.sanitizeLine(line, this.cols);
    for (const line of this.screen) this.sanitizeLine(line, this.cols);
    if (this.altBuffer) {
      for (const line of this.altBuffer.lines) this.sanitizeLine(line, this.cols);
    }
  }

  respond(text) {
    if (typeof this.onResponse === 'function') this.onResponse(text);
  }

  feed(data) {
    if (typeof data !== 'string' || !data) return;
    for (const ch of data) this.consume(ch);
  }

  consume(ch) {
    const cp = ch.codePointAt(0);

    if (this.state === 'normal') {
      if (ch === '\x1b') {
        this.state = 'escape';
        return;
      }
      if (cp === 0x9b) {
        this.state = 'csi';
        this.csiBuffer = '';
        return;
      }
      if (cp === 0x9d) {
        this.state = 'osc';
        this.oscBuffer = '';
        this.oscOverflow = false;
        return;
      }
      if (cp < 0x20) {
        this.handleControl(cp);
        return;
      }
      if (cp === 0x7f) return;
      this.print(ch, charWidth(cp));
      return;
    }

    if (this.state === 'escape') {
      this.handleEscape(ch, cp);
      return;
    }

    if (this.state === 'charset' || this.state === 'hash') {
      this.state = 'normal';
      return;
    }

    if (this.state === 'csi') {
      if (cp >= 0x40 && cp <= 0x7e) {
        const final = ch;
        const raw = this.csiBuffer;
        this.state = 'normal';
        this.csiBuffer = '';
        this.dispatchCsi(raw, final);
        return;
      }
      if (cp >= 0x20 && cp <= 0x3f) {
        if (this.csiBuffer.length < 512) this.csiBuffer += ch;
        return;
      }
      if (ch === '\x1b') {
        this.state = 'escape';
        this.csiBuffer = '';
        return;
      }
      if (cp < 0x20) {
        this.handleControl(cp);
        return;
      }
      this.state = 'normal';
      return;
    }

    if (this.state === 'osc') {
      if (ch === '\x07') {
        this.finishOsc();
        this.state = 'normal';
        return;
      }
      if (ch === '\x1b') {
        this.state = 'osc-esc';
        return;
      }
      if (!this.oscOverflow) {
        if (this.oscBuffer.length >= 4096) {
          this.oscOverflow = true;
          this.oscBuffer = '';
        } else {
          this.oscBuffer += ch;
        }
      }
      return;
    }

    if (this.state === 'osc-esc') {
      if (ch === '\\') {
        this.finishOsc();
        this.state = 'normal';
      } else if (ch === '\x1b') {
        this.state = 'osc-esc';
      } else {
        this.state = 'osc';
      }
      return;
    }

    if (this.state === 'string') {
      if (ch === '\x1b') this.state = 'string-esc';
      return;
    }

    if (this.state === 'string-esc') {
      if (ch === '\\') this.state = 'normal';
      else if (ch !== '\x1b') this.state = 'string';
    }
  }

  handleControl(cp) {
    switch (cp) {
      case 0x07:
        if (typeof this.onBell === 'function') this.onBell();
        break;
      case 0x08:
        this.cursorLeft(1);
        break;
      case 0x09:
        this.tabForward(1);
        break;
      case 0x0a:
      case 0x0b:
      case 0x0c:
        this.lineFeed();
        if (this.modes.newline) this.cursor.col = 0;
        break;
      case 0x0d:
        this.cursor.col = 0;
        this.wrapPending = false;
        break;
      case 0x0e:
      case 0x0f:
        break;
      default:
        break;
    }
  }

  handleEscape(ch, cp) {
    this.state = 'normal';
    switch (ch) {
      case '[':
        this.state = 'csi';
        this.csiBuffer = '';
        break;
      case ']':
        this.state = 'osc';
        this.oscBuffer = '';
        this.oscOverflow = false;
        break;
      case 'P':
      case '^':
      case '_':
      case 'X':
        this.state = 'string';
        break;
      case '(':
      case ')':
      case '*':
      case '+':
      case '-':
      case '.':
      case '/':
        this.state = 'charset';
        break;
      case '#':
        this.state = 'hash';
        break;
      case '\\':
        break;
      case '7':
        this.saveCursor();
        break;
      case '8':
        this.restoreCursor();
        break;
      case 'D':
        this.index();
        break;
      case 'E':
        this.cursor.col = 0;
        this.wrapPending = false;
        this.index();
        break;
      case 'M':
        this.reverseIndex();
        break;
      case 'H':
        this.tabStops.add(this.cursor.col);
        break;
      case 'c':
        this.reset();
        break;
      case '=':
        this.modes.appKeypad = true;
        break;
      case '>':
        this.modes.appKeypad = false;
        break;
      case 'Z':
        this.respond('\x1b[?62;1;2;6;7;8;9;15;18;21;22c');
        break;
      case '\x1b':
        this.state = 'escape';
        break;
      default:
        if (cp < 0x20) this.handleControl(cp);
        break;
    }
  }

  finishOsc() {
    if (this.oscOverflow) return;
    const raw = this.oscBuffer;
    this.oscBuffer = '';
    const sep = raw.indexOf(';');
    const code = sep >= 0 ? raw.slice(0, sep) : raw;
    const rest = sep >= 0 ? raw.slice(sep + 1) : '';
    if ((code === '0' || code === '1' || code === '2') && typeof this.onTitle === 'function') {
      const title = sanitizeTitle(rest);
      if (title) this.onTitle(title);
    }
  }

  dispatchCsi(raw, final) {
    let privateMark = '';
    let rest = raw;
    if (rest && '?>=!'.includes(rest[0])) {
      privateMark = rest[0];
      rest = rest.slice(1);
    }
    let intermediate = '';
    let paramPart = '';
    for (const ch of rest) {
      const code = ch.charCodeAt(0);
      if (code >= 0x20 && code <= 0x2f) intermediate += ch;
      else paramPart += ch;
    }
    const groups = parseGroups(paramPart);
    const valueAt = (index, fallback = 0) => {
      const group = groups[index];
      if (!group || group[0] == null) return fallback;
      return group[0];
    };
    const countAt = (index, fallback = 1) => {
      const value = valueAt(index, fallback);
      return value > 0 ? value : fallback;
    };

    switch (final) {
      case '@':
        this.insertChars(countAt(0));
        break;
      case 'A':
        this.cursorUp(countAt(0));
        break;
      case 'B':
        this.cursorDown(countAt(0));
        break;
      case 'C':
        this.cursorRight(countAt(0));
        break;
      case 'D':
        this.cursorLeft(countAt(0));
        break;
      case 'E':
        this.cursorDown(countAt(0));
        this.cursor.col = 0;
        break;
      case 'F':
        this.cursorUp(countAt(0));
        this.cursor.col = 0;
        break;
      case 'G':
        this.setColumn(countAt(0));
        break;
      case 'H':
      case 'f':
        this.setCursorPosition(countAt(0, 1), countAt(1, 1));
        break;
      case 'I':
        this.tabForward(countAt(0));
        break;
      case 'J':
        this.eraseDisplay(valueAt(0, 0));
        break;
      case 'K':
        this.eraseLine(valueAt(0, 0));
        break;
      case 'L':
        this.insertLines(countAt(0));
        break;
      case 'M':
        this.deleteLines(countAt(0));
        break;
      case 'P':
        this.deleteChars(countAt(0));
        break;
      case 'S':
        this.scrollUp(countAt(0), true);
        break;
      case 'T':
        this.scrollDown(countAt(0));
        break;
      case 'X':
        this.eraseChars(countAt(0));
        break;
      case 'Z':
        this.tabBackward(countAt(0));
        break;
      case 'b':
        if (this.lastPrinted) {
          const count = Math.min(countAt(0), 4096);
          for (let i = 0; i < count; i += 1) {
            this.print(this.lastPrinted.ch, this.lastPrinted.width);
          }
        }
        break;
      case 'c':
        if (privateMark === '>') this.respond('\x1b[>0;276;0c');
        else if (privateMark === '=') this.respond('\x1b[?1;2c');
        else this.respond('\x1b[?62;1;2;6;7;8;9;15;18;21;22c');
        break;
      case 'd':
        this.setRow(countAt(0));
        break;
      case 'e':
        this.cursorDown(countAt(0));
        break;
      case 'g':
        this.clearTabStops(valueAt(0, 0));
        break;
      case 'h':
      case 'l':
        this.setModes(groups, privateMark, final === 'h');
        break;
      case 'm':
        this.setGraphicRendition(groups, privateMark);
        break;
      case 'n':
        if (privateMark === '') this.deviceStatusReport(valueAt(0, 0));
        else if (privateMark === '?' && valueAt(0, 0) === 6) {
          const row = this.modes.origin ? this.cursor.row - this.scrollTop + 1 : this.cursor.row + 1;
          const col = this.cursor.col + 1;
          this.respond(`\x1b[?${Math.max(1, row)};${Math.max(1, col)}R`);
        }
        break;
      case 'q':
        if (intermediate.includes(' ') && privateMark === '') {
          this.setCursorStyle(valueAt(0, 0));
        }
        break;
      case 'r':
        if (privateMark === '') {
          const top = countAt(0, 1);
          const bottom = groups[1] && groups[1][0] != null ? groups[1][0] : this.rows;
          this.setScrollRegion(top, bottom);
        }
        break;
      case 's':
        if (privateMark === '') this.saveCursor();
        break;
      case 'u':
        if (privateMark === '') this.restoreCursor();
        break;
      case 't':
        break;
      case 'p':
        if (intermediate === '!') this.softReset();
        break;
      default:
        break;
    }
  }

  setGraphicRendition(groups, privateMark) {
    if (privateMark) return;
    const params = groups.length ? groups : [[0]];
    const setFg = (value) => {
      this.attrs = { ...this.attrs, fg: value };
    };
    const setBg = (value) => {
      this.attrs = { ...this.attrs, bg: value };
    };
    const setFlag = (flag, enable) => {
      const next = enable ? this.attrs.flags | flag : this.attrs.flags & ~flag;
      this.attrs = { ...this.attrs, flags: next };
    };
    let i = 0;
    while (i < params.length) {
      const group = params[i];
      const code = group[0] == null ? 0 : group[0];
      if (code === 0) {
        this.attrs = { ...DEFAULT_ATTRS };
      } else if (code === 1) {
        setFlag(FLAG_BOLD, true);
      } else if (code === 2) {
        setFlag(FLAG_DIM, true);
      } else if (code === 3) {
        setFlag(FLAG_ITALIC, true);
      } else if (code === 4) {
        const sub = group[1];
        setFlag(FLAG_UNDERLINE, sub !== 0);
      } else if (code === 5 || code === 6) {
        setFlag(FLAG_BLINK, true);
      } else if (code === 7) {
        setFlag(FLAG_INVERSE, true);
      } else if (code === 8) {
        setFlag(FLAG_HIDDEN, true);
      } else if (code === 9) {
        setFlag(FLAG_STRIKE, true);
      } else if (code === 21) {
        setFlag(FLAG_UNDERLINE, true);
      } else if (code === 22) {
        setFlag(FLAG_BOLD, false);
        setFlag(FLAG_DIM, false);
      } else if (code === 23) {
        setFlag(FLAG_ITALIC, false);
      } else if (code === 24) {
        setFlag(FLAG_UNDERLINE, false);
      } else if (code === 25) {
        setFlag(FLAG_BLINK, false);
      } else if (code === 27) {
        setFlag(FLAG_INVERSE, false);
      } else if (code === 28) {
        setFlag(FLAG_HIDDEN, false);
      } else if (code === 29) {
        setFlag(FLAG_STRIKE, false);
      } else if (code >= 30 && code <= 37) {
        setFg(code - 30);
      } else if (code === 39) {
        setFg(null);
      } else if (code >= 40 && code <= 47) {
        setBg(code - 40);
      } else if (code === 49) {
        setBg(null);
      } else if (code >= 90 && code <= 97) {
        setFg(code - 90 + 8);
      } else if (code >= 100 && code <= 107) {
        setBg(code - 100 + 8);
      } else if (code === 38 || code === 48) {
        const isFg = code === 38;
        const apply = (value) => {
          if (isFg) setFg(value);
          else setBg(value);
        };
        if (group.length > 1) {
          const mode = group[1];
          if (mode === 5 && group.length >= 3) {
            apply(Math.max(0, Math.min(255, group[2] == null ? 0 : group[2])));
          } else if (mode === 2 && group.length >= 5) {
            const offset = group.length >= 6 ? 3 : 2;
            const rgb = [
              group[offset] ?? 0,
              group[offset + 1] ?? 0,
              group[offset + 2] ?? 0,
            ].map((value) => Math.max(0, Math.min(255, value)));
            apply(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
          }
        } else {
          const mode = params[i + 1]?.[0];
          if (mode === 5) {
            const index = params[i + 2]?.[0];
            apply(Math.max(0, Math.min(255, index == null ? 0 : index)));
            i += 2;
          } else if (mode === 2) {
            const r = params[i + 2]?.[0];
            const g = params[i + 3]?.[0];
            const b = params[i + 4]?.[0];
            if (r != null && g != null && b != null) {
              const rgb = [r, g, b].map((value) => Math.max(0, Math.min(255, value)));
              apply(`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`);
            }
            i += 4;
          }
        }
      } else if (code === 58) {
        if (group.length > 1) {
          /* underline color ignored */
        } else {
          const mode = params[i + 1]?.[0];
          if (mode === 5) i += 2;
          else if (mode === 2) i += 4;
        }
      }
      i += 1;
    }
  }

  setModes(groups, privateMark, enable) {
    if (privateMark === '?') {
      for (const group of groups) {
        const code = group[0] == null ? 0 : group[0];
        this.setPrivateMode(code, enable);
      }
      return;
    }
    if (privateMark) return;
    for (const group of groups) {
      const code = group[0] == null ? 0 : group[0];
      if (code === 4) this.modes.insert = enable;
      else if (code === 20) this.modes.newline = enable;
    }
  }

  setPrivateMode(code, enable) {
    switch (code) {
      case 1:
        this.modes.appCursor = enable;
        break;
      case 5:
        this.modes.reverseVideo = enable;
        break;
      case 6:
        this.modes.origin = enable;
        this.cursor.row = enable ? this.scrollTop : 0;
        this.cursor.col = 0;
        this.wrapPending = false;
        break;
      case 7:
        this.modes.autoWrap = enable;
        if (!enable) this.wrapPending = false;
        break;
      case 12:
        this.modes.cursorBlink = enable;
        break;
      case 25:
        this.modes.cursorVisible = enable;
        break;
      case 47:
        if (enable) this.enterAlt(false);
        else this.leaveAlt();
        break;
      case 1047:
        if (enable) this.enterAlt(false);
        else this.leaveAlt();
        break;
      case 1048:
        if (enable) this.saveCursor();
        else this.restoreCursor();
        break;
      case 1049:
        if (enable) this.enterAlt(true);
        else this.leaveAlt();
        break;
      case 1000:
        if (enable) this.modes.mouseMode = 1000;
        else if (this.modes.mouseMode === 1000) this.modes.mouseMode = 0;
        break;
      case 1002:
        if (enable) this.modes.mouseMode = 1002;
        else if (this.modes.mouseMode === 1002) this.modes.mouseMode = 0;
        break;
      case 1003:
        if (enable) this.modes.mouseMode = 1003;
        else if (this.modes.mouseMode === 1003) this.modes.mouseMode = 0;
        break;
      case 1004:
        this.modes.focusReporting = enable;
        break;
      case 1005:
        this.modes.mouseEncoding = enable ? 1005 : this.modes.mouseEncoding === 1005 ? 0 : this.modes.mouseEncoding;
        break;
      case 1006:
        this.modes.mouseEncoding = enable ? 1006 : this.modes.mouseEncoding === 1006 ? 0 : this.modes.mouseEncoding;
        break;
      case 1015:
        this.modes.mouseEncoding = enable ? 1015 : this.modes.mouseEncoding === 1015 ? 0 : this.modes.mouseEncoding;
        break;
      case 2004:
        this.modes.bracketedPaste = enable;
        break;
      default:
        break;
    }
  }

  deviceStatusReport(code) {
    if (code === 5) {
      this.respond('\x1b[0n');
    } else if (code === 6) {
      const row = this.modes.origin ? this.cursor.row - this.scrollTop + 1 : this.cursor.row + 1;
      const col = this.modes.origin ? this.cursor.col + 1 : this.cursor.col + 1;
      this.respond(`\x1b[${Math.max(1, row)};${Math.max(1, col)}R`);
    } else if (code === 18) {
      this.respond(`\x1b[8;${this.rows};${this.cols}t`);
    }
  }

  setCursorStyle(code) {
    switch (code) {
      case 0:
        this.modes.cursorStyle = 'block';
        this.modes.cursorBlink = true;
        break;
      case 1:
        this.modes.cursorStyle = 'block';
        this.modes.cursorBlink = true;
        break;
      case 2:
        this.modes.cursorStyle = 'block';
        this.modes.cursorBlink = false;
        break;
      case 3:
        this.modes.cursorStyle = 'underline';
        this.modes.cursorBlink = true;
        break;
      case 4:
        this.modes.cursorStyle = 'underline';
        this.modes.cursorBlink = false;
        break;
      case 5:
        this.modes.cursorStyle = 'bar';
        this.modes.cursorBlink = true;
        break;
      case 6:
        this.modes.cursorStyle = 'bar';
        this.modes.cursorBlink = false;
        break;
      default:
        break;
    }
  }

  softReset() {
    this.modes.autoWrap = true;
    this.modes.origin = false;
    this.modes.insert = false;
    this.modes.newline = false;
    this.modes.cursorVisible = true;
    this.modes.appCursor = false;
    this.modes.bracketedPaste = false;
    this.modes.focusReporting = false;
    this.modes.mouseMode = 0;
    this.modes.mouseEncoding = 0;
    this.attrs = { ...DEFAULT_ATTRS };
    this.savedCursor = null;
    this.wrapPending = false;
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
    this.cursor = { row: 0, col: 0 };
  }

  saveCursor() {
    this.savedCursor = {
      row: this.cursor.row,
      col: this.cursor.col,
      attrs: { ...this.attrs },
      wrapPending: this.wrapPending,
    };
  }

  restoreCursor() {
    if (!this.savedCursor) {
      this.cursor = { row: 0, col: 0 };
      this.wrapPending = false;
      return;
    }
    this.cursor.row = Math.max(0, Math.min(this.rows - 1, this.savedCursor.row));
    this.cursor.col = this.normalizeCol(this.cursor.row, this.savedCursor.col);
    this.attrs = { ...this.savedCursor.attrs };
    this.wrapPending = Boolean(this.savedCursor.wrapPending);
  }

  enterAlt(saveCursor) {
    if (this.altBuffer) return;
    this.mainState = {
      screen: this.screen,
      cursor: { ...this.cursor },
      wrapPending: this.wrapPending,
    };
    this.altBuffer = { lines: [] };
    for (let row = 0; row < this.rows; row += 1) {
      this.altBuffer.lines.push(this.createLine(this.cols));
    }
    this.screen = this.altBuffer.lines;
    this.cursor = { row: 0, col: 0 };
    this.wrapPending = false;
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
    if (!saveCursor) {
      /* 47/1047 use the same blank alternate screen */
    }
  }

  leaveAlt() {
    if (!this.altBuffer) return;
    const main = this.mainState;
    this.altBuffer = null;
    this.screen = main.screen;
    this.cursor = { ...main.cursor };
    this.wrapPending = main.wrapPending;
    this.mainState = null;
    this.scrollTop = 0;
    this.scrollBottom = this.rows - 1;
  }

  pushHistory(line) {
    this.history.push(line);
    if (this.history.length > this.maxHistory) {
      this.history.splice(0, this.history.length - this.maxHistory);
    }
    if (typeof this.onScrollbackPush === 'function') this.onScrollbackPush(1);
  }

  scrollUp(count, collect = true) {
    const n = Math.max(0, count);
    if (n === 0) return;
    const lines = this.activeLines();
    const top = this.scrollTop;
    const bottom = this.scrollBottom;
    for (let i = 0; i < n; i += 1) {
      if (top === 0 && bottom === this.rows - 1 && !this.altBuffer) {
        const removed = lines.shift();
        if (collect) this.pushHistory(removed);
        lines.push(this.createLine(this.cols));
      } else {
        lines.splice(top, 1);
        lines.splice(bottom, 0, this.createLine(this.cols));
      }
    }
  }

  scrollDown(count) {
    const n = Math.max(0, count);
    if (n === 0) return;
    const lines = this.activeLines();
    const top = this.scrollTop;
    const bottom = this.scrollBottom;
    for (let i = 0; i < n; i += 1) {
      lines.splice(bottom, 1);
      lines.splice(top, 0, this.createLine(this.cols));
    }
  }

  index() {
    this.wrapPending = false;
    if (this.cursor.row === this.scrollBottom) {
      this.scrollUp(1, true);
    } else if (this.cursor.row < this.rows - 1) {
      this.cursor.row += 1;
    }
  }

  reverseIndex() {
    this.wrapPending = false;
    if (this.cursor.row === this.scrollTop) {
      this.scrollDown(1);
    } else if (this.cursor.row > 0) {
      this.cursor.row -= 1;
    }
  }

  lineFeed() {
    this.wrapPending = false;
    if (this.cursor.row === this.scrollBottom) {
      this.scrollUp(1, true);
    } else if (this.cursor.row < this.rows - 1) {
      this.cursor.row += 1;
    }
  }

  cursorUp(count) {
    const n = Math.max(1, count);
    this.wrapPending = false;
    const inRegion = this.cursor.row >= this.scrollTop && this.cursor.row <= this.scrollBottom;
    const floor = inRegion ? this.scrollTop : 0;
    this.cursor.row = Math.max(floor, this.cursor.row - n);
  }

  cursorDown(count) {
    const n = Math.max(1, count);
    this.wrapPending = false;
    const inRegion = this.cursor.row >= this.scrollTop && this.cursor.row <= this.scrollBottom;
    const ceiling = inRegion ? this.scrollBottom : this.rows - 1;
    this.cursor.row = Math.min(ceiling, this.cursor.row + n);
  }

  cursorLeft(count) {
    const n = Math.max(1, count);
    this.wrapPending = false;
    this.cursor.col = Math.max(0, this.cursor.col - n);
    if (this.isCursorOnContinuation(this.cursor.row, this.cursor.col)) {
      this.cursor.col = Math.max(0, this.cursor.col - 1);
    }
  }

  cursorRight(count) {
    const n = Math.max(1, count);
    this.wrapPending = false;
    this.cursor.col = Math.min(this.cols - 1, this.cursor.col + n);
  }

  setColumn(col) {
    this.wrapPending = false;
    this.cursor.col = this.normalizeCol(this.cursor.row, Math.max(0, col - 1));
  }

  setRow(row) {
    this.wrapPending = false;
    let target = Math.max(1, row) - 1;
    if (this.modes.origin) target += this.scrollTop;
    this.cursor.row = Math.max(0, Math.min(this.rows - 1, target));
    this.cursor.col = this.normalizeCol(this.cursor.row, this.cursor.col);
  }

  setCursorPosition(row, col) {
    this.wrapPending = false;
    let targetRow = Math.max(1, row) - 1;
    if (this.modes.origin) targetRow += this.scrollTop;
    targetRow = Math.max(0, Math.min(this.rows - 1, targetRow));
    this.cursor.row = targetRow;
    this.cursor.col = this.normalizeCol(targetRow, Math.max(0, col - 1));
  }

  setScrollRegion(top, bottom) {
    const t = Math.max(1, Math.min(this.rows, top));
    const b = Math.max(1, Math.min(this.rows, bottom));
    if (t >= b) return;
    this.scrollTop = t - 1;
    this.scrollBottom = b - 1;
    this.cursor.row = this.modes.origin ? this.scrollTop : 0;
    this.cursor.col = 0;
    this.wrapPending = false;
  }

  tabForward(count) {
    this.wrapPending = false;
    let n = Math.max(1, count);
    while (n > 0) {
      let next = this.cols - 1;
      for (const stop of this.tabStops) {
        if (stop > this.cursor.col && stop < next) next = stop;
      }
      if (next === this.cursor.col) break;
      this.cursor.col = next;
      n -= 1;
    }
  }

  tabBackward(count) {
    this.wrapPending = false;
    let n = Math.max(1, count);
    while (n > 0) {
      let prev = 0;
      for (const stop of this.tabStops) {
        if (stop < this.cursor.col && stop > prev) prev = stop;
      }
      if (prev === this.cursor.col) break;
      this.cursor.col = prev;
      n -= 1;
    }
  }

  clearTabStops(mode) {
    if (mode === 0) this.tabStops.delete(this.cursor.col);
    else if (mode === 3) this.tabStops.clear();
  }

  appendCombining(ch) {
    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    let col = this.wrapPending ? this.cursor.col : this.cursor.col - 1;
    if (col < 0) col = 0;
    if (col >= this.cols) col = this.cols - 1;
    if (line.cells[col] && line.cells[col].width === 0 && line.cells[col].cont) {
      if (col > 0) col -= 1;
    }
    const cell = line.cells[col];
    if (cell && cell.width > 0 && cell.width !== 0 && cell.ch) {
      line.cells[col] = { ...cell, ch: cell.ch + ch };
    }
  }

  clearWideAt(line, col, width = 1) {
    const cells = line.cells;
    const start = Math.max(0, col);
    const end = Math.min(this.cols, col + width);
    for (let c = start; c < end; c += 1) {
      const cell = cells[c];
      if (!cell) continue;
      if (cell.width === 0 && cell.cont && c > 0) {
        cells[c - 1] = this.blankFor(this.attrs.bg);
      } else if (cell.width === 2 && c + 1 < this.cols) {
        cells[c + 1] = this.blankFor(this.attrs.bg);
      }
    }
    if (width === 2 && col + 1 < this.cols) {
      const next = cells[col + 1];
      if (next && next.width === 2 && col + 2 < this.cols) {
        cells[col + 2] = this.blankFor(this.attrs.bg);
      }
    }
  }

  insertBlankCells(line, col, count) {
    const cells = line.cells;
    const blanks = new Array(count).fill(this.blankFor(this.attrs.bg));
    cells.splice(col, 0, ...blanks);
    if (cells.length > this.cols) cells.length = this.cols;
    while (cells.length < this.cols) cells.push(this.blankFor(this.attrs.bg));
    this.sanitizeLine(line);
  }

  print(ch, width) {
    if (width === 0) {
      this.appendCombining(ch);
      return;
    }
    if (this.wrapPending) {
      if (this.modes.autoWrap) {
        const line = this.lineAt(this.cursor.row);
        if (line) line.wrapped = true;
        this.cursor.col = 0;
        this.lineFeed();
      }
      this.wrapPending = false;
    }
    if (width === 2 && this.cursor.col >= this.cols - 1) {
      if (this.modes.autoWrap && this.cols >= 2) {
        const line = this.lineAt(this.cursor.row);
        if (line) line.wrapped = true;
        this.cursor.col = 0;
        this.lineFeed();
      } else {
        this.cursor.col = Math.max(0, this.cols - 2);
      }
    }
    if (this.cols < 2 && width === 2) width = 1;

    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    const col = this.cursor.col;
    if (this.modes.insert && width > 0) {
      this.insertBlankCells(line, col, width);
    }
    this.clearWideAt(line, col, width);

    const cell = {
      ch,
      width,
      fg: this.attrs.fg,
      bg: this.attrs.bg,
      flags: this.attrs.flags,
    };
    line.cells[col] = cell;
    if (width === 2 && col + 1 < this.cols) {
      line.cells[col + 1] = { ...CONT };
    }
    this.lastPrinted = { ch, width };
    this.cursor.col += width;
    if (this.cursor.col >= this.cols) {
      this.cursor.col = this.cols - 1;
      if (this.modes.autoWrap) this.wrapPending = true;
    }
  }

  eraseLineRange(line, from, to) {
    const start = Math.max(0, Math.min(this.cols, from));
    const end = Math.max(start, Math.min(this.cols, to));
    const blank = this.blankFor(this.attrs.bg);
    const cells = line.cells;
    for (let c = start; c < end; c += 1) {
      cells[c] = blank;
    }
    this.sanitizeLine(line);
  }

  eraseLine(mode) {
    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    if (mode === 0) {
      this.eraseLineRange(line, this.cursor.col, this.cols);
      line.wrapped = false;
    } else if (mode === 1) {
      this.eraseLineRange(line, 0, this.cursor.col + 1);
    } else if (mode === 2) {
      this.eraseLineRange(line, 0, this.cols);
      line.wrapped = false;
    }
    this.wrapPending = false;
  }

  eraseDisplay(mode) {
    const lines = this.activeLines();
    const blank = this.blankFor(this.attrs.bg);
    if (mode === 0) {
      this.eraseLine(0);
      for (let r = this.cursor.row + 1; r < this.rows; r += 1) {
        lines[r].cells.fill(blank);
        lines[r].wrapped = false;
      }
    } else if (mode === 1) {
      for (let r = 0; r < this.cursor.row; r += 1) {
        lines[r].cells.fill(blank);
        lines[r].wrapped = false;
      }
      this.eraseLine(1);
    } else if (mode === 2) {
      for (let r = 0; r < this.rows; r += 1) {
        lines[r].cells.fill(blank);
        lines[r].wrapped = false;
      }
      this.wrapPending = false;
    } else if (mode === 3) {
      this.history = [];
      if (typeof this.onScrollbackClear === 'function') this.onScrollbackClear();
    }
  }

  eraseChars(count) {
    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    this.eraseLineRange(line, this.cursor.col, this.cursor.col + Math.max(1, count));
    this.wrapPending = false;
  }

  insertChars(count) {
    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    const n = Math.max(1, count);
    const blank = this.blankFor(this.attrs.bg);
    line.cells.splice(this.cursor.col, 0, ...new Array(n).fill(blank));
    if (line.cells.length > this.cols) line.cells.length = this.cols;
    while (line.cells.length < this.cols) line.cells.push(blank);
    this.sanitizeLine(line);
    this.wrapPending = false;
  }

  deleteChars(count) {
    const line = this.lineAt(this.cursor.row);
    if (!line) return;
    const n = Math.max(1, count);
    line.cells.splice(this.cursor.col, n);
    const blank = this.blankFor(this.attrs.bg);
    while (line.cells.length < this.cols) line.cells.push(blank);
    this.sanitizeLine(line);
    this.wrapPending = false;
  }

  insertLines(count) {
    if (this.cursor.row < this.scrollTop || this.cursor.row > this.scrollBottom) return;
    const lines = this.activeLines();
    const n = Math.max(1, count);
    for (let i = 0; i < n; i += 1) {
      lines.splice(this.scrollBottom, 1);
      lines.splice(this.cursor.row, 0, this.createLine(this.cols));
    }
    this.cursor.col = 0;
    this.wrapPending = false;
  }

  deleteLines(count) {
    if (this.cursor.row < this.scrollTop || this.cursor.row > this.scrollBottom) return;
    const lines = this.activeLines();
    const n = Math.max(1, count);
    for (let i = 0; i < n; i += 1) {
      lines.splice(this.cursor.row, 1);
      lines.splice(this.scrollBottom, 0, this.createLine(this.cols));
    }
    this.cursor.col = 0;
    this.wrapPending = false;
  }

  resize(nextCols, nextRows) {
    const newCols = Math.max(2, Math.floor(nextCols) || this.cols);
    const newRows = Math.max(1, Math.floor(nextRows) || this.rows);
    if (newCols === this.cols && newRows === this.rows) return;
    const oldCols = this.cols;
    const oldRows = this.rows;

    if (this.altBuffer) {
      const oldLines = this.screen;
      const newLines = [];
      for (let row = 0; row < newRows; row += 1) newLines.push(this.createLine(newCols));
      const copyRows = Math.min(oldRows, newRows);
      const copyCols = Math.min(oldCols, newCols);
      for (let r = 0; r < copyRows; r += 1) {
        const src = oldLines[r]?.cells || [];
        const dst = newLines[r].cells;
        for (let c = 0; c < copyCols; c += 1) {
          const cell = src[c] || BLANK;
          if (cell.width === 2) {
            if (c + 1 < copyCols) {
              dst[c] = cell;
              dst[c + 1] = src[c + 1] && src[c + 1].width === 0 ? src[c + 1] : { ...CONT };
              c += 1;
            } else {
              dst[c] = BLANK;
            }
          } else if (cell.width === 0 && cell.cont) {
            /* handled with its lead */
          } else {
            dst[c] = cell;
          }
        }
      }
      this.cols = newCols;
      this.rows = newRows;
      this.altBuffer.lines = newLines;
      this.screen = newLines;
      this.cursor.row = Math.max(0, Math.min(newRows - 1, this.cursor.row));
      this.cursor.col = this.normalizeCol(this.cursor.row, this.cursor.col);
      this.scrollTop = 0;
      this.scrollBottom = newRows - 1;
      this.wrapPending = false;
      this.sanitizeAll();
      return;
    }

    if (newCols === oldCols) {
      if (newRows > oldRows) {
        const delta = newRows - oldRows;
        const pulled = Math.min(delta, this.history.length);
        const prepend = [];
        if (pulled > 0) {
          prepend.push(...this.history.splice(this.history.length - pulled, pulled));
        }
        for (let i = pulled; i < delta; i += 1) prepend.push(this.createLine(this.cols));
        this.screen = prepend.concat(this.screen);
        this.cursor.row += delta;
        this.rows = newRows;
      } else {
        const delta = oldRows - newRows;
        let shift = Math.min(delta, Math.max(0, this.cursor.row));
        if (shift > 0) {
          const moved = this.screen.splice(0, shift);
          for (const line of moved) this.history.push(line);
          if (this.history.length > this.maxHistory) {
            this.history.splice(0, this.history.length - this.maxHistory);
          }
          this.cursor.row -= shift;
          if (typeof this.onScrollbackPush === 'function') this.onScrollbackPush(shift);
        }
        this.screen.length = newRows;
        if (this.cursor.row >= newRows) this.cursor.row = newRows - 1;
        this.rows = newRows;
      }
      while (this.screen.length < newRows) this.screen.push(this.createLine(this.cols));
      this.cols = newCols;
      this.scrollTop = 0;
      this.scrollBottom = newRows - 1;
      this.wrapPending = false;
      this.sanitizeAll();
      return;
    }

    this.reflow(newCols, newRows);
  }

  reflow(newCols, newRows) {
    const oldCols = this.cols;
    const combined = this.history.concat(this.screen);
    const cursorAbsOld = this.history.length + this.cursor.row;
    const cursorColOld = this.cursor.col;

    const groups = [];
    let current = null;
    for (let i = 0; i < combined.length; i += 1) {
      if (!current) current = { start: i, lines: [] };
      current.lines.push(combined[i]);
      if (!combined[i].wrapped) {
        groups.push(current);
        current = null;
      }
    }
    if (current) groups.push(current);

    const newLines = [];
    let newCursorAbs = null;
    let newCursorCol = null;
    const blank = this.blankFor(this.attrs.bg);
    const isDefaultBlank = (cell) =>
      !cell ||
      (cell.width === 1 && cell.ch === ' ' && cell.fg == null && cell.bg == null && cell.flags === 0);

    for (const group of groups) {
      const groupStart = group.start;
      const groupEnd = groupStart + group.lines.length - 1;
      const isCursorGroup = cursorAbsOld >= groupStart && cursorAbsOld <= groupEnd;
      const cursorOffset = isCursorGroup
        ? (cursorAbsOld - groupStart) * oldCols + Math.min(oldCols - 1, cursorColOld)
        : -1;

      let cells = [];
      for (const line of group.lines) {
        const source = line.cells;
        for (let c = 0; c < oldCols; c += 1) cells.push(source[c] || BLANK);
      }
      let lastContent = cells.length - 1;
      while (lastContent >= 0 && isDefaultBlank(cells[lastContent])) lastContent -= 1;
      let keep = lastContent + 1;
      if (isCursorGroup) keep = Math.max(keep, cursorOffset + 1);
      cells = cells.slice(0, keep);

      if (cells.length === 0) {
        const rowIndex = newLines.length;
        newLines.push({ cells: new Array(newCols).fill(blank), wrapped: false });
        if (isCursorGroup) {
          newCursorAbs = rowIndex;
          newCursorCol = 0;
        }
        continue;
      }

      let idx = 0;
      while (idx < cells.length) {
        const seg = new Array(newCols).fill(blank);
        let colCount = 0;
        while (idx < cells.length) {
          if (isCursorGroup && idx === cursorOffset) {
            newCursorAbs = newLines.length;
            newCursorCol = colCount;
          }
          const cell = cells[idx] || BLANK;
          const width = cell.width === 2 ? 2 : cell.width === 0 ? 0 : 1;
          if (width === 2 && colCount >= newCols - 1) break;
          if (width > 0 && colCount + width > newCols) break;
          if (colCount >= newCols) break;
          seg[colCount] = cell;
          if (width === 2 && colCount + 1 < newCols) {
            const next = cells[idx + 1];
            seg[colCount + 1] = next && next.width === 0 && next.cont ? next : { ...CONT };
          }
          colCount += width;
          idx += 1;
        }
        if (colCount === 0) {
          idx += 1;
          if (isCursorGroup && idx - 1 === cursorOffset) {
            newCursorAbs = newLines.length;
            newCursorCol = 0;
          }
          if (idx >= cells.length) break;
        }
        const line = { cells: seg, wrapped: idx < cells.length };
        newLines.push(line);
      }

      if (isCursorGroup && newCursorAbs === null) {
        newCursorAbs =
          cells.length === 0 ? Math.max(0, newLines.length - 1) : Math.max(0, newLines.length - 1);
        newCursorCol = Math.min(newCols - 1, cursorColOld);
      }
    }

    if (newLines.length === 0) {
      newLines.push({ cells: new Array(newCols).fill(blank), wrapped: false });
    }
    if (newCursorAbs === null) {
      newCursorAbs = Math.max(0, newLines.length - 1);
      newCursorCol = 0;
    }
    newCursorAbs = Math.max(0, Math.min(newLines.length - 1, newCursorAbs));
    if (newCursorCol == null) newCursorCol = 0;
    newCursorCol = Math.max(0, Math.min(newCols - 1, newCursorCol));

    let screenStart = Math.max(0, newLines.length - newRows);
    if (newCursorAbs < screenStart) screenStart = newCursorAbs;
    if (newCursorAbs >= screenStart + newRows) screenStart = newCursorAbs - newRows + 1;
    screenStart = Math.max(0, screenStart);

    this.cols = newCols;
    this.rows = newRows;
    this.history = newLines.slice(0, screenStart);
    if (this.history.length > this.maxHistory) {
      this.history = this.history.slice(this.history.length - this.maxHistory);
    }
    this.screen = newLines.slice(screenStart, screenStart + newRows);
    while (this.screen.length < newRows) this.screen.push(this.createLine(newCols, this.attrs.bg));
    this.cursor = {
      row: Math.max(0, Math.min(newRows - 1, newCursorAbs - screenStart)),
      col: newCursorCol,
    };
    this.scrollTop = 0;
    this.scrollBottom = newRows - 1;
    this.wrapPending = false;
    this.sanitizeAll();
  }

  clearScrollback() {
    this.history = [];
    if (typeof this.onScrollbackClear === 'function') this.onScrollbackClear();
  }

  getMaxScrollback() {
    return this.altBuffer ? 0 : this.history.length;
  }

  getVisibleLines(scrollOffset = 0) {
    if (this.altBuffer) return this.altBuffer.lines;
    const offset = Math.max(0, Math.min(Math.floor(scrollOffset) || 0, this.history.length));
    if (offset === 0) return this.screen;
    const start = this.history.length - offset;
    return this.history.slice(start).concat(this.screen).slice(0, this.rows);
  }

  getCursorInfo(scrollOffset = 0) {
    const visible = this.modes.cursorVisible && (this.altBuffer || scrollOffset === 0);
    return {
      row: this.cursor.row,
      col: this.cursor.col,
      visible,
      style: this.modes.cursorStyle,
      blink: this.modes.cursorBlink,
    };
  }

  getAllLines() {
    return this.altBuffer ? this.altBuffer.lines.slice() : this.history.concat(this.screen);
  }

  getLineIndex(line) {
    if (this.altBuffer) return this.altBuffer.lines.indexOf(line);
    const h = this.history.indexOf(line);
    if (h >= 0) return h;
    const s = this.screen.indexOf(line);
    return s >= 0 ? this.history.length + s : -1;
  }

  lineText(line) {
    if (!line) return '';
    let out = '';
    for (let c = 0; c < this.cols; c += 1) {
      const cell = line.cells[c] || BLANK;
      if (cell.width === 0 && cell.cont) continue;
      out += cell.ch || ' ';
    }
    return out;
  }
}
