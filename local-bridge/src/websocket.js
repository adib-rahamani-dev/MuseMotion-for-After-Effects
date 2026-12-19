'use strict';

const crypto = require('node:crypto');
const EventEmitter = require('node:events');

const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_FRAME_BYTES = 20 * 1024 * 1024; // 20 MB cap to support 4K PNG base64 frames safely

function encodeFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(String(payloadBuf), 'utf8');
  const len = payload.length;
  let header;

  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(len), 2);
  }

  return Buffer.concat([header, payload]);
}

class WebSocketConnection extends EventEmitter {
  constructor(socket, req) {
    super();
    this.socket = socket;
    this.req = req;
    this.closed = false;
    this.buffer = Buffer.alloc(0);
    this.fragmentOpcode = null;
    this.fragments = [];

    this.socket.on('data', (chunk) => this._onData(chunk));
    this.socket.on('end', () => {
      this._markClosed(1006, 'Socket ended');
      try {
        if (!this.socket.destroyed) this.socket.end();
      } catch (_err) {}
    });
    this.socket.on('close', () => this._markClosed(1006, 'Socket closed'));
    this.socket.on('error', (err) => {
      this.emit('error', err);
      this._markClosed(1006, err.message);
    });
  }

  isWritable() {
    return !this.closed && Boolean(this.socket) && !this.socket.destroyed && this.socket.writable !== false;
  }

  sendText(text) {
    if (!this.isWritable()) {
      if (!this.closed) this._markClosed(1006, 'Socket not writable');
      return false;
    }
    try {
      this.socket.write(encodeFrame(0x1, Buffer.from(String(text), 'utf8')));
      return true;
    } catch (_err) {
      this._markClosed(1006, 'Socket write failed');
      return false;
    }
  }

  sendJson(obj) {
    return this.sendText(JSON.stringify(obj));
  }

  ping(data = '') {
    if (!this.isWritable()) {
      if (!this.closed) this._markClosed(1006, 'Socket not writable');
      return false;
    }
    try {
      this.socket.write(encodeFrame(0x9, Buffer.from(String(data), 'utf8')));
      return true;
    } catch (_err) {
      this._markClosed(1006, 'Socket ping failed');
      return false;
    }
  }

  close(code = 1000, reason = 'Normal closure') {
    if (this.closed) return;
    try {
      const reasonBuf = Buffer.from(String(reason).slice(0, 120), 'utf8');
      const payload = Buffer.allocUnsafe(2 + reasonBuf.length);
      payload.writeUInt16BE(code, 0);
      reasonBuf.copy(payload, 2);
      this.socket.write(encodeFrame(0x8, payload));
    } catch (_err) {
      // Ignore write error during close
    }
    this._markClosed(code, reason);
    try {
      this.socket.end();
    } catch (_err) {}
  }

  _markClosed(code, reason) {
    if (this.closed) return;
    this.closed = true;
    this.emit('close', code, reason);
  }

  _onData(chunk) {
    if (this.closed) return;
    if (this.buffer.length + chunk.length > MAX_FRAME_BYTES) {
      this.close(1009, 'Frame payload too large');
      return;
    }
    this.buffer = Buffer.concat([this.buffer, chunk]);

    while (this.buffer.length >= 2) {
      const b0 = this.buffer[0];
      const b1 = this.buffer[1];
      const fin = (b0 & 0x80) !== 0;
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let payloadLen = b1 & 0x7f;
      let offset = 2;

      if (payloadLen === 126) {
        if (this.buffer.length < 4) return;
        payloadLen = this.buffer.readUInt16BE(2);
        offset = 4;
      } else if (payloadLen === 127) {
        if (this.buffer.length < 10) return;
        const bigLen = this.buffer.readBigUInt64BE(2);
        if (bigLen > BigInt(MAX_FRAME_BYTES)) {
          this.close(1009, 'Message too big');
          return;
        }
        payloadLen = Number(bigLen);
        offset = 10;
      }

      const maskLen = masked ? 4 : 0;
      if (this.buffer.length < offset + maskLen + payloadLen) {
        return;
      }

      let maskKey = null;
      if (masked) {
        maskKey = this.buffer.subarray(offset, offset + 4);
        offset += 4;
      }

      const rawPayload = Buffer.from(this.buffer.subarray(offset, offset + payloadLen));
      this.buffer = this.buffer.subarray(offset + payloadLen);

      if (masked && maskKey) {
        for (let i = 0; i < rawPayload.length; i++) {
          rawPayload[i] ^= maskKey[i & 3];
        }
      }

      this._handleFrame(fin, opcode, rawPayload);
    }
  }

  _handleFrame(fin, opcode, payload) {
    if (opcode === 0x8) {
      let code = 1000;
      let reason = '';
      if (payload.length >= 2) {
        code = payload.readUInt16BE(0);
        reason = payload.subarray(2).toString('utf8');
      }
      this.close(code, reason);
      return;
    }

    if (opcode === 0x9) {
      // Ping -> respond with Pong
      if (!this.closed) {
        try {
          this.socket.write(encodeFrame(0xa, payload));
        } catch (_err) {}
      }
      this.emit('ping', payload);
      return;
    }

    if (opcode === 0xa) {
      this.emit('pong', payload);
      return;
    }

    if (opcode === 0x1 || opcode === 0x2) {
      if (fin) {
        this._emitMessage(opcode, payload);
      } else {
        this.fragmentOpcode = opcode;
        this.fragments = [payload];
      }
      return;
    }

    if (opcode === 0x0) {
      if (this.fragmentOpcode === null) {
        this.close(1002, 'Unexpected continuation frame');
        return;
      }
      this.fragments.push(payload);
      if (fin) {
        const full = Buffer.concat(this.fragments);
        const origOpcode = this.fragmentOpcode;
        this.fragmentOpcode = null;
        this.fragments = [];
        this._emitMessage(origOpcode, full);
      }
      return;
    }

    this.close(1003, 'Unsupported WebSocket opcode');
  }

  _emitMessage(opcode, payload) {
    if (opcode === 0x1) {
      this.emit('message', payload.toString('utf8'));
    } else {
      this.emit('binary', payload);
    }
  }
}

function upgradeToWebSocket(req, socket, head) {
  const key = req.headers['sec-websocket-key'];
  if (!key || typeof key !== 'string') {
    socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
    socket.destroy();
    return null;
  }

  const acceptKey = crypto
    .createHash('sha1')
    .update(key.trim() + WS_GUID)
    .digest('base64');

  const responseHeaders = [
    'HTTP/1.1 101 Switching Protocols',
    'Upgrade: websocket',
    'Connection: Upgrade',
    `Sec-WebSocket-Accept: ${acceptKey}`,
    '\r\n'
  ];

  socket.write(responseHeaders.join('\r\n'));
  const conn = new WebSocketConnection(socket, req);
  if (head && head.length > 0) {
    conn._onData(head);
  }
  return conn;
}

module.exports = {
  WebSocketConnection,
  upgradeToWebSocket,
  encodeFrame
};
