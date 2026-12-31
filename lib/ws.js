import crypto from 'node:crypto';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 1024 * 1024;
const MAX_MESSAGE_BYTES = 1024 * 1024;

function encodeClosePayload(code, reason = '') {
  const reasonBuf = Buffer.from(String(reason).slice(0, 120), 'utf8');
  const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
  payload.writeUInt16BE(code, 0);
  reasonBuf.copy(payload, 2);
  return payload;
}

export function acceptWebSocket(req, socket, head, handlers = {}) {
  const key = req.headers['sec-websocket-key'];
  const version = req.headers['sec-websocket-version'];
  const upgrade = String(req.headers.upgrade || '').toLowerCase();

  if (upgrade !== 'websocket' || !key || version !== '13') {
    socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
    return null;
  }

  const accept = crypto
    .createHash('sha1')
    .update(key + GUID)
    .digest('base64');

  let open = true;
  let closed = false;
  let buffer = Buffer.alloc(0);
  let fragments = null;
  let fragmentOpcode = 0;
  let fragmentBytes = 0;
  let closeSent = false;
  let closeInfo = { code: 1006, reason: '' };

  const onMessage = typeof handlers.onMessage === 'function' ? handlers.onMessage : null;
  const onClose = typeof handlers.onClose === 'function' ? handlers.onClose : null;
  const onOpen = typeof handlers.onOpen === 'function' ? handlers.onOpen : null;
  const onError = typeof handlers.onError === 'function' ? handlers.onError : null;

  function writeFrame(opcode, payload) {
    if (!open || socket.destroyed) return false;
    const length = payload.length;
    let header;
    if (length < 126) {
      header = Buffer.allocUnsafe(2);
      header[0] = 0x80 | opcode;
      header[1] = length;
    } else if (length < 65536) {
      header = Buffer.allocUnsafe(4);
      header[0] = 0x80 | opcode;
      header[1] = 126;
      header.writeUInt16BE(length, 2);
    } else {
      header = Buffer.allocUnsafe(10);
      header[0] = 0x80 | opcode;
      header[1] = 127;
      header.writeBigUInt64BE(BigInt(length), 2);
    }
    const first = socket.write(header);
    if (length === 0) return first;
    return socket.write(payload) && first;
  }

  function sendClose(code = 1000, reason = '') {
    if (!open || closeSent) return;
    closeSent = true;
    closeInfo = { code, reason };
    open = false;
    try {
      const payload = encodeClosePayload(code, reason);
      const header = Buffer.from([0x88, payload.length]);
      socket.end(Buffer.concat([header, payload]));
    } catch {
      socket.destroy();
    }
  }

  function finishClose(code, reason) {
    if (closed) return;
    closed = true;
    open = false;
    if (!closeSent) closeInfo = { code: code || 1006, reason: reason || '' };
    if (onClose) {
      try {
        onClose(closeInfo.code, closeInfo.reason);
      } catch (error) {
        console.error('[WebDE] WebSocket 关闭回调错误:', error);
      }
    }
  }

  const conn = {
    socket,
    get open() {
      return open;
    },
    get bufferedAmount() {
      return socket.writableLength;
    },
    sendText(text) {
      return writeFrame(0x1, Buffer.from(String(text), 'utf8'));
    },
    sendBinary(data) {
      const payload = Buffer.isBuffer(data) ? data : Buffer.from(data);
      return writeFrame(0x2, payload);
    },
    close(code = 1000, reason = '') {
      sendClose(code, reason);
    },
    terminate() {
      open = false;
      socket.destroy();
    },
  };

  function protocolError(code, reason) {
    sendClose(code, reason);
  }

  function deliver(opcode, payload) {
    if (opcode === 0x1) {
      if (onMessage) {
        try {
          onMessage(payload.toString('utf8'), false);
        } catch (error) {
          if (onError) onError(error);
          sendClose(1011, 'Internal error');
        }
      }
    } else if (opcode === 0x2) {
      if (onMessage) {
        try {
          onMessage(payload, true);
        } catch (error) {
          if (onError) onError(error);
          sendClose(1011, 'Internal error');
        }
      }
    }
  }

  function parseFrames() {
    while (open && buffer.length >= 2) {
      const first = buffer[0];
      const second = buffer[1];
      const fin = (first & 0x80) !== 0;
      const rsv = first & 0x70;
      const opcode = first & 0x0f;
      const masked = (second & 0x80) !== 0;
      let length = second & 0x7f;
      let offset = 2;

      if (rsv !== 0) {
        protocolError(1002, 'RSV bits must be zero');
        return;
      }
      if (!masked) {
        protocolError(1002, 'Client frames must be masked');
        return;
      }
      if (opcode === 0x0 || opcode === 0x1 || opcode === 0x2) {
        // data frames
      } else if (opcode === 0x8 || opcode === 0x9 || opcode === 0xa) {
        if (!fin || length > 125) {
          protocolError(1002, 'Invalid control frame');
          return;
        }
      } else {
        protocolError(1002, 'Unsupported opcode');
        return;
      }

      if (length === 126) {
        if (buffer.length < offset + 2) return;
        length = buffer.readUInt16BE(offset);
        offset += 2;
      } else if (length === 127) {
        if (buffer.length < offset + 8) return;
        const big = buffer.readBigUInt64BE(offset);
        if (big > BigInt(MAX_FRAME_BYTES)) {
          protocolError(1009, 'Frame too large');
          return;
        }
        length = Number(big);
        offset += 8;
      }
      if (length > MAX_FRAME_BYTES) {
        protocolError(1009, 'Frame too large');
        return;
      }
      if (buffer.length < offset + 4 + length) return;

      const maskKey = buffer.subarray(offset, offset + 4);
      offset += 4;
      const raw = buffer.subarray(offset, offset + length);
      const payload = Buffer.allocUnsafe(length);
      for (let i = 0; i < length; i += 1) {
        payload[i] = raw[i] ^ maskKey[i & 3];
      }
      buffer = buffer.subarray(offset + length);

      if (opcode === 0x9) {
        writeFrame(0xa, payload);
        continue;
      }
      if (opcode === 0xa) continue;
      if (opcode === 0x8) {
        let code = 1000;
        let reason = '';
        if (length >= 2) {
          code = payload.readUInt16BE(0);
          reason = payload.subarray(2).toString('utf8');
        }
        if (!closeSent) {
          sendClose(code >= 1000 && code < 5000 ? code : 1000, '');
        }
        finishClose(code, reason);
        return;
      }

      if (opcode === 0x0) {
        if (!fragments) {
          protocolError(1002, 'Unexpected continuation frame');
          return;
        }
        fragmentBytes += payload.length;
        if (fragmentBytes > MAX_MESSAGE_BYTES) {
          protocolError(1009, 'Message too large');
          return;
        }
        fragments.push(payload);
        if (fin) {
          const message = Buffer.concat(fragments, fragmentBytes);
          const messageOpcode = fragmentOpcode;
          fragments = null;
          fragmentOpcode = 0;
          fragmentBytes = 0;
          deliver(messageOpcode, message);
        }
      } else {
        if (fragments) {
          protocolError(1002, 'Fragmented message already in progress');
          return;
        }
        if (fin) {
          deliver(opcode, payload);
        } else {
          fragments = [payload];
          fragmentOpcode = opcode;
          fragmentBytes = payload.length;
        }
      }
    }
  }

  socket.on('data', (chunk) => {
    if (!open) return;
    buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
    if (buffer.length > MAX_FRAME_BYTES + 16) {
      protocolError(1009, 'Frame too large');
      return;
    }
    parseFrames();
  });

  socket.on('close', () => {
    finishClose(closeInfo.code, closeInfo.reason);
  });

  socket.on('error', (error) => {
    if (onError) {
      try {
        onError(error);
      } catch {
        /* ignore */
      }
    }
    open = false;
    finishClose(closeInfo.code, closeInfo.reason);
  });

  socket.setNoDelay(true);
  socket.setTimeout(0);

  socket.write(
    'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      `Sec-WebSocket-Accept: ${accept}\r\n` +
      '\r\n'
  );

  if (onOpen) {
    try {
      onOpen(conn);
    } catch (error) {
      if (onError) onError(error);
      sendClose(1011, 'Internal error');
      return conn;
    }
  }
  if (head && head.length > 0) {
    buffer = Buffer.from(head);
    parseFrames();
  }

  return conn;
}
